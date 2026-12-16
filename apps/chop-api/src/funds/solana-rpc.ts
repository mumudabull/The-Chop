// File: apps/chop-api/src/funds/solana-rpc.ts
// Purpose: chop-api's Solana JSON-RPC client for deposit and withdraw (T5). It reads the USDC in a wallet's
// associated token account (the deposit maximum), sends a fully signed transaction exactly once, and reads a signature's confirmation status and
// whether a blockhash is still valid. Every answer is validated with Zod. The RPC address stays server-side, so a
// paid RPC key never reaches the browser. sendTransaction is never retried here: a lost answer is reported as
// "outcome unknown" and the caller follows the transaction by its signature instead of sending it again.

import { z } from "zod";
import type { FetchImplementation } from "@the-chop/imperial-client";
import { associatedTokenAddress } from "./associated-token-account.js";

/**
 * Circle's USDC mint on Solana mainnet. [Assumption] Imperial's profiles hold this mint: the spec says profiles
 * hold "USDC" in 6-decimal native units but does not name the mint. Circle publishes this address as native USDC.
 */
export const USDC_MAINNET_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export const DEFAULT_SOLANA_RPC_TIMEOUT_MILLISECONDS = 10_000;

/** Why an RPC call failed. `outcomeUnknown` is only true for sendTransaction when no answer arrived. */
export type SolanaRpcFailure =
  | { readonly kind: "network"; readonly outcomeUnknown: boolean; readonly message: string }
  | { readonly kind: "timeout"; readonly outcomeUnknown: boolean; readonly message: string }
  | { readonly kind: "http"; readonly status: number; readonly message: string }
  | {
      readonly kind: "rpc_error";
      readonly code: number;
      /** The node's message, for example "Transaction simulation failed: ...". */
      readonly message: string;
      /** Program logs from a failed preflight simulation, when the node sent them. */
      readonly logs: readonly string[];
    }
  | { readonly kind: "invalid_response"; readonly message: string };

export class SolanaRpcError extends Error {
  constructor(readonly failure: SolanaRpcFailure) {
    super(failure.message);
    this.name = "SolanaRpcError";
  }
}

export type ConfirmationStatus = "processed" | "confirmed" | "finalized";

export interface SignatureStatus {
  /** null while the cluster has not seen the transaction (or no longer remembers it). */
  readonly confirmationStatus: ConfirmationStatus | null;
  /** The transaction's error as the node reported it (JSON), or null when it succeeded or is not yet known. */
  readonly error: unknown;
  readonly seen: boolean;
}

export interface SolanaRpcClientOptions {
  readonly url: string;
  readonly fetch: FetchImplementation;
  readonly timeoutMilliseconds?: number;
}

const rpcErrorSchema = z.object({
  code: z.number().int(),
  message: z.string(),
  data: z.unknown().optional(),
});

const rpcEnvelopeSchema = z.union([
  z.object({ jsonrpc: z.literal("2.0"), id: z.number(), result: z.unknown() }),
  z.object({ jsonrpc: z.literal("2.0"), id: z.number().nullable(), error: rpcErrorSchema }),
]);

const simulationLogsSchema = z.object({ logs: z.array(z.string()).nullable().optional() });

/** getTokenAccountsByOwner with jsonParsed encoding: the account address and its token amount are read. */
const tokenAccountsSchema = z.object({
  value: z.array(
    z.object({
      pubkey: z.string(),
      account: z.object({
        data: z.object({
          parsed: z.object({
            info: z.object({
              tokenAmount: z.object({
                // Raw base units as a decimal string (u64), so no precision is lost in JSON.
                amount: z.string().regex(/^\d{1,20}$/),
                decimals: z.number().int(),
              }),
            }),
          }),
        }),
      }),
    }),
  ),
});

const base58SignatureSchema = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/);

const signatureStatusesSchema = z.object({
  value: z.array(
    z
      .object({
        confirmationStatus: z.enum(["processed", "confirmed", "finalized"]).nullable(),
        err: z.unknown(),
      })
      .nullable(),
  ),
});

const blockhashValiditySchema = z.object({ value: z.boolean() });

/** USDC has 6 decimals; a token account reporting anything else is not the USDC this code expects. */
const USDC_DECIMALS = 6;

export class SolanaRpcClient {
  private readonly url: URL;
  private readonly fetchImplementation: FetchImplementation;
  private readonly timeoutMilliseconds: number;
  private requestNumber = 0;

  constructor(options: SolanaRpcClientOptions) {
    this.url = new URL(options.url);
    this.fetchImplementation = options.fetch;
    this.timeoutMilliseconds =
      options.timeoutMilliseconds ?? DEFAULT_SOLANA_RPC_TIMEOUT_MILLISECONDS;
  }

