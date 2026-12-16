// File: apps/chop-api/src/funds/funds-service.ts
// Purpose: deposit and withdraw for chop-api (T5). It reads what the dialog shows (each profile's idle USDC and
// margin mode, the wallet's own USDC, the profile's Cross margin and what of it is withdrawable now), asks Imperial's
// POST /deposit/build-tx for the sponsored transaction, checks that transaction before the wallet sees it, submits
// the wallet-signed transaction to Solana exactly once, and reports its confirmation. Imperial calls go through the
// typed ImperialClient (POSTs are never retried); the user's JWT is used per call and never stored or logged.

import {
  armadaMarginWithdrawalSchema,
  buildDepositTxResponseSchema,
  ImperialApiError,
  mobileBalancesResponseSchema,
  profilesResponseSchema,
  type ImperialClient,
  type ImperialFailure,
  type ValidatedArmadaMarginWithdrawal,
  type ValidatedMobileBalances,
  type ValidatedProfilesResponse,
} from "@the-chop/imperial-client";
import {
  decodeBase64Strict,
  decodeTransaction,
  isEmptySignature,
  isValidSignature,
  messageFingerprint,
  signerIndexOf,
  transactionSignature,
  TransactionDecodeError,
  type DecodedTransaction,
  type TransactionVersion,
} from "./solana-transaction.js";
import { SolanaRpcError, type SignatureStatus, type SolanaRpcFailure } from "./solana-rpc.js";
import type { TransferMode, TransferRegistry } from "./transfer-registry.js";

/** The ImperialClient methods this service uses, so tests can drive it with the real client and a scripted fetch. */
export type ImperialFundsTransport = Pick<ImperialClient, "getValidated" | "postValidated">;

/** The Solana RPC calls this service makes; SolanaRpcClient implements it, tests pass a scripted double. */
export interface SolanaRpcPort {
  readAssociatedTokenBalance(owner: string, mint: string): Promise<bigint>;
  sendTransaction(transactionBase64: string): Promise<string>;
  readSignatureStatus(signature: string): Promise<SignatureStatus>;
  isBlockhashValid(blockhash: string): Promise<boolean>;
}

export interface SessionAuthorization {
  readonly jwt: string;
  readonly wallet: string;
}

export interface FundsServiceOptions {
  readonly imperial: ImperialFundsTransport;
  readonly rpc: SolanaRpcPort;
  readonly registry: TransferRegistry;
  readonly usdcMint: string;
}

/** Imperial profile indexes: every wallet has six implicit subaccounts, 0 to 5 (spec, "Profiles and margin accounts"). */
export const PROFILE_INDEXES = [0, 1, 2, 3, 4, 5] as const;
export const MAXIMUM_PROFILE_INDEX = 5;

/** A part of the overview that could not be read, with a reason safe to show. */
export interface UnavailablePart {
  readonly status: "unavailable";
  readonly message: string;
}

export interface ProfileFunds {
  readonly profileIndex: number;
  /** Imperial's profile name, when the user set one. */
  readonly name: string | null;
  /** "isolated" or "unified" (Cross), or null when the profile list could not be read. */
  readonly marginMode: string | null;
  /** USDC held in the profile's token account, in base units. Collateral in margin accounts is not included. */
  readonly idleUsdcBaseUnits: number;
}

/** The selected profile's Cross margin account, in USDC base units. Null fields are unknown, never zero. */
export interface CrossMarginFunds {
  readonly status: "available";
  /** Equity: collateral plus unrealized PnL and funding (Imperial's effectiveCollateralUsd), rounded to the unit. */
  readonly equityBaseUnits: number | null;
  /** What Imperial allows out of this account right now, rounded down. */
  readonly withdrawableNowBaseUnits: number | null;
  /** The whole free balance, part of which may still be arriving. */
  readonly withdrawableTotalBaseUnits: number | null;
  /** Recent profit still inside its withdrawal hold. */
  readonly heldProfitBaseUnits: number | null;
  /** Unix seconds when the next portion of held profit becomes withdrawable. */
  readonly profitAvailableAt: number | null;
  /** Unix seconds when all held profit becomes withdrawable. */
  readonly profitFullyAvailableAt: number | null;
  readonly openPositions: number | null;
  readonly liquidationPending: boolean | null;
}

