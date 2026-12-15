// File: apps/chop-api/src/funds/solana-rpc.test.ts
// Purpose: tests chop-api's Solana JSON-RPC client (T5) against a scripted node: USDC balances summed in exact
// integers, a single send with preflight, signature statuses, blockhash validity, and the failure mapping (node
// errors with simulation logs, HTTP errors, bad JSON, wrong ids, timeouts and lost answers). Proves sendTransaction
// is never retried and that a lost send answer is reported as an unknown outcome.

import { describe, expect, it } from "vitest";
import { associatedTokenAddress } from "./associated-token-account.js";
import {
  FAKE_SOLANA_RPC_URL,
  FakeSolanaRpc,
  rpcError,
  rpcResult,
} from "../test-support/fake-solana-rpc.js";
import { jsonResponse } from "../test-support/fake-imperial.js";
import { buildSponsoredTransfer } from "../test-support/test-transaction.js";
import { createTestWallet } from "../test-support/test-wallet.js";
import {
  SolanaRpcClient,
  SolanaRpcError,
  USDC_MAINNET_MINT,
  type SolanaRpcFailure,
} from "./solana-rpc.js";

const OWNER = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

function createClient(node: FakeSolanaRpc, timeoutMilliseconds?: number): SolanaRpcClient {
  return new SolanaRpcClient({
    url: FAKE_SOLANA_RPC_URL,
    fetch: node.fetch,
    ...(timeoutMilliseconds === undefined ? {} : { timeoutMilliseconds }),
  });
}

async function captureFailure(promise: Promise<unknown>): Promise<SolanaRpcFailure> {
  try {
    await promise;
  } catch (error: unknown) {
    if (error instanceof SolanaRpcError) {
      return error.failure;
    }
    throw error;
  }
  throw new Error("expected a SolanaRpcError");
}

