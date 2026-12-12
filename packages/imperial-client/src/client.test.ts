// File: packages/imperial-client/src/client.test.ts
// Purpose: behaviour tests for ImperialClient with an injected fetch: request building, compile-time typing from
// the spec, retries on idempotent GETs only, 429 and Retry-After handling, the client-side rate limiter, error
// mapping for every failure kind, verbatim refusal messages, and that the JWT never appears in errors or events.

import { inspect } from "node:util";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { ImperialClient, type ImperialClientEvent, type ImperialClientOptions } from "./client.js";
import { ImperialApiError, type ImperialFailure } from "./errors.js";
import type { components } from "./generated/imperial.js";
import recordedMarkets from "./test-support/recorded-armada-markets.json" with { type: "json" };
import {
  createManualClock,
  createScriptedFetch,
  hangUntilAborted,
  jsonResponse,
  textResponse,
  type ScriptedAnswer,
} from "./test-support/scripted-fetch.js";
import { armadaMarketSummaryListSchema } from "./validators/armada-market-summary.js";

/** A JWT-shaped secret; long enough that redaction applies, distinctive enough to search for. */
const TEST_JWT =
  "eyJhbGciOiJFZERTQSJ9.eyJ3YWxsZXQiOiJ0ZXN0LXdhbGxldCJ9.c2VjcmV0LXNpZ25hdHVyZS1kby1ub3QtbG9n";
const TEST_WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

function buildClient(
  answers: readonly ScriptedAnswer[],
  overrides: Partial<ImperialClientOptions> = {},
): {
  client: ImperialClient;
  requests: ReturnType<typeof createScriptedFetch>["requests"];
  clock: ReturnType<typeof createManualClock>;
  events: ImperialClientEvent[];
} {
  const scripted = createScriptedFetch(answers);
  const clock = createManualClock();
  const events: ImperialClientEvent[] = [];
  const client = new ImperialClient({
    fetch: scripted.fetch,
    now: clock.now,
    sleep: clock.sleep,
    // Midpoint jitter makes backoff delays predictable: half of the capped exponential.
    random: () => 0.5,
    onEvent: (event) => events.push(event),
    ...overrides,
  });
  return { client, requests: scripted.requests, clock, events };
}

/** Runs a call that must fail and returns its failure record. */
async function captureFailure(call: () => Promise<unknown>): Promise<ImperialFailure> {
  try {
    await call();
  } catch (error: unknown) {
    if (error instanceof ImperialApiError) {
      return error.failure;
    }
    throw error;
  }
  throw new Error("Expected the call to fail");
}

const validOrderBody: components["schemas"]["MobileCreateOrderRequest"] = {
  wallet: TEST_WALLET,
  profileIndex: 0,
  underwriter: 7,
  action: 0,
  side: 0,
  symbol: "SOL",
  sizeUsd: 10_000_000,
  collateralAmount: 2_000_000,
  marketPrice: 64_940_000,
  slippageBps: 50,
  orderType: 0,
  // Market orders ignore the trigger fields; the spec still requires them on the request body.
  triggerPrice: 0,
  triggerCondition: 0,
  priority: 0,
};

