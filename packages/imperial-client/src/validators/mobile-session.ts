// File: packages/imperial-client/src/validators/mobile-session.ts
// Purpose: runtime validation for Imperial's wallet sign-in and account reads used by T4: POST /mobile/connect
// (one-time code), POST /mobile/exchange (JWT and expiry), POST /mobile/revoke and GET /mobile/balances, plus
// GET /mobile/points for the Rewards screen (Imperial Points for the active season). Output
// types are tied to the generated spec types with `satisfies`, so spec drift fails typecheck. Error messages from
// these schemas never echo input values, because the exchange body carries the user's JWT.

import { z } from "zod";
import type { components } from "../generated/imperial.js";

type MobileConnectResponse = components["schemas"]["MobileConnectResponse"];
type MobileExchangeResponse = components["schemas"]["MobileExchangeResponse"];
type RevokeResponse = components["schemas"]["RevokeResponse"];
type MobileBalancesResponse = components["schemas"]["MobileBalancesResponse"];
type MobilePointsResponse = components["schemas"]["MobilePointsResponse"];

/**
 * A base58 string, the alphabet Solana uses for public keys and signatures. Length is not checked here:
 * Imperial's profile PDAs and wallets are 32-byte keys whose base58 form is 32 to 44 characters.
 */
const base58TextSchema = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]+$/, {
  error: "expected a base58 string",
});

/** POST /api/v1/mobile/connect: the one-time code to redeem at /mobile/exchange within 5 minutes. */
export const mobileConnectResponseSchema = z.object({
  code: z.string().min(1, { error: "connect code is empty" }),
}) satisfies z.ZodType<MobileConnectResponse>;

/**
 * POST /api/v1/mobile/exchange. The spec's schema names the expiry `expiresAt` (Unix seconds); the spec's prose
 * says `expires_at`. A live sign-in on 2026-12-13 answered `expiresAt`, so that is what is accepted.
 * The JWT is only checked for being a three-part compact token; its claims are Imperial's to verify.
 */
export const mobileExchangeResponseSchema = z.object({
  jwt: z.string().regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/, {
    error: "jwt is not a compact JWT",
  }),
  expiresAt: z.number().int().nonnegative(),
}) satisfies z.ZodType<MobileExchangeResponse>;

/** POST /api/v1/mobile/revoke. `success: false` never reaches this schema: the client maps it to a refusal. */
export const revokeResponseSchema = z.object({
  success: z.literal(true),
}) satisfies z.ZodType<RevokeResponse>;

/** One Imperial profile's idle USDC, in 6-decimal native units (1_000_000 = 1 USDC). */
export const profileUsdcBalanceSchema = z.object({
  profileIndex: z.number().int().min(0).max(5),
  profilePda: base58TextSchema,
  usdc: z.number().int().nonnegative(),
});

/** GET /api/v1/mobile/balances: one entry per profile (0 to 5), in order. */
export const mobileBalancesResponseSchema = z.object({
  wallet: base58TextSchema,
  profiles: z.array(profileUsdcBalanceSchema).max(6),
}) satisfies z.ZodType<MobileBalancesResponse>;

/**
 * GET /api/v1/mobile/points: the wallet's Imperial Points for the active season, read by Imperial from the wallet's
 * on-chain account. Points are credited in weekly batches, so the figure moves at each weekly close, not per trade.
 * `seasonName` is null (or absent) when no season is live, and both figures are then 0. `seasonPoints` is the
 * floored whole-point figure Imperial's own site shows; `seasonPointsMicros` carries 6 decimals.
 */
export const mobilePointsResponseSchema = z.object({
  wallet: base58TextSchema,
  seasonName: z.string().nullable().default(null),
  seasonPoints: z.number().int().nonnegative(),
  seasonPointsMicros: z.number().int().nonnegative(),
}) satisfies z.ZodType<MobilePointsResponse>;

export type ValidatedMobileExchange = z.infer<typeof mobileExchangeResponseSchema>;
export type ValidatedMobileBalances = z.infer<typeof mobileBalancesResponseSchema>;
export type ValidatedProfileUsdcBalance = z.infer<typeof profileUsdcBalanceSchema>;
export type ValidatedMobilePoints = z.infer<typeof mobilePointsResponseSchema>;
