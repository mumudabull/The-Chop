// File: apps/chop-api/src/trading/submission-guard.ts
// Purpose: double-fill protection in front of POST /mobile/orders. Two rules, both in memory: one order at a time
// per wallet and profile (a second press while the first is still with Imperial is refused, not queued), and each
// `clientOrderId` the browser generates for a press of Confirm is accepted once (a replayed request is refused, not
// re-sent). Neither rule ever sends anything to Imperial; they only stop chop-api from sending twice.
// [Assumption] One chop-api process (T13 plan); several processes would need a shared store for these keys.

/** How long a used clientOrderId is remembered. Longer than any order can take, including its status check. */
const CLIENT_ORDER_ID_MEMORY_MILLISECONDS = 15 * 60_000;
/** Upper bound on remembered ids, so a flood of junk ids cannot grow memory without limit. Oldest go first. */
const MAXIMUM_REMEMBERED_CLIENT_ORDER_IDS = 50_000;

export type SubmissionStart =
  | { readonly status: "started"; readonly release: () => void }
  | { readonly status: "in_flight" }
  | { readonly status: "duplicate" };

export class OrderSubmissionGuard {
  private readonly inFlightAccounts = new Set<string>();
  /** clientOrderId (scoped by wallet) to the time it was first used. Map keeps insertion order for eviction. */
  private readonly usedClientOrderIds = new Map<string, number>();

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * Claims the wallet and profile for one submission. The caller must call `release` once Imperial has answered
   * (or the outcome became unknown), whatever the result.
   */
  begin(wallet: string, profileIndex: number, clientOrderId: string): SubmissionStart {
    this.forgetExpired();
    const clientKey = `${wallet}:${clientOrderId}`;
    if (this.usedClientOrderIds.has(clientKey)) {
      return { status: "duplicate" };
    }
    const accountKey = `${wallet}:${String(profileIndex)}`;
    if (this.inFlightAccounts.has(accountKey)) {
      return { status: "in_flight" };
    }

    this.usedClientOrderIds.set(clientKey, this.now());
    while (this.usedClientOrderIds.size > MAXIMUM_REMEMBERED_CLIENT_ORDER_IDS) {
      const oldestKey = this.usedClientOrderIds.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.usedClientOrderIds.delete(oldestKey);
    }
    this.inFlightAccounts.add(accountKey);

    let released = false;
    return {
      status: "started",
      release: () => {
        if (!released) {
          released = true;
          this.inFlightAccounts.delete(accountKey);
        }
      },
    };
  }

  private forgetExpired(): void {
    const cutoff = this.now() - CLIENT_ORDER_ID_MEMORY_MILLISECONDS;
    for (const [key, usedAt] of this.usedClientOrderIds) {
      if (usedAt >= cutoff) {
        // Insertion order is time order, so everything after this entry is newer.
        break;
      }
      this.usedClientOrderIds.delete(key);
    }
  }
}
