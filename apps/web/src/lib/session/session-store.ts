// File: apps/web/src/lib/session/session-store.ts
// Purpose: the memory-only Imperial session store (T4). The JWT lives in one private class field of one object in
// this page's JavaScript heap: never in localStorage, sessionStorage, cookies, IndexedDB, the Cache API, the URL or
// React state, so a reload or a closed tab ends the session (passdown 2.1 and 2.4 e). Components read a snapshot
// that carries the wallet and expiry but never the JWT; only `readAuthorization` hands it out, to put in an
// Authorization header. Expiry is tracked with a timer plus a check whenever the tab becomes visible again,
// because browsers throttle timers in background tabs.

/** What components may see. The JWT is deliberately not part of any snapshot. */
export type SessionSnapshot =
  | { readonly status: "signed_out" }
  | {
      readonly status: "signed_in";
      readonly wallet: string;
      /** Unix milliseconds when Imperial's JWT expires. */
      readonly expiresAtMilliseconds: number;
    }
  | {
      readonly status: "expired";
      readonly wallet: string;
      /** `expired`: reached expiresAt. `rejected`: chop-api or Imperial refused the JWT before then. */
      readonly reason: "expired" | "rejected";
    };

export interface SessionAuthorization {
  readonly wallet: string;
  readonly jwt: string;
}

export interface EstablishSessionInput {
  readonly wallet: string;
  readonly jwt: string;
  /** Unix seconds, as Imperial's /mobile/exchange returns it. */
  readonly expiresAtSeconds: number;
}

/**
 * The session is treated as over this long before Imperial's expiry, so a request sent just before expiry cannot
 * arrive after it. Imperial issued 30-day JWTs in a live check on 2026-12-13, so the margin costs nothing.
 */
export const SESSION_EXPIRY_MARGIN_MILLISECONDS = 60_000;

/** setTimeout holds at most 2^31 - 1 ms (about 24.8 days); longer waits are re-armed in steps. */
const MAXIMUM_TIMER_DELAY_MILLISECONDS = 2_147_483_647;

const SIGNED_OUT: SessionSnapshot = Object.freeze({ status: "signed_out" });

type Listener = () => void;

export interface SessionClock {
  readonly now: () => number;
  readonly setTimer: (callback: () => void, delayMilliseconds: number) => () => void;
}

const BROWSER_CLOCK: SessionClock = {
  now: () => Date.now(),
  setTimer: (callback, delayMilliseconds) => {
    const handle = setTimeout(callback, delayMilliseconds);
    return () => {
      clearTimeout(handle);
    };
  },
};

export class MemorySessionStore {
  /** The only reference to the JWT. A private field cannot be read from outside this class, even by devtools code. */
  #jwt: string | null = null;
  #snapshot: SessionSnapshot = SIGNED_OUT;
  #cancelExpiryTimer: (() => void) | null = null;
  readonly #listeners = new Set<Listener>();
  readonly #clock: SessionClock;

  constructor(clock: SessionClock = BROWSER_CLOCK) {
    this.#clock = clock;
  }

  /** For useSyncExternalStore. Returns an unsubscribe function. */
  readonly subscribe = (listener: Listener): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** For useSyncExternalStore. The same object is returned until the session changes. */
  readonly getSnapshot = (): SessionSnapshot => this.#snapshot;

  /** Server rendering always sees a signed-out page: a session can only exist in a browser tab. */
  readonly getServerSnapshot = (): SessionSnapshot => SIGNED_OUT;

  /** Starts a session from a completed sign-in. Replaces any earlier session. */
  establish(input: EstablishSessionInput): void {
    if (!Number.isInteger(input.expiresAtSeconds) || input.expiresAtSeconds <= 0) {
      throw new RangeError("expiresAtSeconds must be a positive whole number of seconds");
    }
    const expiresAtMilliseconds = input.expiresAtSeconds * 1000;
    this.#jwt = input.jwt;
    this.#publish({ status: "signed_in", wallet: input.wallet, expiresAtMilliseconds });
    this.#armExpiryTimer(expiresAtMilliseconds);
    this.checkExpiry();
  }

  /**
   * The JWT and its wallet, for one Authorization header, or null when there is no usable session. Callers must
   * not keep the returned value beyond the request they make with it.
   */
  readAuthorization(): SessionAuthorization | null {
    this.checkExpiry();
    const snapshot = this.#snapshot;
    if (snapshot.status !== "signed_in" || this.#jwt === null) {
      return null;
    }
    return { wallet: snapshot.wallet, jwt: this.#jwt };
  }

  /**
   * Ends the session because chop-api or Imperial refused it (HTTP 401). The JWT is dropped; the wallet is kept so
   * the re-sign sheet can ask the same wallet to sign again. Only acts if `wallet` is the current session's.
   */
  markRejected(wallet: string): void {
    const snapshot = this.#snapshot;
    if (snapshot.status === "signed_in" && snapshot.wallet === wallet) {
      this.#expire("rejected");
    }
  }

  /** Expires the session if its time has passed. Safe to call at any time (focus, visibility, before requests). */
  checkExpiry(): void {
    const snapshot = this.#snapshot;
    if (
      snapshot.status === "signed_in" &&
      this.#clock.now() >= snapshot.expiresAtMilliseconds - SESSION_EXPIRY_MARGIN_MILLISECONDS
    ) {
      this.#expire("expired");
    }
  }

  /** Signs out locally: forgets the JWT and the wallet. Returns the authorization it held, for a revoke call. */
  clear(): SessionAuthorization | null {
    const snapshot = this.#snapshot;
    const held =
      snapshot.status === "signed_in" && this.#jwt !== null
        ? { wallet: snapshot.wallet, jwt: this.#jwt }
        : null;
    this.#jwt = null;
    this.#stopExpiryTimer();
    this.#publish(SIGNED_OUT);
    return held;
  }

  #expire(reason: "expired" | "rejected"): void {
    const snapshot = this.#snapshot;
    if (snapshot.status !== "signed_in") {
      return;
    }
    this.#jwt = null;
    this.#stopExpiryTimer();
    this.#publish({ status: "expired", wallet: snapshot.wallet, reason });
  }

  #armExpiryTimer(expiresAtMilliseconds: number): void {
    this.#stopExpiryTimer();
    const fireAt = expiresAtMilliseconds - SESSION_EXPIRY_MARGIN_MILLISECONDS;
    const delay = Math.max(0, fireAt - this.#clock.now());
    this.#cancelExpiryTimer = this.#clock.setTimer(
      () => {
        this.#cancelExpiryTimer = null;
        if (this.#clock.now() >= fireAt) {
          this.checkExpiry();
        } else {
          // The wait was longer than one timer can hold; wait again for the rest.
          this.#armExpiryTimer(expiresAtMilliseconds);
        }
      },
      Math.min(delay, MAXIMUM_TIMER_DELAY_MILLISECONDS),
    );
  }

  #stopExpiryTimer(): void {
    this.#cancelExpiryTimer?.();
    this.#cancelExpiryTimer = null;
  }

  #publish(next: SessionSnapshot): void {
    this.#snapshot = next;
    for (const listener of this.#listeners) {
      listener();
    }
  }
}

/** The one session store of this tab. Module state, so it exists only in this page's memory. */
export const sessionStore = new MemorySessionStore();

/** Short form of a wallet address for buttons: first 4 and last 4 characters. */
export function shortenAddress(address: string): string {
  return address.length <= 10 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}
