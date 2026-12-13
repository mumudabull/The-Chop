// File: packages/imperial-client/src/validators/funds.test.ts
// Purpose: checks the deposit and withdraw validators (T5) against real Imperial answers recorded on 2026-12-13
// (margin account, profiles) and against malformed input: a build-tx transaction that is not base64 or is longer
// than Solana allows, money fields that are missing (unknown, not zero), and profile indexes outside 0 to 5.

import { describe, expect, it } from "vitest";
import recordedFunds from "../test-support/recorded-funds-responses.json" with { type: "json" };
import {
  MAXIMUM_TRANSACTION_BASE64_LENGTH,
  armadaMarginWithdrawalSchema,
  buildDepositTxResponseSchema,
  profilesResponseSchema,
} from "./funds.js";

describe("buildDepositTxResponseSchema", () => {
  it("accepts a base64 transaction", () => {
    const transaction = Buffer.from(new Uint8Array(300).fill(7)).toString("base64");
    expect(buildDepositTxResponseSchema.parse({ transaction })).toEqual({ transaction });
  });

  it.each([
    ["an empty transaction", ""],
    ["text that is not base64", "not base64 at all!"],
    ["base64 with broken padding", "QUJD="],
    ["a transaction longer than Solana allows", "A".repeat(MAXIMUM_TRANSACTION_BASE64_LENGTH + 4)],
  ])("rejects %s", (_description, transaction) => {
    expect(buildDepositTxResponseSchema.safeParse({ transaction }).success).toBe(false);
  });

  it("rejects an answer without a transaction", () => {
    expect(buildDepositTxResponseSchema.safeParse({}).success).toBe(false);
  });
});

describe("armadaMarginWithdrawalSchema", () => {
  it("reads the recorded margin answer and drops the fields the dialog does not use", () => {
    const parsed = armadaMarginWithdrawalSchema.parse(recordedFunds.margin.body);
    expect(parsed).toEqual({
      collateralUsd: 0,
      effectiveCollateralUsd: 0,
      withdrawableNowUsd: 0,
      withdrawableTotalUsd: 0,
      heldProfitUsd: null,
      profitAvailableAt: null,
      profitFullyAvailableAt: null,
      arrivingEtaSecs: null,
      openPositions: 0,
      liquidationPending: false,
    });
    expect(Object.keys(parsed)).not.toContain("crossRules");
  });

  it("treats a missing money field as unknown (null), never as zero", () => {
    const parsed = armadaMarginWithdrawalSchema.parse({ collateralUsd: 12.5 });
    expect(parsed.collateralUsd).toBe(12.5);
    expect(parsed.withdrawableNowUsd).toBeNull();
    expect(parsed.effectiveCollateralUsd).toBeNull();
  });

  it("keeps held profit and its release times", () => {
    const parsed = armadaMarginWithdrawalSchema.parse({
      withdrawableNowUsd: 40,
      withdrawableTotalUsd: 55,
      heldProfitUsd: 15,
      profitAvailableAt: 1_765_650_000,
      profitFullyAvailableAt: 1_765_660_000,
      arrivingEtaSecs: 3_600,
    });
    expect(parsed).toMatchObject({
      heldProfitUsd: 15,
      profitAvailableAt: 1_765_650_000,
      profitFullyAvailableAt: 1_765_660_000,
      arrivingEtaSecs: 3_600,
    });
  });

  it.each([
    ["a money field sent as text", { withdrawableNowUsd: "12.00" }],
    ["a fractional release time", { profitAvailableAt: 1.5 }],
    ["a negative open position count", { openPositions: -1 }],
  ])("rejects %s", (_description, input) => {
    expect(armadaMarginWithdrawalSchema.safeParse(input).success).toBe(false);
  });
});

describe("profilesResponseSchema", () => {
  it("reads the six recorded profiles with their margin modes", () => {
    const parsed = profilesResponseSchema.parse(recordedFunds.profiles.body);
    expect(parsed.profiles.map((profile) => profile.profileIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(parsed.profiles.every((profile) => profile.marginMode === "isolated")).toBe(true);
    expect(parsed.profiles[0]?.name).toBeNull();
  });

  it("keeps a profile name when Imperial sends one", () => {
    const parsed = profilesResponseSchema.parse({
      profiles: [{ profileIndex: 2, marginMode: "unified", name: "Swing" }],
    });
    expect(parsed.profiles[0]).toEqual({ profileIndex: 2, marginMode: "unified", name: "Swing" });
  });

  it.each([
    ["a profile index above 5", [{ profileIndex: 6, marginMode: "isolated" }]],
    ["an empty margin mode", [{ profileIndex: 0, marginMode: "" }]],
    [
      "more than six profiles",
      Array.from({ length: 7 }, () => ({ profileIndex: 0, marginMode: "isolated" })),
    ],
  ])("rejects %s", (_description, profiles) => {
    expect(profilesResponseSchema.safeParse({ profiles }).success).toBe(false);
  });
});
