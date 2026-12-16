// File: apps/chop-api/src/test-support/fake-solana-rpc.ts
// Purpose: a scripted Solana JSON-RPC node for chop-api's deposit and withdraw tests (T5). It answers
// getTokenAccountsByOwner (the wallet's USDC associated token account with a set balance, plus any extra accounts a
// test adds), sendTransaction (records each
// transaction it receives and returns its first signature), getSignatureStatuses and isBlockhashValid from scripted
// state, and lets a test replace any method's answer to simulate failures. Test-only; nothing reaches a network.

import type { FetchImplementation } from "@the-chop/imperial-client";
import bs58 from "bs58";
import { associatedTokenAddress } from "../funds/associated-token-account.js";
import { USDC_MAINNET_MINT } from "../funds/solana-rpc.js";
import { decodeBase64Strict, decodeTransaction } from "../funds/solana-transaction.js";
import { jsonResponse } from "./fake-imperial.js";

export const FAKE_SOLANA_RPC_URL = "http://solana-rpc.test/";

export interface RpcCall {
  readonly method: string;
  readonly params: readonly unknown[];
}

export type RpcMethodAnswer = (call: RpcCall, id: number) => Response | Promise<Response>;

interface ScriptedStatus {
  confirmationStatus: "processed" | "confirmed" | "finalized";
  err: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function rpcResult(id: number, result: unknown): Response {
  return jsonResponse(200, { jsonrpc: "2.0", id, result });
}

export function rpcError(id: number, code: number, message: string, data?: unknown): Response {
  return jsonResponse(200, {
    jsonrpc: "2.0",
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  });
}

export class FakeSolanaRpc {
  readonly calls: RpcCall[] = [];
  /** Base64 transactions received by sendTransaction, in order. */
  readonly sentTransactions: string[] = [];
  /** USDC base units per owner wallet. A wallet not listed has no USDC token account. */
  readonly usdcBalances = new Map<string, bigint>();
  /** Status per signature; a signature not listed is unseen. */
  readonly statuses = new Map<string, ScriptedStatus>();
  /** Whether blockhashes are still valid. */
  blockhashValid = true;
  /** Overrides per method, for failure tests. */
  readonly overrides = new Map<string, RpcMethodAnswer>();

  readonly fetch: FetchImplementation = async (_input, init) => {
    const body: unknown = typeof init.body === "string" ? JSON.parse(init.body) : null;
    if (!isRecord(body) || typeof body["method"] !== "string" || typeof body["id"] !== "number") {
      return jsonResponse(400, { error: "fake RPC expected a JSON-RPC request" });
    }
    const call: RpcCall = {
      method: body["method"],
      params: Array.isArray(body["params"]) ? (body["params"] as unknown[]) : [],
    };
    const id = body["id"];
    this.calls.push(call);
    const override = this.overrides.get(call.method);
    if (override !== undefined) {
      return override(call, id);
    }
    switch (call.method) {
      case "getTokenAccountsByOwner":
        return this.answerTokenAccounts(call, id);
      case "sendTransaction":
        return this.answerSend(call, id);
      case "getSignatureStatuses":
        return this.answerStatuses(call, id);
      case "isBlockhashValid":
        return rpcResult(id, { context: { slot: 1 }, value: this.blockhashValid });
      default:
        return rpcError(id, -32601, `fake RPC has no method ${call.method}`);
    }
  };

  /** Marks a sent transaction as landed at the given commitment, optionally with an on-chain error. */
  land(
    signature: string,
    confirmationStatus: ScriptedStatus["confirmationStatus"],
    err: unknown = null,
  ): void {
    this.statuses.set(signature, { confirmationStatus, err });
  }

  callsTo(method: string): number {
    return this.calls.filter((call) => call.method === method).length;
  }

  private answerTokenAccounts(call: RpcCall, id: number): Response {
    const owner = typeof call.params[0] === "string" ? call.params[0] : "";
    const balance = this.usdcBalances.get(owner);
    const value =
      balance === undefined
        ? []
        : [
            {
              pubkey: associatedTokenAddress(owner, USDC_MAINNET_MINT),
              account: {
                data: {
                  program: "spl-token",
                  parsed: {
                    type: "account",
                    info: { tokenAmount: { amount: balance.toString(), decimals: 6 } },
                  },
                },
              },
            },
          ];
    return rpcResult(id, { context: { slot: 1 }, value });
  }

  private answerSend(call: RpcCall, id: number): Response {
    const transaction = typeof call.params[0] === "string" ? call.params[0] : "";
    this.sentTransactions.push(transaction);
    const decoded = decodeTransaction(decodeBase64Strict(transaction));
    const firstSignature = decoded.signatures[0] ?? new Uint8Array(64);
    return rpcResult(id, bs58.encode(firstSignature));
  }

  private answerStatuses(call: RpcCall, id: number): Response {
    const signatures = Array.isArray(call.params[0]) ? (call.params[0] as unknown[]) : [];
    const value = signatures.map((signature) => {
      const status = typeof signature === "string" ? this.statuses.get(signature) : undefined;
      return status === undefined
        ? null
        : {
            slot: 1,
            confirmations: null,
            err: status.err,
            confirmationStatus: status.confirmationStatus,
          };
    });
    return rpcResult(id, { context: { slot: 1 }, value });
  }
}
