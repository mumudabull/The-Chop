// File: apps/web/src/lib/session/session-store.test.ts
// Purpose: unit tests for the memory-only session store: snapshots never carry the JWT, expiry by timer and by
// check (with the safety margin and long waits re-armed past setTimeout's limit), rejection keeps the wallet for
// re-signing, and clear hands back what is needed to revoke.

import { describe, expect, it } from "vitest";
import {
  MemorySessionStore,
  SESSION_EXPIRY_MARGIN_MILLISECONDS,
  shortenAddress,
  type SessionClock,
} from "./session-store";

const WALLET = "J1B5P6LeXPDLpsTKY8w7TXFW7zPN7r5MQzBePMNofD6A";
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJ3YWxsZXQiOiJ0ZXN0In0.bm90LXJlYWw";

/** A manual clock: timers fire only when the test advances time. */
function createManualClock(start: number) {
  let now = start;
  const timers: { fireAt: number; callback: () => void; cancelled: boolean }[] = [];
  const clock: SessionClock = {
    now: () => now,
    setTimer: (callback, delay) => {
      const timer = { fireAt: now + delay, callback, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  };
  return {
    clock,
    pendingTimers: () => timers.filter((timer) => !timer.cancelled && timer.fireAt > now).length,
    advance(milliseconds: number) {
      const target = now + milliseconds;
      for (;;) {
        const next = timers
          .filter((timer) => !timer.cancelled && timer.fireAt <= target)
          .sort((left, right) => left.fireAt - right.fireAt)[0];
        if (next === undefined) {
          break;
        }
        next.cancelled = true;
        now = next.fireAt;
        next.callback();
      }
      now = target;
    },
  };
}

const START = Date.parse("2026-12-13T14:00:00.000Z");

describe("MemorySessionStore", () => {
  it("starts signed out, on the server and in the browser", () => {
    const store = new MemorySessionStore(createManualClock(START).clock);
    expect(store.getSnapshot()).toEqual({ status: "signed_out" });
    expect(store.getServerSnapshot()).toEqual({ status: "signed_out" });
    expect(store.readAuthorization()).toBeNull();
  });

  it("keeps the JWT out of every snapshot and hands it out only through readAuthorization", () => {
    const store = new MemorySessionStore(createManualClock(START).clock);
    const notifications: number[] = [];
    store.subscribe(() => notifications.push(1));

    store.establish({ wallet: WALLET, jwt: JWT, expiresAtSeconds: START / 1000 + 3600 });

    expect(store.getSnapshot()).toEqual({
      status: "signed_in",
      wallet: WALLET,
      expiresAtMilliseconds: START + 3_600_000,
    });
    expect(JSON.stringify(store.getSnapshot())).not.toContain(JWT);
    expect(JSON.stringify(store)).not.toContain(JWT);
    expect(Object.values(store)).not.toContain(JWT);
    expect(store.readAuthorization()).toEqual({ wallet: WALLET, jwt: JWT });
    expect(notifications).toHaveLength(1);
  });

  it("expires by timer a margin before Imperial's expiry and drops the JWT", () => {
    const manual = createManualClock(START);
    const store = new MemorySessionStore(manual.clock);
    store.establish({ wallet: WALLET, jwt: JWT, expiresAtSeconds: START / 1000 + 600 });

    manual.advance(600_000 - SESSION_EXPIRY_MARGIN_MILLISECONDS - 1);
    expect(store.getSnapshot().status).toBe("signed_in");
    manual.advance(1);
    expect(store.getSnapshot()).toEqual({ status: "expired", wallet: WALLET, reason: "expired" });
    expect(store.readAuthorization()).toBeNull();
  });

  it("re-arms waits longer than setTimeout can hold (Imperial issues 30-day JWTs)", () => {
    const manual = createManualClock(START);
    const store = new MemorySessionStore(manual.clock);
    const thirtyDaysSeconds = 30 * 24 * 3600;
    store.establish({
      wallet: WALLET,
      jwt: JWT,
      expiresAtSeconds: START / 1000 + thirtyDaysSeconds,
    });

    manual.advance(25 * 24 * 3600 * 1000);
    expect(store.getSnapshot().status).toBe("signed_in");
    expect(manual.pendingTimers()).toBe(1);
    manual.advance(5 * 24 * 3600 * 1000);
    expect(store.getSnapshot().status).toBe("expired");
  });

  it("expires on checkExpiry even if the timer was throttled", () => {
    let now = START;
    const store = new MemorySessionStore({ now: () => now, setTimer: () => () => undefined });
    store.establish({ wallet: WALLET, jwt: JWT, expiresAtSeconds: START / 1000 + 120 });
    now += 120_000;
    store.checkExpiry();
    expect(store.getSnapshot().status).toBe("expired");
  });

  it("treats an already expired session as expired immediately", () => {
    const store = new MemorySessionStore(createManualClock(START).clock);
    store.establish({ wallet: WALLET, jwt: JWT, expiresAtSeconds: START / 1000 + 30 });
    expect(store.getSnapshot()).toEqual({ status: "expired", wallet: WALLET, reason: "expired" });
  });

  it("marks a rejected session only for the matching wallet", () => {
    const store = new MemorySessionStore(createManualClock(START).clock);
    store.establish({ wallet: WALLET, jwt: JWT, expiresAtSeconds: START / 1000 + 3600 });

    store.markRejected("SomeOtherWallet1111111111111111111111111111");
    expect(store.getSnapshot().status).toBe("signed_in");
    store.markRejected(WALLET);
    expect(store.getSnapshot()).toEqual({ status: "expired", wallet: WALLET, reason: "rejected" });
    expect(store.readAuthorization()).toBeNull();
  });

  it("clear forgets everything and returns the held authorization once, for revoking", () => {
    const manual = createManualClock(START);
    const store = new MemorySessionStore(manual.clock);
    store.establish({ wallet: WALLET, jwt: JWT, expiresAtSeconds: START / 1000 + 3600 });

    expect(store.clear()).toEqual({ wallet: WALLET, jwt: JWT });
    expect(store.getSnapshot()).toEqual({ status: "signed_out" });
    expect(store.clear()).toBeNull();
    expect(manual.pendingTimers()).toBe(0);
  });

  it("refuses a malformed expiry", () => {
    const store = new MemorySessionStore(createManualClock(START).clock);
    expect(() => {
      store.establish({ wallet: WALLET, jwt: JWT, expiresAtSeconds: 1.5 });
    }).toThrow(RangeError);
    expect(() => {
      store.establish({ wallet: WALLET, jwt: JWT, expiresAtSeconds: 0 });
    }).toThrow(RangeError);
  });
});

describe("shortenAddress", () => {
  it("keeps the first and last four characters", () => {
    expect(shortenAddress(WALLET)).toBe("J1B5…fD6A");
    expect(shortenAddress("short")).toBe("short");
  });
});
