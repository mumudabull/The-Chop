// File: packages/imperial-client/src/validators/armada-market-listing.ts
// Purpose: runtime validation for the GET /api/v1/armada/markets fields that chop-api's market-data proxy serves
// (identity, price snapshot, funding, leverage and size limits). Each market is validated on its own so one
// malformed entry cannot blank the whole market list. The output type is derived from the generated ArmadaMarket
// type, so a spec change that renames or retypes a field fails typecheck instead of drifting silently.

import { z } from "zod";
import type { components } from "../generated/imperial.js";

type ArmadaMarket = components["schemas"]["ArmadaMarket"];

/** Fields the spec marks as required; they are always present on a valid market. */
type RequiredListingField =
  | "symbol"
  | "marketId"
  | "maxLeverage"
  | "crossMaxLeverage"
  | "reduceOnly"
  | "priceDecimals"
  | "sizeDecimals"
  | "minBaseAmount"
  | "minQuoteAmount";

/** Fields the spec marks optional and nullable ("null when unavailable"); normalized to an explicit null. */
type NullableListingField =
  | "markPrice"
  | "indexPrice"
  | "lastTradePrice"
  | "dailyPriceChange"
  | "imperialFundingRate1hPct"
  | "fundingRate1hPct"
  | "volume24hUsd"
  | "openInterest"
  | "listedAt";

/**
 * The validated listing. Optional spec fields become required `T | null` so consumers never have to tell "absent"
 * from "null"; the spec gives both the same meaning (unknown right now).
 */
export type ArmadaMarketListing = Pick<ArmadaMarket, RequiredListingField> & {
  readonly [Field in NullableListingField]-?: Exclude<ArmadaMarket[Field], undefined>;
};

/** A finite number or null, defaulting to null when the field is missing. */
const nullableNumber = z.number().nullable().default(null);

/**
 * Validates one market. Unknown fields are stripped (Zod's default), so the output holds only checked data.
 * `satisfies` proves at compile time that the schema's output matches the spec-derived listing type.
 */
export const armadaMarketListingSchema = z.object({
  symbol: z.string().min(1),
  marketId: z.number().int(),
  // Spec: "Maximum opening leverage for an isolated position, net of fees." Reduce-only markets still list one.
  maxLeverage: z.number().nonnegative(),
  crossMaxLeverage: z.number().nonnegative(),
  reduceOnly: z.boolean(),
  priceDecimals: z.number().int().nonnegative(),
  sizeDecimals: z.number().int().nonnegative(),
  minBaseAmount: z.number().nonnegative(),
  minQuoteAmount: z.number().nonnegative(),
  markPrice: nullableNumber,
  indexPrice: nullableNumber,
  lastTradePrice: nullableNumber,
  dailyPriceChange: nullableNumber,
  imperialFundingRate1hPct: nullableNumber,
  fundingRate1hPct: nullableNumber,
  volume24hUsd: nullableNumber,
  openInterest: nullableNumber,
  listedAt: z.number().int().nullable().default(null),
}) satisfies z.ZodType<ArmadaMarketListing>;

/** Result of validating a whole market list entry by entry. */
export interface ArmadaMarketListingParseResult {
  readonly markets: readonly ArmadaMarketListing[];
  /** Entries that failed validation, with the symbol when one could be read. Callers log these. */
  readonly rejectedEntries: readonly { readonly symbol: string | null; readonly issue: string }[];
}

/**
 * Validates a GET /armada/markets body. The body itself must be an array (anything else is a contract break and
 * throws, which the client turns into an invalid_response failure). Individual entries that fail are reported and
 * skipped, so a new enum value or a single bad row does not take every market offline.
 *
 * The spec notes the list "may be briefly empty right after a server restart", so an empty array is valid.
 */
export function parseArmadaMarketListings(body: unknown): ArmadaMarketListingParseResult {
  const entries = z.array(z.unknown()).parse(body);
  const markets: ArmadaMarketListing[] = [];
  const rejectedEntries: { symbol: string | null; issue: string }[] = [];
  const seenSymbols = new Set<string>();

  for (const entry of entries) {
    const result = armadaMarketListingSchema.safeParse(entry);
    if (!result.success) {
      rejectedEntries.push({
        symbol: readSymbol(entry),
        issue: z.prettifyError(result.error),
      });
      continue;
    }
    // Symbols key every lookup downstream; a duplicate would make prices ambiguous, so the first one wins.
    if (seenSymbols.has(result.data.symbol)) {
      rejectedEntries.push({ symbol: result.data.symbol, issue: "duplicate symbol" });
      continue;
    }
    seenSymbols.add(result.data.symbol);
    markets.push(result.data);
  }

  return { markets, rejectedEntries };
}

/** The `{ parse }` validator shape ImperialClient.getValidated expects, for the whole market list. */
export const armadaMarketListingListValidator = {
  parse: parseArmadaMarketListings,
} as const;

function readSymbol(entry: unknown): string | null {
  if (typeof entry === "object" && entry !== null && "symbol" in entry) {
    const symbol: unknown = entry.symbol;
    return typeof symbol === "string" ? symbol : null;
  }
  return null;
}