export interface FundsOverview {
  readonly wallet: string;
  readonly profileIndex: number;
  readonly profiles: readonly ProfileFunds[];
  readonly walletUsdc:
    { readonly status: "available"; readonly baseUnits: number } | UnavailablePart;
  readonly crossMargin: CrossMarginFunds | UnavailablePart;
}

export interface BuiltTransfer {
  /** Base64 transaction for the wallet to sign. Imperial has already signed it as fee sponsor. */
  readonly transaction: string;
  readonly transactionVersion: TransactionVersion;
  /** Who pays the network fee: Imperial (sponsored) unless Imperial built it with the wallet as fee payer. */
  readonly feePaidBy: "imperial" | "wallet";
  /** Unix milliseconds after which chop-api no longer submits this build. */
  readonly submitBeforeMilliseconds: number;
}

export type SubmitOutcome = "submitted" | "already_submitted" | "outcome_unknown";

export interface SubmittedTransfer {
  readonly signature: string;
  readonly outcome: SubmitOutcome;
  readonly mode: TransferMode;
  readonly profileIndex: number;
  readonly amountBaseUnits: number;
}

export type TransferState = "pending" | "confirmed" | "failed" | "expired";

export interface TransferStatus {
  readonly signature: string;
  readonly state: TransferState;
  readonly mode: TransferMode;
  readonly profileIndex: number;
  readonly amountBaseUnits: number;
}

/**
 * Errors this service raises for the route to phrase. `imperial` carries Imperial's mapped failure unchanged so
 * refusal text reaches the user verbatim; the other kinds are chop-api's own checks.
 */
export type FundsFailure =
  | {
      readonly kind: "imperial";
      readonly step: "session" | "build" | "read";
      readonly failure: ImperialFailure;
    }
  | { readonly kind: "session_wallet_mismatch" }
  | { readonly kind: "unexpected_transaction"; readonly reason: string }
  | { readonly kind: "unknown_transfer" }
  | { readonly kind: "invalid_transaction"; readonly reason: string }
  | { readonly kind: "signature_invalid"; readonly signerAddress: string }
  | { readonly kind: "rpc"; readonly failure: SolanaRpcFailure };

export class FundsError extends Error {
  constructor(readonly failure: FundsFailure) {
    super(`Funds operation failed: ${failure.kind}`);
    this.name = "FundsError";
  }
}

const BASE_UNITS_PER_USD = 1_000_000;

/**
 * Converts one of Imperial's USD floats to USDC base units. The value is first rounded at 8 decimals so binary
 * floating point noise (12.345678999999) does not lose a unit, then rounded down for amounts the user may take out
 * (never show more than is withdrawable) or to the nearest unit for equity.
 */
export function usdToBaseUnits(usd: number | null, rounding: "down" | "nearest"): number | null {
  if (usd === null || !Number.isFinite(usd)) {
    return null;
  }
  const scaled = Math.round(usd * BASE_UNITS_PER_USD * 100) / 100;
  const baseUnits = rounding === "down" ? Math.floor(scaled) : Math.round(scaled);
  return Number.isSafeInteger(baseUnits) ? baseUnits : null;
}

function unwrapImperialFailure(error: unknown, step: "session" | "build" | "read"): never {
  if (error instanceof ImperialApiError) {
    throw new FundsError({ kind: "imperial", step, failure: error.failure });
  }
  throw error;
}

function unwrapRpcFailure(error: unknown): never {
  if (error instanceof SolanaRpcError) {
    throw new FundsError({ kind: "rpc", failure: error.failure });
  }
  throw error;
}