describe("ImperialClient requests", () => {
  it("sends GET /api/v1/armada/markets to the production origin and returns the spec-typed body", async () => {
    const { client, requests } = buildClient([jsonResponse(200, recordedMarkets.body)]);

    const response = await client.get("/api/v1/armada/markets");

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url.href).toBe("https://api.imperial.trade/api/v1/armada/markets");
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.headers.get("accept")).toBe("application/json");
    expect(requests[0]?.headers.get("authorization")).toBeNull();
    // Following a redirect could carry the Authorization header to another host.
    expect(requests[0]?.redirect).toBe("error");
    expect(response.status).toBe(200);
    expect(response.data.map((market) => market.symbol)).toEqual(["ETH", "BTC", "1000TOSHI"]);
    expectTypeOf(response.data).toEqualTypeOf<components["schemas"]["ArmadaMarket"][]>();
  });

  it("derives required parameters from the spec at compile time", () => {
    const { client } = buildClient([]);
    // These calls are never executed; tsc checks them as part of `pnpm typecheck`.
    const compileTimeOnly = (): void => {
      // @ts-expect-error GET /armada/halt requires query.asset per the spec.
      void client.get("/api/v1/armada/halt");
      // @ts-expect-error The spec has no such path, so it cannot be called.
      void client.get("/api/v1/trade-preview");
      // @ts-expect-error /armada/markets has no POST operation.
      void client.post("/api/v1/armada/markets");
      void client.get("/api/v1/armada/halt", { query: { asset: "BTC" } });
    };
    expect(typeof compileTimeOnly).toBe("function");
  });

  it("encodes path parameters and serializes query values, skipping absent ones", async () => {
    const { client, requests } = buildClient([jsonResponse(200, [])]);

    await client.get("/api/v1/passthrough/users/{wallet}/profiles", {
      path: { wallet: "../../mobile/orders" },
    });
    expect(requests[0]?.url.pathname).toBe(
      "/api/v1/passthrough/users/..%2F..%2Fmobile%2Forders/profiles",
    );

    const second = buildClient([jsonResponse(200, {})]);
    await second.client.get("/api/v1/armada/fills", { query: { windowHours: 24 } });
    expect(second.requests[0]?.url.search).toBe("?windowHours=24");
  });

  it("sends the JWT as a bearer token and the JSON body on POST", async () => {
    const { client, requests } = buildClient([
      jsonResponse(200, {
        success: true,
        makerOnly: false,
        postOnlyRejected: false,
        wouldCross: false,
      }),
    ]);

    const response = await client.post("/api/v1/mobile/orders", {
      body: validOrderBody,
      authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
    });

    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.headers.get("authorization")).toBe(`Bearer ${TEST_JWT}`);
    expect(requests[0]?.headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(requests[0]?.body ?? "null")).toEqual(validOrderBody);
    expect(response.data.success).toBe(true);
  });

  it("validates bodies with getValidated and strips unchecked fields", async () => {
    const { client } = buildClient([jsonResponse(200, recordedMarkets.body)]);

    const response = await client.getValidated(
      "/api/v1/armada/markets",
      armadaMarketSummaryListSchema,
    );

    expect(response.data[2]).toEqual({
      symbol: "1000TOSHI",
      maxLeverage: 3.0003000300030003,
      reduceOnly: true,
    });
  });

  it("rejects an insecure or non-origin base URL", () => {
    expect(() => new ImperialClient({ baseUrl: "http://api.imperial.trade" })).toThrow(TypeError);
    expect(() => new ImperialClient({ baseUrl: "https://api.imperial.trade/api/v1" })).toThrow(
      TypeError,
    );
    expect(() => new ImperialClient({ baseUrl: "http://localhost:8080" })).not.toThrow();
  });
});

describe("ImperialClient retries", () => {
  it("retries a GET after 503 and then succeeds", async () => {
    const { client, requests, clock, events } = buildClient([
      textResponse(503, "Service Unavailable"),
      jsonResponse(200, recordedMarkets.body),
    ]);

    const response = await client.get("/api/v1/armada/markets");

    expect(response.status).toBe(200);
    expect(requests).toHaveLength(2);
    // First retry: base 250 ms, full jitter at 0.5.
    expect(clock.sleeps).toEqual([125]);
    expect(events).toContainEqual({
      type: "retry_scheduled",
      operation: { method: "get", pathTemplate: "/api/v1/armada/markets" },
      failedAttempt: 1,
      reason: "server",
      delayMilliseconds: 125,
    });
  });

  it("gives up after the configured retries and reports every attempt", async () => {
    const { client, requests, clock } = buildClient([
      textResponse(502, "Bad Gateway"),
      textResponse(502, "Bad Gateway"),
      textResponse(502, "Bad Gateway"),
      textResponse(502, "Bad Gateway"),
    ]);

    const failure = await captureFailure(() => client.get("/api/v1/armada/markets"));

    expect(failure).toMatchObject({ kind: "server", status: 502, attempts: 4 });
    expect(requests).toHaveLength(4);
    expect(clock.sleeps).toEqual([125, 250, 500]);
  });

  it("retries a GET after a network error", async () => {
    const { client, requests } = buildClient([
      () => Promise.reject(new TypeError("fetch failed")),
      jsonResponse(200, recordedMarkets.body),
    ]);

    await client.get("/api/v1/armada/markets");

    expect(requests).toHaveLength(2);
  });

  it("never retries POST /mobile/orders after a 503", async () => {
    const { client, requests } = buildClient([textResponse(503, "Service Unavailable")]);

    const failure = await captureFailure(() =>
      client.post("/api/v1/mobile/orders", {
        body: validOrderBody,
        authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
      }),
    );

    expect(failure).toMatchObject({ kind: "server", status: 503, attempts: 1 });
    expect(requests).toHaveLength(1);
  });

  it("never retries a POST after a network error and flags the outcome as unknown", async () => {
    const { client, requests } = buildClient([
      () => Promise.reject(new TypeError("other side closed")),
    ]);

    const failure = await captureFailure(() =>
      client.post("/api/v1/mobile/orders", {
        body: validOrderBody,
        authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
      }),
    );

    expect(failure).toMatchObject({
      kind: "network",
      outcomeUnknown: true,
      attempts: 1,
      causeName: "TypeError",
    });
    expect(requests).toHaveLength(1);
  });

  it("maps a timeout and flags a timed-out POST as outcome unknown", async () => {
    const { client } = buildClient([hangUntilAborted], { timeoutMilliseconds: 20 });

    const failure = await captureFailure(() =>
      client.post("/api/v1/mobile/orders", {
        body: validOrderBody,
        authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
      }),
    );

    expect(failure).toMatchObject({
      kind: "timeout",
      timeoutMilliseconds: 20,
      outcomeUnknown: true,
    });
  });

  it("does not retry when the caller aborts", async () => {
    const controller = new AbortController();
    const { client, requests } = buildClient([
      (_request, init) => {
        const pending = hangUntilAborted(_request, init);
        controller.abort();
        return pending;
      },
    ]);

    const failure = await captureFailure(() =>
      client.get("/api/v1/armada/markets", { signal: controller.signal }),
    );

    expect(failure).toMatchObject({ kind: "aborted", attempts: 1, outcomeUnknown: false });
    expect(requests).toHaveLength(1);
  });
});

