// File: packages/imperial-client/src/validators/trading.ts
// Purpose: runtime validation for the Imperial answers the order ticket (T6) depends on: the served quote, the
// liquidation preview, open availability, order and preflight verdicts, the builder-code summary, the wallet's
// profiles, and the open positions, live orders and order history read back after a submit. Each schema checks
// only the fields The Chop reads; unknown fields are stripped. Output types are derived from the generated spec
// types and tied to them with `satisfies`, so a spec change that renames or retypes a field fails typecheck.

import { z } from "zod";
import type { components } from "../generated/imperial.js";

type Schemas = components["schemas"];

/**
 * Turns the optional, nullable spec fields in `Fields` into required `T | null` fields, the convention used across
 * this package: the spec gives "absent" and "null" the same meaning (unknown right now), so consumers never have to
 * tell them apart.
 */
type RequiredNullable<Source, Fields extends keyof Source> = {
  readonly [Field in Fields]-?: Exclude<Source[Field], undefined>;
};

/** A nullable field that defaults to null when Imperial leaves it out. */
function nullable<Schema extends z.ZodType>(schema: Schema) {
  return schema.nullable().default(null);
}

/** Imperial sends decimal amounts in several account reads as strings ("12.50"); this checks they parse. */
const decimalTextSchema = z.string().regex(/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/, {
  error: "expected a decimal number as text",
});

/* Quote ------------------------------------------------------------------------------------------------------ */

type ArmadaQuote = Schemas["ArmadaQuote"];
type ServedQuote = Schemas["ServedQuote"];

/** The ArmadaQuote fields the ticket shows: mark, fee, price impact and the estimated fill price. */
export type ValidatedArmadaQuote = Pick<
  ArmadaQuote,
  | "market"
  | "mark"
  | "feeBps"
  | "chargedHedgeCostBps"
  | "allInBps"
  | "quotePrice"
  | "notionalUsd"
  | "bookAgeMs"
>;

export type ValidatedServedQuote = Pick<ServedQuote, "quoteId" | "expiresAtMs" | "servedAtMs"> & {
  readonly quote: ValidatedArmadaQuote;
};

const armadaQuoteSchema = z.object({
  market: z.string().min(1),
  mark: z.number().positive(),
  feeBps: z.number().nonnegative(),
  chargedHedgeCostBps: z.number().nonnegative(),
  allInBps: z.number().nonnegative(),
  quotePrice: z.number().positive(),
  notionalUsd: z.number().positive(),
  bookAgeMs: z.number().int().nonnegative(),
}) satisfies z.ZodType<ValidatedArmadaQuote>;

/**
 * GET /api/v1/armada/quote. Live on 2026-12-13 a quote expired exactly 20 s after it was served
 * (expiresAtMs - servedAtMs = 20000), matching Imperial's API page.
 */
export const servedQuoteSchema = z
  .object({
    quoteId: z.string().min(1),
    expiresAtMs: z.number().int().positive(),
    servedAtMs: z.number().int().positive(),
    quote: armadaQuoteSchema,
  })
  .refine((served) => served.expiresAtMs > served.servedAtMs, {
    error: "quote expires before it was served",
  }) satisfies z.ZodType<ValidatedServedQuote>;

/* Liquidation preview ---------------------------------------------------------------------------------------- */

type ArmadaLiquidationPreview = Schemas["ArmadaLiquidationPreview"];

export type ValidatedLiquidationPreview = Pick<ArmadaLiquidationPreview, "available"> &
  RequiredNullable<
    ArmadaLiquidationPreview,
    | "projectedLiquidationPrice"
    | "entryPrice"
    | "seat"
    | "positionSide"
    | "opensSizeUsd"
    | "closesOpposite"
  >;

/** GET /api/v1/armada/liquidation-preview. Advisory; `available: false` means no projection could be made. */
export const liquidationPreviewSchema = z.object({
  available: z.boolean(),
  projectedLiquidationPrice: nullable(z.number().nonnegative()),
  entryPrice: nullable(z.number().positive()),
  seat: nullable(z.string()),
  positionSide: nullable(z.string()),
  opensSizeUsd: nullable(z.number().nonnegative()),
  closesOpposite: nullable(z.boolean()),
}) satisfies z.ZodType<ValidatedLiquidationPreview>;

/* Open availability ------------------------------------------------------------------------------------------ */

type ArmadaOpenAvailability = Schemas["ArmadaOpenAvailability"];

export type ValidatedOpenAvailability = Pick<ArmadaOpenAvailability, "available"> &
  RequiredNullable<ArmadaOpenAvailability, "reason">;

/** GET /api/v1/armada/open-availability. Advisory admission; placement rechecks before execution. */
export const openAvailabilitySchema = z.object({
  available: z.boolean(),
  reason: nullable(z.string()),
}) satisfies z.ZodType<ValidatedOpenAvailability>;

/* Order and preflight verdicts ------------------------------------------------------------------------------- */

