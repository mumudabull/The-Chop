// File: apps/web/scripts/e2e-support/fake-imperial-auth-server.mjs
// Purpose: TEST ONLY. A local stand-in for Imperial's sign-in and balance endpoints, so the browser sign-in test
// runs in CI without network access or real accounts. It enforces what Imperial documents: the exact
// `imperial:mobile-connect:{wallet}:{nonce}` message, a real ed25519 signature check, a fresh single-use nonce, a
// single-use 5-minute connect code, Bearer JWTs that can be revoked, and balances and Imperial Points only for a
// live JWT (points in Imperial's MobilePointsResponse shape, a fixed made-up total: FAKE_SEASON_POINTS). It also
// answers the market list (empty) so chop-api starts cleanly. Given a FundsLedger
// (e2e-support/fake-solana-funds.mjs) it also answers the deposit and withdraw endpoints (T5): POST /deposit/build-tx
// (session required), GET /armada/margin (an empty Cross account) and the profiles list, and balances come from the
// ledger. Records every request for the test's assertions.
// Never imported by the app; the web build does not include scripts/.

import { createPublicKey, randomBytes, verify } from "node:crypto";
import { createServer } from "node:http";
import bs58 from "bs58";

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const MESSAGE_PATTERN = /^imperial:mobile-connect:([1-9A-HJ-NP-Za-km-z]{32,44}):([0-9]{1,13})$/;
const NONCE_WINDOW_MILLISECONDS = 5 * 60 * 1000;
const CONNECT_CODE_LIFETIME_MILLISECONDS = 5 * 60 * 1000;
const DEFAULT_SESSION_LIFETIME_SECONDS = 30 * 24 * 3600;
/** Season total the fake answers for every live session; made up for tests, not an Imperial figure. */
export const FAKE_SEASON_POINTS = 2750;
export const FAKE_SEASON_NAME = "Season 1";

function base64Url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

/** A JWT-shaped token unique per issue. Not a signed JWT: only this fake ever reads it. */
function issueFakeJwt(wallet) {
  const header = base64Url(JSON.stringify({ alg: "none", typ: "JWT" }));
  const payload = base64Url(JSON.stringify({ wallet, jti: randomBytes(12).toString("hex") }));
  return `${header}.${payload}.${base64Url(randomBytes(32))}`;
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
  const text = Buffer.concat(chunks).toString("utf8");
  if (text === "") {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function verifySignature(wallet, message, signature) {
  try {
    const publicKeyBytes = bs58.decode(wallet);
    const signatureBytes = bs58.decode(signature);
    if (publicKeyBytes.length !== 32 || signatureBytes.length !== 64) {
      return false;
    }
    const publicKey = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, publicKeyBytes]),
      format: "der",
      type: "spki",
    });
    return verify(null, Buffer.from(message, "utf8"), publicKey, signatureBytes);
  } catch {
    return false;
  }
}

/** An empty Cross margin account, as Imperial answers GET /armada/margin for a wallet with no collateral. */
const EMPTY_CROSS_MARGIN = {
  primeBound: false,
  collateralUsd: 0,
  debtUsd: 0,
  effectiveCollateralUsd: 0,
  liquidationPending: false,
  openPositions: 0,
  freeCollateralUsd: 0,
  withdrawableNowUsd: 0,
  withdrawableTotalUsd: 0,
  heldProfitUsd: null,
  profitAvailableAt: null,
  profitFullyAvailableAt: null,
};

/**
 * Starts the fake on 127.0.0.1:`port`. Returns controls the test uses: the request log, the issued and revoked
 * JWTs, and setters for the next session's lifetime and for revoking a JWT out of band. `options.fundsLedger`
 * turns on the deposit and withdraw endpoints.
 */
