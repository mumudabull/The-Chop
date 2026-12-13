// File: apps/web/scripts/e2e-support/test-wallet-init-script.js
// Purpose: TEST ONLY. Injected into the browser page by the sign-in test (Playwright addInitScript) before any app
// code runs. It registers "Chop Test Wallet" through the Wallet Standard, exactly as a browser extension such as
// Phantom does, backed by an ed25519 key generated in this page with WebCrypto as non-extractable, so the private
// key can never be read, exported or stored. It implements standard:connect, standard:disconnect, standard:events
// and solana:signMessage. Never shipped: the web build does not include scripts/.

(() => {
  const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

  function encodeBase58(bytes) {
    const digits = [0];
    for (const byte of bytes) {
      let carry = byte;
      for (let index = 0; index < digits.length; index += 1) {
        carry += digits[index] << 8;
        digits[index] = carry % 58;
        carry = Math.floor(carry / 58);
      }
      while (carry > 0) {
        digits.push(carry % 58);
        carry = Math.floor(carry / 58);
      }
    }
    let encoded = "";
    for (const byte of bytes) {
      if (byte !== 0) {
        break;
      }
      encoded += "1";
    }
    for (let index = digits.length - 1; index >= 0; index -= 1) {
      encoded += BASE58_ALPHABET[digits[index]];
    }
    return encoded;
  }

  // A 1x1 transparent PNG: the Wallet Standard requires an image data URI as the wallet icon.
  const TEST_WALLET_ICON =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

  async function createTestWallet() {
    const keyPair = await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]);
    const publicKeyBytes = new Uint8Array(await crypto.subtle.exportKey("raw", keyPair.publicKey));
    const account = Object.freeze({
      address: encodeBase58(publicKeyBytes),
      publicKey: publicKeyBytes,
      chains: Object.freeze(["solana:mainnet"]),
      features: Object.freeze(["solana:signMessage"]),
    });
    let connectedAccounts = [];
    const changeListeners = new Set();
    const emitChange = () => {
      for (const listener of changeListeners) {
        listener({ accounts: connectedAccounts });
      }
    };

    // Exposed for the test to count prompts; holds no key material.
    window.__chopTestWallet = { address: account.address, signatureRequests: 0 };

    return {
      version: "1.0.0",
      name: "Chop Test Wallet",
      icon: TEST_WALLET_ICON,
      chains: ["solana:mainnet"],
      get accounts() {
        return connectedAccounts;
      },
      features: {
        "standard:connect": {
          version: "1.0.0",
          connect: async () => {
            connectedAccounts = [account];
            emitChange();
            return { accounts: connectedAccounts };
          },
        },
        "standard:disconnect": {
          version: "1.0.0",
          disconnect: async () => {
            connectedAccounts = [];
            emitChange();
          },
        },
        "standard:events": {
          version: "1.0.0",
          on: (event, listener) => {
            if (event !== "change") {
              return () => undefined;
            }
            changeListeners.add(listener);
            return () => {
              changeListeners.delete(listener);
            };
          },
        },
        "solana:signMessage": {
          version: "1.1.0",
          signMessage: async (...inputs) => {
            window.__chopTestWallet.signatureRequests += 1;
            const outputs = [];
            for (const input of inputs) {
              const signature = new Uint8Array(
                await crypto.subtle.sign({ name: "Ed25519" }, keyPair.privateKey, input.message),
              );
              outputs.push({ signedMessage: input.message, signature, signatureType: "ed25519" });
            }
            return outputs;
          },
        },
      },
    };
  }

  // Pages that are not secure contexts (for example the initial about:blank) have no crypto.subtle and no app.
  if (globalThis.crypto?.subtle === undefined) {
    return;
  }

  void createTestWallet().then((wallet) => {
    // Wallet Standard registration handshake (the same one wallet extensions use).
    const registerCallback = ({ register }) => register(wallet);
    try {
      window.dispatchEvent(
        new CustomEvent("wallet-standard:register-wallet", { detail: registerCallback }),
      );
    } catch (error) {
      // Surfaced to the test through the page, not the console (the test treats console output as evidence).
      window.__chopTestWallet.registrationError = String(error);
    }
    window.addEventListener("wallet-standard:app-ready", ({ detail: api }) => {
      registerCallback(api);
    });
  });
})();
