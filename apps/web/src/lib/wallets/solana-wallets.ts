// File: apps/web/src/lib/wallets/solana-wallets.ts
// Purpose: finds Solana wallets through the Wallet Standard (Phantom, Solflare, Backpack and any other wallet that
// registers itself) and wraps what sign-in and funding need: connect to get an account, sign a plain-text message,
// sign a deposit or withdraw transaction (T5), and disconnect. The wallet signs; The Chop never sees, requests or
// stores a private key or seed phrase (plan section 9). Wallet features arrive untyped at runtime, so each one is
// checked before use.

import {
  SolanaSignMessage,
  SolanaSignTransaction,
  type SolanaSignMessageFeature,
  type SolanaSignTransactionFeature,
} from "@solana/wallet-standard-features";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import {
  StandardConnect,
  StandardDisconnect,
  StandardEvents,
  type StandardConnectFeature,
  type StandardDisconnectFeature,
  type StandardEventsFeature,
} from "@wallet-standard/features";
import bs58 from "bs58";

/** A wallet that can sign in: it connects, has a Solana chain and signs messages. */
export interface SignInWallet {
  /** Stable key for lists: the wallet's name, which the Wallet Standard requires to be unique per wallet. */
  readonly id: string;
  readonly name: string;
  /** Data URI supplied by the wallet itself (svg, webp, png or gif), or null when it is not an image. */
  readonly iconDataUri: string | null;
  readonly wallet: Wallet;
}

/** Why a wallet step failed, phrased for the sign-in UI. */
export type WalletStepFailure =
  | { readonly kind: "declined"; readonly walletMessage: string | null }
  | { readonly kind: "no_account" }
  | { readonly kind: "cannot_sign" }
  | { readonly kind: "message_altered" };

export type WalletStepResult<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly failure: WalletStepFailure };

const SOLANA_CHAIN_PREFIX = "solana:";
/** Imperial runs on Solana mainnet; an account on this chain is preferred when a wallet offers several. */
const SOLANA_MAINNET_CHAIN = "solana:mainnet";
const IMAGE_DATA_URI_PATTERN = /^data:image\/(svg\+xml|webp|png|gif);base64,[A-Za-z0-9+/=]+$/;
/** Longest wallet error text shown to the user; longer text is cut to keep the dialog readable. */
const MAXIMUM_WALLET_MESSAGE_LENGTH = 160;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readConnectFeature(wallet: Wallet): StandardConnectFeature[typeof StandardConnect] | null {
  const feature: unknown = wallet.features[StandardConnect];
  return isRecord(feature) && typeof feature["connect"] === "function"
    ? (feature as StandardConnectFeature[typeof StandardConnect])
    : null;
}

function readSignMessageFeature(
  wallet: Wallet,
): SolanaSignMessageFeature[typeof SolanaSignMessage] | null {
  const feature: unknown = wallet.features[SolanaSignMessage];
  return isRecord(feature) && typeof feature["signMessage"] === "function"
    ? (feature as SolanaSignMessageFeature[typeof SolanaSignMessage])
    : null;
}

function readSignTransactionFeature(
  wallet: Wallet,
): SolanaSignTransactionFeature[typeof SolanaSignTransaction] | null {
  const feature: unknown = wallet.features[SolanaSignTransaction];
  return isRecord(feature) &&
    typeof feature["signTransaction"] === "function" &&
    Array.isArray(feature["supportedTransactionVersions"])
    ? (feature as SolanaSignTransactionFeature[typeof SolanaSignTransaction])
    : null;
}

function readDisconnectFeature(
  wallet: Wallet,
): StandardDisconnectFeature[typeof StandardDisconnect] | null {
  const feature: unknown = wallet.features[StandardDisconnect];
  return isRecord(feature) && typeof feature["disconnect"] === "function"
    ? (feature as StandardDisconnectFeature[typeof StandardDisconnect])
    : null;
}

function readEventsFeature(wallet: Wallet): StandardEventsFeature[typeof StandardEvents] | null {
  const feature: unknown = wallet.features[StandardEvents];
  return isRecord(feature) && typeof feature["on"] === "function"
    ? (feature as StandardEventsFeature[typeof StandardEvents])
    : null;
}