export async function startFakeImperial(port, options = {}) {
  const fundsLedger = options.fundsLedger ?? null;
  const requests = [];
  const usedNonces = new Set();
  const connectCodes = new Map();
  const liveJwts = new Map();
  const revokedJwts = new Set();
  const issuedJwts = [];
  let sessionLifetimeSeconds = DEFAULT_SESSION_LIFETIME_SECONDS;

  const readBearer = (request) => {
    const match = /^Bearer (.+)$/.exec(request.headers.authorization ?? "");
    return match === null ? null : match[1];
  };

  /** The live session for a Bearer token, or the 401 body Imperial answers. */
  const readSession = (bearer) => {
    if (bearer === null) {
      return { error: "Missing Authorization header" };
    }
    if (revokedJwts.has(bearer)) {
      return { error: "JWT has been revoked" };
    }
    const session = liveJwts.get(bearer);
    if (session === undefined || session.expiresAt * 1000 < Date.now()) {
      return { error: "Invalid JWT: InvalidToken" };
    }
    return { session };
  };

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", `http://127.0.0.1:${String(port)}`);
      const body = request.method === "POST" ? await readJsonBody(request) : null;
      const bearer = readBearer(request);
      requests.push({ method: request.method, path: url.pathname, bearer, body });

      switch (`${request.method ?? ""} ${url.pathname}`) {
        case "GET /api/v1/armada/markets":
          return sendJson(response, 200, []);
        case "GET /api/v1/armada/halt":
          return sendJson(response, 404, { error: "Unknown market" });
        case "POST /api/v1/mobile/connect": {
          if (
            typeof body?.wallet !== "string" ||
            typeof body.message !== "string" ||
            typeof body.signature !== "string"
          ) {
            return sendJson(response, 400, { error: "Invalid request body" });
          }
          const match = MESSAGE_PATTERN.exec(body.message);
          if (match === null || match[1] !== body.wallet) {
            return sendJson(response, 400, { error: "Invalid message format" });
          }
          const nonce = Number(match[2]);
          const nonceMilliseconds = nonce < 100_000_000_000 ? nonce * 1000 : nonce;
          if (Math.abs(Date.now() - nonceMilliseconds) > NONCE_WINDOW_MILLISECONDS) {
            return sendJson(response, 401, { error: "Failed to generate mobile session" });
          }
          const nonceKey = `${body.wallet}:${match[2]}`;
          if (usedNonces.has(nonceKey)) {
            return sendJson(response, 400, { error: "Nonce already used" });
          }
          if (!verifySignature(body.wallet, body.message, body.signature)) {
            return sendJson(response, 401, { error: "Failed to generate mobile session" });
          }
          usedNonces.add(nonceKey);
          const code = randomBytes(16).toString("hex");
          connectCodes.set(code, {
            wallet: body.wallet,
            expiresAt: Date.now() + CONNECT_CODE_LIFETIME_MILLISECONDS,
          });
          return sendJson(response, 200, { code });
        }
        case "POST /api/v1/mobile/exchange": {
          const entry = typeof body?.code === "string" ? connectCodes.get(body.code) : undefined;
          if (entry === undefined || entry.expiresAt < Date.now()) {
            return sendJson(response, 401, { error: "Invalid or expired connect code" });
          }
          connectCodes.delete(body.code);
          const jwt = issueFakeJwt(entry.wallet);
          const expiresAt = Math.floor(Date.now() / 1000) + sessionLifetimeSeconds;
          liveJwts.set(jwt, { wallet: entry.wallet, expiresAt });
          issuedJwts.push(jwt);
          return sendJson(response, 200, { jwt, expiresAt });
        }
        case "GET /api/v1/mobile/balances": {
          const { session, error } = readSession(bearer);
          if (session === undefined) {
            return sendJson(response, 401, { error });
          }
          return sendJson(response, 200, {
            wallet: session.wallet,
            profiles: [0, 1, 2, 3, 4, 5].map((profileIndex) => ({
              profileIndex,
              profilePda: bs58.encode(randomBytes(32)),
              usdc:
                fundsLedger === null
                  ? 0
                  : fundsLedger.readProfileUsdc(session.wallet, profileIndex),
            })),
          });
        }
        case "GET /api/v1/armada/margin": {
          if (fundsLedger === null) {
            break;
          }
          return sendJson(response, 200, EMPTY_CROSS_MARGIN);
        }
        case "POST /api/v1/deposit/build-tx": {
          if (fundsLedger === null) {
            break;
          }
          const { session, error } = readSession(bearer);
          if (session === undefined) {
            return sendJson(response, 401, { error });
          }
          if (body?.wallet !== session.wallet) {
            return sendJson(response, 403, { error: "Session does not belong to this wallet" });
          }
          if (body.mode !== "deposit" && body.mode !== "withdraw") {
            return sendJson(response, 400, { error: "mode must be 'deposit' or 'withdraw'" });
          }
          if (
            !Number.isInteger(body.profileIndex) ||
            body.profileIndex < 0 ||
            body.profileIndex > 5
          ) {
            return sendJson(response, 400, { error: "Invalid profile index" });
          }
          const built = fundsLedger.buildTransfer(body);
          return sendJson(response, built.status, built.body);
        }
        case "GET /api/v1/mobile/points": {
          if (bearer === null) {
            return sendJson(response, 401, { error: "Missing Authorization header" });
          }
          if (revokedJwts.has(bearer)) {
            return sendJson(response, 401, { error: "JWT has been revoked" });
          }
          const pointsSession = liveJwts.get(bearer);
          if (pointsSession === undefined || pointsSession.expiresAt * 1000 < Date.now()) {
            return sendJson(response, 401, { error: "Invalid JWT: InvalidToken" });
          }
          return sendJson(response, 200, {
            wallet: pointsSession.wallet,
            seasonName: FAKE_SEASON_NAME,
            seasonPoints: FAKE_SEASON_POINTS,
            seasonPointsMicros: FAKE_SEASON_POINTS * 1_000_000,
          });
        }
        case "POST /api/v1/mobile/revoke": {
          if (bearer === null || !liveJwts.has(bearer)) {
            return sendJson(response, 401, { error: "Missing or invalid Bearer token" });
          }
          if (revokedJwts.has(bearer)) {
            return sendJson(response, 401, { error: "JWT has been revoked" });
          }
          revokedJwts.add(bearer);
          return sendJson(response, 200, { success: true });
        }
        default: {
          const profilesMatch = /^\/api\/v1\/passthrough\/users\/([^/]+)\/profiles$/.exec(
            url.pathname,
          );
          if (fundsLedger !== null && request.method === "GET" && profilesMatch !== null) {
            return sendJson(response, 200, {
              profiles: [0, 1, 2, 3, 4, 5].map((profileIndex) => ({
                profileIndex,
                profilePda: bs58.encode(randomBytes(32)),
                excludedVenues: [],
                marginMode: profileIndex === 0 ? "unified" : "isolated",
                positionMode: "one_way",
              })),
            });
          }
        }
      }
      return sendJson(response, 404, { error: `fake Imperial has no route ${url.pathname}` });
    })();
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });

  return {
    origin: `http://127.0.0.1:${String(port)}`,
    requests,
    issuedJwts,
    revokedJwts,
    setSessionLifetimeSeconds(seconds) {
      sessionLifetimeSeconds = seconds;
    },
    revokeOutOfBand(jwt) {
      revokedJwts.add(jwt);
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}
