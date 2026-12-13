// File: apps/chop-api/src/market-data/halt-cache.ts
// Purpose: per-market cache of Imperial's halt status (GET /armada/halt?asset=...). Each answer is reused for 5 s
// (plan section 8, T3), concurrent requests for the same market share one Imperial call, unknown symbols are
// refused without calling Imperial, and a dedicated budget caps how many halt calls chop-api can send per minute
// however many markets visitors open. The budget is split in two halves: refreshing a market chop-api already has
// an answer for may only use one half, and when that half is spent the last answer is served marked stale. A
// market nobody has asked about yet may use either half, so first lookups are answered before refreshes.
//
// [Open] Imperial has no bulk halt endpoint: GET /armada/halt takes one required `asset`. Polling all 342 markets
// every 5 s would need about 4,100 requests a minute against a 600/minute budget, so halts are fetched on demand
// per market. A market list showing halt chips for every row needs a bulk endpoint or a stream from Imperial.

import {
  ImperialApiError,
  TokenBucketRateLimiter,
  haltStatusSchema,
  type ImperialResponse,
  type ValidatedHaltStatus,
} from "@the-chop/imperial-client";
import type { MarketDataLogger } from "./market-data-service.js";

/** The part of ImperialClient this cache uses. */
export interface HaltStatusSource {
  getValidated(
    path: "/api/v1/armada/halt",
    validator: typeof haltStatusSchema,
    options: { readonly query: { readonly asset: string }; readonly signal?: AbortSignal },
  ): Promise<ImperialResponse<ValidatedHaltStatus>>;
}

/** A halt answer as chop-api serves it. */
export interface HaltView {
  readonly symbol: string;
  /** Trading in this market is temporarily halted (reported once a halt has lasted about 20 s). */
  readonly halted: boolean;
  /** The halt was announced in advance. */
  readonly planned: boolean;
  /** The market stays tradable during this halt. */
  readonly warehoused: boolean;
  /** The market is trading on backup liquidity; it stays tradable. */
  readonly failover: boolean;
  /** When Imperial first observed the halt, ISO 8601 UTC; null while trading. */
  readonly haltedSince: string | null;
  /** When chop-api received this answer from Imperial, ISO 8601 UTC. */
  readonly observedAt: string;
  /** True when this is an older answer served because a fresh one could not be fetched. */
  readonly stale: boolean;
}

export type HaltUnavailableReason =
  "catalog_not_loaded" | "budget_exhausted" | "rate_limited" | "upstream_failed";

export type HaltLookupResult =
  | { readonly kind: "found"; readonly halt: HaltView }
  | { readonly kind: "unknown_market" }
  | {
      readonly kind: "unavailable";
      readonly reason: HaltUnavailableReason;
      readonly retryAfterSeconds: number;
    };

export interface HaltCacheOptions {
  readonly source: HaltStatusSource;
  /** True or false once the market list is loaded, null before. */
  readonly isListed: (symbol: string) => boolean | null;
  readonly ttlMilliseconds: number;
  readonly upstreamRequestsPerMinute: number;
  readonly logger: MarketDataLogger;
  readonly now?: () => number;
}

interface CachedHalt {
  readonly status: ValidatedHaltStatus;
  readonly fetchedAt: number;
}

/** Bounds memory if Imperial ever lists far more markets than today's ~340. */
const MAX_CACHED_MARKETS = 2_000;
/** Largest burst of halt calls (both halves together); the rest of the budget refills evenly across the minute. */
const MAX_HALT_BURST = 40;
/** The budget buckets each track a single key. */
const BUDGET_KEY = "halt";

export class HaltCache {
  private readonly source: HaltStatusSource;
  private readonly isListed: (symbol: string) => boolean | null;
  private readonly ttlMilliseconds: number;
  private readonly logger: MarketDataLogger;
  private readonly now: () => number;
  /** Used first by lookups of markets with no cached answer. */
  private readonly coldBudget: TokenBucketRateLimiter;
  /** Used by refreshes of cached answers, and by cold lookups once the cold half is spent. */
  private readonly warmBudget: TokenBucketRateLimiter;
  private readonly abortController = new AbortController();
  private readonly entries = new Map<string, CachedHalt>();
  private readonly inFlight = new Map<string, Promise<HaltLookupResult>>();
  private upstreamRequestCount = 0;

  constructor(options: HaltCacheOptions) {
    this.source = options.source;
    this.isListed = options.isListed;
    this.ttlMilliseconds = options.ttlMilliseconds;
    this.logger = options.logger;
    this.now = options.now ?? Date.now;
    // Each half gets half the per-minute budget and half the burst. maxWaitMilliseconds 0: a request either gets a
    // token now or is answered from the stale entry; visitors are never queued behind Imperial's budget.
    const halfPerMinute = options.upstreamRequestsPerMinute / 2;
    const halfBudget = {
      capacity: Math.max(
        1,
        Math.floor(Math.min(MAX_HALT_BURST, options.upstreamRequestsPerMinute) / 2),
      ),
      refillTokensPerSecond: halfPerMinute / 60,
      maxWaitMilliseconds: 0,
      maxTrackedKeys: 1,
    };
    this.coldBudget = new TokenBucketRateLimiter(halfBudget, this.now);
    this.warmBudget = new TokenBucketRateLimiter(halfBudget, this.now);
  }