describe("ImperialClient rate limiting", () => {
  it("honors a short Retry-After on 429 for a GET, then succeeds", async () => {
    const { client, requests, clock } = buildClient([
      jsonResponse(429, { error: "rate_limited", retry_after_seconds: 2 }, { "retry-after": "2" }),
      jsonResponse(200, recordedMarkets.body),
    ]);

    await client.get("/api/v1/armada/markets");

    expect(requests).toHaveLength(2);
    expect(clock.sleeps).toEqual([2000]);
  });

  it("surfaces a long Retry-After as rate_limited instead of waiting", async () => {
    const { client, requests } = buildClient([
      jsonResponse(
        429,
        { error: "rate_limited", retry_after_seconds: 60 },
        { "retry-after": "60" },
      ),
    ]);

    const failure = await captureFailure(() => client.get("/api/v1/armada/markets"));

    expect(failure).toMatchObject({
      kind: "rate_limited",
      source: "imperial",
      retryAfterSeconds: 60,
    });
    expect(requests).toHaveLength(1);
  });

  it("reads retry_after_seconds from the body when the header is missing and never retries a POST", async () => {
    const { client, requests } = buildClient([
      jsonResponse(429, { error: "rate_limited", retry_after_seconds: 3 }),
    ]);

    const failure = await captureFailure(() =>
      client.post("/api/v1/mobile/orders", {
        body: validOrderBody,
        authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
      }),
    );

    expect(failure).toMatchObject({
      kind: "rate_limited",
      source: "imperial",
      retryAfterSeconds: 3,
      attempts: 1,
    });
    expect(requests).toHaveLength(1);
  });

  it("holds later requests for the same key after Imperial answers 429", async () => {
    const { client, clock } = buildClient([
      jsonResponse(429, { error: "rate_limited" }, { "retry-after": "60" }),
      jsonResponse(200, recordedMarkets.body),
    ]);

    await captureFailure(() => client.get("/api/v1/armada/markets"));
    // The next unsigned call would have to wait 60 s, longer than the 5 s default, so it is refused locally.
    const failure = await captureFailure(() => client.get("/api/v1/armada/markets"));
    expect(failure).toMatchObject({ kind: "rate_limited", source: "client", attempts: 0 });

    clock.advance(60_000);
    await expect(client.get("/api/v1/armada/markets")).resolves.toMatchObject({ status: 200 });
  });

  it("waits for a token when the burst is spent and refuses when the wait is too long", async () => {
    const { client, requests, clock, events } = buildClient(
      [jsonResponse(200, []), jsonResponse(200, []), jsonResponse(200, [])],
      { rateLimit: { capacity: 2, refillTokensPerSecond: 1, maxWaitMilliseconds: 1_000 } },
    );

    await client.get("/api/v1/armada/markets");
    await client.get("/api/v1/armada/markets");
    // Third call: bucket empty, next token in 1 s, within the 1 s limit.
    await client.get("/api/v1/armada/markets");
    expect(clock.sleeps).toEqual([1000]);
    expect(events).toContainEqual({
      type: "rate_limit_wait",
      operation: { method: "get", pathTemplate: "/api/v1/armada/markets" },
      scope: "unsigned",
      waitMilliseconds: 1000,
    });

    expect(requests).toHaveLength(3);
  });

  it("refuses locally, without sending, when the wait for a token exceeds the limit", async () => {
    const { client, requests } = buildClient([jsonResponse(200, [])], {
      rateLimit: { capacity: 1, refillTokensPerSecond: 1, maxWaitMilliseconds: 500 },
    });

    await client.get("/api/v1/armada/markets");
    // The next token is 1 000 ms away, past the 500 ms limit.
    const failure = await captureFailure(() => client.get("/api/v1/armada/markets"));

    expect(failure).toMatchObject({
      kind: "rate_limited",
      source: "client",
      attempts: 0,
      retryAfterSeconds: 1,
    });
    expect(requests).toHaveLength(1);
  });

  it("holds a request already queued for a token when Imperial penalizes its key meanwhile", async () => {
    // A sleep the test releases by hand, so two requests can overlap deterministically.
    let current = 0;
    const pendingSleeps: { milliseconds: number; release: () => void }[] = [];
    const controlledSleep = (milliseconds: number): Promise<void> =>
      new Promise((resolve) => {
        pendingSleeps.push({
          milliseconds,
          release: () => {
            current += milliseconds;
            resolve();
          },
        });
      });
    let releaseOrderResponse: (response: Response) => void = () => undefined;
    const sendTimes: number[] = [];
    const scripted = createScriptedFetch([
      () => {
        sendTimes.push(current);
        return new Promise<Response>((resolve) => {
          releaseOrderResponse = resolve;
        });
      },
      () => {
        sendTimes.push(current);
        return Promise.resolve(jsonResponse(200, { points: 0 }));
      },
    ]);
    const client = new ImperialClient({
      fetch: scripted.fetch,
      now: () => current,
      sleep: controlledSleep,
      random: () => 0.5,
      rateLimit: { capacity: 1, refillTokensPerSecond: 10, maxWaitMilliseconds: 5_000 },
    });
    const authorization = { jwt: TEST_JWT, wallet: TEST_WALLET };

    // Request 1 takes the only token and is in flight; request 2 queues for the next token (100 ms).
    const orderFailure = captureFailure(() =>
      client.post("/api/v1/mobile/orders", { body: validOrderBody, authorization }),
    );
    const pointsRequest = client.get("/api/v1/mobile/points", { authorization });
    await vi.waitFor(() => {
      expect(pendingSleeps).toHaveLength(1);
    });
    expect(pendingSleeps[0]?.milliseconds).toBe(100);

    // Imperial answers request 1 with 429 and a 1 s Retry-After while request 2 is still waiting.
    releaseOrderResponse(jsonResponse(429, { error: "rate_limited" }, { "retry-after": "1" }));
    await expect(orderFailure).resolves.toMatchObject({ kind: "rate_limited", source: "imperial" });

    pendingSleeps[0]?.release();
    // Request 2 must now wait out the rest of the penalty (900 ms) instead of sending at t=100 ms.
    await vi.waitFor(() => {
      expect(pendingSleeps).toHaveLength(2);
    });
    expect(pendingSleeps[1]?.milliseconds).toBe(900);
    pendingSleeps[1]?.release();

    await expect(pointsRequest).resolves.toMatchObject({ status: 200 });
    expect(sendTimes).toEqual([0, 1000]);
  });

  it("keeps separate budgets per wallet", async () => {
    const { client, requests } = buildClient(
      [
        jsonResponse(200, { profiles: [], wallet: "walletA" }),
        jsonResponse(200, { profiles: [], wallet: "walletB" }),
      ],
      { rateLimit: { capacity: 1, refillTokensPerSecond: 0.001, maxWaitMilliseconds: 0 } },
    );

    await client.get("/api/v1/mobile/balances", {
      authorization: { jwt: TEST_JWT, wallet: "walletA" },
    });
    await client.get("/api/v1/mobile/balances", {
      authorization: { jwt: TEST_JWT, wallet: "walletB" },
    });
    const failure = await captureFailure(() =>
      client.get("/api/v1/mobile/balances", {
        authorization: { jwt: TEST_JWT, wallet: "walletA" },
      }),
    );

    expect(requests).toHaveLength(2);
    expect(failure).toMatchObject({ kind: "rate_limited", source: "client" });
  });
});