describe("SolanaRpcClient", () => {
  it("reads a USDC balance as an exact integer and asks for the USDC mint", async () => {
    const node = new FakeSolanaRpc();
    node.usdcBalances.set(OWNER, 9_007_199_254_740_993n);
    const balance = await createClient(node).readAssociatedTokenBalance(OWNER, USDC_MAINNET_MINT);

    expect(balance).toBe(9_007_199_254_740_993n);
    expect(node.calls[0]?.params).toEqual([
      OWNER,
      { mint: USDC_MAINNET_MINT },
      { encoding: "jsonParsed", commitment: "confirmed" },
    ]);
  });

  it("reads zero for a wallet with no USDC token account", async () => {
    const node = new FakeSolanaRpc();
    expect(await createClient(node).readAssociatedTokenBalance(OWNER, USDC_MAINNET_MINT)).toBe(0n);
  });

  it("counts only the associated token account, which is where Imperial deposits from", async () => {
    const node = new FakeSolanaRpc();
    const tokenAccount = (pubkey: string, amount: string) => ({
      pubkey,
      account: { data: { parsed: { info: { tokenAmount: { amount, decimals: 6 } } } } },
    });
    node.overrides.set("getTokenAccountsByOwner", (_call, id) =>
      rpcResult(id, {
        value: [
          tokenAccount("HJt8Tjdsc9ms9i4WCZEzhzr4oyf3ANcdzXrNdLPFqm3M", "7000000"),
          tokenAccount(associatedTokenAddress(OWNER, USDC_MAINNET_MINT), "2500000"),
        ],
      }),
    );
    expect(await createClient(node).readAssociatedTokenBalance(OWNER, USDC_MAINNET_MINT)).toBe(
      2_500_000n,
    );
  });

  it("reads zero when the wallet's USDC sits only outside its associated token account", async () => {
    const node = new FakeSolanaRpc();
    node.overrides.set("getTokenAccountsByOwner", (_call, id) =>
      rpcResult(id, {
        value: [
          {
            pubkey: "HJt8Tjdsc9ms9i4WCZEzhzr4oyf3ANcdzXrNdLPFqm3M",
            account: {
              data: { parsed: { info: { tokenAmount: { amount: "7000000", decimals: 6 } } } },
            },
          },
        ],
      }),
    );
    expect(await createClient(node).readAssociatedTokenBalance(OWNER, USDC_MAINNET_MINT)).toBe(0n);
  });

  it("refuses a token account that does not have USDC's 6 decimals", async () => {
    const node = new FakeSolanaRpc();
    node.overrides.set("getTokenAccountsByOwner", (_call, id) =>
      rpcResult(id, {
        value: [
          {
            pubkey: associatedTokenAddress(OWNER, USDC_MAINNET_MINT),
            account: { data: { parsed: { info: { tokenAmount: { amount: "5", decimals: 9 } } } } },
          },
        ],
      }),
    );
    const failure = await captureFailure(
      createClient(node).readAssociatedTokenBalance(OWNER, USDC_MAINNET_MINT),
    );
    expect(failure.kind).toBe("invalid_response");
  });

  it("sends a transaction once with preflight and returns its signature", async () => {
    const node = new FakeSolanaRpc();
    const transfer = buildSponsoredTransfer(createTestWallet(), createTestWallet());
    const signed = transfer.signedByWallet();
    const signature = await createClient(node).sendTransaction(signed);

    expect(signature).toMatch(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/);
    expect(node.sentTransactions).toEqual([signed]);
    expect(node.calls[0]?.params[1]).toEqual({
      encoding: "base64",
      skipPreflight: false,
      preflightCommitment: "confirmed",
    });
  });

  it("reports a failed preflight with the node's message and logs, and does not resend", async () => {
    const node = new FakeSolanaRpc();
    node.overrides.set("sendTransaction", (_call, id) =>
      rpcError(id, -32002, "Transaction simulation failed: Error processing Instruction 2", {
        logs: ["Program log: Error: insufficient funds"],
      }),
    );
    const failure = await captureFailure(createClient(node).sendTransaction("AAAA"));

    expect(failure).toEqual({
      kind: "rpc_error",
      code: -32002,
      message: "Transaction simulation failed: Error processing Instruction 2",
      logs: ["Program log: Error: insufficient funds"],
    });
    expect(node.callsTo("sendTransaction")).toBe(1);
  });

  it("reports a lost send answer as an unknown outcome, sent once", async () => {
    const node = new FakeSolanaRpc();
    let sends = 0;
    const client = new SolanaRpcClient({
      url: FAKE_SOLANA_RPC_URL,
      fetch: () => {
        sends += 1;
        return Promise.reject(new TypeError("fetch failed"));
      },
    });
    const failure = await captureFailure(client.sendTransaction("AAAA"));

    expect(failure).toMatchObject({ kind: "network", outcomeUnknown: true });
    expect(sends).toBe(1);
    expect(node.calls).toHaveLength(0);
  });

  it("reports a timeout, with an unknown outcome only for sends", async () => {
    const neverAnswers = (_input: URL, init: RequestInit): Promise<Response> =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          reject(init.signal?.reason instanceof Error ? init.signal.reason : new Error("aborted"));
        });
      });
    const client = new SolanaRpcClient({
      url: FAKE_SOLANA_RPC_URL,
      fetch: neverAnswers,
      timeoutMilliseconds: 20,
    });

    expect(await captureFailure(client.sendTransaction("AAAA"))).toMatchObject({
      kind: "timeout",
      outcomeUnknown: true,
    });
    expect(await captureFailure(client.isBlockhashValid("hash"))).toMatchObject({
      kind: "timeout",
      outcomeUnknown: false,
    });
  });

  it("never puts the RPC address in an error, since it can carry an API key", async () => {
    const client = new SolanaRpcClient({
      url: "https://rpc.example.com/?api-key=secret-key-value",
      fetch: () => Promise.reject(new TypeError("fetch failed")),
    });
    const failure = await captureFailure(client.isBlockhashValid("hash"));
    expect(JSON.stringify(failure)).not.toContain("secret-key-value");
  });

  it("reads seen, unseen and failed signature statuses", async () => {
    const node = new FakeSolanaRpc();
    const client = createClient(node);
    node.land("signature-confirmed", "confirmed");
    node.land("signature-failed", "finalized", { InstructionError: [0, "Custom"] });

    expect(await client.readSignatureStatus("signature-confirmed")).toEqual({
      confirmationStatus: "confirmed",
      error: null,
      seen: true,
    });
    expect(await client.readSignatureStatus("signature-failed")).toEqual({
      confirmationStatus: "finalized",
      error: { InstructionError: [0, "Custom"] },
      seen: true,
    });
    expect(await client.readSignatureStatus("signature-unseen")).toEqual({
      confirmationStatus: null,
      error: null,
      seen: false,
    });
    expect(node.calls[0]?.params[1]).toEqual({ searchTransactionHistory: true });
  });

  it("reads blockhash validity", async () => {
    const node = new FakeSolanaRpc();
    const client = createClient(node);
    expect(await client.isBlockhashValid("hash")).toBe(true);
    node.blockhashValid = false;
    expect(await client.isBlockhashValid("hash")).toBe(false);
  });

  it.each([
    ["an HTTP error", () => jsonResponse(503, { error: "unavailable" }), "http"],
    ["a body that is not JSON", () => new Response("<html>", { status: 200 }), "invalid_response"],
    ["an answer to another request", () => rpcResult(999, { value: true }), "invalid_response"],
    [
      "a result of the wrong shape",
      (id: number) => rpcResult(id, { value: "yes" }),
      "invalid_response",
    ],
  ] as const)("maps %s", async (_description, answer, expectedKind) => {
    const node = new FakeSolanaRpc();
    node.overrides.set("isBlockhashValid", (_call, id) => answer(id));
    const failure = await captureFailure(createClient(node).isBlockhashValid("hash"));
    expect(failure.kind).toBe(expectedKind);
  });
});
