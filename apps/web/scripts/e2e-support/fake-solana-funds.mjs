// File: apps/web/scripts/e2e-support/fake-solana-funds.mjs
// Purpose: TEST ONLY. The Solana side of the browser deposit and withdraw test (T5), so it runs in CI with no
// network and no real funds. A FundsLedger holds USDC per wallet and per Imperial profile and builds transactions
// shaped like Imperial's POST /deposit/build-tx answer: real Solana wire format, a fee sponsor in signature slot 0
// that has already signed with a throwaway ed25519 key, and the user's wallet in slot 1, left empty. The fake JSON-RPC
// node answers getTokenAccountsByOwner (the wallet's USDC associated token account, the only account chop-api counts),
// sendTransaction, getSignatureStatuses and isBlockhashValid; a transaction it
// receives moves the ledger's USDC only if its message is one the ledger built and every signature verifies.
// Never imported by the app; the web build does not include scripts/.

import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
} from "node:crypto";
import { createServer } from "node:http";
import bs58 from "bs58";

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const SIGNATURE_BYTES = 64;

// Associated token account derivation, the same rules as apps/chop-api/src/funds/associated-token-account.ts (which
// is tested against Solana's reference libraries). Repeated here because this script runs as plain JavaScript.
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ASSOCIATED_TOKEN_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const FIELD_PRIME = 2n ** 255n - 19n;
const CURVE_D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;

function modulo(value) {
  const remainder = value % FIELD_PRIME;
  return remainder >= 0n ? remainder : remainder + FIELD_PRIME;
}

function modularPower(base, exponent) {
  let result = 1n;
  let factor = modulo(base);
  let remaining = exponent;
  while (remaining > 0n) {
    if ((remaining & 1n) === 1n) {
      result = modulo(result * factor);
    }
    factor = modulo(factor * factor);
    remaining >>= 1n;
  }
  return result;
}

function isOnEd25519Curve(bytes) {
  const littleEndian = Uint8Array.from(bytes);
  littleEndian[31] &= 0x7f;
  let y = 0n;
  for (let index = 31; index >= 0; index -= 1) {
    y = (y << 8n) | BigInt(littleEndian[index]);
  }
  y = modulo(y);
  const ySquared = modulo(y * y);
  const xSquared = modulo(
    modulo(ySquared - 1n) * modularPower(modulo(CURVE_D * ySquared + 1n), FIELD_PRIME - 2n),
  );
  return xSquared === 0n || modularPower(xSquared, (FIELD_PRIME - 1n) / 2n) === 1n;
}

function associatedTokenAddress(owner) {
  for (let bump = 255; bump >= 0; bump -= 1) {
    const candidate = createHash("sha256")
      .update(bs58.decode(owner))
      .update(bs58.decode(SPL_TOKEN_PROGRAM_ID))
      .update(bs58.decode(USDC_MINT))
      .update(Uint8Array.of(bump))
      .update(bs58.decode(ASSOCIATED_TOKEN_PROGRAM_ID))
      .update(Buffer.from("ProgramDerivedAddress", "utf8"))
      .digest();
    if (!isOnEd25519Curve(candidate)) {
      return bs58.encode(candidate);
    }
  }
  throw new Error("no associated token address");
}

function encodeCompactU16(value) {
  const bytes = [];
  let remaining = value;
  for (;;) {
    const sevenBits = remaining & 0x7f;
    remaining >>= 7;
    if (remaining === 0) {
      bytes.push(sevenBits);
      return Buffer.from(bytes);
    }
    bytes.push(sevenBits | 0x80);
  }
}

function readCompactU16(bytes, offset) {
  let value = 0;
  for (let byteIndex = 0; byteIndex < 3; byteIndex += 1) {
    const byte = bytes[offset + byteIndex];
    if (byte === undefined) {
      throw new Error("transaction ended inside a length prefix");
    }
    value |= (byte & 0x7f) << (7 * byteIndex);
    if ((byte & 0x80) === 0) {
      return { value, length: byteIndex + 1 };
    }
  }
  throw new Error("length prefix is longer than three bytes");
}

