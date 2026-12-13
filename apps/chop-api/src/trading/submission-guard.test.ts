// File: apps/chop-api/src/trading/submission-guard.test.ts
// Purpose: checks the double-fill guard: one order in flight per wallet and profile, each clientOrderId accepted once
// (even after the first submission finished), separate profiles and wallets independent, and ids forgotten after
// their memory window.

import { describe, expect, it } from "vitest";
import { OrderSubmissionGuard } from "./submission-guard.js";

const WALLET = "J1B5P6LeXPDLpsTKY8w7TXFW7zPN7r5MQzBePMNofD6A";
const OTHER_WALLET = "7Go9xMySK6w9LJEYpsY44oUo2coEou1rV4tJ4MkgnXP";

describe("OrderSubmissionGuard", () => {
  it("refuses a second order on the same profile while the first is in flight", () => {
    const guard = new OrderSubmissionGuard();
    const first = guard.begin(WALLET, 0, "11111111-1111-4111-8111-111111111111");
    expect(first.status).toBe("started");
    expect(guard.begin(WALLET, 0, "22222222-2222-4222-8222-222222222222").status).toBe("in_flight");
    expect(guard.begin(WALLET, 1, "33333333-3333-4333-8333-333333333333").status).toBe("started");
    expect(guard.begin(OTHER_WALLET, 0, "44444444-4444-4444-8444-444444444444").status).toBe(
      "started",
    );
    if (first.status === "started") {
      first.release();
    }
    expect(guard.begin(WALLET, 0, "55555555-5555-4555-8555-555555555555").status).toBe("started");
  });

  it("never accepts the same clientOrderId twice, even after the first finished", () => {
    const guard = new OrderSubmissionGuard();
    const id = "66666666-6666-4666-8666-666666666666";
    const first = guard.begin(WALLET, 0, id);
    if (first.status === "started") {
      first.release();
      first.release();
    }
    expect(guard.begin(WALLET, 0, id).status).toBe("duplicate");
    expect(guard.begin(WALLET, 2, id).status).toBe("duplicate");
  });

  it("forgets ids after fifteen minutes", () => {
    let clock = 1_000_000;
    const guard = new OrderSubmissionGuard(() => clock);
    const id = "77777777-7777-4777-8777-777777777777";
    const first = guard.begin(WALLET, 0, id);
    if (first.status === "started") {
      first.release();
    }
    clock += 15 * 60_000 + 1;
    expect(guard.begin(WALLET, 0, id).status).toBe("started");
  });
});
