<!--
  File: apps/chop-api/README.md
  Purpose: what chop-api serves (routes, response fields, freshness states), how its Imperial market-data cache
  and wallet sign-in pass-through work, how to configure, run and load-test it, and the open items that affect it.
-->

# @the-chop/chop-api

The Chop's backend. Since T3 it is a cached market-data proxy: the browser reads market data from chop-api, and
chop-api talks to Imperial at a fixed rate no matter how many visitors are online. Since T4 it also passes wallet
sign-in through to Imperial and forwards the user's JWT on signed reads, without keeping or logging it.

## How the cache works

| Data                            | Imperial source                     | Refresh                                                                   |
| ------------------------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| Mark price, 24h change, bid/ask | WebSocket `wss://.../ws/market`     | Pushed by Imperial, at most once a second per market. Outside rate limits |
| Prices while the stream is down | `GET /api/v1/armada/markets`        | Every 2 s until the stream is back                                        |
| Market list, leverage, funding  | `GET /api/v1/armada/markets`        | Every 60 s                                                                |
| Halt status                     | `GET /api/v1/armada/halt?asset=...` | On demand per market, reused 5 s, at most 240 calls a minute              |

Visitors only read memory. Bodies that are the same for everyone (`/v1/markets`, `/v1/prices`) are serialized once
per change and carry an ETag, so a client that sends `If-None-Match` gets a 304 while nothing changed. Concurrent
halt lookups for one market share one Imperial call; unknown symbols never reach Imperial. Half of the halt budget is
kept for markets nobody has asked about yet; refreshes of a known market use the other half and, once it is spent,
serve the last answer with `stale: true`.

## Routes

All responses are JSON. Errors use `{ "error": { "code", "message" } }`.

| Route                          | Answer                                                                                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /health`                  | Liveness plus `marketData`: `state`, `priceSource`, `pricesUpdatedAt`, `priceAgeMilliseconds`, `catalogUpdatedAt`, `catalogAgeMilliseconds`, `marketCount`, `streamConnected`, `rateLimitedUntil`. Never calls Imperial; always 200 while the process is up. |
| `GET /v1/markets`              | `{ status, markets }`: every listed market (see fields below). ETag.                                                                                                                                                                                         |
| `GET /v1/prices`               | `{ status, prices }`: symbol, mark, 24h change, bid, ask, source, observed time. ETag. `?symbols=BTC,ETH` (up to 50) filters.                                                                                                                                |
| `GET /v1/markets/:symbol`      | `{ status, market }`. 404 `MARKET_NOT_FOUND`, 400 `INVALID_SYMBOL`, 503 while the list is loading.                                                                                                                                                           |
| `GET /v1/markets/:symbol/halt` | `{ halt }`: `halted`, `planned`, `warehoused`, `failover`, `haltedSince`, `observedAt`, `stale`. 503 `UPSTREAM_RATE_LIMITED` with `Retry-After` when the budget is spent and no earlier answer exists.                                                       |
| `GET /v1/auth/nonce`           | `{ nonce, messagePrefix, validForSeconds }`: a Unix-millisecond nonce from chop-api's clock for the message `imperial:mobile-connect:{wallet}:{nonce}`. `no-store`.                                                                                          |
| `POST /v1/auth/sign-in`        | Body `{ wallet, message, signature }` (base58 ed25519). Checked locally (wallet, exact message, nonce age, signature), then `/mobile/connect` and `/mobile/exchange`. `{ session: { wallet, jwt, expiresAt } }`, `no-store`. Codes below.                    |
| `POST /v1/auth/sign-out`       | `Authorization: Bearer <jwt>`, body `{ wallet }`. Calls `/mobile/revoke`. `{ status: "revoked" }`, or `"already_invalid"` when Imperial no longer accepted the JWT.                                                                                          |
| `GET /v1/account/balances`     | `Authorization: Bearer <jwt>`, `?wallet=`. `{ wallet, profiles: [{ profileIndex, usdcBaseUnits }], totalIdleUsdcBaseUnits }` from `/mobile/balances`. 401 `SESSION_INVALID` when Imperial refuses the JWT.                                                   |

### Deposit and withdraw (T5)

Every funds route needs `Authorization: Bearer <jwt>` and the matching `wallet`, answers `no-store`, and first checks
the session against `/mobile/balances` (wallet match) so nobody without the wallet's session can use up its
sponsored transactions. Amounts are USDC base units (6 decimals); profiles are 0 to 5.

| Route                                | Behaviour                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/funds/overview`             | `?wallet=&profileIndex=`. `{ wallet, profileIndex, profiles[6] { profileIndex, name, marginMode, idleUsdcBaseUnits }, walletUsdc, crossMargin }`. Balances are required; the USDC in the wallet's associated token account (Solana RPC; build-tx deposits only from that account) and the Cross margin (`/armada/margin`) degrade to `{ status: "unavailable", message }`. |
| `POST /v1/funds/transfers`           | Body `{ wallet, mode: "deposit" \| "withdraw", profileIndex, amountBaseUnits }`. Calls `/deposit/build-tx` once with the session, decodes the transaction, requires the wallet as a signer with an empty slot and every other signature valid. `{ transaction, transactionVersion, feePaidBy, submitBeforeMilliseconds }`.                                                 |
| `POST /v1/funds/transfers/submit`    | Body `{ wallet, transaction }` (base64, wallet-signed). Only a transaction chop-api built for this wallet in the last 3 minutes, with every signature valid, is sent, once, with preflight. 200 `submitted` or `already_submitted`; 202 `outcome_unknown` when Solana's answer was lost (follow the signature, never resend).                                              |
| `GET /v1/funds/transfers/:signature` | `?wallet=`. `{ signature, state: "pending" \| "confirmed" \| "failed" \| "expired", mode, profileIndex, amountBaseUnits }`. `expired` only after the blockhash is invalid and a second status read still does not see the transaction. Kept 30 minutes.                                                                                                                    |

