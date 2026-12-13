// File: apps/web/src/lib/funds/funds-api.ts
// Purpose: the browser side of chop-api's deposit and withdraw routes (T5): read the funds overview for a profile,
// build a transfer, submit the wallet-signed transaction, and read its confirmation. Every response is validated with
// Zod; the JWT is read from the memory session store for each call and only placed in the Authorization header. A
// 401 that means the session is over marks the session rejected, which opens the re-sign sheet. Nothing here retries
// a build or a submit.

import { z } from "zod";
import {
  requestChopApi,
  type ChopApiFailure,
  type ChopApiResult,
} from "../chop-api/chop-api-request";
import { noteSessionResult } from "../session/session-api";
import { sessionStore } from "../session/session-store";

const baseUnitsSchema = z.number().int().nonnegative();
const nullableBaseUnitsSchema = baseUnitsSchema.nullable();
const nullableUnixSecondsSchema = z.number().int().nonnegative().nullable();

const unavailablePartSchema = z.object({
  status: z.literal("unavailable"),
  message: z.string(),
});

const fundsOverviewSchema = z.object({
  wallet: z.string(),
  profileIndex: z.number().int().min(0).max(5),
  profiles: z
    .array(
      z.object({
        profileIndex: z.number().int().min(0).max(5),
        name: z.string().nullable(),
        marginMode: z.string().nullable(),
        idleUsdcBaseUnits: baseUnitsSchema,
      }),
    )
    .length(6),
  walletUsdc: z.union([
    z.object({ status: z.literal("available"), baseUnits: baseUnitsSchema }),
    unavailablePartSchema,
  ]),
  crossMargin: z.union([
    z.object({
      status: z.literal("available"),
      // Equity can be negative after losses, so it is not limited to non-negative values.
      equityBaseUnits: z.number().int().nullable(),
      withdrawableNowBaseUnits: nullableBaseUnitsSchema,
      withdrawableTotalBaseUnits: nullableBaseUnitsSchema,
      heldProfitBaseUnits: nullableBaseUnitsSchema,
      profitAvailableAt: nullableUnixSecondsSchema,
      profitFullyAvailableAt: nullableUnixSecondsSchema,
      openPositions: z.number().int().nonnegative().nullable(),
      liquidationPending: z.boolean().nullable(),
    }),
    unavailablePartSchema,
  ]),
});

export type FundsOverview = z.infer<typeof fundsOverviewSchema>;
export type ProfileFunds = FundsOverview["profiles"][number];
export type CrossMarginFunds = Extract<FundsOverview["crossMargin"], { status: "available" }>;

export type TransferMode = "deposit" | "withdraw";

const builtTransferSchema = z.object({
  transaction: z.string().min(4),
  transactionVersion: z.union([z.literal("legacy"), z.literal(0)]),
  feePaidBy: z.enum(["imperial", "wallet"]),
  submitBeforeMilliseconds: z.number().int().positive(),
});

export type BuiltTransfer = z.infer<typeof builtTransferSchema>;

const transferRecordFields = {
  signature: z.string().min(64).max(88),
  mode: z.enum(["deposit", "withdraw"]),
  profileIndex: z.number().int().min(0).max(5),
  amountBaseUnits: baseUnitsSchema,
};

const submittedTransferSchema = z.object({
  ...transferRecordFields,
  outcome: z.enum(["submitted", "already_submitted", "outcome_unknown"]),
});

export type SubmittedTransfer = z.infer<typeof submittedTransferSchema>;

const transferStatusSchema = z.object({
  ...transferRecordFields,
  state: z.enum(["pending", "confirmed", "failed", "expired"]),
});

export type TransferStatus = z.infer<typeof transferStatusSchema>;

const NOT_SIGNED_IN_FAILURE: ChopApiFailure = {
  kind: "http",
  status: 401,
  code: "MISSING_SESSION",
  message: "Sign in to deposit or withdraw.",
  retryAfterSeconds: null,
};

/** Runs one signed call: reads the session, sends it, and notes a session-ending 401. */
async function withSession<Data>(
  send: (authorization: {
    readonly wallet: string;
    readonly jwt: string;
  }) => Promise<ChopApiResult<Data>>,
): Promise<ChopApiResult<Data>> {
  const authorization = sessionStore.readAuthorization();
  if (authorization === null) {
    return { ok: false, failure: NOT_SIGNED_IN_FAILURE };
  }
  const result = await send(authorization);
  noteSessionResult(result, authorization.wallet);
  return result;
}

/** What the deposit and withdraw dialog shows for one profile. */
export function readFundsOverview(
  profileIndex: number,
  signal?: AbortSignal,
): Promise<ChopApiResult<FundsOverview>> {
  return withSession((authorization) =>
    requestChopApi({
      path: `/v1/funds/overview?wallet=${encodeURIComponent(authorization.wallet)}&profileIndex=${String(profileIndex)}`,
      bearerToken: authorization.jwt,
      responseSchema: fundsOverviewSchema,
      ...(signal === undefined ? {} : { signal }),
    }),
  );
}

/** Asks chop-api to have Imperial build a sponsored deposit or withdrawal. Sent once; never retried. */
export function buildTransfer(request: {
  readonly mode: TransferMode;
  readonly profileIndex: number;
  readonly amountBaseUnits: number;
}): Promise<ChopApiResult<BuiltTransfer>> {
  return withSession((authorization) =>
    requestChopApi({
      method: "POST",
      path: "/v1/funds/transfers",
      body: { wallet: authorization.wallet, ...request },
      bearerToken: authorization.jwt,
      responseSchema: builtTransferSchema,
    }),
  );
}

/** Hands the wallet-signed transaction to chop-api, which submits it to Solana once. Never retried. */
export function submitSignedTransfer(
  signedTransactionBase64: string,
): Promise<ChopApiResult<SubmittedTransfer>> {
  return withSession((authorization) =>
    requestChopApi({
      method: "POST",
      path: "/v1/funds/transfers/submit",
      body: { wallet: authorization.wallet, transaction: signedTransactionBase64 },
      bearerToken: authorization.jwt,
      responseSchema: submittedTransferSchema,
    }),
  );
}

/** Where a submitted transfer stands. A read, so the caller may poll it. */
export function readTransferStatus(
  signature: string,
  signal?: AbortSignal,
): Promise<ChopApiResult<TransferStatus>> {
  return withSession((authorization) =>
    requestChopApi({
      path: `/v1/funds/transfers/${encodeURIComponent(signature)}?wallet=${encodeURIComponent(authorization.wallet)}`,
      bearerToken: authorization.jwt,
      responseSchema: transferStatusSchema,
      ...(signal === undefined ? {} : { signal }),
    }),
  );
}
