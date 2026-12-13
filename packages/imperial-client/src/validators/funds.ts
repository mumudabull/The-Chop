// File: packages/imperial-client/src/validators/funds.ts
// Purpose: runtime validation for the Imperial responses that deposit and withdraw (T5) read: POST /deposit/build-tx
// (the sponsored, partially signed transaction), GET /armada/margin (what a margin account holds and what of it is
// withdrawable now) and GET /passthrough/users/{wallet}/profiles (each profile's margin mode and name). Output types
// are tied to the generated spec types with `satisfies`, so a spec change to any field read here fails typecheck.

import { z } from "zod";
import type { components } from "../generated/imperial.js";

type BuildDepositTxResponse = components["schemas"]["BuildDepositTxResponse"];
type ArmadaMarginResponse = components["schemas"]["ArmadaMarginResponse"];
type ProfileResponse = components["schemas"]["ProfileResponse"];

/** Standard base64 alphabet with padding, as Imperial encodes the serialized VersionedTransaction. */
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * A Solana transaction is at most 1,232 bytes on the wire (the packet size limit), which is 1,644 base64
 * characters. Anything larger cannot be a valid transaction, so it is refused before decoding.
 */
export const MAXIMUM_TRANSACTION_BASE64_LENGTH = 1_644;

/** POST /api/v1/deposit/build-tx: the transaction for the wallet to sign. */
export const buildDepositTxResponseSchema = z.object({
  transaction: z
    .string()
    .min(4, { error: "transaction is empty" })
    .max(MAXIMUM_TRANSACTION_BASE64_LENGTH, { error: "transaction is longer than Solana allows" })
    .regex(BASE64_PATTERN, { error: "transaction is not base64" }),
}) satisfies z.ZodType<BuildDepositTxResponse>;

export type ValidatedBuildDepositTx = z.infer<typeof buildDepositTxResponseSchema>;

/**
 * The fields of an Armada margin account that the deposit and withdraw dialog shows. Imperial sends every money
 * field as null, never 0, when the account could not be read (spec), so null stays distinct from zero here.
 */
export type ArmadaMarginWithdrawalView = Pick<
  ArmadaMarginResponse,
  | "collateralUsd"
  | "effectiveCollateralUsd"
  | "withdrawableNowUsd"
  | "withdrawableTotalUsd"
  | "heldProfitUsd"
  | "profitAvailableAt"
  | "profitFullyAvailableAt"
  | "arrivingEtaSecs"
  | "openPositions"
  | "liquidationPending"
>;

const nullableUsdSchema = z.number().nullable();
const nullableUnixSecondsSchema = z.number().int().nonnegative().nullable();

/**
 * GET /api/v1/armada/margin, reduced to the withdrawal fields. The generated type marks these fields optional
 * (the spec lists none of them as required), so each one defaults to null when absent: "unknown", never "zero".
 */
export const armadaMarginWithdrawalSchema = z.object({
  collateralUsd: nullableUsdSchema.default(null),
  effectiveCollateralUsd: nullableUsdSchema.default(null),
  withdrawableNowUsd: nullableUsdSchema.default(null),
  withdrawableTotalUsd: nullableUsdSchema.default(null),
  heldProfitUsd: nullableUsdSchema.default(null),
  profitAvailableAt: nullableUnixSecondsSchema.default(null),
  profitFullyAvailableAt: nullableUnixSecondsSchema.default(null),
  arrivingEtaSecs: nullableUnixSecondsSchema.default(null),
  openPositions: z.number().int().nonnegative().nullable().default(null),
  liquidationPending: z.boolean().nullable().default(null),
}) satisfies z.ZodType<ArmadaMarginWithdrawalView>;

export type ValidatedArmadaMarginWithdrawal = z.infer<typeof armadaMarginWithdrawalSchema>;

/** The profile fields the profile selector reads. */
export type ProfileSummary = Pick<ProfileResponse, "profileIndex" | "marginMode" | "name">;

/**
 * One profile. `marginMode` is kept as Imperial's string ("isolated" or "unified" per the spec's prose; the schema
 * types it as a plain string), so a new mode shows up as itself rather than failing the whole read.
 */
export const profileSummarySchema = z.object({
  profileIndex: z.number().int().min(0).max(5),
  marginMode: z.string().min(1),
  name: z.string().nullable().default(null),
}) satisfies z.ZodType<ProfileSummary>;

/** GET /api/v1/passthrough/users/{wallet}/profiles: always six entries, indexed 0 to 5 (spec). */
export const profilesResponseSchema = z.object({
  profiles: z.array(profileSummarySchema).max(6),
});

export type ValidatedProfileSummary = z.infer<typeof profileSummarySchema>;
export type ValidatedProfilesResponse = z.infer<typeof profilesResponseSchema>;