/** Signature slots, message bytes and signer public keys of a serialized legacy transaction. */
function splitTransaction(transaction) {
  const signatureCount = readCompactU16(transaction, 0);
  const signatures = [];
  for (let slot = 0; slot < signatureCount.value; slot += 1) {
    const start = signatureCount.length + slot * SIGNATURE_BYTES;
    signatures.push(transaction.subarray(start, start + SIGNATURE_BYTES));
  }
  const message = transaction.subarray(
    signatureCount.length + signatureCount.value * SIGNATURE_BYTES,
  );
  const requiredSignatures = message[0];
  const keyCount = readCompactU16(message, 3);
  const keysStart = 3 + keyCount.length;
  const signerKeys = [];
  for (let keyIndex = 0; keyIndex < requiredSignatures; keyIndex += 1) {
    signerKeys.push(message.subarray(keysStart + keyIndex * 32, keysStart + (keyIndex + 1) * 32));
  }
  return { signatures, message, signerKeys };
}

function publicKeyObject(rawPublicKey) {
  return createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, rawPublicKey]),
    format: "der",
    type: "spki",
  });
}

function fingerprint(messageBytes) {
  return createHash("sha256").update(messageBytes).digest("hex");
}

/**
 * Shared state for the fake Imperial and the fake RPC node. Amounts are USDC base units (6 decimals) as numbers;
 * test amounts stay far below Number's exact range.
 */
export function createFundsLedger() {
  const sponsorKeys = generateKeyPairSync("ed25519");
  const sponsorPublicKey = sponsorKeys.publicKey
    .export({ format: "der", type: "spki" })
    .subarray(-32);
  const walletUsdc = new Map();
  const profileUsdc = new Map();
  /** Built transfers by message fingerprint, until they land. */
  const builtTransfers = new Map();
  /** Landed transaction signatures (base58) and whether they succeeded. */
  const landedSignatures = new Map();
  let nextBuildRefusal = null;

  const profileKey = (wallet, profileIndex) => `${wallet}#${String(profileIndex)}`;

  return {
    sponsorAddress: bs58.encode(sponsorPublicKey),
    builtTransfers,
    landedSignatures,
    setWalletUsdc(wallet, baseUnits) {
      walletUsdc.set(wallet, baseUnits);
    },
    readWalletUsdc(wallet) {
      return walletUsdc.get(wallet) ?? null;
    },
    readProfileUsdc(wallet, profileIndex) {
      return profileUsdc.get(profileKey(wallet, profileIndex)) ?? 0;
    },
    /** The next build-tx answers this refusal instead of a transaction (Imperial's 400 shape). */
    refuseNextBuild(refusal) {
      nextBuildRefusal = refusal;
    },
    /**
     * Imperial's build-tx: checks the balance it moves from, then returns a sponsored legacy transaction. Returns
     * { status, body } as Imperial would answer.
     */
    buildTransfer({ wallet, profileIndex, amount, mode }) {
      if (nextBuildRefusal !== null) {
        const refusal = nextBuildRefusal;
        nextBuildRefusal = null;
        return { status: 400, body: refusal };
      }
      if (!Number.isSafeInteger(amount) || amount <= 0) {
        return { status: 400, body: { error: "Amount must be greater than zero" } };
      }
      const available =
        mode === "deposit"
          ? (walletUsdc.get(wallet) ?? 0)
          : (profileUsdc.get(profileKey(wallet, profileIndex)) ?? 0);
      if (amount > available) {
        const message =
          mode === "deposit"
            ? "Your wallet holds less USDC than this deposit."
            : "This profile holds less USDC than this withdrawal.";
        return {
          status: 400,
          body: {
            error: message,
            errorCode: "TransferExceedsBalance",
            errorDetails: { code: "TransferExceedsBalance", message },
          },
        };
      }

      const walletKey = Buffer.from(bs58.decode(wallet));
      // Accounts: sponsor (fee payer, signer), wallet (signer), two token accounts, the token program (read-only).
      const accountKeys = [
        sponsorPublicKey,
        walletKey,
        randomBytes(32),
        randomBytes(32),
        randomBytes(32),
      ];
      const instructionData = Buffer.alloc(9);
      instructionData[0] = 12; // SPL Token TransferChecked discriminator.
      instructionData.writeBigUInt64LE(BigInt(amount), 1);
      const message = Buffer.concat([
        Buffer.from([2, 0, 1]),
        encodeCompactU16(accountKeys.length),
        ...accountKeys,
        randomBytes(32), // recent blockhash
        encodeCompactU16(1),
        Buffer.from([accountKeys.length - 1]),
        encodeCompactU16(3),
        Buffer.from([2, 3, 1]),
        encodeCompactU16(instructionData.length),
        instructionData,
      ]);
      const sponsorSignature = sign(null, message, sponsorKeys.privateKey);
      const transaction = Buffer.concat([
        encodeCompactU16(2),
        sponsorSignature,
        Buffer.alloc(SIGNATURE_BYTES),
        message,
      ]);
      builtTransfers.set(fingerprint(message), { wallet, profileIndex, amount, mode });
      return { status: 200, body: { transaction: transaction.toString("base64") } };
    },
    /**
     * What a validator does with a submitted transaction: every signature must verify and the message must be one
     * this ledger built. Moves the USDC and returns the base58 signature, or throws with the reason.
     */
    land(transactionBase64) {
      const transaction = Buffer.from(transactionBase64, "base64");
      const { signatures, message, signerKeys } = splitTransaction(transaction);
      signatures.forEach((signature, slot) => {
        const signerKey = signerKeys[slot];
        if (
          signerKey === undefined ||
          !verify(null, message, publicKeyObject(signerKey), signature)
        ) {
          throw new Error(`signature verification failed for slot ${String(slot)}`);
        }
      });
      const key = fingerprint(message);
      const transfer = builtTransfers.get(key);
      if (transfer === undefined) {
        throw new Error("blockhash not found");
      }
      builtTransfers.delete(key);
      const signature = bs58.encode(signatures[0]);
      const profile = profileKey(transfer.wallet, transfer.profileIndex);
      const walletBalance = walletUsdc.get(transfer.wallet) ?? 0;
      const profileBalance = profileUsdc.get(profile) ?? 0;
      if (transfer.mode === "deposit") {
        walletUsdc.set(transfer.wallet, walletBalance - transfer.amount);
        profileUsdc.set(profile, profileBalance + transfer.amount);
      } else {
        profileUsdc.set(profile, profileBalance - transfer.amount);
        walletUsdc.set(transfer.wallet, walletBalance + transfer.amount);
      }
      landedSignatures.set(signature, { error: null });
      return signature;
    },
  };
}

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

