// File: apps/chop-api/src/funds/transfer-registry.test.ts
// Purpose: tests the in-memory record of built deposit and withdraw transactions (T5): a build is found only for its
// own wallet and only while fresh, a transaction can be marked submitted once, submitted transfers stay readable by
// signature for longer, and the per-wallet and global caps drop the oldest records first.

import { describe, expect, it } from "vitest";
import { TransferRegistry, type TransferMode } from "./transfer-registry.js";

const WALLET_A = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const WALLET_B = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";

function buildFields(fingerprint: string, wallet = WALLET_A, mode: TransferMode = "deposit") {
  return {
    wallet,
    mode,
    profileIndex: 0,
    amountBaseUnits: 1_000_000,
    messageFingerprint: fingerprint,
    recentBlockhash: "EETubP5AKHgjPAhzPAFcb8BAY1hMH639CWCFTqi3hq1k",
  };
}

function createClock(start = 1_765_600_000_000) {
  let now = start;
  return {
    now: () => now,
    advance: (milliseconds: number) => {
      now += milliseconds;
    },
  };
}

describe("TransferRegistry", () => {
  it("finds a fresh build for its own wallet only", () => {
    const clock = createClock();
    const registry = new TransferRegistry({ now: clock.now });
    const submitBefore = registry.recordBuild(buildFields("message-1"));

    expect(submitBefore).toBe(clock.now() + 3 * 60_000);
    expect(registry.findBuild("message-1", WALLET_A)?.mode).toBe("deposit");
    expect(registry.findBuild("message-1", WALLET_B)).toBeNull();
    expect(registry.findBuild("message-2", WALLET_A)).toBeNull();
  });

  it("forgets an unsubmitted build once it is too old to submit", () => {
    const clock = createClock();
    const registry = new TransferRegistry({
      now: clock.now,
      unsubmittedLifetimeMilliseconds: 1_000,
    });
    registry.recordBuild(buildFields("message-1"));
    clock.advance(999);
    expect(registry.findBuild("message-1", WALLET_A)).not.toBeNull();
    clock.advance(1);
    expect(registry.findBuild("message-1", WALLET_A)).toBeNull();
  });

  it("marks a build submitted once and keeps it readable by signature", () => {
    const clock = createClock();
    const registry = new TransferRegistry({
      now: clock.now,
      unsubmittedLifetimeMilliseconds: 1_000,
      submittedLifetimeMilliseconds: 10_000,
    });
    registry.recordBuild(buildFields("message-1"));
    const record = registry.findBuild("message-1", WALLET_A);
    if (record === null) {
      throw new Error("expected the build");
    }

    expect(registry.markSubmitted(record, "signature-1")).toBe(true);
    expect(registry.markSubmitted(record, "signature-1")).toBe(false);
    expect(registry.findSubmitted("signature-1", WALLET_A)).toBe(record);
    expect(registry.findSubmitted("signature-1", WALLET_B)).toBeNull();

    // Past the unsubmitted lifetime but inside the submitted one: still readable.
    clock.advance(5_000);
    expect(registry.findSubmitted("signature-1", WALLET_A)).toBe(record);
    clock.advance(5_000);
    expect(registry.findSubmitted("signature-1", WALLET_A)).toBeNull();
    expect(registry.size).toBe(0);
  });

  it("keeps at most the configured open builds per wallet, dropping the oldest", () => {
    const registry = new TransferRegistry({
      now: createClock().now,
      maximumOpenBuildsPerWallet: 2,
    });
    registry.recordBuild(buildFields("message-1"));
    registry.recordBuild(buildFields("message-2"));
    registry.recordBuild(buildFields("message-3"));
    registry.recordBuild(buildFields("other-wallet", WALLET_B));

    expect(registry.findBuild("message-1", WALLET_A)).toBeNull();
    expect(registry.findBuild("message-2", WALLET_A)).not.toBeNull();
    expect(registry.findBuild("message-3", WALLET_A)).not.toBeNull();
    expect(registry.findBuild("other-wallet", WALLET_B)).not.toBeNull();
  });

  it("does not count submitted transfers against the open build cap", () => {
    const registry = new TransferRegistry({
      now: createClock().now,
      maximumOpenBuildsPerWallet: 1,
    });
    registry.recordBuild(buildFields("message-1"));
    const record = registry.findBuild("message-1", WALLET_A);
    if (record === null) {
      throw new Error("expected the build");
    }
    registry.markSubmitted(record, "signature-1");
    registry.recordBuild(buildFields("message-2"));

    expect(registry.findSubmitted("signature-1", WALLET_A)).not.toBeNull();
    expect(registry.findBuild("message-2", WALLET_A)).not.toBeNull();
  });

  it("drops the oldest records when the global cap is reached", () => {
    const registry = new TransferRegistry({ now: createClock().now, maximumRecords: 2 });
    registry.recordBuild(buildFields("message-1", WALLET_A));
    registry.recordBuild(buildFields("message-2", WALLET_B));
    registry.recordBuild(buildFields("message-3", WALLET_B, "withdraw"));

    expect(registry.size).toBe(2);
    expect(registry.findBuild("message-1", WALLET_A)).toBeNull();
    expect(registry.findBuild("message-3", WALLET_B)?.mode).toBe("withdraw");
  });
});
