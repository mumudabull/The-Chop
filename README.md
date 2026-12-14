<!--
  File: README.md
  Purpose: orientation for developers working on The Chop monorepo: layout, setup, scripts and open items.
-->

# The Chop

A Snibbu-branded trading front end for snibbu.fun. Every market shows its CHOP regime (how sideways it has
been over the last 14 days), and orders execute on Imperial's perpetuals API on Solana.

The CHOP Index describes how a market has moved. It is not a trade signal.

## CHOP grade

The score is the Choppiness Index, length 14, on daily mark candles that close at 00:00 UTC. A letter and a
tier name describe that score. They are not a trade signal and not a ranking by profit.

| Score         | Letter | Tier                                                                   |
| ------------- | ------ | ---------------------------------------------------------------------- |
| 80 to 100     | A      | Locked crab (Snibbu)                                                   |
| 61.8 up to 80 | B      | Crab range (Snibbu)                                                    |
| 50 up to 61.8 | C      | Soft range while Snibbu still holds, otherwise Drift                   |
| 38.2 up to 50 | D      | Turning                                                                |
| 0 up to 38.2  | E      | Trending (Mumu if the 14-day move was up, Bobo if it was down or flat) |
| Shock day     | S      | Dodo, for that one day. The streak goes back to one.                   |

Snibbu starts at 61.8 and holds until the score falls below 50. A shock day is a move at least three times
the median daily swing of the previous 14 days. A Dodo day does not end a Snibbu range. The range ends only when the score falls below 50. The rules live in `apps/web/src/components/chop-grade/grade.ts`.

The page reads grades only through `loadChopGrades()` in `apps/web/src/components/chop-grade/load-chop-grades.ts`.
Imperial's spec has no candle path yet, and chop-api is not deployed, so that function returns unavailable and
the page says "CHOP data connects when the API is live." It does not invent scores. T8 is the service that
fills the function in. T9 is the CHOP board on top of that service.

## Layout

| Path                       | What it is                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `apps/web`                 | Next.js App Router front end (TypeScript, Tailwind CSS v4, Inter, lucide-react).     |
| `apps/chop-api`            | Fastify backend: Imperial market-data proxy and sign-in pass-through (see README).   |
| `packages/imperial-client` | Typed Imperial API client generated from the official OpenAPI spec (see its README). |
| `packages/tsconfig`        | Shared strict TypeScript presets (`base`, `node`, `nextjs`).                         |
| `packages/eslint-config`   | Shared ESLint flat configs (strict type-aware TypeScript, plus Next.js rules).       |
| `.github/workflows`        | CI: checks, build, gallery a11y audit and browser sign-in test on every push and PR. |

The browser talks only to chop-api, never to Imperial directly, so the builder code, caching and rate-limit
handling stay in one place.

## Requirements

- Node.js 22.12 or newer
- pnpm 10 (the exact version is pinned in `package.json` under `packageManager`; `corepack enable` picks it up)

## Getting started

```bash
pnpm install
cp apps/chop-api/.env.example apps/chop-api/.env      # optional, defaults work for local development
cp apps/web/.env.example apps/web/.env.local          # optional
pnpm dev                                              # web on http://localhost:3000, chop-api on http://127.0.0.1:8787
curl http://127.0.0.1:8787/health
```

## Scripts (run from the repository root)

