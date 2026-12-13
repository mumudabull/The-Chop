// File: apps/web/src/lib/market-list/market-status.test.ts
// Purpose: checks the Status column rules: halt, planned maintenance, backup liquidity and reduce-only labels in
// severity order, the limited-fills note for warehoused halts, stale answers, and the clear / checking / not checked
// summaries when no label applies. Nothing ever reports a market as open or closed.

import { describe, expect, it } from "vitest";
import { describeMarketStatus } from "./market-status";
import { buildHalt } from "./market-list-test-support";

describe("market status", () => {
  it("reports not checked when no halt answer exists", () => {
    expect(describeMarketStatus({ reduceOnly: false }, undefined)).toEqual({
      labels: [],
      isHaltWithLimitedFills: false,
      haltCheck: "not_checked",
      isStaleHaltAnswer: false,
    });
    expect(
      describeMarketStatus({ reduceOnly: false }, { state: "checking", halt: null }).haltCheck,
    ).toBe("checking");
    expect(
      describeMarketStatus({ reduceOnly: false }, { state: "unavailable", halt: null }).haltCheck,
    ).toBe("not_checked");
  });

  it("reports clear when Imperial says the market is not halted", () => {
    const view = describeMarketStatus(
      { reduceOnly: false },
      { state: "known", halt: buildHalt("BTC") },
    );
    expect(view.labels).toEqual([]);
    expect(view.haltCheck).toBe("clear");
  });

  it("orders labels by severity and keeps reduce-only from the market list", () => {
    const view = describeMarketStatus(
      { reduceOnly: true },
      {
        state: "known",
        halt: buildHalt("SPY", { halted: true, failover: true, warehoused: true }),
      },
    );
    expect(view.labels).toEqual(["halted", "backup_liquidity", "reduce_only"]);
    expect(view.isHaltWithLimitedFills).toBe(true);
  });

  it("shows an announced halt that has not started as maintenance", () => {
    const view = describeMarketStatus(
      { reduceOnly: false },
      { state: "known", halt: buildHalt("XAU", { planned: true }) },
    );
    expect(view.labels).toEqual(["maintenance"]);
  });

  it("shows reduce-only even before the halt check", () => {
    expect(describeMarketStatus({ reduceOnly: true }, undefined).labels).toEqual(["reduce_only"]);
  });

  it("flags an earlier answer served stale", () => {
    expect(
      describeMarketStatus(
        { reduceOnly: false },
        { state: "known", halt: buildHalt("BTC", { stale: true }) },
      ).isStaleHaltAnswer,
    ).toBe(true);
  });
});