Funds error codes: `TRANSFER_REFUSED` (422, Imperial's refusal text verbatim), `TRANSFER_NOT_BUILT` (502 or 504),
`UNEXPECTED_TRANSACTION` (502, Imperial's transaction failed chop-api's checks), `TRANSFER_NOT_FOUND` (409, not built
here, expired or another wallet's), `INVALID_TRANSACTION` (400), `SIGNATURE_INVALID` and `TRANSACTION_REJECTED` (422,
the second carries Solana's preflight reason), `SOLANA_RATE_LIMITED` (429), `SOLANA_UNAVAILABLE` (502), and the
session codes `MISSING_SESSION`, `SESSION_INVALID`, `SESSION_WALLET_MISMATCH` (401). The two POST routes are limited
to `CHOP_API_TRANSFERS_PER_VISITOR_PER_MINUTE` (default 20) per visitor. Nothing that moves funds is ever retried.

Market fields: `symbol`, `marketId`, `markPrice`, `dailyPriceChangePercent`, `bestBid`, `bestAsk`, `priceSource`
(`stream` or `rest`), `priceObservedAt`, `fundingRateHourlyPercent` (Imperial's own), `referenceFundingRateHourlyPercent`,
`volume24hUsd`, `openInterest` (base units), `maxLeverage`, `crossMaxLeverage`, `reduceOnly`, `priceDecimals`,
`sizeDecimals`, `minOrderUsd`, `minBaseAmount`, `listedAt`. Symbols are case-insensitive in paths.

`status` on list responses: `state`, `priceSource`, `pricesUpdatedAt`, `catalogUpdatedAt`. Ages are computed by the
client from those timestamps (or read from `/health`), so list bodies stay cacheable.

### Freshness states (for the DataChip)

| `state`        | Meaning                                                       |
| -------------- | ------------------------------------------------------------- |
| `live`         | Stream connected and the newest price is at most 10 s old.    |
| `fallback`     | Stream down; REST polling keeps the newest price within 25 s. |
| `delayed`      | Prices exist but are older than those limits.                 |
| `rate_limited` | Imperial answered 429 and the stream is not covering prices.  |
| `offline`      | No price yet, or the newest is more than 2 minutes old.       |

Every visitor IP is limited to `CHOP_API_RATE_LIMIT_PER_MINUTE` requests a minute (default 300; 429 `RATE_LIMITED`).

### Sign-in error codes

`INVALID_SIGN_IN_REQUEST`, `INVALID_WALLET`, `INVALID_SIGNATURE`, `SIGN_IN_MESSAGE_MISMATCH`, `SIGN_IN_MESSAGE_EXPIRED`,
`SIGN_IN_MESSAGE_NOT_YET_VALID` (400) and `SIGNATURE_MISMATCH` (401) are refused before Imperial is called.
`SIGN_IN_REJECTED` (401) is Imperial's opaque 401, `SIGN_IN_REFUSED` (400) carries Imperial's 400 reason verbatim,
`SIGN_IN_INCOMPLETE` (502) means the connect code was issued but not redeemed (sign a new message). `RATE_LIMITED`
(429, per visitor), `SIGN_IN_BUSY` (503, global budget) and `UPSTREAM_RATE_LIMITED` (429, Imperial) carry
`Retry-After`. Neither POST is retried: the nonce and the connect code are single-use.

### Session handling

The JWT is returned once, in the sign-in body, and afterwards only travels in the `Authorization` header of a
signed call. chop-api never stores, caches or logs it: Fastify's serializers omit headers and bodies, the logger
redacts `authorization`, `jwt` and `session.jwt` paths, Imperial client errors are scrubbed of it, and
`src/routes/auth.test.ts` runs a sign-in, a balances read and a sign-out at trace level and fails if the JWT appears in
any log line. Sign-in shares the market-data `ImperialClient`, so its token bucket counts every unsigned call from
this server's IP.

## Configuration

Every variable is documented in `.env.example` and validated in `src/config/env.ts`. Startup fails if the planned
unsigned Imperial traffic (2 s fallback polls, plus the halt budget, plus two calls per sign-in in the sign-in budget)
would exceed 90% of Imperial's documented 600 requests a minute for one IP. Defaults: 30 + 240 + 2 x 25 = 320.

## Run and test

```bash
pnpm --filter @the-chop/chop-api dev     # http://127.0.0.1:8787
curl http://127.0.0.1:8787/health
curl http://127.0.0.1:8787/v1/prices?symbols=BTC,SOL
pnpm --filter @the-chop/chop-api test

# T3 "done when": 1,000 visitors for 60 s against live Imperial; fails if Imperial's limits would be exceeded.
pnpm --filter @the-chop/chop-api load-test
pnpm --filter @the-chop/chop-api load-test --offline --duration-seconds 20   # recorded responses, no network
```

In a cloud sandbox behind an HTTP proxy, prefix live commands with `NODE_USE_ENV_PROXY=1`.

## Open items

- **[Open]** Imperial has no bulk halt endpoint. Halt chips for every row of a 340-market list would need about
  4,100 calls a minute at a 5 s refresh; chop-api serves halts per market under a budget instead. Ask Imperial for a
  bulk endpoint or a halt field on the stream.
- **[Assumption]** The /ws/market frame shapes come from the spec's prose and live frames; Imperial publishes no
  schema for them. Frames that fail validation are logged and skipped.
- **[Assumption]** Imperial's limit of 600 requests a minute (burst 120) per IP for unsigned calls, as documented
  on 2026-12-12. Asking Imperial for a higher server limit (plan section 7, question 9) is still open.
- **[Assumption]** One chop-api process (T13). The per-IP limit and caches are in memory; several processes would
  need a shared store.
- **[Assumption]** Imperial counts unsigned `/mobile/connect` and `/mobile/exchange` calls against the server IP's
  budget like other unsigned calls. With the defaults, 25 sign-ins a minute across all visitors fit; a launch spike
  above that is answered `SIGN_IN_BUSY` with a wait. A higher server limit from Imperial would lift this.
- **[Open]** Imperial applies `/mobile/revoke` after a short delay (seen live on 2026-12-13: from 0.2 s to over 8 s),
  so a revoked JWT can still be accepted for a few seconds.
- **[Open]** `/deposit/cosign-tx` appears only in the spec's prose, not as a path; chop-api does not use it, and it
  does not use build-tx's `feePayer` option, so every transfer is sponsored by Imperial.
- **[Assumption]** USDC mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (Solana mainnet), used for the wallet's
  USDC balance only; Imperial chooses the mint inside the transactions it builds.
- **[Assumption]** A sponsored build comes back with every signer except the wallet already signed (the spec's 200
  description says Imperial "has signed as sponsor"). chop-api refuses anything else as `UNEXPECTED_TRANSACTION`.
- **[Open]** The production Solana RPC provider (`CHOP_API_SOLANA_RPC_URL`). The default public mainnet endpoint is
  rate-limited and meant for development.
- **[Assumption]** The transfer registry (builds and submitted signatures) is in memory, like the other caches: a
  restart forgets transfers in flight, which then cannot be submitted (the user builds again) or followed (the
  explorer link still works).
- **[Open]** The spec's prose names the exchange field `expires_at`; its schema and the live API use `expiresAt`.
  chop-api accepts `expiresAt` only.
- Order books (`/armada/orderbook`) are not proxied yet; the stream's best bid and ask cover the board. The trade
  screen (T10) and order ticket (T6) will add them.
