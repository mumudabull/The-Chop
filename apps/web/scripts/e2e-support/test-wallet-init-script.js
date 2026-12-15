// File: apps/web/scripts/e2e-support/test-wallet-init-script.js
// Purpose: TEST ONLY. Injected into the browser page by the sign-in test (Playwright addInitScript) before any app
// code runs. It registers "Chop Test Wallet" through the Wallet Standard, exactly as a browser extension such as
// Phantom does, backed by an ed25519 key generated in this page with WebCrypto as non-extractable, so the private
// key can never be read, exported or stored. It implements standard:connect, standard:disconnect, standard:events,
// solana:signMessage and solana:signTransaction (T5: it signs its own slot of a serialized transaction and returns
// it without sending). The funds test steers the next transaction prompt through window.__chopTestWallet
// (nextTransactionAnswer: "sign", "decline" or "alter"). Never shipped: the web build does not include scripts/.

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

  /** Solana's compact-u16 length prefix: seven bits per byte, low bits first. */
  function readCompactU16(bytes, offset) {
    let value = 0;
    for (let byteIndex = 0; byteIndex < 3; byteIndex += 1) {
      const byte = bytes[offset + byteIndex];
      if (byte === undefined) {
        throw new Error("Transaction ended inside a length prefix");
      }
      value |= (byte & 0x7f) << (7 * byteIndex);
      if ((byte & 0x80) === 0) {
        return { value, length: byteIndex + 1 };
      }
    }
    throw new Error("Length prefix is longer than three bytes");
  }

  /**
   * Where the signature slots and the message sit in a serialized transaction, and the message's signer keys
   * (legacy or version 0: a version 0 message starts with the 0x80 prefix byte before the header).
   */
  function parseTransaction(transaction) {
    const signatureCount = readCompactU16(transaction, 0);
    const messageStart = signatureCount.length + signatureCount.value * 64;
    const message = transaction.subarray(messageStart);
    let offset = (message[0] & 0x80) === 0 ? 0 : 1;
    const requiredSignatures = message[offset];
    offset += 3;
    const keyCount = readCompactU16(message, offset);
    offset += keyCount.length;
    const signerKeys = [];
    for (let keyIndex = 0; keyIndex < requiredSignatures; keyIndex += 1) {
      signerKeys.push(message.subarray(offset + keyIndex * 32, offset + (keyIndex + 1) * 32));
    }
    return { signatureStart: signatureCount.length, message, signerKeys };
  }

  function sameBytes(left, right) {
    return left.length === right.length && left.every((byte, index) => byte === right[index]);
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
      features: Object.freeze(["solana:signMessage", "solana:signTransaction"]),
    });
    let connectedAccounts = [];
    const changeListeners = new Set();
    const emitChange = () => {
      for (const listener of changeListeners) {
        listener({ accounts: connectedAccounts });
      }
    };

    // Exposed for the test to count prompts; holds no key material.
    window.__chopTestWallet = {
      address: account.address,
      signatureRequests: 0,
      transactionRequests: 0,
      nextTransactionAnswer: "sign",
    };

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
        "solana:signTransaction": {
          version: "1.0.0",
          supportedTransactionVersions: ["legacy", 0],
          signTransaction: async (...inputs) => {
            window.__chopTestWallet.transactionRequests += 1;
            const answer = window.__chopTestWallet.nextTransactionAnswer;
            window.__chopTestWallet.nextTransactionAnswer = "sign";
            if (answer === "decline") {
              // Phantom and Solflare reject with an Error carrying this kind of text when the user presses Cancel.
              throw new Error("User rejected the request.");
            }
            const outputs = [];
            for (const input of inputs) {
              const signedTransaction = input.transaction.slice();
              const { signatureStart, message, signerKeys } = parseTransaction(signedTransaction);
              const slot = signerKeys.findIndex((key) => sameBytes(key, account.publicKey));
              if (slot === -1) {
                throw new Error("This account is not a signer of the transaction.");
              }
              if (answer === "alter") {
                // Simulates a wallet that rewrites the transaction (for example to add a priority fee).
                message[message.length - 1] ^= 0xff;
              }
              const signature = new Uint8Array(
                await crypto.subtle.sign({ name: "Ed25519" }, keyPair.privateKey, message),
              );
              signedTransaction.set(signature, signatureStart + slot * 64);
              outputs.push({ signedTransaction });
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
