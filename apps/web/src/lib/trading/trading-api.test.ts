// File: apps/web/src/lib/trading/trading-api.test.ts
// Purpose: unit tests for the browser's order ticket API calls: the preview request carries the session wallet and
// JWT only in the Authorization header, chop-api bodies are validated, a session-ending 401 marks the session
// rejected, and POST /v1/trading/orders goes out exactly once per press: a network failure or an unreadable answer is
// reported as unknown (check, never resend) while chop-api's own refusals are reported as not sent. Includes the
// passdown's "no auto-retry" check: the application calls submitOrder from exactly one place.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionStore } from "../session/session-store";
import {
  fetchTradePreview,
  submitOrder,
  tradePreviewRequestKey,
  type OrderInstruction,
  type TradePreviewRequest,
} from "./trading-api";
import { buildPreviewBody, TEST_WALLET } from "./trading-test-fixtures";

const TEST_JWT = "test-jwt-value";
const CHOP_API_ORIGIN = "https://chop-api.test";

const REQUEST: TradePreviewRequest = {
  profileIndex: 0,
  symbol: "SOL",
  side: "long",
  orderType: "market",
  collateralUsd: "100",
  leverage: 2,
  limitPrice: null,
};

const INSTRUCTION: OrderInstruction = {
  kind: "open_market",
  profileIndex: 0,
  symbol: "SOL",
  slippageBps: 100,
  side: "long",
  collateralUsd: "100",
  leverage: 2,
  marketPrice: "140.27",
  limitPrice: null,
  quoteId: "q-test-1",
};

const CLIENT_ORDER_ID = "11111111-1111-4111-8111-111111111111";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_CHOP_API_URL", CHOP_API_ORIGIN);
  sessionStore.establish({
    wallet: TEST_WALLET,
    jwt: TEST_JWT,
    expiresAtSeconds: Math.floor(Date.now() / 1000) + 86_400,
  });
});

