// File: packages/imperial-client/src/client.ts
// Purpose: ImperialClient, the only code path in the repo that sends HTTP requests to Imperial. Request and
// response types come from the generated OpenAPI types; at runtime the client adds per-attempt timeouts,
// retries with jittered backoff for idempotent GETs only, a client-side rate limiter plus 429/Retry-After
// handling, and maps every failure to the ImperialFailure union. The JWT is a per-call argument that is never
// stored, logged, or included in any error.
//
// Why a thin hand-written wrapper over the generated `paths` types rather than openapi-fetch: retry rules here
// depend on the HTTP method and on Imperial-specific bodies (200 with `success: false`, `submissionOutcome`,
// 429 bodies), rate limiting is keyed per wallet, and errors must be a closed discriminated union. openapi-fetch
// would need all of that layered on through middleware while still returning its own `{ data, error }` shape;
// owning ~400 lines avoids a runtime dependency and keeps every behaviour in one place that tests cover.

import {
  ImperialApiError,
  readImperialErrorBody,
  redactSecrets,
  redactSecretsDeep,
  type ImperialFailure,
  type ImperialFailureKind,
  type ImperialOperationReference,
} from "./errors.js";
import type {
  ImperialAuthorization,
  ImperialHttpMethod,
  ImperialOperation,
  ImperialOptionsArgument,
  ImperialPathWithMethod,
  ImperialRequestOptions,
  ImperialResponse,
  ImperialResponseValidator,
  ImperialSuccessBody,
} from "./operation-types.js";
import {
  DEFAULT_TOKEN_BUCKET_OPTIONS,
  TokenBucketRateLimiter,
  type TokenBucketOptions,
} from "./rate-limiter.js";
import {
  DEFAULT_RETRY_POLICY,
  computeBackoffDelayMilliseconds,
  isIdempotentMethod,
  isRetryableServerStatus,
  parseRetryAfterSeconds,
  type RetryPolicyOptions,
} from "./retry-policy.js";

/** Imperial's production server from the spec's `servers` list. Paths in the spec already start with /api/v1. */
export const IMPERIAL_PRODUCTION_BASE_URL = "https://api.imperial.trade";

export const DEFAULT_TIMEOUT_MILLISECONDS = 10_000;

/** Observability hook payloads. They carry no headers, bodies, wallet addresses or JWTs, so they are safe to log. */
export type ImperialClientEvent =
  | {
      readonly type: "rate_limit_wait";
      readonly operation: ImperialOperationReference;
      readonly scope: "wallet" | "unsigned";
      readonly waitMilliseconds: number;
    }
  | {
      readonly type: "retry_scheduled";
      readonly operation: ImperialOperationReference;
      /** The attempt that just failed (1 for the first). */
      readonly failedAttempt: number;
      readonly reason: ImperialFailureKind;
      readonly delayMilliseconds: number;
    }
  | {
      readonly type: "request_completed";
      readonly operation: ImperialOperationReference;
      readonly status: number;
      readonly attempts: number;
      readonly durationMilliseconds: number;
    };

export type FetchImplementation = (input: URL, init: RequestInit) => Promise<Response>;

export interface ImperialClientOptions {
  /** Defaults to IMPERIAL_PRODUCTION_BASE_URL. Must be https, except http on a loopback host for local testing. */
  readonly baseUrl?: string;
  /** Per-attempt timeout. */
  readonly timeoutMilliseconds?: number;
  readonly retryPolicy?: Partial<RetryPolicyOptions>;
  readonly rateLimit?: Partial<TokenBucketOptions>;
  /** Injected fetch, for tests and for runtimes with a custom agent. Defaults to the global fetch. */
  readonly fetch?: FetchImplementation;
  /** Receives events for logging and metrics. Exceptions thrown by the observer are ignored. */
  readonly onEvent?: (event: ImperialClientEvent) => void;
  /** Clock, sleep and randomness overrides for deterministic tests. */
  readonly now?: () => number;
  readonly sleep?: (milliseconds: number, signal: AbortSignal | undefined) => Promise<void>;
  readonly random?: () => number;
}

