// File: apps/chop-api/src/funds/transfer-registry.ts
// Purpose: the in-memory record of deposit and withdraw transactions chop-api has built (T5). chop-api submits a
// signed transaction only if it built that exact message for that wallet within the last few minutes, so the submit
// route can never be used to relay arbitrary transactions through chop-api's RPC. Each record also remembers whether
// it was already submitted, so a second submit of the same transaction is answered from the record instead of being
// sent again (no automatic or accidental resend of a fund-moving transaction), and keeps the blockhash so the status
// route can tell "still pending" from "expired, never landed". Nothing here holds keys, JWTs or signatures from the
// user beyond the transaction id. [Assumption] one chop-api process (as in server.ts); several processes would need
// a shared store.

export type TransferMode = "deposit" | "withdraw";

export interface TransferRecord {
  readonly wallet: string;
  readonly mode: TransferMode;
  readonly profileIndex: number;
  readonly amountBaseUnits: number;
  /** SHA-256 of the built message; see messageFingerprint in solana-transaction.ts. */
  readonly messageFingerprint: string;
  readonly recentBlockhash: string;
  readonly builtAtMilliseconds: number;
  /** Set once the transaction has been handed to the RPC (successfully or with an unknown outcome). */
  submittedSignature: string | null;
  submittedAtMilliseconds: number | null;
}

export interface TransferRegistryOptions {
  readonly now: () => number;
  /** How long an unsubmitted build may still be submitted. Longer than a blockhash lives (about 60 to 90 s). */
  readonly unsubmittedLifetimeMilliseconds?: number;
  /** How long a submitted transfer stays readable by the status route. */
  readonly submittedLifetimeMilliseconds?: number;
  /** Most open builds one wallet may hold; older ones are dropped first. */
  readonly maximumOpenBuildsPerWallet?: number;
  /** Most records across all wallets; the oldest are dropped first. */
  readonly maximumRecords?: number;
}

export const DEFAULT_UNSUBMITTED_LIFETIME_MILLISECONDS = 3 * 60_000;
export const DEFAULT_SUBMITTED_LIFETIME_MILLISECONDS = 30 * 60_000;
const DEFAULT_MAXIMUM_OPEN_BUILDS_PER_WALLET = 5;
const DEFAULT_MAXIMUM_RECORDS = 20_000;

export class TransferRegistry {
  /** Keyed by message fingerprint. Map iteration order is insertion order, which makes eviction oldest-first. */
  readonly #records = new Map<string, TransferRecord>();
  /** Submitted transaction signature to message fingerprint, so status reads do not scan every record. */
  readonly #fingerprintsBySignature = new Map<string, string>();
  readonly #now: () => number;
  readonly #unsubmittedLifetimeMilliseconds: number;
  readonly #submittedLifetimeMilliseconds: number;
  readonly #maximumOpenBuildsPerWallet: number;
  readonly #maximumRecords: number;

  constructor(options: TransferRegistryOptions) {
    this.#now = options.now;
    this.#unsubmittedLifetimeMilliseconds =
      options.unsubmittedLifetimeMilliseconds ?? DEFAULT_UNSUBMITTED_LIFETIME_MILLISECONDS;
    this.#submittedLifetimeMilliseconds =
      options.submittedLifetimeMilliseconds ?? DEFAULT_SUBMITTED_LIFETIME_MILLISECONDS;
    this.#maximumOpenBuildsPerWallet =
      options.maximumOpenBuildsPerWallet ?? DEFAULT_MAXIMUM_OPEN_BUILDS_PER_WALLET;
    this.#maximumRecords = options.maximumRecords ?? DEFAULT_MAXIMUM_RECORDS;
  }

  /** Records a freshly built transaction. Returns when it stops being submittable (Unix milliseconds). */
  recordBuild(
    build: Omit<
      TransferRecord,
      "builtAtMilliseconds" | "submittedSignature" | "submittedAtMilliseconds"
    >,
  ): number {
    this.#prune();
    const builtAtMilliseconds = this.#now();
    // The same message can only come back if Imperial rebuilt identical bytes; the newer build replaces it.
    this.#delete(build.messageFingerprint);

    const openBuildsForWallet = [...this.#records.entries()].filter(
      ([, record]) => record.wallet === build.wallet && record.submittedSignature === null,
    );
    const excess = openBuildsForWallet.length - (this.#maximumOpenBuildsPerWallet - 1);
    for (const [fingerprint] of openBuildsForWallet.slice(0, Math.max(0, excess))) {
      this.#delete(fingerprint);
    }
    while (this.#records.size >= this.#maximumRecords) {
      const oldestFingerprint = this.#records.keys().next().value;
      if (oldestFingerprint === undefined) {
        break;
      }
      this.#delete(oldestFingerprint);
    }

    this.#records.set(build.messageFingerprint, {
      ...build,
      builtAtMilliseconds,
      submittedSignature: null,
      submittedAtMilliseconds: null,
    });
    return builtAtMilliseconds + this.#unsubmittedLifetimeMilliseconds;
  }

  /** The record for a built message, if it is still held and belongs to `wallet`. */
  findBuild(messageFingerprint: string, wallet: string): TransferRecord | null {
    this.#prune();
    const record = this.#records.get(messageFingerprint);
    return record?.wallet === wallet ? record : null;
  }

  /**
   * Marks a build as handed to the RPC. Returns false if it was already submitted, so the caller answers from the
   * record instead of sending the transaction a second time.
   */
  markSubmitted(record: TransferRecord, signature: string): boolean {
    if (record.submittedSignature !== null) {
      return false;
    }
    record.submittedSignature = signature;
    record.submittedAtMilliseconds = this.#now();
    this.#fingerprintsBySignature.set(signature, record.messageFingerprint);
    return true;
  }

  /** The submitted transfer with this signature for this wallet, if still held. */
  findSubmitted(signature: string, wallet: string): TransferRecord | null {
    this.#prune();
    const fingerprint = this.#fingerprintsBySignature.get(signature);
    const record = fingerprint === undefined ? undefined : this.#records.get(fingerprint);
    return record?.submittedSignature === signature && record.wallet === wallet ? record : null;
  }

  get size(): number {
    return this.#records.size;
  }

  #prune(): void {
    const now = this.#now();
    for (const [fingerprint, record] of this.#records) {
      const expiresAt =
        record.submittedAtMilliseconds === null
          ? record.builtAtMilliseconds + this.#unsubmittedLifetimeMilliseconds
          : record.submittedAtMilliseconds + this.#submittedLifetimeMilliseconds;
      if (now >= expiresAt) {
        this.#delete(fingerprint);
      }
    }
  }

  #delete(fingerprint: string): void {
    const record = this.#records.get(fingerprint);
    const submittedSignature = record?.submittedSignature ?? null;
    if (submittedSignature !== null) {
      this.#fingerprintsBySignature.delete(submittedSignature);
    }
    this.#records.delete(fingerprint);
  }
}