afterEach(() => {
  sessionStore.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("fetchTradePreview", () => {
  it("returns null without a session and sends nothing", async () => {
    sessionStore.clear();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(await fetchTradePreview(REQUEST)).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("names the wallet in the query and sends the JWT only as a bearer token", async () => {
    const fetchSpy = vi.fn<(input: string, init: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(jsonResponse(200, buildPreviewBody())),
    );
    vi.stubGlobal("fetch", fetchSpy);
    const result = await fetchTradePreview(REQUEST);
    expect(result?.ok).toBe(true);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toContain(`${CHOP_API_ORIGIN}/v1/trading/preview?`);
    expect(url).toContain(`wallet=${TEST_WALLET}`);
    expect(url).not.toContain(TEST_JWT);
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${TEST_JWT}`);
  });

  it("refuses a body that does not match the contract", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(jsonResponse(200, { ...buildPreviewBody(), fees: null })),
    );
    const result = await fetchTradePreview(REQUEST);
    expect(result).toMatchObject({ ok: false, failure: { kind: "invalid_response" } });
  });

  it("marks the session rejected on a session-ending 401", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        jsonResponse(401, { error: { code: "SESSION_INVALID", message: "Sign again." } }),
      ),
    );
    await fetchTradePreview(REQUEST);
    expect(sessionStore.getSnapshot()).toMatchObject({ status: "expired", reason: "rejected" });
  });

  it("keys requests by every input that changes the price", () => {
    expect(tradePreviewRequestKey(REQUEST)).not.toBe(
      tradePreviewRequestKey({ ...REQUEST, leverage: 3 }),
    );
    expect(tradePreviewRequestKey(REQUEST)).not.toBe(
      tradePreviewRequestKey({ ...REQUEST, side: "short" }),
    );
    expect(tradePreviewRequestKey(REQUEST)).toBe(tradePreviewRequestKey({ ...REQUEST }));
  });
});

describe("submitOrder", () => {
  it("posts chop-api's order body once, with the client order id", async () => {
    const fetchSpy = vi.fn<(input: string, init: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(
        jsonResponse(200, {
          outcome: "accepted",
          kind: "open_market",
          symbol: "SOL",
          resting: false,
          orderPda: "pda",
          signature: "sig",
          duplicate: false,
          closeFill: null,
          builderFeeBps: null,
          submittedAt: "2026-12-13T16:00:00.000Z",
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchSpy);
    const submission = await submitOrder(INSTRUCTION, CLIENT_ORDER_ID);
    expect(submission.kind).toBe("answered");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const init = fetchSpy.mock.calls[0]?.[1];
    expect(init?.method).toBe("POST");
    expect(typeof init?.body).toBe("string");
    expect(JSON.parse(typeof init?.body === "string" ? init.body : "null")).toEqual({
      wallet: TEST_WALLET,
      profileIndex: 0,
      symbol: "SOL",
      clientOrderId: CLIENT_ORDER_ID,
      slippageBps: 100,
      kind: "open_market",
      side: "long",
      collateralUsd: "100",
      leverage: 2,
      marketPrice: "140.27",
      quoteId: "q-test-1",
    });
  });

  it("reports a network failure as unknown and does not send again", async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    vi.stubGlobal("fetch", fetchSpy);
    const submission = await submitOrder(INSTRUCTION, CLIENT_ORDER_ID);
    expect(submission.kind).toBe("unknown");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("reports a proxy error page as unknown", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response("<html>Bad gateway</html>", { status: 502 })),
    );
    expect((await submitOrder(INSTRUCTION, CLIENT_ORDER_ID)).kind).toBe("unknown");
  });

  it("reports an unreadable 200 as unknown", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(jsonResponse(200, { outcome: "something else" })));
    expect((await submitOrder(INSTRUCTION, CLIENT_ORDER_ID)).kind).toBe("unknown");
  });

  it("reports chop-api's own refusals as not sent", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        jsonResponse(409, {
          error: { code: "ORDER_IN_FLIGHT", message: "Wait for its result first." },
        }),
      ),
    );
    expect(await submitOrder(INSTRUCTION, CLIENT_ORDER_ID)).toMatchObject({
      kind: "not_sent",
      failure: { code: "ORDER_IN_FLIGHT" },
    });
  });

  it("passes Imperial's unknown outcome through for a status check", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        jsonResponse(200, {
          outcome: "unknown",
          reason: "timeout",
          message: null,
          submittedAt: "2026-12-13T16:00:00.000Z",
        }),
      ),
    );
    expect(await submitOrder(INSTRUCTION, CLIENT_ORDER_ID)).toMatchObject({
      kind: "answered",
      result: { outcome: "unknown", reason: "timeout" },
    });
  });

  it("sends nothing without a session", async () => {
    sessionStore.clear();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(await submitOrder(INSTRUCTION, CLIENT_ORDER_ID)).toEqual({ kind: "signed_out" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("no auto-retry of orders (passdown 2.11)", () => {
  function sourceFiles(directory: string): string[] {
    return readdirSync(directory).flatMap((entry) => {
      const path = join(directory, entry);
      if (statSync(path).isDirectory()) {
        return sourceFiles(path);
      }
      return /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [path] : [];
    });
  }

  it("calls submitOrder from exactly one place in the application", () => {
    const sourceRoot = fileURLToPath(new URL("../..", import.meta.url));
    const callSites = sourceFiles(sourceRoot).flatMap((path) => {
      const matches = readFileSync(path, "utf8").match(/\bsubmitOrder\(/g) ?? [];
      return matches.map(() => path);
    });
    // One definition in trading-api.ts and one call in the ticket controller.
    expect(callSites.filter((path) => path.endsWith("trading-api.ts"))).toHaveLength(1);
    expect(callSites.filter((path) => !path.endsWith("trading-api.ts"))).toEqual([
      expect.stringMatching(/components\/trade\/order-ticket\/use-order-ticket\.ts$/),
    ]);
  });
});
