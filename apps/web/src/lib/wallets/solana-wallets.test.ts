// File: apps/web/src/lib/wallets/solana-wallets.test.ts
// Purpose: drives the Wallet Standard helpers with an in-memory test wallet backed by a throwaway ed25519 key:
// capability detection, account choice, exact-text signing that verifies, refusal of wallets that alter the
// message, and decline handling. The key is generated per test and never leaves memory.

import { generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import {
  connectWallet,
  isSignInCapable,
  signTextWithWallet,
  type SignInWallet,
} from "./solana-wallets";

interface TestWalletOptions {
  readonly alterMessage?: boolean;
  readonly declineSigning?: boolean;
  readonly accountChains?: readonly `${string}:${string}`[];
  readonly withSignMessage?: boolean;
}

function rawPublicKey(publicKey: KeyObject): Uint8Array {
  return publicKey.export({ format: "der", type: "spki" }).subarray(-32);
}

function createTestWallet(options: TestWalletOptions = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const account: WalletAccount = {
    address: bs58.encode(rawPublicKey(publicKey)),
    publicKey: rawPublicKey(publicKey),
    chains: options.accountChains ?? ["solana:mainnet"],
    features: ["solana:signMessage"],
  };
  const features: Record<string, unknown> = {
    "standard:connect": {
      version: "1.0.0",
      connect: () => Promise.resolve({ accounts: [account] }),
    },
  };
  if (options.withSignMessage !== false) {
    features["solana:signMessage"] = {
      version: "1.1.0",
      signMessage: (input: { message: Uint8Array }) => {
        if (options.declineSigning === true) {
          return Promise.reject(new Error("User rejected the request."));
        }
        const signedMessage =
          options.alterMessage === true
            ? new Uint8Array([...new TextEncoder().encode("prefix "), ...input.message])
            : input.message;
        return Promise.resolve([
          { signedMessage, signature: sign(null, signedMessage, privateKey) },
        ]);
      },
    };
  }
  const wallet = {
    version: "1.0.0",
    name: "Chop Test Wallet",
    icon: "data:image/png;base64,iVBORw0KGgo=",
    chains: ["solana:mainnet"],
    features,
    accounts: [],
  } as unknown as Wallet;
  const signInWallet: SignInWallet = {
    id: wallet.name,
    name: wallet.name,
    iconDataUri: null,
    wallet,
  };
  return { signInWallet, account, publicKey };
}

describe("isSignInCapable", () => {
  it("needs a Solana chain, connect and signMessage", () => {
    expect(isSignInCapable(createTestWallet().signInWallet.wallet)).toBe(true);
    expect(isSignInCapable(createTestWallet({ withSignMessage: false }).signInWallet.wallet)).toBe(
      false,
    );
  });
});

describe("connectWallet", () => {
  it("returns the Solana account that can sign messages", async () => {
    const { signInWallet, account } = createTestWallet();
    const result = await connectWallet(signInWallet);
    expect(result).toEqual({ ok: true, value: account });
  });

  it("reports a wallet with no Solana account", async () => {
    const { signInWallet } = createTestWallet({ accountChains: ["ethereum:1"] });
    expect(await connectWallet(signInWallet)).toEqual({
      ok: false,
      failure: { kind: "no_account" },
    });
  });
});

describe("signTextWithWallet", () => {
  it("returns a base58 signature that verifies over the exact UTF-8 text", async () => {
    const { signInWallet, account, publicKey } = createTestWallet();
    const text = `imperial:mobile-connect:${account.address}:1765634400000`;
    const result = await signTextWithWallet(signInWallet, account, text);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(verify(null, Buffer.from(text, "utf8"), publicKey, bs58.decode(result.value))).toBe(
        true,
      );
    }
  });

  it("refuses a signature over text the wallet changed", async () => {
    const { signInWallet, account } = createTestWallet({ alterMessage: true });
    expect(await signTextWithWallet(signInWallet, account, "hello")).toEqual({
      ok: false,
      failure: { kind: "message_altered" },
    });
  });

  it("reports a declined signature with the wallet's words", async () => {
    const { signInWallet, account } = createTestWallet({ declineSigning: true });
    expect(await signTextWithWallet(signInWallet, account, "hello")).toEqual({
      ok: false,
      failure: { kind: "declined", walletMessage: "User rejected the request." },
    });
  });
});