describe("ImperialClient error mapping", () => {
  it.each([
    {
      description: "401 with Imperial's message",
      answer: () => jsonResponse(401, { error: "Failed to generate mobile session" }),
      expected: {
        kind: "unauthorized",
        status: 401,
        imperialMessage: "Failed to generate mobile session",
      },
    },
    {
      description: "403",
      answer: () => textResponse(403, "Forbidden"),
      expected: { kind: "unauthorized", status: 403, imperialMessage: null },
    },
    {
      description: "404",
      answer: () => jsonResponse(404, { error: "Unknown builder code" }),
      expected: { kind: "not_found", status: 404, imperialMessage: "Unknown builder code" },
    },
    {
      description: "400 without an errorCode",
      answer: () => jsonResponse(400, { error: "Invalid wallet pubkey" }),
      expected: { kind: "validation", status: 400, imperialMessage: "Invalid wallet pubkey" },
    },
    {
      description: "400 with an errorCode",
      answer: () =>
        jsonResponse(400, {
          error: "That account does not match this profile's margin mode.",
          errorCode: "MarginModeSeatMismatch",
          errorDetails: { action: "switch_seat" },
        }),
      expected: {
        kind: "imperial_refusal",
        status: 400,
        errorCode: "MarginModeSeatMismatch",
        errorDetails: { action: "switch_seat" },
        imperialMessage: "That account does not match this profile's margin mode.",
      },
    },
    {
      description: "409 conflict",
      answer: () =>
        jsonResponse(409, {
          error: "Close every position first.",
          errorCode: "MarginModeSwitchNeedsClosedAccount",
        }),
      expected: {
        kind: "imperial_refusal",
        status: 409,
        errorCode: "MarginModeSwitchNeedsClosedAccount",
      },
    },
    {
      description: "500 with an HTML page",
      answer: () => textResponse(500, "<html>Internal Server Error</html>"),
      expected: { kind: "server", status: 500, imperialMessage: null },
    },
    {
      description: "200 that is not JSON",
      answer: () => textResponse(200, "<html>maintenance</html>"),
      expected: { kind: "invalid_response", status: 200 },
    },
    {
      description: "an unexpected 3xx",
      answer: () => new Response(null, { status: 304 }),
      expected: { kind: "invalid_response", status: 304 },
    },
  ])("maps $description", async ({ answer, expected }) => {
    const { client } = buildClient([answer()], { retryPolicy: { maxRetries: 0 } });

    const failure = await captureFailure(() =>
      client.put("/api/v1/passthrough/users/{wallet}/profiles/{index}/margin-mode", {
        path: { wallet: TEST_WALLET, index: 0 },
        body: { marginMode: "unified" },
        authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
      }),
    );

    expect(failure).toMatchObject(expected);
  });

  it("passes an order refusal through verbatim even though Imperial answered HTTP 200", async () => {
    const imperialMessage =
      "Not enough capacity to open this position right now. Try a smaller size.";
    const { client } = buildClient([
      jsonResponse(200, {
        success: false,
        error: imperialMessage,
        errorCode: "ArmadaCapacity",
        submissionOutcome: "rejected",
        makerOnly: false,
        postOnlyRejected: false,
        wouldCross: false,
      }),
    ]);

    const failure = await captureFailure(() =>
      client.post("/api/v1/mobile/orders", {
        body: validOrderBody,
        authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
      }),
    );

    expect(failure).toMatchObject({
      kind: "imperial_refusal",
      status: 200,
      imperialMessage,
      errorCode: "ArmadaCapacity",
      submissionOutcome: "rejected",
      mayHaveExecuted: false,
    });
  });

  it("flags an order whose submission outcome is unknown so it is never resent", async () => {
    const { client } = buildClient([
      jsonResponse(200, {
        success: false,
        error: "The order was sent but its result was not seen yet.",
        submissionOutcome: "unknown",
        signature: "5h3bV",
        makerOnly: false,
        postOnlyRejected: false,
        wouldCross: false,
      }),
    ]);

    const failure = await captureFailure(() =>
      client.post("/api/v1/mobile/orders", {
        body: validOrderBody,
        authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
      }),
    );

    expect(failure).toMatchObject({
      kind: "imperial_refusal",
      mayHaveExecuted: true,
      submissionOutcome: "unknown",
    });
  });

  it("treats a preflight verdict of ok:false as data, not an error", async () => {
    const { client } = buildClient([
      jsonResponse(200, { ok: false, error: "Size below one lot", errorCode: "TooSmall" }),
    ]);

    const response = await client.post("/api/v1/mobile/orders/preflight", {
      body: validOrderBody,
      authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
    });

    expect(response.data.ok).toBe(false);
  });

  it("reports a body that fails validation as invalid_response", async () => {
    const { client } = buildClient([
      jsonResponse(200, [{ symbol: "BTC", maxLeverage: "232.46", reduceOnly: false }]),
    ]);

    const failure = await captureFailure(() =>
      client.getValidated("/api/v1/armada/markets", armadaMarketSummaryListSchema),
    );

    expect(failure).toMatchObject({ kind: "invalid_response", status: 200 });
  });

  it("ignores an observer that throws", async () => {
    const { client } = buildClient([jsonResponse(200, [])], {
      onEvent: () => {
        throw new Error("logger down");
      },
    });

    await expect(client.get("/api/v1/armada/markets")).resolves.toMatchObject({ status: 200 });
  });
});