/** Options after the typed public signature has been erased; narrowed at runtime by readRequestOptions. */
interface ErasedRequestOptions {
  readonly query: Readonly<Record<string, unknown>> | undefined;
  readonly pathParameters: Readonly<Record<string, unknown>> | undefined;
  readonly hasBody: boolean;
  readonly body: unknown;
  readonly authorization: ImperialAuthorization | undefined;
  readonly signal: AbortSignal | undefined;
  readonly timeoutMilliseconds: number | undefined;
}

/** Result of one HTTP attempt: success, or a failure plus whether (and after how long) it may be retried. */
type AttemptResult<Data> =
  | { readonly outcome: "success"; readonly response: ImperialResponse<Data> }
  | {
      readonly outcome: "failure";
      readonly failure: ImperialFailure;
      readonly retryDelayMilliseconds: number | null;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Validates the base URL: an origin only (paths come from the spec), https unless it is a loopback host. */
function normalizeBaseUrl(baseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new TypeError(`Imperial base URL is not a valid URL: ${baseUrl}`);
  }
  const isSecure = parsed.protocol === "https:";
  const isLocalPlaintext = parsed.protocol === "http:" && LOOPBACK_HOSTNAMES.has(parsed.hostname);
  if (!isSecure && !isLocalPlaintext) {
    throw new TypeError(
      "Imperial base URL must use https (http is allowed only for loopback hosts)",
    );
  }
  if (parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") {
    throw new TypeError(
      "Imperial base URL must be an origin such as https://api.imperial.trade; paths come from the spec",
    );
  }
  return parsed.origin;
}