  /**
   * The balance of the owner's associated token account for `mint`, in base units; 0 when it has none. Imperial's
   * build-tx moves deposits from that account only (spec, BuildDepositTxRequest.mode), so USDC in any other token
   * account the wallet owns is not counted. Returns a bigint because a u64 balance can exceed Number's exact range.
   */
  async readAssociatedTokenBalance(owner: string, mint: string): Promise<bigint> {
    const associatedAddress = associatedTokenAddress(owner, mint);
    const result = await this.call(
      "getTokenAccountsByOwner",
      [owner, { mint }, { encoding: "jsonParsed", commitment: "confirmed" }],
      tokenAccountsSchema,
      { mutates: false },
    );
    let total = 0n;
    for (const tokenAccount of result.value) {
      if (tokenAccount.pubkey !== associatedAddress) {
        continue;
      }
      const { amount, decimals } = tokenAccount.account.data.parsed.info.tokenAmount;
      if (decimals !== USDC_DECIMALS) {
        throw new SolanaRpcError({
          kind: "invalid_response",
          message: `token account reports ${String(decimals)} decimals, expected ${String(USDC_DECIMALS)}`,
        });
      }
      total += BigInt(amount);
    }
    return total;
  }

  /**
   * Sends a fully signed transaction once, with preflight simulation at "confirmed". Returns the signature the node
   * reports. Never retried: if no answer arrives the failure carries `outcomeUnknown: true`, and the caller must
   * follow the transaction by its signature rather than send it again.
   */
  async sendTransaction(transactionBase64: string): Promise<string> {
    return this.call(
      "sendTransaction",
      [
        transactionBase64,
        { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed" },
      ],
      base58SignatureSchema,
      { mutates: true },
    );
  }

  /** The cluster's status for one signature, searching history so an older confirmed transaction is still found. */
  async readSignatureStatus(signature: string): Promise<SignatureStatus> {
    const result = await this.call(
      "getSignatureStatuses",
      [[signature], { searchTransactionHistory: true }],
      signatureStatusesSchema,
      { mutates: false },
    );
    const status = result.value[0] ?? null;
    if (status === null) {
      return { confirmationStatus: null, error: null, seen: false };
    }
    return { confirmationStatus: status.confirmationStatus, error: status.err, seen: true };
  }

  /** Whether a transaction built on this blockhash can still land. Once false, an unseen transaction never will. */
  async isBlockhashValid(blockhash: string): Promise<boolean> {
    const result = await this.call(
      "isBlockhashValid",
      [blockhash, { commitment: "confirmed" }],
      blockhashValiditySchema,
      { mutates: false },
    );
    return result.value;
  }

  private async call<Result>(
    method: string,
    parameters: readonly unknown[],
    resultSchema: z.ZodType<Result>,
    options: { readonly mutates: boolean },
  ): Promise<Result> {
    this.requestNumber += 1;
    const id = this.requestNumber;
    let response: Response;
    let bodyText: string;
    try {
      response = await this.fetchImplementation(this.url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params: parameters }),
        signal: AbortSignal.timeout(this.timeoutMilliseconds),
        // An RPC URL can carry an API key; following a redirect could send the body somewhere else.
        redirect: "error",
      });
      bodyText = await response.text();
    } catch (error: unknown) {
      const isTimeout = error instanceof DOMException && error.name === "TimeoutError";
      throw new SolanaRpcError({
        kind: isTimeout ? "timeout" : "network",
        outcomeUnknown: options.mutates,
        // The RPC URL is not included: it can carry an API key.
        message: isTimeout
          ? `Solana RPC ${method} did not answer within ${String(this.timeoutMilliseconds)} ms`
          : `Solana RPC ${method} could not be reached`,
      });
    }

    if (!response.ok) {
      throw new SolanaRpcError({
        kind: "http",
        status: response.status,
        message: `Solana RPC ${method} answered HTTP ${String(response.status)}`,
      });
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(bodyText);
    } catch {
      throw new SolanaRpcError({
        kind: "invalid_response",
        message: `Solana RPC ${method} answered something other than JSON`,
      });
    }
    const envelope = rpcEnvelopeSchema.safeParse(parsedBody);
    if (!envelope.success) {
      throw new SolanaRpcError({
        kind: "invalid_response",
        message: `Solana RPC ${method} answered an unexpected JSON-RPC shape`,
      });
    }
    if ("error" in envelope.data) {
      const { code, message, data } = envelope.data.error;
      const simulation = simulationLogsSchema.safeParse(data);
      throw new SolanaRpcError({
        kind: "rpc_error",
        code,
        message,
        logs: simulation.success ? (simulation.data.logs ?? []) : [],
      });
    }
    if (envelope.data.id !== id) {
      throw new SolanaRpcError({
        kind: "invalid_response",
        message: `Solana RPC ${method} answered a different request id`,
      });
    }
    const result = resultSchema.safeParse(envelope.data.result);
    if (!result.success) {
      throw new SolanaRpcError({
        kind: "invalid_response",
        message: `Solana RPC ${method} answered a result that failed validation`,
      });
    }
    return result.data;
  }
}
