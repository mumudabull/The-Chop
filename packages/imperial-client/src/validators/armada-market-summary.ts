// File: packages/imperial-client/src/validators/armada-market-summary.ts
// Purpose: runtime validation for the fields of GET /api/v1/armada/markets that The Chop reads today (symbol,
// leverage limit, reduce-only flag). The output type is tied to the generated ArmadaMarket type at compile time,
// so a spec change that renames or retypes one of these fields fails typecheck instead of drifting silently.

import { z } from "zod";
import type { components } from "../generated/imperial.js";

type ArmadaMarket = components["schemas"]["ArmadaMarket"];

/** The subset of ArmadaMarket that the market-list script (and later the board) depends on. */
export type ArmadaMarketSummary = Pick<ArmadaMarket, "symbol" | "maxLeverage" | "reduceOnly">;

/**
 * Validates one market. Unknown fields are stripped (Zod's default), so the output holds only checked data.
 * `satisfies` proves at compile time that the schema's output is exactly the spec-derived summary type.
 */
export const armadaMarketSummarySchema = z.object({
  symbol: z.string().min(1),
  // Spec: "Maximum opening leverage for an isolated position, net of fees." Reduce-only markets still list one.
  // Zod 4 numbers already reject Infinity and NaN.
  maxLeverage: z.number().nonnegative(),
  reduceOnly: z.boolean(),
}) satisfies z.ZodType<ArmadaMarketSummary>;

/**
 * Validates the whole list. The spec notes the list "may be briefly empty right after a server restart", so an
 * empty array is valid here; callers decide whether that is worth surfacing.
 */
export const armadaMarketSummaryListSchema = z.array(armadaMarketSummarySchema);
