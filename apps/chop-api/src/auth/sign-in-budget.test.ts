// File: apps/chop-api/src/auth/sign-in-budget.test.ts
// Purpose: unit tests for the global sign-in budget: slots inside one minute, the wait it reports, and recovery
// once the window slides.

import { describe, expect, it } from "vitest";
import { SignInBudget } from "./sign-in-budget.js";

describe("SignInBudget", () => {
  it("grants up to the limit within a minute, then reports the wait", () => {
    let now = 1_000_000;
    const budget = new SignInBudget(2, () => now);

    expect(budget.tryTake()).toBeNull();
    now += 10_000;
    expect(budget.tryTake()).toBeNull();
    now += 5_000;
    // The first slot frees 60 s after it was taken: 45 s from now.
    expect(budget.tryTake()).toBe(45);

    now += 45_000;
    expect(budget.tryTake()).toBeNull();
  });

  it("refuses a limit that is not a positive integer", () => {
    expect(() => new SignInBudget(0, Date.now)).toThrow(RangeError);
    expect(() => new SignInBudget(1.5, Date.now)).toThrow(RangeError);
  });
});