function describeUnavailable(error: unknown): UnavailablePart {
  if (error instanceof ImperialApiError && error.failure.kind === "rate_limited") {
    return { status: "unavailable", message: "Imperial is limiting requests right now." };
  }
  if (error instanceof SolanaRpcError) {
    return { status: "unavailable", message: "The Solana network could not be read right now." };
  }
  return { status: "unavailable", message: "This could not be read right now." };
}

function toCrossMargin(margin: ValidatedArmadaMarginWithdrawal): CrossMarginFunds {
  return {
    status: "available",
    equityBaseUnits: usdToBaseUnits(margin.effectiveCollateralUsd, "nearest"),
    withdrawableNowBaseUnits: usdToBaseUnits(margin.withdrawableNowUsd, "down"),
    withdrawableTotalBaseUnits: usdToBaseUnits(margin.withdrawableTotalUsd, "down"),
    heldProfitBaseUnits: usdToBaseUnits(margin.heldProfitUsd, "nearest"),
    profitAvailableAt: margin.profitAvailableAt,
    profitFullyAvailableAt: margin.profitFullyAvailableAt,
    openPositions: margin.openPositions,
    liquidationPending: margin.liquidationPending,
  };
}

function toSafeBaseUnits(balance: bigint): number {
  if (balance > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new SolanaRpcError({
      kind: "invalid_response",
      message: "token balance is larger than this service can represent exactly",
    });
  }
  return Number(balance);
}

export class FundsService {
  private readonly imperial: ImperialFundsTransport;
  private readonly rpc: SolanaRpcPort;
  private readonly registry: TransferRegistry;
  private readonly usdcMint: string;

  constructor(options: FundsServiceOptions) {
    this.imperial = options.imperial;
    this.rpc = options.rpc;
    this.registry = options.registry;
    this.usdcMint = options.usdcMint;
  }

  /**
   * Reads each profile's idle USDC with the session (which also proves the JWT is valid for this wallet). Throws a
   * FundsError for a refused session, so every signed route starts with it.
   */
  private async readVerifiedBalances(
    authorization: SessionAuthorization,
  ): Promise<ValidatedMobileBalances> {
    let balances: ValidatedMobileBalances;
    try {
      const response = await this.imperial.getValidated(
        "/api/v1/mobile/balances",
        mobileBalancesResponseSchema,
        { authorization },
      );
      balances = response.data;
    } catch (error: unknown) {
      unwrapImperialFailure(error, "session");
    }
    // The JWT's wallet claim decides whose balances Imperial returns; a different wallet means the browser paired
    // the session with the wrong address.
    if (balances.wallet !== authorization.wallet) {
      throw new FundsError({ kind: "session_wallet_mismatch" });
    }
    return balances;
  }

  /**
   * Everything the deposit and withdraw dialog shows for one profile. Balances are required (they verify the
   * session); the profile list, the wallet's USDC and the Cross margin account degrade to "unavailable" on their own,
   * so one slow source never blanks the dialog (passdown 2.6: "Source unavailable" per row, others still render).
   */
  async readOverview(
    authorization: SessionAuthorization,
    profileIndex: number,
  ): Promise<FundsOverview> {
    const { wallet } = authorization;
    const [balances, profiles, walletUsdc, margin] = await Promise.allSettled([
      this.readVerifiedBalances(authorization),
      this.imperial.getValidated(
        "/api/v1/passthrough/users/{wallet}/profiles",
        profilesResponseSchema,
        { path: { wallet }, authorization },
      ),
      this.rpc.readAssociatedTokenBalance(wallet, this.usdcMint),
      // No `asset`: the profile's Cross margin account. The owner's JWT returns the owner's figures (spec).
      this.imperial.getValidated("/api/v1/armada/margin", armadaMarginWithdrawalSchema, {
        query: { wallet, profileIndex },
        authorization,
      }),
    ]);

    if (balances.status === "rejected") {
      throw balances.reason;
    }
    const profileList: ValidatedProfilesResponse["profiles"] =
      profiles.status === "fulfilled" ? profiles.value.data.profiles : [];

    const profileFunds = PROFILE_INDEXES.map((index): ProfileFunds => {
      const profile = profileList.find((candidate) => candidate.profileIndex === index);
      const balance = balances.value.profiles.find((candidate) => candidate.profileIndex === index);
      return {
        profileIndex: index,
        name: profile?.name ?? null,
        marginMode: profile?.marginMode ?? null,
        // Imperial returns usdc 0 for a profile that was never used (spec); a missing entry reads the same way.
        idleUsdcBaseUnits: balance?.usdc ?? 0,
      };
    });

    let walletUsdcPart: FundsOverview["walletUsdc"];
    if (walletUsdc.status === "fulfilled") {
      try {
        walletUsdcPart = { status: "available", baseUnits: toSafeBaseUnits(walletUsdc.value) };
      } catch (error: unknown) {
        walletUsdcPart = describeUnavailable(error);
      }
    } else {
      walletUsdcPart = describeUnavailable(walletUsdc.reason);
    }

    return {
      wallet,
      profileIndex,
      profiles: profileFunds,
      walletUsdc: walletUsdcPart,
      crossMargin:
        margin.status === "fulfilled"
          ? toCrossMargin(margin.value.data)
          : describeUnavailable(margin.reason),
    };
  }

