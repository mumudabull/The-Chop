// File: apps/chop-api/src/trading/builder-fee-status.ts
// Purpose: decides whether The Chop's builder fee is active, by checking the configured builder code against
// Imperial's GET /mobile/builder/summary at startup and every 10 minutes. The code is attached to orders, and the
// fee shown in the ticket, only while Imperial reports the code active at exactly the configured rate. Any doubt
// (no code yet, unknown or deactivated code, a different rate, Imperial unreachable) fails closed: orders go out
// without a code and the ticket says the builder fee is not active, so the fee shown is always the fee charged.

import {
  builderSummarySchema,
  isImperialApiError,
  type ImperialClient,
  type ValidatedBuilderSummary,
} from "@the-chop/imperial-client";

/** Why the builder fee is not being charged. Safe to show: none of these values carries the code. */
export type BuilderFeeInactiveReason =
  /** No code configured. [Open] Imperial has not issued The Chop's code yet (plan T0). */
  | "not_configured"
  /** Waiting for the first answer from Imperial after startup. */
  | "verifying"
  /** Imperial does not know the code (404, or 400 "Unknown builder code"). */
  | "unknown_code"
  /** Imperial knows the code but reports it inactive. */
  | "deactivated"
  /** Imperial charges a different rate than CHOP_API_BUILDER_FEE_BPS. */
  | "rate_mismatch"
  /** Imperial could not be asked (network, timeout, 5xx, 429). Retried on a short timer. */
  | "unverified";

export type BuilderFeeState =
  | { readonly status: "active"; readonly feeBps: number; readonly verifiedAt: number }
  | { readonly status: "inactive"; readonly reason: BuilderFeeInactiveReason };

/** The part of ImperialClient this module uses; tests pass a scripted fake. */
export type BuilderSummarySource = Pick<ImperialClient, "getValidated">;

export interface BuilderFeeLogger {
  info(details: object, message: string): void;
  warn(details: object, message: string): void;
  error(details: object, message: string): void;
}

export interface BuilderFeeVerifierOptions {
  readonly source: BuilderSummarySource;
  readonly builderCode: string | null;
  readonly expectedFeeBps: number | null;
  readonly logger: BuilderFeeLogger;
  readonly now?: () => number;
  /** Re-check interval once a definite answer arrived. Default 10 minutes. */
  readonly recheckMilliseconds?: number;
  /** Re-check interval after Imperial could not be asked. Default 30 seconds. */
  readonly retryMilliseconds?: number;
}

const DEFAULT_RECHECK_MILLISECONDS = 10 * 60_000;
const DEFAULT_RETRY_MILLISECONDS = 30_000;
/** Imperial sets rates in steps of 0.01 bps; two rates closer than half a step are the same rate. */
const RATE_TOLERANCE_BPS = 0.005;

/** The builder code as attached to an order, plus the rate it charges. Only produced while the fee is active. */
export interface ActiveBuilderCode {
  readonly code: string;
  readonly feeBps: number;
}

export class BuilderFeeVerifier {
  private state: BuilderFeeState;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readonly now: () => number;
  private readonly recheckMilliseconds: number;
  private readonly retryMilliseconds: number;

  constructor(private readonly options: BuilderFeeVerifierOptions) {
    this.now = options.now ?? Date.now;
    this.recheckMilliseconds = options.recheckMilliseconds ?? DEFAULT_RECHECK_MILLISECONDS;
    this.retryMilliseconds = options.retryMilliseconds ?? DEFAULT_RETRY_MILLISECONDS;
    this.state =
      options.builderCode === null || options.expectedFeeBps === null
        ? { status: "inactive", reason: "not_configured" }
        : { status: "inactive", reason: "verifying" };
  }

  /** Current verdict, for the ticket config route and for previews. */
  getState(): BuilderFeeState {
    return this.state;
  }

  /**
   * The code to put on an order, or null when the fee is not active. Read once per order so the code on the order
   * and the rate in its preview come from the same verdict.
   */
  getActiveCode(): ActiveBuilderCode | null {
    const { builderCode } = this.options;
    if (this.state.status !== "active" || builderCode === null) {
      return null;
    }
    return { code: builderCode, feeBps: this.state.feeBps };
  }

  /** Starts the first check and the re-check timer. Does nothing when no code is configured. */
  start(): void {
    if (this.options.builderCode === null || this.options.expectedFeeBps === null) {
      return;
    }
    this.stopped = false;
    void this.verifyNow();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Asks Imperial once and updates the verdict. Exposed for tests; normal use goes through start(). */
  async verifyNow(): Promise<BuilderFeeState> {
    const { builderCode, expectedFeeBps, logger } = this.options;
    if (builderCode === null || expectedFeeBps === null) {
      return this.state;
    }

    let nextState: BuilderFeeState;
    let nextDelay = this.recheckMilliseconds;
    try {
      const { data } = await this.options.source.getValidated(
        "/api/v1/mobile/builder/summary",
        builderSummarySchema,
        { query: { code: builderCode } },
      );
      nextState = this.judge(data, expectedFeeBps);
    } catch (error: unknown) {
      if (!isImperialApiError(error)) {
        throw error;
      }
      const { failure } = error;
      if (failure.kind === "not_found" || failure.kind === "validation") {
        nextState = { status: "inactive", reason: "unknown_code" };
      } else {
        nextState = { status: "inactive", reason: "unverified" };
        nextDelay = this.retryMilliseconds;
      }
      // The failure message names the path template only, never the query, so the code is not logged.
      logger.warn({ kind: failure.kind }, "builder code check did not get an answer from Imperial");
    }

    this.transition(nextState);
    this.schedule(nextDelay);
    return this.state;
  }

  private judge(summary: ValidatedBuilderSummary, expectedFeeBps: number): BuilderFeeState {
    if (!summary.active) {
      return { status: "inactive", reason: "deactivated" };
    }
    if (Math.abs(summary.feeBps - expectedFeeBps) > RATE_TOLERANCE_BPS) {
      this.options.logger.error(
        { imperialFeeBps: summary.feeBps, expectedFeeBps },
        "Imperial charges a different builder rate than CHOP_API_BUILDER_FEE_BPS; the builder code is not attached",
      );
      return { status: "inactive", reason: "rate_mismatch" };
    }
    return { status: "active", feeBps: summary.feeBps, verifiedAt: this.now() };
  }

  private transition(nextState: BuilderFeeState): void {
    const previous = this.state;
    this.state = nextState;
    const changed =
      previous.status !== nextState.status ||
      (previous.status === "inactive" &&
        nextState.status === "inactive" &&
        previous.reason !== nextState.reason);
    if (!changed) {
      return;
    }
    if (nextState.status === "active") {
      this.options.logger.info({ feeBps: nextState.feeBps }, "builder fee active");
    } else {
      this.options.logger.warn({ reason: nextState.reason }, "builder fee not active");
    }
  }

  private schedule(delayMilliseconds: number): void {
    if (this.stopped) {
      return;
    }
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.verifyNow();
    }, delayMilliseconds);
    // The re-check must never keep the process alive on shutdown.
    this.timer.unref();
  }
}
