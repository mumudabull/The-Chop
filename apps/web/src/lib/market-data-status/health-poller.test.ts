// File: apps/web/src/lib/market-data-status/health-poller.test.ts
// Purpose: checks the DataChip's /health poller: it polls every 5 s, keeps the last valid answer through
// failures, backs off on errors, waits out chop-api's 429 Retry-After, rejects bodies that do not match the
// schema, pauses while the tab is hidden, and does nothing when no chop-api address is configured.

import { describe, expect, it } from "vitest";
import {
  computeFailureBackoffMilliseconds,
  createHealthPoller,
  HEALTH_POLL_TIMING,
  parseRetryAfterMilliseconds,
} from "./health-poller";
import { buildHealthBody, ManualClock, settlePromises } from "./health-test-support";

type ScriptedAnswer = () => Response | Promise<Response>;

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** Fake fetch that answers from a script, repeating the last answer, and records requested URLs. */
function createScriptedFetch(answers: ScriptedAnswer[]) {
  const requestedUrls: string[] = [];
  const fetchImplementation = ((input: string | URL | Request) => {
    requestedUrls.push(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer === undefined) {
      throw new Error("No scripted answer");
    }
    return Promise.resolve(answer());
  }) as typeof fetch;
  return { fetchImplementation, requestedUrls };
}

function createTestPoller(answers: ScriptedAnswer[], baseUrl: string | null = "http://chop.test") {
  const clock = new ManualClock();
  const scriptedFetch = createScriptedFetch(answers);
  const poller = createHealthPoller({
    baseUrl,
    fetchImplementation: scriptedFetch.fetchImplementation,
    timers: clock.timers,
    monotonicNow: clock.now,
    epochNow: () => Date.parse("2026-12-13T14:00:00.000Z") + clock.now(),
  });
  return { clock, poller, requestedUrls: scriptedFetch.requestedUrls };
}

