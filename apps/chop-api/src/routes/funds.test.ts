// File: apps/chop-api/src/routes/funds.test.ts
// Purpose: HTTP-level tests for deposit and withdraw (T5), driven with inject(), a scripted Imperial, a scripted
// Solana RPC node and throwaway ed25519 keys. Covers the overview (and its per-source degradation), building a
// sponsored transfer and what is sent upstream, Imperial's refusal text passed through verbatim, the checks on the
// transaction Imperial returns, submit (once only, only transactions chop-api built for that wallet, every signature
// verified, a lost RPC answer reported as unknown), status (pending, confirmed, failed, expired), session handling,
// the transfer rate limit, and that the JWT never appears in any log line.

import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../config/env.js";
import { buildServer, type ErrorResponse } from "../server.js";
import { FAKE_IMPERIAL_JWT, FakeImperial, jsonResponse } from "../test-support/fake-imperial.js";
import { FAKE_SOLANA_RPC_URL, FakeSolanaRpc, rpcError } from "../test-support/fake-solana-rpc.js";
import recordedFunds from "../test-support/recorded-funds-responses.json" with { type: "json" };
import { buildSponsoredTransfer } from "../test-support/test-transaction.js";
import { createTestWallet, type TestWallet } from "../test-support/test-wallet.js";
import type {
  BuildTransferResponse,
  FundsOverviewResponse,
  SubmitTransferResponse,
  TransferStatusResponse,
} from "./funds.js";

const AUTHORIZATION = `Bearer ${FAKE_IMPERIAL_JWT}`;