type MobileOrderResponse = Schemas["MobileOrderResponse"];
type MobileCloseFill = Schemas["MobileCloseFill"];
type MobilePreflightResponse = Schemas["MobilePreflightResponse"];
type SubmissionOutcome = Schemas["SubmissionOutcome"];

export type ValidatedCloseFill = Pick<
  MobileCloseFill,
  "asset" | "side" | "exitPrice" | "sizeClosedUsd" | "fullyClosed"
>;

/**
 * The verdict fields of a POST /mobile/orders answer. `errorDetails` is kept as an untyped record: chop-api passes
 * it through to the browser untouched, and the spec's UserErrorDetails grows new optional fields over time.
 */
export interface ValidatedMobileOrderResponse {
  readonly success: MobileOrderResponse["success"];
  readonly error: string | null;
  readonly errorCode: string | null;
  readonly errorDetails: Readonly<Record<string, unknown>> | null;
  readonly orderPda: string | null;
  readonly signature: string | null;
  readonly submissionOutcome: SubmissionOutcome | null;
  readonly closeFill: ValidatedCloseFill | null;
}

const closeFillSchema = z.object({
  asset: z.string().min(1),
  side: z.string().min(1),
  exitPrice: decimalTextSchema,
  sizeClosedUsd: decimalTextSchema,
  fullyClosed: z.boolean(),
}) satisfies z.ZodType<ValidatedCloseFill>;

/**
 * POST /api/v1/mobile/orders. A `success: false` body never reaches this schema on the happy path (the client turns
 * it into an imperial_refusal), but the schema accepts it so a refusal can also be read from a validated body.
 */
export const mobileOrderResponseSchema = z.object({
  success: z.boolean(),
  error: nullable(z.string()),
  errorCode: nullable(z.string()),
  errorDetails: nullable(z.record(z.string(), z.unknown())),
  orderPda: nullable(z.string()),
  signature: nullable(z.string()),
  submissionOutcome: nullable(z.enum(["rejected", "unknown", "duplicate"])),
  closeFill: nullable(closeFillSchema),
}) satisfies z.ZodType<ValidatedMobileOrderResponse>;

export type ValidatedPreflightResponse = Pick<MobilePreflightResponse, "ok"> &
  RequiredNullable<MobilePreflightResponse, "error" | "errorCode">;

/** POST /api/v1/mobile/orders/preflight. `ok: false` with an error is a successful answer, not a failure. */
export const preflightResponseSchema = z.object({
  ok: z.boolean(),
  error: nullable(z.string()),
  errorCode: nullable(z.string()),
}) satisfies z.ZodType<ValidatedPreflightResponse>;

/* Builder code summary --------------------------------------------------------------------------------------- */

type BuilderSummaryResponse = Schemas["BuilderSummaryResponse"];

/** Only the rate and status are read. Accrual and payout figures stay inside chop-api's verification step. */
export type ValidatedBuilderSummary = Pick<
  BuilderSummaryResponse,
  "code" | "feeBps" | "feeRate1e6" | "active"
>;

/**
 * GET /api/v1/mobile/builder/summary. Imperial caps builder fees at 10 bps (spec, "Builder codes"); anything above
 * is treated as an invalid answer rather than shown to traders.
 */
export const builderSummarySchema = z.object({
  code: z.string().min(1),
  feeBps: z.number().min(0).max(10),
  feeRate1e6: z.number().int().min(0).max(1_000),
  active: z.boolean(),
}) satisfies z.ZodType<ValidatedBuilderSummary>;

/* Profiles --------------------------------------------------------------------------------------------------- */

type ProfileResponse = Schemas["ProfileResponse"];
type ProfilesResponse = Schemas["ProfilesResponse"];

export type ValidatedProfile = Pick<
  ProfileResponse,
  "profileIndex" | "marginMode" | "positionMode"
>;

export type ValidatedProfiles = Pick<ProfilesResponse, "betaVenues"> & {
  readonly profiles: readonly ValidatedProfile[];
};

/** GET /api/v1/passthrough/users/{wallet}/profiles: always six profiles, indexed 0 to 5. */
export const tradingProfilesResponseSchema = z.object({
  profiles: z
    .array(
      z.object({
        profileIndex: z.number().int().min(0).max(5),
        // "isolated" or "unified" (cross) per the spec; other values are kept so the UI can say it cannot tell.
        marginMode: z.string().min(1),
        positionMode: z.string().min(1),
      }),
    )
    .max(6),
  betaVenues: z.array(z.string()),
}) satisfies z.ZodType<ValidatedProfiles>;

/* Armada margin: funding for opens -------------------------------------------------------------------------- */

type ArmadaMarginResponse = Schemas["ArmadaMarginResponse"];

/**
 * The two fields of the cross-margin account that decide how an order is funded and leveraged. `drawableUsd` is the
 * Armada balance an isolated open draws from before the profile's idle USDC (the spec's `collateralAmount` prose);
 * `crossRules.leverageBinding` says whether cross orders are held to their market's Cross leverage setting.
 */