describe("health poller", () => {
  it("polls /health at once and then every interval", async () => {
    const { clock, poller, requestedUrls } = createTestPoller([
      () => jsonResponse(200, buildHealthBody()),
    ]);
    poller.start();
    await settlePromises();
    expect(requestedUrls).toEqual(["http://chop.test/health"]);
    expect(poller.getSnapshot().phase).toBe("answered");
    expect(poller.getSnapshot().lastHealth?.marketData.marketCount).toBe(342);

    clock.advance(HEALTH_POLL_TIMING.intervalMilliseconds);
    await settlePromises();
    expect(requestedUrls).toHaveLength(2);
    poller.stop();
  });

  it("keeps the last valid answer when a later request fails, and backs off", async () => {
    const { clock, poller, requestedUrls } = createTestPoller([
      () => jsonResponse(200, buildHealthBody()),
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => jsonResponse(502, { error: "bad gateway" }),
    ]);
    poller.start();
    await settlePromises();
    clock.advance(HEALTH_POLL_TIMING.intervalMilliseconds);
    await settlePromises();

    const afterFirstFailure = poller.getSnapshot();
    expect(afterFirstFailure.phase).toBe("unreachable");
    expect(afterFirstFailure.consecutiveFailureCount).toBe(1);
    expect(afterFirstFailure.lastHealth?.marketData.state).toBe("live");
    expect(clock.pendingDelays()).toEqual([computeFailureBackoffMilliseconds(1)]);

    clock.advance(computeFailureBackoffMilliseconds(1));
    await settlePromises();
    expect(requestedUrls).toHaveLength(3);
    expect(poller.getSnapshot().consecutiveFailureCount).toBe(2);
    expect(clock.pendingDelays()).toEqual([computeFailureBackoffMilliseconds(2)]);
    poller.stop();
  });

  it("treats a body that does not match the schema as unreachable", async () => {
    const { poller } = createTestPoller([
      () => jsonResponse(200, { ...buildHealthBody(), marketData: { state: "great" } }),
    ]);
    poller.start();
    await settlePromises();
    expect(poller.getSnapshot().phase).toBe("unreachable");
    expect(poller.getSnapshot().lastHealth).toBeNull();
    poller.stop();
  });

  it("waits out chop-api's Retry-After on 429", async () => {
    const { clock, poller, requestedUrls } = createTestPoller([
      () => jsonResponse(429, { error: "RATE_LIMITED" }, { "retry-after": "20" }),
      () => jsonResponse(200, buildHealthBody()),
    ]);
    poller.start();
    await settlePromises();
    expect(poller.getSnapshot().phase).toBe("throttled");
    expect(clock.pendingDelays()).toEqual([20_000]);

    clock.advance(19_000);
    await settlePromises();
    expect(requestedUrls).toHaveLength(1);

    clock.advance(1_000);
    await settlePromises();
    expect(requestedUrls).toHaveLength(2);
    expect(poller.getSnapshot().phase).toBe("answered");
    expect(poller.getSnapshot().consecutiveFailureCount).toBe(0);
    poller.stop();
  });

  it("pauses while hidden and asks again as soon as the tab is visible", async () => {
    const { clock, poller, requestedUrls } = createTestPoller([
      () => jsonResponse(200, buildHealthBody()),
    ]);
    poller.start();
    await settlePromises();
    poller.setDocumentVisible(false);
    expect(clock.pendingDelays()).toEqual([]);

    clock.advance(60_000);
    await settlePromises();
    expect(requestedUrls).toHaveLength(1);

    poller.setDocumentVisible(true);
    await settlePromises();
    expect(requestedUrls).toHaveLength(2);
    poller.stop();
  });

  it("keeps honouring Retry-After when the tab comes back during the wait", async () => {
    const { clock, poller, requestedUrls } = createTestPoller([
      () => jsonResponse(429, {}, { "retry-after": "30" }),
      () => jsonResponse(200, buildHealthBody()),
    ]);
    poller.start();
    await settlePromises();
    poller.setDocumentVisible(false);
    clock.advance(10_000);
    poller.setDocumentVisible(true);
    await settlePromises();
    expect(requestedUrls).toHaveLength(1);
    expect(clock.pendingDelays()).toEqual([20_000]);
    poller.stop();
  });

  it("ignores an answer that arrives after stop()", async () => {
    let resolveAnswer: (response: Response) => void = () => undefined;
    const { poller } = createTestPoller([
      () =>
        new Promise<Response>((resolve) => {
          resolveAnswer = resolve;
        }),
    ]);
    poller.start();
    poller.stop();
    resolveAnswer(jsonResponse(200, buildHealthBody()));
    await settlePromises();
    expect(poller.getSnapshot().phase).toBe("checking");
  });

  it("aborts a request that takes longer than the timeout", async () => {
    const clock = new ManualClock();
    // Like real fetch, this never answers on its own and rejects once its signal aborts.
    const hangingFetch = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      })) as typeof fetch;
    const poller = createHealthPoller({
      baseUrl: "http://chop.test",
      fetchImplementation: hangingFetch,
      timers: clock.timers,
      monotonicNow: clock.now,
      epochNow: clock.now,
    });
    poller.start();
    clock.advance(HEALTH_POLL_TIMING.requestTimeoutMilliseconds);
    await settlePromises();
    expect(poller.getSnapshot().phase).toBe("unreachable");
    expect(clock.pendingDelays()).toEqual([computeFailureBackoffMilliseconds(1)]);
    poller.stop();
  });

  it("does nothing when no chop-api address is configured", async () => {
    const { poller, requestedUrls } = createTestPoller([], null);
    poller.start();
    await settlePromises();
    expect(poller.getSnapshot().phase).toBe("not_configured");
    expect(requestedUrls).toEqual([]);
  });

  it("notifies subscribers on every change", async () => {
    const { poller } = createTestPoller([() => jsonResponse(200, buildHealthBody())]);
    let notificationCount = 0;
    const unsubscribe = poller.subscribe(() => {
      notificationCount += 1;
    });
    poller.start();
    await settlePromises();
    expect(notificationCount).toBeGreaterThan(0);
    unsubscribe();
    poller.stop();
  });
});

describe("poll timing helpers", () => {
  it("doubles the failure backoff up to the cap", () => {
    expect(computeFailureBackoffMilliseconds(1)).toBe(5_000);
    expect(computeFailureBackoffMilliseconds(2)).toBe(10_000);
    expect(computeFailureBackoffMilliseconds(3)).toBe(20_000);
    expect(computeFailureBackoffMilliseconds(4)).toBe(30_000);
    expect(computeFailureBackoffMilliseconds(10)).toBe(30_000);
  });

  it("reads Retry-After as seconds or a date and clamps it", () => {
    const now = Date.parse("2026-12-13T14:00:00.000Z");
    expect(parseRetryAfterMilliseconds("12", now)).toBe(12_000);
    expect(parseRetryAfterMilliseconds("1", now)).toBe(5_000);
    expect(parseRetryAfterMilliseconds("3600", now)).toBe(60_000);
    expect(parseRetryAfterMilliseconds("Sun, 13 Dec 2026 14:00:15 GMT", now)).toBe(15_000);
    expect(parseRetryAfterMilliseconds(null, now)).toBe(5_000);
    expect(parseRetryAfterMilliseconds("soon", now)).toBe(5_000);
  });
});