describe("funds routes", () => {
  let imperial: FakeImperial;
  let rpc: FakeSolanaRpc;
  let server: FastifyInstance;
  let logLines: string[];
  let wallet: TestWallet;
  let sponsor: TestWallet;

  async function startServer(environment: Record<string, string> = {}): Promise<void> {
    logLines = [];
    server = await buildServer(
      loadConfig({
        NODE_ENV: "test",
        // Trace is the most verbose level: if the JWT leaked anywhere, it would show here.
        CHOP_API_LOG_LEVEL: "trace",
        CHOP_API_MARKET_STREAM_ENABLED: "false",
        CHOP_API_SOLANA_RPC_URL: FAKE_SOLANA_RPC_URL,
        ...environment,
      }),
      {
        fetch: imperial.fetch,
        solanaRpcFetch: rpc.fetch,
        streamConnector: imperial.connector,
        logDestination: {
          write: (line) => {
            logLines.push(line);
          },
        },
      },
    );
    await server.ready();
  }

  function balancesFor(address: string, idleUsdcByProfile: readonly number[] = [0, 0, 0, 0, 0, 0]) {
    return {
      wallet: address,
      profiles: idleUsdcByProfile.map((usdc, profileIndex) => ({
        profileIndex,
        profilePda: "91MBtR9WLCGt6By1BTNrg29MQaQxkbfjctQBXwcGE1qk",
        usdc,
      })),
    };
  }

  beforeEach(async () => {
    imperial = new FakeImperial();
    // The fake's defaults are the order ticket's recorded reads; the funds tests use the funds recordings.
    imperial.marginAnswer = () => jsonResponse(200, recordedFunds.margin.body);
    imperial.profilesAnswer = () => jsonResponse(200, recordedFunds.profiles.body);
    rpc = new FakeSolanaRpc();
    wallet = createTestWallet();
    sponsor = createTestWallet();
    imperial.balancesAnswer = () => jsonResponse(200, balancesFor(wallet.address));
    await startServer();
  });

  afterEach(async () => {
    await server.close();
  });

  function upstreamCalls(path: string) {
    return imperial.requests.filter((request) => request.path === path);
  }

  function readOverview(profileIndex = 0, authorization = AUTHORIZATION) {
    return server.inject({
      method: "GET",
      url: `/v1/funds/overview?wallet=${wallet.address}&profileIndex=${String(profileIndex)}`,
      headers: { authorization },
    });
  }

  function postBuild(payload: Record<string, unknown> = {}): Promise<LightMyRequestResponse> {
    return server.inject({
      method: "POST",
      url: "/v1/funds/transfers",
      headers: { authorization: AUTHORIZATION },
      payload: {
        wallet: wallet.address,
        mode: "deposit",
        profileIndex: 0,
        amountBaseUnits: 250_000_000,
        ...payload,
      },
    });
  }

  function postSubmit(
    transaction: string,
    address = wallet.address,
  ): Promise<LightMyRequestResponse> {
    return server.inject({
      method: "POST",
      url: "/v1/funds/transfers/submit",
      headers: { authorization: AUTHORIZATION },
      payload: { wallet: address, transaction },
    });
  }

  function readStatus(
    signature: string,
    address = wallet.address,
  ): Promise<LightMyRequestResponse> {
    return server.inject({
      method: "GET",
      url: `/v1/funds/transfers/${signature}?wallet=${address}`,
      headers: { authorization: AUTHORIZATION },
    });
  }

  /** Scripts Imperial to return a sponsored transfer for the test wallet, builds it, and returns the parts. */
  async function buildSponsored(version: "legacy" | 0 = 0) {
    const sponsored = buildSponsoredTransfer(sponsor, wallet, version);
    imperial.buildTransferAnswer = () => jsonResponse(200, { transaction: sponsored.base64 });
    const response = await postBuild();
    expect(response.statusCode).toBe(200);
    return { sponsored, built: response.json<BuildTransferResponse>() };
  }

  function errorCode(response: LightMyRequestResponse): string {
    return response.json<ErrorResponse>().error.code;
  }

  describe("GET /v1/funds/overview", () => {
    it("combines balances, profiles, the wallet's USDC and the Cross margin account", async () => {
      imperial.balancesAnswer = () =>
        jsonResponse(200, balancesFor(wallet.address, [125_500_000, 0, 0, 0, 0, 3]));
      imperial.marginAnswer = () =>
        jsonResponse(200, {
          ...recordedFunds.margin.body,
          effectiveCollateralUsd: 80.123456789,
          withdrawableNowUsd: 40.0000009,
          withdrawableTotalUsd: 55.5,
          heldProfitUsd: 15.5,
          profitAvailableAt: 1_765_650_000,
          profitFullyAvailableAt: 1_765_660_000,
        });
      rpc.usdcBalances.set(wallet.address, 1_204_550_000n);

      const response = await readOverview(0);
      const body = response.json<FundsOverviewResponse>();

      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(body.walletUsdc).toEqual({ status: "available", baseUnits: 1_204_550_000 });
      expect(body.profiles).toHaveLength(6);
      expect(body.profiles[0]).toEqual({
        profileIndex: 0,
        name: null,
        marginMode: "isolated",
        idleUsdcBaseUnits: 125_500_000,
      });
      expect(body.crossMargin).toEqual({
        status: "available",
        equityBaseUnits: 80_123_457,
        // Rounded down: never show more as withdrawable than Imperial allows.
        withdrawableNowBaseUnits: 40_000_000,
        withdrawableTotalBaseUnits: 55_500_000,
        heldProfitBaseUnits: 15_500_000,
        profitAvailableAt: 1_765_650_000,
        profitFullyAvailableAt: 1_765_660_000,
        openPositions: 0,
        liquidationPending: false,
      });

      // Every Imperial read carries the session, so Imperial counts it against the wallet, not the server IP.
      for (const path of ["/api/v1/mobile/balances", "/api/v1/armada/margin"]) {
        expect(upstreamCalls(path)[0]?.authorization).toBe(AUTHORIZATION);
      }
      expect(upstreamCalls("/api/v1/armada/margin")[0]?.query.get("profileIndex")).toBe("0");
      expect(upstreamCalls("/api/v1/armada/margin")[0]?.query.has("asset")).toBe(false);
    });

    it("keeps the dialog usable when one source fails", async () => {
      imperial.marginAnswer = () => jsonResponse(503, { error: "down" });
      imperial.profilesAnswer = () => jsonResponse(503, { error: "down" });
      rpc.overrides.set("getTokenAccountsByOwner", (_call, id) => rpcError(id, -32005, "busy"));

      const body = (await readOverview(3)).json<FundsOverviewResponse>();
      expect(body.profileIndex).toBe(3);
      expect(body.walletUsdc.status).toBe("unavailable");
      expect(body.crossMargin.status).toBe("unavailable");
      expect(body.profiles.map((profile) => profile.marginMode)).toEqual([
        null,
        null,
        null,
        null,
        null,
        null,
      ]);
    });

    it("ends the session when Imperial refuses the JWT", async () => {
      imperial.balancesAnswer = () => jsonResponse(401, { error: "invalid token" });
      const response = await readOverview();
      expect(response.statusCode).toBe(401);
      expect(errorCode(response)).toBe("SESSION_INVALID");
    });

    it("refuses a session that belongs to another wallet", async () => {
      imperial.balancesAnswer = () => jsonResponse(200, balancesFor(createTestWallet().address));
      const response = await readOverview();
      expect(response.statusCode).toBe(401);
      expect(errorCode(response)).toBe("SESSION_WALLET_MISMATCH");
    });

    it.each([
      ["no session", "", "MISSING_SESSION", 401],
      ["a profile index above 5", AUTHORIZATION, "INVALID_FUNDS_REQUEST", 400],
    ])("refuses %s", async (_description, authorization, code, status) => {
      const response = await server.inject({
        method: "GET",
        url: `/v1/funds/overview?wallet=${wallet.address}&profileIndex=${status === 400 ? "6" : "0"}`,
        headers: authorization === "" ? {} : { authorization },
      });
      expect(response.statusCode).toBe(status);
      expect(errorCode(response)).toBe(code);
    });
  });

  describe("POST /v1/funds/transfers", () => {
    it("builds a sponsored deposit, verifying the session first and sending the exact request", async () => {
      const { sponsored, built } = await buildSponsored();

      expect(built.transaction).toBe(sponsored.base64);
      expect(built.transactionVersion).toBe(0);
      expect(built.feePaidBy).toBe("imperial");
      expect(built.submitBeforeMilliseconds).toBeGreaterThan(Date.now());

      const [build] = upstreamCalls("/api/v1/deposit/build-tx");
      expect(build?.body).toEqual({
        wallet: wallet.address,
        profileIndex: 0,
        amount: 250_000_000,
        mode: "deposit",
      });
      expect(build?.authorization).toBe(AUTHORIZATION);
      // The session is checked before Imperial is asked to spend a sponsored transaction.
      const order = imperial.requests.map((request) => request.path);
      expect(order.indexOf("/api/v1/mobile/balances")).toBeLessThan(
        order.indexOf("/api/v1/deposit/build-tx"),
      );
    });

    it("builds a legacy transaction too, and refuses one signed for the wallet", async () => {
      const selfPaid = buildSponsoredTransfer(wallet, sponsor, "legacy");
      imperial.buildTransferAnswer = () => jsonResponse(200, { transaction: selfPaid.base64 });
      // Here the wallet is slot 0 (fee payer) and comes back already signed while the other slot is empty: refused.
      const refused = await postBuild();
      expect(refused.statusCode).toBe(502);
      expect(errorCode(refused)).toBe("UNEXPECTED_TRANSACTION");

      const { built } = await buildSponsored("legacy");
      expect(built.transactionVersion).toBe("legacy");
      expect(built.feePaidBy).toBe("imperial");
    });

    it.each([
      ["deposit larger than the wallet's USDC", recordedFunds.depositExceedsBalance],
      ["withdrawal larger than the profile's USDC", recordedFunds.withdrawExceedsBalance],
      ["zero amount (plain 400)", recordedFunds.zeroAmount],
    ])("passes Imperial's refusal of a %s through verbatim", async (_description, recorded) => {
      imperial.buildTransferAnswer = () => jsonResponse(recorded.status, recorded.body);
      const response = await postBuild();
      expect(response.statusCode).toBe(422);
      expect(response.json<ErrorResponse>().error).toEqual({
        code: "TRANSFER_REFUSED",
        message: recorded.body.error,
      });
    });

    it("never retries a build whose answer was lost", async () => {
      imperial.buildTransferAnswer = () => Promise.reject(new TypeError("socket hang up"));
      const response = await postBuild();
      expect(response.statusCode).toBe(504);
      expect(errorCode(response)).toBe("TRANSFER_NOT_BUILT");
      expect(upstreamCalls("/api/v1/deposit/build-tx")).toHaveLength(1);
    });

    it("reports Imperial's unconfirmed Cross margin draw without building", async () => {
      imperial.buildTransferAnswer = () =>
        jsonResponse(503, { error: "RIP_DRAW_UNCONFIRMED", errorCode: "RIP_DRAW_UNCONFIRMED" });
      const response = await postBuild({ mode: "withdraw" });
      expect(response.statusCode).toBe(502);
      expect(errorCode(response)).toBe("TRANSFER_NOT_BUILT");
      expect(upstreamCalls("/api/v1/deposit/build-tx")).toHaveLength(1);
    });

    it.each([
      ["that does not decode", () => "AAAA"],
      [
        "where the wallet is not a signer",
        () => buildSponsoredTransfer(sponsor, createTestWallet()).base64,
      ],
      [
        "where the wallet's slot is already signed",
        () => buildSponsoredTransfer(sponsor, wallet).signedByWallet(),
      ],
      [
        "where the sponsor's signature does not verify",
        () => {
          const forged = buildSponsoredTransfer(sponsor, wallet);
          const bytes = Buffer.from(forged.base64, "base64");
          bytes[5] = (bytes[5] ?? 0) ^ 0xff;
          return bytes.toString("base64");
        },
      ],
    ])("refuses to pass on a transaction %s", async (_description, transaction) => {
      imperial.buildTransferAnswer = () => jsonResponse(200, { transaction: transaction() });
      const response = await postBuild();
      expect(response.statusCode).toBe(502);
      expect(errorCode(response)).toBe("UNEXPECTED_TRANSACTION");
    });

    it.each([
      ["a zero amount", { amountBaseUnits: 0 }],
      ["a fractional amount", { amountBaseUnits: 1.5 }],
      ["an unknown mode", { mode: "swap" }],
      ["profile 6", { profileIndex: 6 }],
      ["an extra field", { feePayer: "someone" }],
    ])("refuses %s before calling Imperial", async (_description, payload) => {
      const response = await postBuild(payload);
      expect(response.statusCode).toBe(400);
      expect(errorCode(response)).toBe("INVALID_TRANSFER_REQUEST");
      expect(upstreamCalls("/api/v1/deposit/build-tx")).toHaveLength(0);
    });

    it("limits builds per visitor", async () => {
      await server.close();
      await startServer({ CHOP_API_TRANSFERS_PER_VISITOR_PER_MINUTE: "2" });
      expect((await postBuild()).statusCode).toBe(422);
      expect((await postBuild()).statusCode).toBe(422);
      expect((await postBuild()).statusCode).toBe(429);
    });
  });

  describe("POST /v1/funds/transfers/submit and GET /v1/funds/transfers/:signature", () => {
    it("submits a wallet-signed build once and follows it to confirmation", async () => {
      const { sponsored } = await buildSponsored();
      const signed = sponsored.signedByWallet();

      const first = await postSubmit(signed);
      const submitted = first.json<SubmitTransferResponse>();
      expect(first.statusCode).toBe(200);
      expect(submitted).toMatchObject({
        outcome: "submitted",
        mode: "deposit",
        profileIndex: 0,
        amountBaseUnits: 250_000_000,
      });
      expect(rpc.sentTransactions).toEqual([signed]);

      // A second submit of the same transaction is answered from the record and not sent again.
      const second = await postSubmit(signed);
      expect(second.json<SubmitTransferResponse>()).toMatchObject({
        outcome: "already_submitted",
        signature: submitted.signature,
      });
      expect(rpc.callsTo("sendTransaction")).toBe(1);

      expect((await readStatus(submitted.signature)).json<TransferStatusResponse>().state).toBe(
        "pending",
      );
      rpc.land(submitted.signature, "processed");
      expect((await readStatus(submitted.signature)).json<TransferStatusResponse>().state).toBe(
        "pending",
      );
      rpc.land(submitted.signature, "confirmed");
      expect((await readStatus(submitted.signature)).json<TransferStatusResponse>()).toEqual({
        signature: submitted.signature,
        state: "confirmed",
        mode: "deposit",
        profileIndex: 0,
        amountBaseUnits: 250_000_000,
      });
    });

    it("reports a transaction that failed on chain", async () => {
      const { sponsored } = await buildSponsored();
      const { signature } = (
        await postSubmit(sponsored.signedByWallet())
      ).json<SubmitTransferResponse>();
      rpc.land(signature, "confirmed", { InstructionError: [1, { Custom: 1 }] });
      expect((await readStatus(signature)).json<TransferStatusResponse>().state).toBe("failed");
    });

    it("reports expired only after the blockhash lapsed and a final read still does not see it", async () => {
      const { sponsored } = await buildSponsored();
      const { signature } = (
        await postSubmit(sponsored.signedByWallet())
      ).json<SubmitTransferResponse>();
      rpc.blockhashValid = false;
      expect((await readStatus(signature)).json<TransferStatusResponse>().state).toBe("expired");
      expect(rpc.callsTo("getSignatureStatuses")).toBe(2);
    });

    it("answers 202 with the signature when the RPC's answer is lost, and never resends", async () => {
      const { sponsored } = await buildSponsored();
      rpc.overrides.set("sendTransaction", () => Promise.reject(new TypeError("socket hang up")));
      const response = await postSubmit(sponsored.signedByWallet());
      expect(response.statusCode).toBe(202);
      const body = response.json<SubmitTransferResponse>();
      expect(body.outcome).toBe("outcome_unknown");
      expect(rpc.callsTo("sendTransaction")).toBe(1);

      rpc.land(body.signature, "finalized");
      expect((await readStatus(body.signature)).json<TransferStatusResponse>().state).toBe(
        "confirmed",
      );
    });

    it("passes on the node's reason when preflight refuses the transaction", async () => {
      const { sponsored } = await buildSponsored();
      rpc.overrides.set("sendTransaction", (_call, id) =>
        rpcError(id, -32002, "Transaction simulation failed: Blockhash not found"),
      );
      const response = await postSubmit(sponsored.signedByWallet());
      expect(response.statusCode).toBe(422);
      expect(response.json<ErrorResponse>().error).toEqual({
        code: "TRANSACTION_REJECTED",
        message:
          "Solana did not accept the transaction, so nothing was moved: Transaction simulation failed: Blockhash not found",
      });
    });

    it("refuses a transaction chop-api did not build for this wallet", async () => {
      const { sponsored } = await buildSponsored();
      const stranger = createTestWallet();
      const strangers = buildSponsoredTransfer(sponsor, stranger).signedByWallet();

      for (const [transaction, address] of [
        [strangers, stranger.address],
        [sponsored.signedByWallet(), stranger.address],
      ] as const) {
        const response = await postSubmit(transaction, address);
        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("TRANSFER_NOT_FOUND");
      }
      expect(rpc.callsTo("sendTransaction")).toBe(0);
    });

    it("refuses a build the wallet changed, or one with a missing or forged signature", async () => {
      const { sponsored } = await buildSponsored();

      const altered = Buffer.from(sponsored.signedByWallet(), "base64");
      altered[altered.length - 1] = (altered.at(-1) ?? 0) ^ 0x01;
      const alteredResponse = await postSubmit(altered.toString("base64"));
      expect(errorCode(alteredResponse)).toBe("TRANSFER_NOT_FOUND");

      const unsigned = await postSubmit(sponsored.base64);
      expect(unsigned.statusCode).toBe(422);
      expect(errorCode(unsigned)).toBe("SIGNATURE_INVALID");

      const forged = Buffer.from(sponsored.signedByWallet(), "base64");
      forged[70] = (forged[70] ?? 0) ^ 0xff;
      expect(errorCode(await postSubmit(forged.toString("base64")))).toBe("SIGNATURE_INVALID");
      expect(rpc.callsTo("sendTransaction")).toBe(0);
    });

    it("does not report the status of someone else's transfer", async () => {
      const { sponsored } = await buildSponsored();
      const { signature } = (
        await postSubmit(sponsored.signedByWallet())
      ).json<SubmitTransferResponse>();
      const response = await readStatus(signature, createTestWallet().address);
      expect(response.statusCode).toBe(409);
      expect(errorCode(response)).toBe("TRANSFER_NOT_FOUND");
    });
  });

  it("never writes the JWT to any log line", async () => {
    imperial.buildTransferAnswer = () =>
      jsonResponse(401, { error: `bad token ${FAKE_IMPERIAL_JWT}` });
    await readOverview();
    await postBuild();
    const { sponsored } = await buildSponsored();
    await postSubmit(sponsored.signedByWallet());

    expect(logLines.length).toBeGreaterThan(0);
    for (const line of logLines) {
      expect(line).not.toContain(FAKE_IMPERIAL_JWT);
    }
  });
});