async function readJsonBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** Starts the fake JSON-RPC node on 127.0.0.1:`port`. Records every call for the test's assertions. */
export async function startFakeSolanaRpc(port, ledger) {
  const calls = [];
  const sentTransactions = [];

  const answer = (body) => {
    const { id, method, params } = body;
    const result = (value) => ({ jsonrpc: "2.0", id, result: value });
    const error = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
    switch (method) {
      case "getTokenAccountsByOwner": {
        const baseUnits = ledger.readWalletUsdc(params[0]);
        const context = { slot: 1 };
        if (baseUnits === null) {
          return result({ context, value: [] });
        }
        return result({
          context,
          value: [
            {
              pubkey: associatedTokenAddress(params[0]),
              account: {
                data: {
                  parsed: { info: { tokenAmount: { amount: String(baseUnits), decimals: 6 } } },
                },
              },
            },
          ],
        });
      }
      case "sendTransaction": {
        sentTransactions.push(params[0]);
        try {
          return result(ledger.land(params[0]));
        } catch (landError) {
          return error(-32002, `Transaction simulation failed: ${landError.message}`);
        }
      }
      case "getSignatureStatuses": {
        const landed = ledger.landedSignatures.get(params[0][0]);
        return result({
          context: { slot: 1 },
          value: [
            landed === undefined
              ? null
              : { confirmationStatus: "confirmed", err: landed.error, confirmations: 1, slot: 1 },
          ],
        });
      }
      case "isBlockhashValid":
        return result({ context: { slot: 1 }, value: true });
      default:
        return error(-32601, `fake RPC has no method ${String(method)}`);
    }
  };

  const server = createServer((request, response) => {
    void (async () => {
      if (request.method !== "POST") {
        return sendJson(response, 405, { error: "JSON-RPC needs POST" });
      }
      const body = await readJsonBody(request);
      calls.push({ method: body.method, params: body.params });
      return sendJson(response, 200, answer(body));
    })();
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });

  return {
    origin: `http://127.0.0.1:${String(port)}`,
    calls,
    sentTransactions,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}