function assertPositiveFinite(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive finite number`);
  }
}

/** Default sleep: resolves after the delay, rejects with the signal's reason if aborted first. */
function sleepWithAbort(milliseconds: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(signal.reason instanceof Error ? signal.reason : new Error("Aborted"));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error("Aborted"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Query and path values Imperial's spec uses are all primitives (string, number, boolean, nullable). */
function serializeParameterValue(name: string, value: unknown): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  throw new TypeError(`Parameter "${name}" must be a string, number or boolean`);
}

/**
 * Reads the erased options object back into a typed shape without type assertions. The public method
 * signatures already guarantee these shapes at compile time; this keeps the runtime honest for JavaScript
 * callers too.
 */
function readRequestOptions(options: unknown): ErasedRequestOptions {
  const record = isRecord(options) ? options : {};
  const query = record["query"];
  const pathParameters = record["path"];
  const authorization = record["authorization"];
  const signal = record["signal"];
  const timeoutMilliseconds = record["timeoutMilliseconds"];

  let typedAuthorization: ImperialAuthorization | undefined;
  if (authorization !== undefined) {
    if (
      !isRecord(authorization) ||
      typeof authorization["jwt"] !== "string" ||
      authorization["jwt"].length === 0 ||
      typeof authorization["wallet"] !== "string" ||
      authorization["wallet"].length === 0
    ) {
      throw new TypeError(
        "authorization must be { jwt: non-empty string, wallet: non-empty string }",
      );
    }
    typedAuthorization = { jwt: authorization["jwt"], wallet: authorization["wallet"] };
  }
  if (signal !== undefined && !(signal instanceof AbortSignal)) {
    throw new TypeError("signal must be an AbortSignal");
  }
  if (timeoutMilliseconds !== undefined) {
    if (typeof timeoutMilliseconds !== "number") {
      throw new TypeError("timeoutMilliseconds must be a number");
    }
    assertPositiveFinite(timeoutMilliseconds, "timeoutMilliseconds");
  }

  return {
    query: isRecord(query) ? query : undefined,
    pathParameters: isRecord(pathParameters) ? pathParameters : undefined,
    hasBody: "body" in record,
    body: record["body"],
    authorization: typedAuthorization,
    signal,
    timeoutMilliseconds,
  };
}

export class ImperialClient {
  private readonly baseUrl: string;
  private readonly timeoutMilliseconds: number;
  private readonly retryPolicy: RetryPolicyOptions;
  private readonly rateLimiter: TokenBucketRateLimiter;
  private readonly fetchImplementation: FetchImplementation;
  private readonly onEvent: ((event: ImperialClientEvent) => void) | undefined;
  private readonly now: () => number;
  private readonly sleep: (milliseconds: number, signal: AbortSignal | undefined) => Promise<void>;
  private readonly random: () => number;

  constructor(options: ImperialClientOptions = {}) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl ?? IMPERIAL_PRODUCTION_BASE_URL);
    this.timeoutMilliseconds = options.timeoutMilliseconds ?? DEFAULT_TIMEOUT_MILLISECONDS;
    assertPositiveFinite(this.timeoutMilliseconds, "timeoutMilliseconds");
    this.retryPolicy = { ...DEFAULT_RETRY_POLICY, ...options.retryPolicy };
    if (!Number.isInteger(this.retryPolicy.maxRetries) || this.retryPolicy.maxRetries < 0) {
      throw new RangeError("retryPolicy.maxRetries must be a non-negative integer");
    }
    this.now = options.now ?? Date.now;
    this.rateLimiter = new TokenBucketRateLimiter(
      { ...DEFAULT_TOKEN_BUCKET_OPTIONS, ...options.rateLimit },
      this.now,
    );
    this.fetchImplementation = options.fetch ?? ((input, init) => fetch(input, init));
    this.onEvent = options.onEvent;
    this.sleep = options.sleep ?? sleepWithAbort;
    this.random = options.random ?? Math.random;
  }

  /**
   * GET with the response typed from the spec. The body is JSON-parsed but not checked at runtime; use
   * getValidated wherever the data crosses into chop-api's own responses (passdown section 4: validate every
   * Imperial response at the boundary).
   */
  async get<Path extends ImperialPathWithMethod<"get">>(
    path: Path,
    ...[options]: ImperialOptionsArgument<ImperialRequestOptions<ImperialOperation<"get", Path>>>
  ): Promise<ImperialResponse<ImperialSuccessBody<ImperialOperation<"get", Path>>>> {
    const response = await this.execute("get", path, readRequestOptions(options), passThrough);
    // The only unchecked step in the client: the spec promises this shape for a 2xx answer.
    return response as ImperialResponse<ImperialSuccessBody<ImperialOperation<"get", Path>>>;
  }

  /** GET whose body is checked by `validator` (for example a Zod schema); a mismatch is an invalid_response. */
  async getValidated<Path extends ImperialPathWithMethod<"get">, Validated>(
    path: Path,
    validator: ImperialResponseValidator<Validated>,
    ...[options]: ImperialOptionsArgument<ImperialRequestOptions<ImperialOperation<"get", Path>>>
  ): Promise<ImperialResponse<Validated>> {
    return this.execute("get", path, readRequestOptions(options), (body) => validator.parse(body));
  }

  /**
   * POST, never retried automatically. An order response with `success: false` is thrown as an
   * imperial_refusal carrying Imperial's message verbatim.
   */
  async post<Path extends ImperialPathWithMethod<"post">>(
    path: Path,
    ...[options]: ImperialOptionsArgument<ImperialRequestOptions<ImperialOperation<"post", Path>>>
  ): Promise<ImperialResponse<ImperialSuccessBody<ImperialOperation<"post", Path>>>> {
    const response = await this.execute("post", path, readRequestOptions(options), passThrough);
    return response as ImperialResponse<ImperialSuccessBody<ImperialOperation<"post", Path>>>;
  }

  /** POST whose body is checked by `validator`. Never retried automatically. */
  async postValidated<Path extends ImperialPathWithMethod<"post">, Validated>(
    path: Path,
    validator: ImperialResponseValidator<Validated>,
    ...[options]: ImperialOptionsArgument<ImperialRequestOptions<ImperialOperation<"post", Path>>>
  ): Promise<ImperialResponse<Validated>> {
    return this.execute("post", path, readRequestOptions(options), (body) => validator.parse(body));
  }

  /** PUT (profile margin and position mode, referral code). Never retried automatically. */
  async put<Path extends ImperialPathWithMethod<"put">>(
    path: Path,
    ...[options]: ImperialOptionsArgument<ImperialRequestOptions<ImperialOperation<"put", Path>>>
  ): Promise<ImperialResponse<ImperialSuccessBody<ImperialOperation<"put", Path>>>> {
    const response = await this.execute("put", path, readRequestOptions(options), passThrough);
    return response as ImperialResponse<ImperialSuccessBody<ImperialOperation<"put", Path>>>;
  }

  /** Runs one logical request: rate-limit, send, classify, and retry while the policy allows. */
  private async execute<Data>(
    method: ImperialHttpMethod,
    pathTemplate: string,
    options: ErasedRequestOptions,
    parseBody: (body: unknown) => Data,
  ): Promise<ImperialResponse<Data>> {
    const operation: ImperialOperationReference = { method, pathTemplate };
    const url = this.buildUrl(pathTemplate, options.pathParameters, options.query);
    const secrets = options.authorization === undefined ? [] : [options.authorization.jwt];
    const idempotent = isIdempotentMethod(method);
    const maximumAttempts = idempotent ? this.retryPolicy.maxRetries + 1 : 1;
    const rateLimitKey =
      options.authorization === undefined ? "unsigned" : `wallet:${options.authorization.wallet}`;
    const startedAt = this.now();

    for (let attempt = 1; ; attempt += 1) {
      await this.waitForRateLimitToken(rateLimitKey, operation, attempt - 1, options.signal);
      const result = await this.attemptOnce(url, operation, options, attempt, secrets, parseBody);

      if (result.outcome === "success") {
        this.emit({
          type: "request_completed",
          operation,
          status: result.response.status,
          attempts: attempt,
          durationMilliseconds: this.now() - startedAt,
        });
        return result.response;
      }

      if (result.failure.kind === "rate_limited" && result.failure.source === "imperial") {
        // Stop every request for this key until Imperial's window reopens, not just this one.
        const penaltySeconds = result.failure.retryAfterSeconds ?? 1;
        this.rateLimiter.penalize(rateLimitKey, penaltySeconds * 1000);
      }

      // Only idempotent GETs are retried, only while attempts remain, and only for failures classified as
      // transient (a null delay means "do not retry", for example a 4xx or a Retry-After that is too long).
      const { retryDelayMilliseconds } = result;
      if (!idempotent || attempt >= maximumAttempts || retryDelayMilliseconds === null) {
        throw new ImperialApiError(result.failure);
      }

      this.emit({
        type: "retry_scheduled",
        operation,
        failedAttempt: attempt,
        reason: result.failure.kind,
        delayMilliseconds: retryDelayMilliseconds,
      });
      await this.pause(retryDelayMilliseconds, options.signal, operation, attempt);
    }
  }

  /** Sends one HTTP attempt and classifies the outcome. Never throws for HTTP or transport failures. */
  private async attemptOnce<Data>(
    url: URL,
    operation: ImperialOperationReference,
    options: ErasedRequestOptions,
    attempt: number,
    secrets: readonly string[],
    parseBody: (body: unknown) => Data,
  ): Promise<AttemptResult<Data>> {
    const idempotent = isIdempotentMethod(operation.method);
    const timeoutMilliseconds = options.timeoutMilliseconds ?? this.timeoutMilliseconds;
    const timeoutSignal = AbortSignal.timeout(timeoutMilliseconds);
    const combinedSignal =
      options.signal === undefined
        ? timeoutSignal
        : AbortSignal.any([options.signal, timeoutSignal]);

    const headers = new Headers({ accept: "application/json" });
    if (options.hasBody) {
      headers.set("content-type", "application/json");
    }
    if (options.authorization !== undefined) {
      headers.set("authorization", `Bearer ${options.authorization.jwt}`);
    }

    const requestInit: RequestInit = {
      method: operation.method.toUpperCase(),
      headers,
      signal: combinedSignal,
      // Imperial answers with JSON; following a redirect could forward the Authorization header elsewhere.
      redirect: "error",
    };
    if (options.hasBody) {
      requestInit.body = JSON.stringify(options.body);
    }

    let response: Response;
    let bodyText: string;
    try {
      response = await this.fetchImplementation(url, requestInit);
      bodyText = await response.text();
    } catch (transportError: unknown) {
      return this.classifyTransportError(transportError, {
        operation,
        attempt,
        idempotent,
        secrets,
        callerSignal: options.signal,
        timeoutSignal,
        timeoutMilliseconds,
      });
    }

    return this.classifyResponse(response, bodyText, operation, attempt, secrets, parseBody);
  }

  private classifyTransportError(
    transportError: unknown,
    context: {
      readonly operation: ImperialOperationReference;
      readonly attempt: number;
      readonly idempotent: boolean;
      readonly secrets: readonly string[];
      readonly callerSignal: AbortSignal | undefined;
      readonly timeoutSignal: AbortSignal;
      readonly timeoutMilliseconds: number;
    },
  ): AttemptResult<never> {
    const { operation, attempt, idempotent, secrets } = context;
    const label = `${operation.method.toUpperCase()} ${operation.pathTemplate}`;
    // A request that left the client may have been processed even though no answer arrived.
    const outcomeUnknown = !idempotent;

    if (context.callerSignal?.aborted === true) {
      return {
        outcome: "failure",
        failure: {
          kind: "aborted",
          operation,
          attempts: attempt,
          outcomeUnknown,
          message: `${label} was cancelled by the caller`,
        },
        retryDelayMilliseconds: null,
      };
    }
    if (context.timeoutSignal.aborted) {
      return {
        outcome: "failure",
        failure: {
          kind: "timeout",
          operation,
          attempts: attempt,
          timeoutMilliseconds: context.timeoutMilliseconds,
          outcomeUnknown,
          message: `${label} timed out after ${context.timeoutMilliseconds} ms`,
        },
        retryDelayMilliseconds: this.backoff(attempt),
      };
    }
    const causeName = transportError instanceof Error ? transportError.name : "UnknownError";
    const causeMessage =
      transportError instanceof Error ? transportError.message : String(transportError);
    return {
      outcome: "failure",
      failure: {
        kind: "network",
        operation,
        attempts: attempt,
        outcomeUnknown,
        causeName,
        // The raw error is not attached as `cause`: transport errors can reference request objects.
        message: redactSecrets(`${label} failed before a response: ${causeMessage}`, secrets),
      },
      retryDelayMilliseconds: this.backoff(attempt),
    };
  }

  private classifyResponse<Data>(
    response: Response,
    bodyText: string,
    operation: ImperialOperationReference,
    attempt: number,
    secrets: readonly string[],
    parseBody: (body: unknown) => Data,
  ): AttemptResult<Data> {
    const { status } = response;
    const label = `${operation.method.toUpperCase()} ${operation.pathTemplate}`;
    const redact = (text: string): string => redactSecrets(text, secrets);

    let parsedBody: unknown;
    let bodyIsJson = false;
    // Everything read from an error body is attached to an ImperialApiError, which callers log. The body is
    // scrubbed as a whole (every nested string, including errorDetails) so a JWT echoed anywhere in it cannot
    // reach a log. Successful bodies are returned to the caller unchanged.
    if (bodyText.length > 0) {
      try {
        parsedBody = JSON.parse(bodyText);
        bodyIsJson = true;
      } catch {
        parsedBody = undefined;
      }
    }

    const fail = (failure: ImperialFailure, retryDelayMilliseconds: number | null = null) => ({
      outcome: "failure" as const,
      failure,
      retryDelayMilliseconds,
    });

    if (status >= 200 && status <= 299) {
      if (!bodyIsJson) {
        return fail({
          kind: "invalid_response",
          operation,
          attempts: attempt,
          status,
          message: `${label} returned HTTP ${status} without a JSON body`,
        });
      }

      // Imperial answers order mutations (and /mobile/revoke) with HTTP 200 even when it rejects them; the
      // verdict is the body's `success` field (spec, "Responses and errors").
      if (operation.method !== "get" && isRecord(parsedBody) && parsedBody["success"] === false) {
        const fields = readImperialErrorBody(redactSecretsDeep(parsedBody, secrets));
        const imperialMessage = fields.message;
        return fail({
          kind: "imperial_refusal",
          operation,
          attempts: attempt,
          status,
          imperialMessage,
          errorCode: fields.errorCode,
          errorDetails: fields.errorDetails,
          submissionOutcome: fields.submissionOutcome,
          mayHaveExecuted: fields.submissionOutcome === "unknown",
          message: `${label} was refused by Imperial${imperialMessage === null ? "" : `: ${imperialMessage}`}`,
        });
      }

      let data: Data;
      try {
        data = parseBody(parsedBody);
      } catch (validationError: unknown) {
        const detail =
          validationError instanceof Error ? validationError.message : String(validationError);
        return fail({
          kind: "invalid_response",
          operation,
          attempts: attempt,
          status,
          message: redact(`${label} returned a body that failed validation: ${detail}`),
        });
      }
      return { outcome: "success", response: { status, data, headers: response.headers } };
    }

    const fields = readImperialErrorBody(redactSecretsDeep(parsedBody, secrets));
    const imperialMessage = fields.message;
    const suffix = imperialMessage === null ? "" : ` (Imperial: ${imperialMessage})`;
    const retryAfterSeconds =
      parseRetryAfterSeconds(response.headers.get("retry-after"), this.now()) ??
      fields.retryAfterSeconds;

    if (status === 429) {
      return fail(
        {
          kind: "rate_limited",
          operation,
          attempts: attempt,
          source: "imperial",
          retryAfterSeconds,
          message: `${label} was rate limited by Imperial${retryAfterSeconds === null ? "" : `; retry after ${retryAfterSeconds} s`}`,
        },
        this.retryAfterDelay(retryAfterSeconds, attempt),
      );
    }
    if (status === 401 || status === 403) {
      return fail({
        kind: "unauthorized",
        operation,
        attempts: attempt,
        status,
        imperialMessage,
        message: `${label} was not authorized: HTTP ${status}${suffix}`,
      });
    }
    if (status === 404) {
      return fail({
        kind: "not_found",
        operation,
        attempts: attempt,
        status,
        imperialMessage,
        message: `${label} found nothing: HTTP 404${suffix}`,
      });
    }
    if (status >= 400 && status <= 499) {
      // A stable errorCode (or 409 for a state conflict) means Imperial evaluated and refused the request;
      // without one it is malformed input caught before evaluation.
      if (fields.errorCode !== null || status === 409) {
        return fail({
          kind: "imperial_refusal",
          operation,
          attempts: attempt,
          status,
          imperialMessage,
          errorCode: fields.errorCode,
          errorDetails: fields.errorDetails,
          submissionOutcome: fields.submissionOutcome,
          mayHaveExecuted: fields.submissionOutcome === "unknown",
          message: `${label} was refused by Imperial: HTTP ${status}${suffix}`,
        });
      }
      return fail({
        kind: "validation",
        operation,
        attempts: attempt,
        status,
        imperialMessage,
        message: `${label} was rejected as invalid: HTTP ${status}${suffix}`,
      });
    }
    if (status >= 500 && status <= 599) {
      const retryDelay = isRetryableServerStatus(status)
        ? retryAfterSeconds === null
          ? this.backoff(attempt)
          : this.retryAfterDelay(retryAfterSeconds, attempt)
        : null;
      return fail(
        {
          kind: "server",
          operation,
          attempts: attempt,
          status,
          imperialMessage,
          retryAfterSeconds,
          message: `${label} failed on Imperial's side: HTTP ${status}${suffix}`,
        },
        retryDelay,
      );
    }
    return fail({
      kind: "invalid_response",
      operation,
      attempts: attempt,
      status,
      message: `${label} returned unexpected HTTP ${status}`,
    });
  }

  /** Backoff before the retry that follows `failedAttempt`. */
  private backoff(failedAttempt: number): number {
    return computeBackoffDelayMilliseconds(failedAttempt, this.retryPolicy, this.random);
  }

  /** Honors Retry-After when it is short enough to wait out; returns null (do not retry) when it is not. */
  private retryAfterDelay(retryAfterSeconds: number | null, failedAttempt: number): number | null {
    if (retryAfterSeconds === null) {
      return this.backoff(failedAttempt);
    }
    const milliseconds = retryAfterSeconds * 1000;
    return milliseconds <= this.retryPolicy.maxRetryAfterMilliseconds ? milliseconds : null;
  }

  private async waitForRateLimitToken(
    key: string,
    operation: ImperialOperationReference,
    attemptsSoFar: number,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    const label = `${operation.method.toUpperCase()} ${operation.pathTemplate}`;
    const scope = key === "unsigned" ? "unsigned" : "wallet";
    const reservation = this.rateLimiter.reserve(key);
    if (!reservation.granted) {
      throw new ImperialApiError({
        kind: "rate_limited",
        operation,
        attempts: attemptsSoFar,
        source: "client",
        retryAfterSeconds: Math.ceil(reservation.retryAfterMilliseconds / 1000),
        message: `${label} not sent: client-side rate limit would need a ${reservation.retryAfterMilliseconds} ms wait`,
      });
    }

    try {
      let waitMilliseconds = reservation.waitMilliseconds;
      // Loop because another request for the same key can receive an Imperial 429 while this one waits. The
      // reserved token is kept; only the send is held back until the penalty window has passed.
      while (waitMilliseconds > 0) {
        this.emit({ type: "rate_limit_wait", operation, scope, waitMilliseconds });
        await this.pause(waitMilliseconds, signal, operation, attemptsSoFar);
        waitMilliseconds = this.rateLimiter.penaltyRemainingMilliseconds(key);
        if (waitMilliseconds > this.rateLimiter.maxWaitMilliseconds) {
          throw new ImperialApiError({
            kind: "rate_limited",
            operation,
            attempts: attemptsSoFar,
            source: "client",
            retryAfterSeconds: Math.ceil(waitMilliseconds / 1000),
            message: `${label} not sent: Imperial asked for a ${waitMilliseconds} ms pause on this key`,
          });
        }
      }
    } catch (error: unknown) {
      // The request was never sent, so its token goes back to the bucket.
      this.rateLimiter.release(key);
      throw error;
    }
  }

  /** Waits, converting a caller abort during the wait into an `aborted` failure. */
  private async pause(
    milliseconds: number,
    signal: AbortSignal | undefined,
    operation: ImperialOperationReference,
    attemptsSoFar: number,
  ): Promise<void> {
    try {
      await this.sleep(milliseconds, signal);
    } catch {
      throw new ImperialApiError({
        kind: "aborted",
        operation,
        attempts: attemptsSoFar,
        // Waiting happens between attempts, so a previous non-idempotent attempt has already resolved.
        outcomeUnknown: false,
        message: `${operation.method.toUpperCase()} ${operation.pathTemplate} was cancelled by the caller`,
      });
    }
  }

  private buildUrl(
    pathTemplate: string,
    pathParameters: Readonly<Record<string, unknown>> | undefined,
    query: Readonly<Record<string, unknown>> | undefined,
  ): URL {
    const resolvedPath = pathTemplate.replace(/\{([^}]+)\}/g, (_placeholder, name: string) => {
      const value = pathParameters?.[name];
      if (value === undefined || value === null) {
        throw new TypeError(`Missing path parameter "${name}" for ${pathTemplate}`);
      }
      // Encoding stops a value such as "../x" from changing which Imperial endpoint is called.
      return encodeURIComponent(serializeParameterValue(name, value));
    });

    const url = new URL(resolvedPath, this.baseUrl);
    if (query !== undefined) {
      for (const [name, value] of Object.entries(query)) {
        if (value === undefined || value === null) {
          continue;
        }
        const values: readonly unknown[] = Array.isArray(value) ? value : [value];
        for (const item of values) {
          url.searchParams.append(name, serializeParameterValue(name, item));
        }
      }
    }
    return url;
  }

  private emit(event: ImperialClientEvent): void {
    if (this.onEvent === undefined) {
      return;
    }
    try {
      this.onEvent(event);
    } catch {
      // A failing logger must never change the outcome of an Imperial call.
    }
  }
}

function passThrough(body: unknown): unknown {
  return body;
}