  /** Imperial halt calls made so far (for metrics and the load test). */
  get upstreamRequests(): number {
    return this.upstreamRequestCount;
  }

  /** Aborts in-flight Imperial calls during shutdown. */
  stop(): void {
    this.abortController.abort();
  }

  /** Looks up one market's halt status. `symbol` must already be normalized (Imperial's uppercase spelling). */
  async lookup(symbol: string): Promise<HaltLookupResult> {
    const listed = this.isListed(symbol);
    if (listed === null) {
      return { kind: "unavailable", reason: "catalog_not_loaded", retryAfterSeconds: 2 };
    }
    if (!listed) {
      return { kind: "unknown_market" };
    }

    const cached = this.entries.get(symbol);
    if (cached !== undefined && this.now() - cached.fetchedAt < this.ttlMilliseconds) {
      return { kind: "found", halt: toView(symbol, cached, false) };
    }

    const pending = this.inFlight.get(symbol);
    if (pending !== undefined) {
      return pending;
    }

    if (!this.reserveBudget(cached === undefined)) {
      return cached !== undefined
        ? { kind: "found", halt: toView(symbol, cached, true) }
        : {
            kind: "unavailable",
            reason: "budget_exhausted",
            retryAfterSeconds: this.budgetRetryAfterSeconds(),
          };
    }

    const request = this.fetchFromImperial(symbol, cached).finally(() => {
      this.inFlight.delete(symbol);
    });
    this.inFlight.set(symbol, request);
    return request;
  }

  /** Takes one token: a cold lookup tries the cold half, then the warm half; a refresh only the warm half. */
  private reserveBudget(isColdLookup: boolean): boolean {
    if (isColdLookup && this.coldBudget.reserve(BUDGET_KEY).granted) {
      return true;
    }
    return this.warmBudget.reserve(BUDGET_KEY).granted;
  }

  /** Seconds until either half has a token again. */
  private budgetRetryAfterSeconds(): number {
    const cold = this.coldBudget.reserve(BUDGET_KEY);
    if (cold.granted) {
      // Only probing: give the token back.
      this.coldBudget.release(BUDGET_KEY);
      return 1;
    }
    return Math.max(1, Math.ceil(cold.retryAfterMilliseconds / 1000));
  }

  private async fetchFromImperial(
    symbol: string,
    cached: CachedHalt | undefined,
  ): Promise<HaltLookupResult> {
    this.upstreamRequestCount += 1;
    try {
      const response = await this.source.getValidated("/api/v1/armada/halt", haltStatusSchema, {
        query: { asset: symbol },
        signal: this.abortController.signal,
      });
      const entry: CachedHalt = { status: response.data, fetchedAt: this.now() };
      this.store(symbol, entry);
      return { kind: "found", halt: toView(symbol, entry, false) };
    } catch (lookupError: unknown) {
      return this.handleFailure(symbol, cached, lookupError);
    }
  }

  private handleFailure(
    symbol: string,
    cached: CachedHalt | undefined,
    lookupError: unknown,
  ): HaltLookupResult {
    if (lookupError instanceof ImperialApiError) {
      const failure = lookupError.failure;
      // Imperial answers 400 "Market not listed" for a symbol it delisted after chop-api's last list refresh.
      if (failure.kind === "not_found" || failure.kind === "validation") {
        this.entries.delete(symbol);
        return { kind: "unknown_market" };
      }
      this.logger.warn(
        { symbol, kind: failure.kind, message: failure.message },
        "halt status lookup failed",
      );
      if (cached !== undefined) {
        return { kind: "found", halt: toView(symbol, cached, true) };
      }
      if (failure.kind === "rate_limited") {
        return {
          kind: "unavailable",
          reason: "rate_limited",
          retryAfterSeconds: Math.max(1, Math.ceil(failure.retryAfterSeconds ?? 1)),
        };
      }
      return { kind: "unavailable", reason: "upstream_failed", retryAfterSeconds: 5 };
    }
    this.logger.error({ err: lookupError, symbol }, "halt status lookup failed unexpectedly");
    return cached !== undefined
      ? { kind: "found", halt: toView(symbol, cached, true) }
      : { kind: "unavailable", reason: "upstream_failed", retryAfterSeconds: 5 };
  }

  private store(symbol: string, entry: CachedHalt): void {
    this.entries.delete(symbol);
    this.entries.set(symbol, entry);
    while (this.entries.size > MAX_CACHED_MARKETS) {
      const oldest = this.entries.keys().next();
      if (oldest.done === true) {
        break;
      }
      this.entries.delete(oldest.value);
    }
  }
}

function toView(symbol: string, entry: CachedHalt, stale: boolean): HaltView {
  return {
    symbol,
    halted: entry.status.halted,
    planned: entry.status.planned,
    warehoused: entry.status.warehoused,
    failover: entry.status.failover,
    haltedSince:
      entry.status.haltedSinceMs === null
        ? null
        : new Date(entry.status.haltedSinceMs).toISOString(),
    observedAt: new Date(entry.fetchedAt).toISOString(),
    stale,
  };
}