  /**
   * Builds a deposit or withdrawal with Imperial and checks the transaction before it goes to the wallet: it must
   * decode, list the wallet as a required signer with an empty slot, and carry valid signatures from every other
   * signer (Imperial's sponsor signature). Never retried: a refusal or a lost answer goes back to the user, who
   * decides whether to try again.
   */
  async buildTransfer(
    authorization: SessionAuthorization,
    request: {
      readonly mode: TransferMode;
      readonly profileIndex: number;
      readonly amountBaseUnits: number;
    },
  ): Promise<BuiltTransfer> {
    const { wallet } = authorization;
    // Verifies the session first, so nobody without the wallet's session can use up its sponsored transactions.
    await this.readVerifiedBalances(authorization);

    let transactionBase64: string;
    try {
      const response = await this.imperial.postValidated(
        "/api/v1/deposit/build-tx",
        buildDepositTxResponseSchema,
        {
          body: {
            wallet,
            profileIndex: request.profileIndex,
            amount: request.amountBaseUnits,
            mode: request.mode,
          },
          // With the owner's session, a withdrawal moves what the profile lacks out of the Cross margin first (spec).
          authorization,
        },
      );
      transactionBase64 = response.data.transaction;
    } catch (error: unknown) {
      unwrapImperialFailure(error, "build");
    }

    let transaction: DecodedTransaction;
    try {
      transaction = decodeTransaction(decodeBase64Strict(transactionBase64));
    } catch (error: unknown) {
      if (error instanceof TransactionDecodeError) {
        throw new FundsError({ kind: "unexpected_transaction", reason: error.message });
      }
      throw error;
    }

    const walletSlot = signerIndexOf(transaction, wallet);
    if (walletSlot === -1) {
      throw new FundsError({
        kind: "unexpected_transaction",
        reason: "the wallet is not a signer of the transaction Imperial built",
      });
    }
    transaction.signatures.forEach((signature, slot) => {
      const signerAddress = transaction.signerAddresses[slot] ?? "";
      if (slot === walletSlot) {
        if (!isEmptySignature(signature)) {
          throw new FundsError({
            kind: "unexpected_transaction",
            reason: "the wallet's signature slot is not empty",
          });
        }
        return;
      }
      // [Assumption] Sponsored builds (no feePayer, no deferOperatorSignature) come back with every signer except
      // the wallet already signed, as the spec's 200 description says ("has signed as sponsor").
      if (!isValidSignature(transaction.messageBytes, signerAddress, signature)) {
        throw new FundsError({
          kind: "unexpected_transaction",
          reason: `signer ${String(slot)} has not signed or its signature does not verify`,
        });
      }
    });

    const submitBeforeMilliseconds = this.registry.recordBuild({
      wallet,
      mode: request.mode,
      profileIndex: request.profileIndex,
      amountBaseUnits: request.amountBaseUnits,
      messageFingerprint: messageFingerprint(transaction.messageBytes),
      recentBlockhash: transaction.recentBlockhash,
    });

    return {
      transaction: transactionBase64,
      transactionVersion: transaction.version,
      // The first signer pays the fee. If that is the wallet, the "Paid by Imperial" row would be wrong.
      feePaidBy: walletSlot === 0 ? "wallet" : "imperial",
      submitBeforeMilliseconds,
    };
  }

