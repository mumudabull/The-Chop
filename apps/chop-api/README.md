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
- **[Open]** The spec's prose names the exchange field `expires_at`; its schema and the live API use `expiresAt`.
  chop-api accepts `expiresAt` only.
- Order books (`/armada/orderbook`) are not proxied yet; the stream's best bid and ask cover the board. The trade
  screen (T10) and order ticket (T6) will add them.