describe("ImperialClient JWT handling", () => {
  it("keeps the JWT out of every error, serialization and event, even when the transport echoes it", async () => {
    const events: ImperialClientEvent[] = [];
    const { client, requests } = buildClient(
      [
        // A misbehaving transport or proxy that puts the header into its error message.
        () =>
          Promise.reject(new Error(`proxy refused request with Authorization: Bearer ${TEST_JWT}`)),
      ],
      { onEvent: (event) => events.push(event) },
    );

    let thrown: unknown;
    try {
      await client.post("/api/v1/mobile/orders", {
        body: validOrderBody,
        authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
      });
    } catch (error: unknown) {
      thrown = error;
    }

    expect(requests[0]?.headers.get("authorization")).toBe(`Bearer ${TEST_JWT}`);
    expect(thrown).toBeInstanceOf(ImperialApiError);
    const serializations = [
      JSON.stringify(thrown),
      inspect(thrown, { depth: 10, showHidden: true }),
      String(thrown),
      thrown instanceof Error ? (thrown.stack ?? "") : "",
      JSON.stringify(events),
    ];
    for (const serialized of serializations) {
      expect(serialized).not.toContain(TEST_JWT);
    }
    expect(JSON.stringify(thrown)).toContain("[redacted]");
  });

  it("redacts the JWT if Imperial echoes it in an error body", async () => {
    const { client } = buildClient([jsonResponse(401, { error: `Token ${TEST_JWT} is revoked` })]);

    const failure = await captureFailure(() =>
      client.get("/api/v1/mobile/points", {
        authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
      }),
    );

    expect(JSON.stringify(failure)).not.toContain(TEST_JWT);
    expect(failure).toMatchObject({
      kind: "unauthorized",
      imperialMessage: "Token [redacted] is revoked",
    });
  });

  it.each([
    { description: "an HTTP 200 order refusal", status: 200, extra: { success: false } },
    { description: "an HTTP 400 refusal", status: 400, extra: {} },
  ])(
    "redacts the JWT from structured refusal details in $description",
    async ({ status, extra }) => {
      const { client } = buildClient([
        jsonResponse(status, {
          ...extra,
          error: "Refused",
          errorCode: "UnknownTradeFailure",
          errorDetails: { message: `bearer ${TEST_JWT}`, nested: [{ [TEST_JWT]: TEST_JWT }] },
          makerOnly: false,
          postOnlyRejected: false,
          wouldCross: false,
        }),
      ]);

      let thrown: unknown;
      try {
        await client.post("/api/v1/mobile/orders", {
          body: validOrderBody,
          authorization: { jwt: TEST_JWT, wallet: TEST_WALLET },
        });
      } catch (error: unknown) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(ImperialApiError);
      expect(JSON.stringify(thrown)).not.toContain(TEST_JWT);
      expect(inspect(thrown, { depth: 10 })).not.toContain(TEST_JWT);
      expect(thrown).toMatchObject({
        failure: {
          kind: "imperial_refusal",
          errorDetails: { message: "bearer [redacted]", nested: [{ "[redacted]": "[redacted]" }] },
        },
      });
    },
  );

  it("rejects an empty JWT before sending anything", async () => {
    const { client, requests } = buildClient([]);

    await expect(
      client.get("/api/v1/mobile/points", { authorization: { jwt: "", wallet: TEST_WALLET } }),
    ).rejects.toThrow(TypeError);
    expect(requests).toHaveLength(0);
  });
});