  /**
   * Submits a wallet-signed transaction, once. It must be byte-for-byte a message this service built for this wallet
   * and still holds, with every signature valid. A second submit of the same transaction is answered from the record
   * without sending it again. If the RPC's answer is lost, the outcome is "unknown" and the caller follows the
   * signature; nothing is resent automatically.
   */
  async submitTransfer(
    wallet: string,
    signedTransactionBase64: string,
  ): Promise<SubmittedTransfer> {
    let transaction: DecodedTransaction;
    try {
      transaction = decodeTransaction(decodeBase64Strict(signedTransactionBase64));
    } catch (error: unknown) {
      if (error instanceof TransactionDecodeError) {
        throw new FundsError({ kind: "invalid_transaction", reason: error.message });
      }
      throw error;
    }

    const record = this.registry.findBuild(messageFingerprint(transaction.messageBytes), wallet);
    if (record === null) {
      throw new FundsError({ kind: "unknown_transfer" });
    }
    transaction.signatures.forEach((signature, slot) => {
      const signerAddress = transaction.signerAddresses[slot] ?? "";
      if (!isValidSignature(transaction.messageBytes, signerAddress, signature)) {
        throw new FundsError({ kind: "signature_invalid", signerAddress });
      }
    });

    const signature = transactionSignature(transaction);
    const describe = (outcome: SubmitOutcome): SubmittedTransfer => ({
      signature,
      outcome,
      mode: record.mode,
      profileIndex: record.profileIndex,
      amountBaseUnits: record.amountBaseUnits,
    });

    // Marked before sending, so two submits racing each other cannot both reach the RPC.
    if (!this.registry.markSubmitted(record, signature)) {
      return describe("already_submitted");
    }
    try {
      await this.rpc.sendTransaction(signedTransactionBase64);
    } catch (error: unknown) {
      if (
        error instanceof SolanaRpcError &&
        (error.failure.kind === "network" || error.failure.kind === "timeout") &&
        error.failure.outcomeUnknown
      ) {
        return describe("outcome_unknown");
      }
      unwrapRpcFailure(error);
    }
    return describe("submitted");
  }

  /** Where a submitted transfer stands. "expired" only once its blockhash can no longer land and Solana never saw it. */
  async readTransferStatus(wallet: string, signature: string): Promise<TransferStatus> {
    const record = this.registry.findSubmitted(signature, wallet);
    if (record === null) {
      throw new FundsError({ kind: "unknown_transfer" });
    }
    const describe = (state: TransferState): TransferStatus => ({
      signature,
      state,
      mode: record.mode,
      profileIndex: record.profileIndex,
      amountBaseUnits: record.amountBaseUnits,
    });

    try {
      const status = await this.rpc.readSignatureStatus(signature);
      if (status.seen) {
        return describe(this.stateFromStatus(status));
      }
      if (await this.rpc.isBlockhashValid(record.recentBlockhash)) {
        return describe("pending");
      }
      // The blockhash just expired; read once more so a transaction that landed in its last slot is not reported
      // as expired.
      const finalStatus = await this.rpc.readSignatureStatus(signature);
      return describe(finalStatus.seen ? this.stateFromStatus(finalStatus) : "expired");
    } catch (error: unknown) {
      unwrapRpcFailure(error);
    }
  }

  private stateFromStatus(status: SignatureStatus): TransferState {
    if (status.error !== null && status.error !== undefined) {
      return "failed";
    }
    return status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized"
      ? "confirmed"
      : "pending";
  }
}
