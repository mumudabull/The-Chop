// File: apps/chop-api/src/trading/builder-fee-status.test.ts
// Purpose: checks that the builder fee turns on only when Imperial reports the configured code active at exactly the
// configured rate, and fails closed otherwise: no code configured, unknown code (404 as seen live), deactivated code,
// a different rate, or Imperial unreachable. Also proves the code never appears in a log line.

import { ImperialClient, type FetchImplementation } from "@the-chop/imperial-client";
import { afterEach, describe, expect, it } from "vitest";
import { jsonResponse } from "../test-support/fake-imperial.js";
import { BuilderFeeVerifier, type BuilderFeeLogger } from "./builder-fee-status.js";

const CODE = "CHOPTESTCODE";

function summary(overrides: Record<string, unknown> = {}) {
  return {
    code: CODE,
    builderName: "The Chop",
    feeBps: 2,
    feeRate1e6: 200,
    active: true,
    accruedUsdcBase: 0,
    paidUsdcBase: 0,
    claimableUsdcBase: 0,
    payouts: [],
    ...overrides,
  };
}

function capturingLogger(lines: string[]): BuilderFeeLogger {
  const write = (details: object, message: string): void => {
    lines.push(`${message} ${JSON.stringify(details)}`);
  };
  return { info: write, warn: write, error: write };
}

describe("BuilderFeeVerifier", () => {
  const verifiers: BuilderFeeVerifier[] = [];

  afterEach(() => {
    for (const verifier of verifiers) {
      verifier.stop();
    }
    verifiers.length = 0;
  });

  function create(
    answer: () => Response | Promise<Response>,
    options: { code?: string | null; expectedFeeBps?: number | null; lines?: string[] } = {},
  ) {
    const requestedUrls: URL[] = [];
    const fetchImplementation: FetchImplementation = async (input) => {
      requestedUrls.push(input);
      return answer();
    };
    const client = new ImperialClient({
      baseUrl: "http://127.0.0.1:9",
      fetch: fetchImplementation,
      retryPolicy: { maxRetries: 0 },
    });
    const verifier = new BuilderFeeVerifier({
      source: client,
      builderCode: options.code === undefined ? CODE : options.code,
      expectedFeeBps: options.expectedFeeBps === undefined ? 2 : options.expectedFeeBps,
      logger: capturingLogger(options.lines ?? []),
    });
    verifiers.push(verifier);
    return { verifier, requestedUrls };
  }

  it("is inactive with reason not_configured when no code is set, and never calls Imperial", async () => {
    const { verifier, requestedUrls } = create(() => jsonResponse(200, summary()), {
      code: null,
      expectedFeeBps: null,
    });
    verifier.start();
    await verifier.verifyNow();
    expect(verifier.getState()).toEqual({ status: "inactive", reason: "not_configured" });
    expect(verifier.getActiveCode()).toBeNull();
    expect(requestedUrls).toHaveLength(0);
  });

  it("starts as verifying, then turns active when Imperial confirms the code and rate", async () => {
    const { verifier, requestedUrls } = create(() => jsonResponse(200, summary()));
    expect(verifier.getState()).toEqual({ status: "inactive", reason: "verifying" });
    await verifier.verifyNow();
    expect(verifier.getState()).toMatchObject({ status: "active", feeBps: 2 });
    expect(verifier.getActiveCode()).toEqual({ code: CODE, feeBps: 2 });
    expect(requestedUrls[0]?.pathname).toBe("/api/v1/mobile/builder/summary");
    expect(requestedUrls[0]?.searchParams.get("code")).toBe(CODE);
  });

  it.each([
    [
      "an unknown code (404)",
      () => jsonResponse(404, { error: "Unknown builder code" }),
      "unknown_code",
    ],
    ["a deactivated code", () => jsonResponse(200, summary({ active: false })), "deactivated"],
    [
      "a different rate",
      () => jsonResponse(200, summary({ feeBps: 3, feeRate1e6: 300 })),
      "rate_mismatch",
    ],
    ["Imperial failing", () => jsonResponse(503, { error: "down" }), "unverified"],
  ])("fails closed on %s", async (_description, answer, reason) => {
    const { verifier } = create(answer);
    await verifier.verifyNow();
    expect(verifier.getState()).toEqual({ status: "inactive", reason });
    expect(verifier.getActiveCode()).toBeNull();
  });

  it("goes back to inactive when a later check finds the code deactivated", async () => {
    let active = true;
    const { verifier } = create(() => jsonResponse(200, summary({ active })));
    await verifier.verifyNow();
    expect(verifier.getActiveCode()).not.toBeNull();
    active = false;
    await verifier.verifyNow();
    expect(verifier.getActiveCode()).toBeNull();
  });

  it("never writes the code into a log line", async () => {
    const lines: string[] = [];
    const { verifier } = create(() => jsonResponse(200, summary({ feeBps: 5 })), { lines });
    await verifier.verifyNow();
    const second = create(() => jsonResponse(404, { error: "Unknown builder code" }), { lines });
    await second.verifier.verifyNow();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toContain(CODE);
  });
});