/** True for wallets that can complete Imperial's sign-in. */
export function isSignInCapable(wallet: Wallet): boolean {
  return (
    wallet.chains.some((chain) => chain.startsWith(SOLANA_CHAIN_PREFIX)) &&
    readConnectFeature(wallet) !== null &&
    readSignMessageFeature(wallet) !== null
  );
}

function toSignInWallet(wallet: Wallet): SignInWallet {
  return {
    id: wallet.name,
    name: wallet.name,
    iconDataUri: IMAGE_DATA_URI_PATTERN.test(wallet.icon) ? wallet.icon : null,
    wallet,
  };
}

/** Picks the account to sign in with: a Solana account that can sign messages, mainnet first. */
function chooseSigningAccount(accounts: readonly WalletAccount[]): WalletAccount | null {
  const candidates = accounts.filter(
    (account) =>
      account.chains.some((chain) => chain.startsWith(SOLANA_CHAIN_PREFIX)) &&
      account.features.includes(SolanaSignMessage),
  );
  return (
    candidates.find((account) => account.chains.includes(SOLANA_MAINNET_CHAIN)) ??
    candidates[0] ??
    null
  );
}

function readWalletErrorMessage(error: unknown): string | null {
  const message =
    error instanceof Error ? error.message : isRecord(error) ? error["message"] : null;
  if (typeof message !== "string" || message.trim() === "") {
    return null;
  }
  const trimmed = message.trim();
  return trimmed.length > MAXIMUM_WALLET_MESSAGE_LENGTH
    ? `${trimmed.slice(0, MAXIMUM_WALLET_MESSAGE_LENGTH)}…`
    : trimmed;
}