| Command             | Effect                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pnpm dev`          | Runs every app in watch mode.                                                                               |
| `pnpm build`        | Builds chop-api to `apps/chop-api/dist` and the web app, then verifies `/dev/ui` and fixtures are excluded. |
| `pnpm typecheck`    | `tsc --noEmit` in every package.                                                                            |
| `pnpm lint`         | ESLint with zero warnings allowed.                                                                          |
| `pnpm test`         | Vitest suites (chop-api, imperial-client, web).                                                             |
| `pnpm format:check` | Prettier check (`pnpm format` rewrites files).                                                              |

## Design system and component gallery (U0)

- Tokens live in `apps/web/src/app/globals.css`: the Section 4.3 colours, the passdown 2.3 type scale (`text-display`,
  `text-title`, `text-heading`, `text-body`, `text-table`, `text-caption`, `text-price-lg`), radius (`rounded-card`,
  `rounded-input`, `rounded-chip`, `rounded-full`), breakpoints `md` 768, `lg` 1024, `xl` 1280, `2xl` 1440, and no
  shadows. Tailwind's default palette, sizes, radii and shadows are removed, so off-system classes do not resolve.
- Primitives live in `apps/web/src/components/ui`. Interface copy from passdown 2.6 and 2.8 lives in
  `apps/web/src/lib/interface-copy.ts`; compliance lines stay in `apps/web/src/lib/compliance-copy.ts`.
- `pnpm dev`, then open http://localhost:3000/dev/ui for the gallery: tokens, every primitive, and every state from
  passdown 2.6 rendered from fixtures. The route only exists under `next dev` (`page.dev.tsx` is a page extension
  registered for the dev server only), and `apps/web/scripts/verify-build-excludes-dev.mjs` fails `pnpm build` if it
  or its fixtures reach production output.
- Code in `apps/web/src/dev` (gallery and fixtures) may only be imported from `src/dev` or a `.dev.tsx` route; ESLint
  enforces this (`apps/web/eslint.dev-boundary.js`).
- `pnpm --filter @the-chop/web audit:a11y` starts the dev server and runs axe on `/dev/ui` at 1440, 1280 and 390 wide.
  It needs a Playwright Chromium (`pnpm --filter @the-chop/web exec playwright install chromium`, or set
  `CHOP_CHROMIUM_EXECUTABLE_PATH`). Add `--screenshots <dir>` to save full-page captures. CI runs it as its own job.

## Wallet sign-in (T4)

- The browser finds Solana wallets through the Wallet Standard (`apps/web/src/lib/wallets/solana-wallets.ts`), shows
  the exact message `imperial:mobile-connect:{wallet}:{nonce}`, has the wallet sign it, and chop-api exchanges the
  signature for Imperial's JWT (`/v1/auth/*`). The Chop only ever asks for a message signature.
- The JWT lives in one private field of `apps/web/src/lib/session/session-store.ts`: not in localStorage,
  sessionStorage, cookies, IndexedDB, the Cache API, the URL or React state. A reload or closed tab ends the session
  and revokes it at Imperial (`pagehide`, `keepalive`). Expiry opens the re-sign sheet without touching other state.
- Components: `ConnectModal`, `SignInStep`, `AccountMenu`, `SessionExpiredSheet`, `AccountControl` (drops into the
  top bar) and the `TradingGate` placeholder in `apps/web/src/components/auth`. Gate wording lives in
  `apps/web/src/lib/eligibility-copy.ts` [Open] until Imperial provides its own (T11).
- `NEXT_PUBLIC_CHOP_API_URL` (web, in `apps/web/.env.local`, for example `http://127.0.0.1:8787`) points the browser
  at chop-api; empty means sign-in reports the server is not set up; chop-api's `CHOP_API_ALLOWED_ORIGINS` must list
  the web origin.
- `pnpm --filter @the-chop/web e2e:sign-in` runs the browser test: a local fake Imperial, chop-api and `next dev`, a
  Wallet Standard test wallet with a non-extractable in-page key, and checks for sign-in, balances, no JWT in any
  storage or log, reload, expiry, a refused session and disconnect. `--live` uses real Imperial instead (needs
  network; a throwaway key signs in, reads empty balances and is revoked). `--screenshots <dir>` saves captures.

To run chop-api in production mode after building: `pnpm --filter @the-chop/chop-api start`.

Imperial client tooling (network access to api.imperial.trade required):

- `pnpm --filter @the-chop/imperial-client gen:imperial` refreshes the committed OpenAPI snapshot and regenerates
  the types.
- `pnpm --filter @the-chop/imperial-client fetch:markets` prints Imperial's live market list.
- `pnpm --filter @the-chop/chop-api load-test` runs the 1,000-visitor load test against live Imperial (`--offline`
  uses recorded responses instead).

Behind an HTTP proxy (cloud sandboxes), Node's fetch and WebSocket need `NODE_USE_ENV_PROXY=1` to reach Imperial.

## Rules that apply to every change

- Never request, handle or store a private key or seed phrase. Only wallet signatures.
- The Imperial JWT lives in browser memory only. chop-api forwards it and never logs or persists it.
- Never commit secrets. Configuration is documented in each app's `.env.example`.
- No copy that frames the CHOP Index as a buy or sell signal, promises returns, or helps anyone get around
  geographic restrictions.
- Design (plan section 4.3): light and minimal, one slate-blue accent, no purple, glow, gradients or neon.
  Tailwind's default palette is removed in `apps/web/src/app/globals.css`, so only the design tokens exist.

## Open items affecting this repository

- **[Open]** Hosting at `snibbu.fun/chop` or `chop.snibbu.fun`. Controlled by `CHOP_WEB_BASE_PATH` (web) and
  `CHOP_API_ALLOWED_ORIGINS` (chop-api).
- **[Open]** Imperial's CORS policy for third-party origins. Its sign-in endpoints answered
  `access-control-allow-origin: *` on 2026-12-13, but the design keeps every call going through chop-api.
- **[Open]** Use of Imperial's name and logo. Only the plain execution statement in the footer for now.
- **[Open]** Imperial spec gaps (builder fee preview, candles, revoke-all, idempotency keys) are listed in
  `packages/imperial-client/README.md`.
- **[Open]** No bulk halt endpoint, so chop-api fetches halt status per market on demand under a budget (see
  `apps/chop-api/README.md`).
