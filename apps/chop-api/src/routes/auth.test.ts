// File: apps/chop-api/src/routes/auth.test.ts
// Purpose: HTTP-level tests for wallet sign-in (T4), driven with inject(), a scripted Imperial and throwaway
// ed25519 keypairs: the nonce route, a full sign-in and what is sent upstream, every refusal before and after
// Imperial, both rate limits, sign-out, the balances and points reads, and that the JWT never appears in any log line.

import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildSignInMessage } from "../auth/sign-in-message.js";
import { loadConfig } from "../config/env.js";
import { buildServer, type ErrorResponse } from "../server.js";
import {
  FAKE_IMPERIAL_JWT,
  FakeImperial,
  RECORDED_BALANCES_WALLET,
  jsonResponse,
} from "../test-support/fake-imperial.js";
import { createTestWallet, type TestWallet } from "../test-support/test-wallet.js";
import type { BalancesResponse, PointsResponse } from "./account.js";
import type { NonceResponse, SignInResponse, SignOutResponse } from "./auth.js";

describe("auth and account routes", () => {
  let imperial: FakeImperial;
  let server: FastifyInstance;
  let logLines: string[];

  async function startServer(environment: Record<string, string> = {}): Promise<void> {
    logLines = [];
    server = await buildServer(
      loadConfig({
        NODE_ENV: "test",
        // Trace is the most verbose level: if the JWT leaked anywhere, it would show here.
        CHOP_API_LOG_LEVEL: "trace",
        CHOP_API_MARKET_STREAM_ENABLED: "false",
        ...environment,
      }),
      {
        fetch: imperial.fetch,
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

  beforeEach(async () => {
    imperial = new FakeImperial();
    await startServer();
  });

  afterEach(async () => {
    await server.close();
  });

  function signInPayload(wallet: TestWallet, nonce = String(Date.now())) {
    const message = buildSignInMessage(wallet.address, nonce);
    return { wallet: wallet.address, message, signature: wallet.signText(message) };
  }

  function postSignIn(payload: unknown): Promise<LightMyRequestResponse> {
    return server.inject({ method: "POST", url: "/v1/auth/sign-in", payload: payload as object });
  }

  function upstreamCalls(path: string) {
    return imperial.requests.filter((request) => request.path === path);
  }

  describe("GET /v1/auth/nonce", () => {
    it("issues a millisecond nonce from chop-api's clock, never cached", async () => {
      const before = Date.now();
      const response = await server.inject({ method: "GET", url: "/v1/auth/nonce" });
      const body = response.json<NonceResponse>();

      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(body.messagePrefix).toBe("imperial:mobile-connect:");
      expect(body.validForSeconds).toBe(300);
      expect(body.nonce).toMatch(/^[0-9]{13}$/);
      expect(Number(body.nonce)).toBeGreaterThanOrEqual(before);
    });
  });

  describe("POST /v1/auth/sign-in", () => {
    it("forwards the signed message to Imperial and returns the session, uncached", async () => {
      const wallet = createTestWallet();
      const payload = signInPayload(wallet);

      const response = await postSignIn(payload);
      const body = response.json<SignInResponse>();

      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(body.session.wallet).toBe(wallet.address);
      expect(body.session.jwt).toBe(FAKE_IMPERIAL_JWT);
      expect(body.session.expiresAt).toBeGreaterThan(Date.now() / 1000);

      const [connect] = upstreamCalls("/api/v1/mobile/connect");
      expect(connect?.method).toBe("POST");
      expect(connect?.body).toEqual(payload);
      expect(connect?.authorization).toBeNull();
      const [exchange] = upstreamCalls("/api/v1/mobile/exchange");
      expect(exchange?.body).toEqual({ code: "fake-connect-code" });
    });

    it("never writes the JWT to the log, even at trace level", async () => {
      const wallet = createTestWallet();
      const signIn = await postSignIn(signInPayload(wallet));
      expect(signIn.statusCode).toBe(200);
      await server.inject({
        method: "GET",
        url: `/v1/account/balances?wallet=${RECORDED_BALANCES_WALLET}`,
        headers: { authorization: `Bearer ${FAKE_IMPERIAL_JWT}` },
      });
      await server.inject({
        method: "POST",
        url: "/v1/auth/sign-out",
        headers: { authorization: `Bearer ${FAKE_IMPERIAL_JWT}` },
        payload: { wallet: wallet.address },
      });

      expect(logLines.length).toBeGreaterThan(5);
      expect(logLines.some((line) => line.includes("signed in"))).toBe(true);
      for (const line of logLines) {
        expect(line).not.toContain(FAKE_IMPERIAL_JWT);
      }
    });

    it.each([
      [
        "a missing signature",
        (wallet: TestWallet) => ({ ...signInPayload(wallet), signature: undefined }),
      ],
      [
        "an extra field",
        (wallet: TestWallet) => ({ ...signInPayload(wallet), delegate: wallet.address }),
      ],
      ["a numeric wallet", () => ({ wallet: 42, message: "x", signature: "y" })],
    ])("rejects %s as a malformed request", async (_description, build) => {
      const response = await postSignIn(build(createTestWallet()));
      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorResponse>().error.code).toBe("INVALID_SIGN_IN_REQUEST");
      expect(upstreamCalls("/api/v1/mobile/connect")).toHaveLength(0);
    });

    it("refuses a bad signature, a stale nonce and a wrong message without calling Imperial", async () => {
      const wallet = createTestWallet();
      const impostor = createTestWallet();
      const fresh = signInPayload(wallet);

      const forged = await postSignIn({ ...fresh, signature: impostor.signText(fresh.message) });
      expect(forged.statusCode).toBe(401);
      expect(forged.json<ErrorResponse>().error.code).toBe("SIGNATURE_MISMATCH");

      const stale = await postSignIn(signInPayload(wallet, String(Date.now() - 6 * 60 * 1000)));
      expect(stale.statusCode).toBe(400);
      expect(stale.json<ErrorResponse>().error).toEqual({
        code: "SIGN_IN_MESSAGE_EXPIRED",
        message: "This sign-in message is too old. Sign a new one.",
      });

      const message = `hello ${wallet.address}`;
      const wrongText = await postSignIn({
        wallet: wallet.address,
        message,
        signature: wallet.signText(message),
      });
      expect(wrongText.json<ErrorResponse>().error.code).toBe("SIGN_IN_MESSAGE_MISMATCH");

      expect(upstreamCalls("/api/v1/mobile/connect")).toHaveLength(0);
    });

    it("explains Imperial's opaque 401 and passes Imperial's 400 reason through verbatim", async () => {
      imperial.connectAnswer = () =>
        jsonResponse(401, { error: "Failed to generate mobile session" });
      const rejected = await postSignIn(signInPayload(createTestWallet()));
      expect(rejected.statusCode).toBe(401);
      expect(rejected.json<ErrorResponse>().error.code).toBe("SIGN_IN_REJECTED");

      imperial.connectAnswer = () => jsonResponse(400, { error: "Nonce already used" });
      const replayed = await postSignIn(signInPayload(createTestWallet()));
      expect(replayed.statusCode).toBe(400);
      expect(replayed.json<ErrorResponse>().error).toEqual({
        code: "SIGN_IN_REFUSED",
        message: "Nonce already used",
      });
      expect(upstreamCalls("/api/v1/mobile/exchange")).toHaveLength(0);
    });

    it("reports a failed code exchange as an incomplete sign-in and never resends the connect", async () => {
      imperial.exchangeAnswer = () =>
        jsonResponse(401, { error: "Invalid or expired connect code" });
      const response = await postSignIn(signInPayload(createTestWallet()));

      expect(response.statusCode).toBe(502);
      expect(response.json<ErrorResponse>().error.code).toBe("SIGN_IN_INCOMPLETE");
      expect(upstreamCalls("/api/v1/mobile/connect")).toHaveLength(1);
      expect(upstreamCalls("/api/v1/mobile/exchange")).toHaveLength(1);
    });

    it("passes Imperial's Retry-After through on a 429", async () => {
      imperial.connectAnswer = () =>
        jsonResponse(
          429,
          { error: "rate_limited", retry_after_seconds: 7 },
          { "retry-after": "7" },
        );
      const response = await postSignIn(signInPayload(createTestWallet()));

      expect(response.statusCode).toBe(429);
      expect(response.headers["retry-after"]).toBe("7");
      expect(response.json<ErrorResponse>().error.code).toBe("UPSTREAM_RATE_LIMITED");
    });

    it("treats an exchange answer without a valid JWT as Imperial being unavailable", async () => {
      imperial.exchangeAnswer = () => jsonResponse(200, { jwt: "x", expires_at: 1 });
      const response = await postSignIn(signInPayload(createTestWallet()));

      expect(response.statusCode).toBe(502);
      expect(response.json<ErrorResponse>().error.code).toBe("SIGN_IN_INCOMPLETE");
    });

    it("limits sign-in attempts per visitor", async () => {
      await server.close();
      await startServer({ CHOP_API_SIGN_IN_PER_VISITOR_PER_MINUTE: "2" });
      const wallet = createTestWallet();

      expect((await postSignIn(signInPayload(wallet))).statusCode).toBe(200);
      expect((await postSignIn(signInPayload(wallet))).statusCode).toBe(200);
      const third = await postSignIn(signInPayload(wallet));
      expect(third.statusCode).toBe(429);
      expect(third.headers["retry-after"]).toBeDefined();
    });

    it("answers busy once the global sign-in budget is spent, without calling Imperial", async () => {
      await server.close();
      await startServer({ CHOP_API_SIGN_IN_UPSTREAM_PER_MINUTE: "1" });

      expect((await postSignIn(signInPayload(createTestWallet()))).statusCode).toBe(200);
      const busy = await postSignIn(signInPayload(createTestWallet()));
      expect(busy.statusCode).toBe(503);
      expect(busy.json<ErrorResponse>().error.code).toBe("SIGN_IN_BUSY");
      expect(Number(busy.headers["retry-after"])).toBeGreaterThan(0);
      expect(upstreamCalls("/api/v1/mobile/connect")).toHaveLength(1);
    });
  });

  describe("POST /v1/auth/sign-out", () => {
    it("revokes the JWT at Imperial with the Bearer header", async () => {
      const wallet = createTestWallet();
      const response = await server.inject({
        method: "POST",
        url: "/v1/auth/sign-out",
        headers: { authorization: `Bearer ${FAKE_IMPERIAL_JWT}` },
        payload: { wallet: wallet.address },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json<SignOutResponse>()).toEqual({ status: "revoked" });
      const [revoke] = upstreamCalls("/api/v1/mobile/revoke");
      expect(revoke?.authorization).toBe(`Bearer ${FAKE_IMPERIAL_JWT}`);
    });

    it("treats an already revoked or expired JWT as signed out", async () => {
      imperial.revokeAnswer = () => jsonResponse(401, { error: "JWT has been revoked" });
      const response = await server.inject({
        method: "POST",
        url: "/v1/auth/sign-out",
        headers: { authorization: `Bearer ${FAKE_IMPERIAL_JWT}` },
        payload: { wallet: createTestWallet().address },
      });
      expect(response.json<SignOutResponse>()).toEqual({ status: "already_invalid" });
    });

    it("refuses a request without a Bearer token", async () => {
      const response = await server.inject({
        method: "POST",
        url: "/v1/auth/sign-out",
        payload: { wallet: createTestWallet().address },
      });
      expect(response.statusCode).toBe(401);
      expect(response.json<ErrorResponse>().error.code).toBe("MISSING_SESSION");
      expect(upstreamCalls("/api/v1/mobile/revoke")).toHaveLength(0);
    });
  });

  describe("GET /v1/account/balances", () => {
    function getBalances(wallet: string, authorization?: string): Promise<LightMyRequestResponse> {
      return server.inject({
        method: "GET",
        url: `/v1/account/balances?wallet=${wallet}`,
        headers: authorization === undefined ? {} : { authorization },
      });
    }

    it("returns each profile's idle USDC from Imperial, uncached", async () => {
      const response = await getBalances(RECORDED_BALANCES_WALLET, `Bearer ${FAKE_IMPERIAL_JWT}`);
      const body = response.json<BalancesResponse>();

      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(body.wallet).toBe(RECORDED_BALANCES_WALLET);
      expect(body.profiles.map((profile) => profile.profileIndex)).toEqual([0, 1, 2, 3, 4, 5]);
      expect(body.totalIdleUsdcBaseUnits).toBe(0);
      const [upstream] = upstreamCalls("/api/v1/mobile/balances");
      expect(upstream?.authorization).toBe(`Bearer ${FAKE_IMPERIAL_JWT}`);
    });

    it("sums profiles", async () => {
      imperial.balancesAnswer = () =>
        jsonResponse(200, {
          wallet: RECORDED_BALANCES_WALLET,
          profiles: [
            {
              profileIndex: 0,
              profilePda: "ACF9y5CUfgL1PKvVXfFzUHcexgif3jHqo65LX5hCokcx",
              usdc: 2_500_000,
            },
            { profileIndex: 1, profilePda: "6NWEAN2nqFoWtqRGKtvmXjGi3ifKPFmaUeyfbaZt4AM", usdc: 1 },
          ],
        });
      const body = (
        await getBalances(RECORDED_BALANCES_WALLET, `Bearer ${FAKE_IMPERIAL_JWT}`)
      ).json<BalancesResponse>();
      expect(body.profiles).toEqual([
        { profileIndex: 0, usdcBaseUnits: 2_500_000 },
        { profileIndex: 1, usdcBaseUnits: 1 },
      ]);
      expect(body.totalIdleUsdcBaseUnits).toBe(2_500_001);
    });

    it("answers 401 SESSION_INVALID when Imperial no longer accepts the JWT", async () => {
      imperial.balancesAnswer = () => jsonResponse(401, { error: "JWT has been revoked" });
      const response = await getBalances(RECORDED_BALANCES_WALLET, `Bearer ${FAKE_IMPERIAL_JWT}`);
      expect(response.statusCode).toBe(401);
      expect(response.json<ErrorResponse>().error.code).toBe("SESSION_INVALID");
    });

    it("answers 401 when the session belongs to another wallet", async () => {
      const response = await getBalances(createTestWallet().address, `Bearer ${FAKE_IMPERIAL_JWT}`);
      expect(response.statusCode).toBe(401);
      expect(response.json<ErrorResponse>().error.code).toBe("SESSION_WALLET_MISMATCH");
    });

    it("refuses a missing or malformed Bearer token and a bad wallet without calling Imperial", async () => {
      expect((await getBalances(RECORDED_BALANCES_WALLET)).statusCode).toBe(401);
      expect((await getBalances(RECORDED_BALANCES_WALLET, "Bearer not-a-jwt")).statusCode).toBe(
        401,
      );
      expect((await getBalances("nope", `Bearer ${FAKE_IMPERIAL_JWT}`)).statusCode).toBe(400);
      expect(upstreamCalls("/api/v1/mobile/balances")).toHaveLength(0);
    });
  });

  describe("GET /v1/account/points", () => {
    function getPoints(wallet: string, authorization?: string): Promise<LightMyRequestResponse> {
      return server.inject({
        method: "GET",
        url: `/v1/account/points?wallet=${wallet}`,
        headers: authorization === undefined ? {} : { authorization },
      });
    }

    it("returns the season's Imperial Points from Imperial, uncached, forwarding the JWT", async () => {
      imperial.pointsAnswer = () =>
        jsonResponse(200, {
          wallet: RECORDED_BALANCES_WALLET,
          seasonName: "Season 1",
          seasonPoints: 1_234,
          seasonPointsMicros: 1_234_567_890,
        });
      const response = await getPoints(RECORDED_BALANCES_WALLET, `Bearer ${FAKE_IMPERIAL_JWT}`);

      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.json<PointsResponse>()).toEqual({
        wallet: RECORDED_BALANCES_WALLET,
        seasonName: "Season 1",
        seasonPoints: 1_234,
        seasonPointsMicros: 1_234_567_890,
      });
      const [upstream] = upstreamCalls("/api/v1/mobile/points");
      expect(upstream?.authorization).toBe(`Bearer ${FAKE_IMPERIAL_JWT}`);
    });

    it("answers seasonName null when Imperial has no live season and leaves the name out", async () => {
      imperial.pointsAnswer = () =>
        jsonResponse(200, {
          wallet: RECORDED_BALANCES_WALLET,
          seasonPoints: 0,
          seasonPointsMicros: 0,
        });
      const body = (
        await getPoints(RECORDED_BALANCES_WALLET, `Bearer ${FAKE_IMPERIAL_JWT}`)
      ).json<PointsResponse>();
      expect(body.seasonName).toBeNull();
      expect(body.seasonPoints).toBe(0);
    });

    it("answers 401 SESSION_INVALID when Imperial no longer accepts the JWT", async () => {
      imperial.pointsAnswer = () => jsonResponse(401, { error: "JWT has been revoked" });
      const response = await getPoints(RECORDED_BALANCES_WALLET, `Bearer ${FAKE_IMPERIAL_JWT}`);
      expect(response.statusCode).toBe(401);
      expect(response.json<ErrorResponse>().error.code).toBe("SESSION_INVALID");
    });

    it("answers 401 when the session belongs to another wallet", async () => {
      const response = await getPoints(createTestWallet().address, `Bearer ${FAKE_IMPERIAL_JWT}`);
      expect(response.statusCode).toBe(401);
      expect(response.json<ErrorResponse>().error.code).toBe("SESSION_WALLET_MISMATCH");
    });

    it("answers 502 when Imperial's answer does not match the schema", async () => {
      imperial.pointsAnswer = () =>
        jsonResponse(200, { wallet: RECORDED_BALANCES_WALLET, seasonPoints: "lots" });
      const response = await getPoints(RECORDED_BALANCES_WALLET, `Bearer ${FAKE_IMPERIAL_JWT}`);
      expect(response.statusCode).toBe(502);
      expect(response.json<ErrorResponse>().error.code).toBe("IMPERIAL_UNAVAILABLE");
    });

    it("refuses a missing token and a bad wallet without calling Imperial", async () => {
      expect((await getPoints(RECORDED_BALANCES_WALLET)).statusCode).toBe(401);
      expect((await getPoints("nope", `Bearer ${FAKE_IMPERIAL_JWT}`)).statusCode).toBe(400);
      expect(upstreamCalls("/api/v1/mobile/points")).toHaveLength(0);
    });
  });
});