export type ValidatedArmadaOpenFunding = RequiredNullable<ArmadaMarginResponse, "drawableUsd"> & {
  readonly crossRules: Pick<ArmadaMarginResponse["crossRules"], "leverageBinding">;
};

/**
 * GET /api/v1/armada/margin without `asset` (the cross-margin account). Every money field is null when Imperial
 * cannot read it, so a missing or null `drawableUsd` comes back as null and callers treat it as unknown, not zero.
 */
export const armadaOpenFundingSchema = z.object({
  drawableUsd: z.number().min(0).nullable().default(null),
  crossRules: z.object({ leverageBinding: z.boolean() }),
}) satisfies z.ZodType<ValidatedArmadaOpenFunding>;

/* Open positions --------------------------------------------------------------------------------------------- */

type LifecycleResponse = Schemas["LifecycleResponse"];

export type ValidatedOpenPosition = Pick<
  LifecycleResponse,
  "id" | "positionPda" | "asset" | "side" | "status" | "openedAt" | "lastActionAt"
> &
  RequiredNullable<
    LifecycleResponse,
    | "profileIndex"
    | "sizeUsd"
    | "entryPrice"
    | "markPrice"
    | "liquidationPrice"
    | "collateralUsd"
    | "sunriseSeat"
    | "sunriseMarginSeat"
  >;

export interface ValidatedPositions {
  readonly dataList: readonly ValidatedOpenPosition[];
}

const openPositionSchema = z.object({
  id: z.string().min(1),
  positionPda: z.string().min(1),
  asset: z.string().min(1),
  side: z.string().min(1),
  status: z.string(),
  openedAt: z.number().int(),
  lastActionAt: z.number().int(),
  profileIndex: nullable(z.number().int().min(0).max(5)),
  sizeUsd: nullable(decimalTextSchema),
  entryPrice: nullable(decimalTextSchema),
  markPrice: nullable(decimalTextSchema),
  liquidationPrice: nullable(decimalTextSchema),
  collateralUsd: nullable(decimalTextSchema),
  // Spec: `sunriseSeat` is set only on a hedge-mode leg in the cross account's second slot (3); every other row
  // leaves it out. `sunriseMarginSeat` is null for cross margin, else the isolated margin account's identifier.
  sunriseSeat: nullable(z.number().int().min(0)),
  sunriseMarginSeat: nullable(z.string()),
}) satisfies z.ZodType<ValidatedOpenPosition>;

/** GET /api/v1/positions: the wallet's open positions with live mark and liquidation price. */
export const positionsResponseSchema = z.object({
  dataList: z.array(openPositionSchema),
}) satisfies z.ZodType<ValidatedPositions>;

/* Live orders and order history ------------------------------------------------------------------------------ */

type PassthroughOrderInfo = Schemas["PassthroughOrderInfo"];
type OrderHistoryRowResponse = Schemas["OrderHistoryRowResponse"];

export type ValidatedLiveOrder = Pick<
  PassthroughOrderInfo,
  | "orderPda"
  | "marketMint"
  | "side"
  | "orderType"
  | "action"
  | "sizeUsd"
  | "status"
  | "createdAt"
  | "profileIndex"
> &
  RequiredNullable<PassthroughOrderInfo, "triggerPrice">;

export interface ValidatedLiveOrders {
  readonly passthroughOrders: readonly ValidatedLiveOrder[];
}

/** GET /api/v1/orders: the wallet's live (resting or pending) orders. */
export const liveOrdersResponseSchema = z.object({
  passthroughOrders: z.array(
    z.object({
      orderPda: z.string().min(1),
      marketMint: z.string(),
      side: z.string(),
      orderType: z.string(),
      action: z.string(),
      sizeUsd: z.string(),
      status: z.string(),
      createdAt: z.number().int(),
      profileIndex: z.number().int().min(0).max(5),
      triggerPrice: nullable(z.string()),
    }),
  ),
}) satisfies z.ZodType<ValidatedLiveOrders>;

export type ValidatedOrderHistoryRow = Pick<
  OrderHistoryRowResponse,
  | "orderPda"
  | "side"
  | "orderType"
  | "action"
  | "sizeUsd"
  | "displayStatus"
  | "createdAt"
  | "profileIndex"
> &
  RequiredNullable<OrderHistoryRowResponse, "filledSizeUsd" | "avgFillPrice" | "statusReason">;

export interface ValidatedOrderHistory {
  readonly orders: readonly ValidatedOrderHistoryRow[];
}

/** GET /api/v1/order-history: placed orders with their user-facing status, newest first. */
export const orderHistoryResponseSchema = z.object({
  orders: z.array(
    z.object({
      orderPda: z.string().min(1),
      side: z.string(),
      orderType: z.string(),
      action: z.string(),
      sizeUsd: z.string(),
      displayStatus: z.string(),
      createdAt: z.number().int(),
      profileIndex: z.number().int().min(0).max(5),
      filledSizeUsd: nullable(z.string()),
      avgFillPrice: nullable(z.string()),
      statusReason: nullable(z.string()),
    }),
  ),
}) satisfies z.ZodType<ValidatedOrderHistory>;