/** Asks the wallet for access (the wallet shows its own approval prompt) and returns the account to sign with. */
export async function connectWallet(
  signInWallet: SignInWallet,
): Promise<WalletStepResult<WalletAccount>> {
  const connectFeature = readConnectFeature(signInWallet.wallet);
  if (connectFeature === null) {
    return { ok: false, failure: { kind: "cannot_sign" } };
  }
  try {
    const { accounts } = await connectFeature.connect();
    // Some wallets return no accounts from connect() but expose them on wallet.accounts afterwards.
    const account =
      chooseSigningAccount(accounts) ?? chooseSigningAccount(signInWallet.wallet.accounts);
    return account === null
      ? { ok: false, failure: { kind: "no_account" } }
      : { ok: true, value: account };
  } catch (error: unknown) {
    return {
      ok: false,
      failure: { kind: "declined", walletMessage: readWalletErrorMessage(error) },
    };
  }
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

/**
 * Has the wallet sign the exact UTF-8 text and returns the base58 signature. A wallet may prefix or change a
 * message before signing; Imperial verifies the exact text, so a changed message is refused here rather than
 * sent.
 */
export async function signTextWithWallet(
  signInWallet: SignInWallet,
  account: WalletAccount,
  text: string,
): Promise<WalletStepResult<string>> {
  const signFeature = readSignMessageFeature(signInWallet.wallet);
  if (signFeature === null || !account.features.includes(SolanaSignMessage)) {
    return { ok: false, failure: { kind: "cannot_sign" } };
  }
  const messageBytes = new TextEncoder().encode(text);
  try {
    const [output] = await signFeature.signMessage({ account, message: messageBytes });
    if (output === undefined) {
      return { ok: false, failure: { kind: "declined", walletMessage: null } };
    }
    if (!bytesEqual(output.signedMessage, messageBytes)) {
      return { ok: false, failure: { kind: "message_altered" } };
    }
    return { ok: true, value: bs58.encode(output.signature) };
  } catch (error: unknown) {
    return {
      ok: false,
      failure: { kind: "declined", walletMessage: readWalletErrorMessage(error) },
    };
  }
}

/** Why a wallet could not sign a deposit or withdraw transaction. */
export type TransactionSignFailure =
  | { readonly kind: "declined"; readonly walletMessage: string | null }
  | { readonly kind: "cannot_sign_transactions" }
  | { readonly kind: "transaction_altered" };

export type TransactionSignResult =
  | { readonly ok: true; readonly signedTransaction: Uint8Array }
  | { readonly ok: false; readonly failure: TransactionSignFailure };

/**
 * Has the wallet sign a serialized transaction (deposit or withdraw) without sending it; chop-api submits it. The
 * transaction must come back carrying the same message: Imperial has already signed it as fee sponsor, so a wallet
 * that adds instructions (for example a priority fee) would break that signature. `isSameMessage` makes that check
 * (see lib/funds/transaction-bytes.ts); chop-api verifies every signature again before submitting.
 */
export async function signTransactionWithWallet(
  signInWallet: SignInWallet,
  account: WalletAccount,
  transaction: Uint8Array,
  transactionVersion: "legacy" | 0,
  isSameMessage: (prepared: Uint8Array, signed: Uint8Array) => boolean,
): Promise<TransactionSignResult> {
  const signFeature = readSignTransactionFeature(signInWallet.wallet);
  if (
    signFeature === null ||
    !account.features.includes(SolanaSignTransaction) ||
    !signFeature.supportedTransactionVersions.includes(transactionVersion)
  ) {
    return { ok: false, failure: { kind: "cannot_sign_transactions" } };
  }
  try {
    const [output] = await signFeature.signTransaction({
      account,
      transaction,
      chain: SOLANA_MAINNET_CHAIN,
    });
    if (output === undefined) {
      return { ok: false, failure: { kind: "declined", walletMessage: null } };
    }
    if (!isSameMessage(transaction, output.signedTransaction)) {
      return { ok: false, failure: { kind: "transaction_altered" } };
    }
    return { ok: true, signedTransaction: output.signedTransaction };
  } catch (error: unknown) {
    return {
      ok: false,
      failure: { kind: "declined", walletMessage: readWalletErrorMessage(error) },
    };
  }
}

/** Tells the wallet The Chop is done with it. Failures are ignored: the session is already cleared locally. */
export async function disconnectWallet(signInWallet: SignInWallet): Promise<void> {
  const disconnectFeature = readDisconnectFeature(signInWallet.wallet);
  if (disconnectFeature === null) {
    return;
  }
  try {
    await disconnectFeature.disconnect();
  } catch {
    // Some wallets throw when already disconnected; nothing to do.
  }
}

/**
 * Calls `onAccountsChanged` with the wallet's current addresses whenever the wallet reports an account change
 * (for example the user switches account in the extension). Returns an unsubscribe function.
 */
export function watchWalletAccounts(
  signInWallet: SignInWallet,
  onAccountsChanged: (addresses: readonly string[]) => void,
): () => void {
  const eventsFeature = readEventsFeature(signInWallet.wallet);
  if (eventsFeature === null) {
    return () => undefined;
  }
  return eventsFeature.on("change", (properties) => {
    if (properties.accounts !== undefined) {
      onAccountsChanged(properties.accounts.map((account) => account.address));
    }
  });
}

/**
 * Live list of sign-in capable wallets for useSyncExternalStore. Wallets register themselves at any time (an
 * extension can load after the page), so the list is rebuilt on every register and unregister event.
 */
class SignInWalletRegistry {
  #wallets: readonly SignInWallet[] = [];
  #isStarted = false;
  readonly #listeners = new Set<() => void>();

  #start(): void {
    if (this.#isStarted || typeof window === "undefined") {
      return;
    }
    this.#isStarted = true;
    const registry = getWallets();
    const refresh = (): void => {
      this.#wallets = registry.get().filter(isSignInCapable).map(toSignInWallet);
      for (const listener of this.#listeners) {
        listener();
      }
    };
    registry.on("register", refresh);
    registry.on("unregister", refresh);
    refresh();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    this.#start();
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): readonly SignInWallet[] => {
    this.#start();
    return this.#wallets;
  };

  readonly getServerSnapshot = (): readonly SignInWallet[] => EMPTY_WALLET_LIST;
}

const EMPTY_WALLET_LIST: readonly SignInWallet[] = Object.freeze([]);

export const signInWalletRegistry = new SignInWalletRegistry();
