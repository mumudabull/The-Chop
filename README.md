<!--
  File: README.md
  Purpose: orientation for developers working on The Chop monorepo: layout, setup, scripts and open items.
-->

# The Chop

A Snibbu-branded trading front end for snibbu.fun. Every market shows its CHOP regime (how sideways it has
been over the last 14 days), and orders execute on Imperial's perpetuals API on Solana.

The CHOP Index describes how a market has moved. It is not a trade signal.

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

## Degen ticket (D1 and D3)

The owner's direction from December 2026 is that The Chop is a degen version of Imperial. On the order ticket that
means:

- Leverage opens at the market's own maximum until the trader picks one (`resolveDraftLeverage` in
  `apps/web/src/lib/trading/order-ticket-state.ts`), with three tier buttons derived from that maximum
  (`leverageTiers` in `order-ticket-math.ts`).
- Direction is two coloured buttons, and `OutcomeBlock` shows the doubling price (before fees and funding) and
  Imperial's projected liquidation price while the order is edited. The gain and loss colours are the `gain` and
  `loss` tokens in `globals.css`; they always sit next to a word or a sign.
- One tap is a switch on the ticket, off by default and off again after a reload. When on, one press sends a market
  open: it opens Review, waits for Imperial's preflight to pass and presses Confirm itself, so the double-fill guards
  are unchanged. A refused or unavailable preflight, or moved prices, leave the Review on screen. Limit, TP, SL and
  close orders always go through Review.
- `CHOP_API_DEFAULT_LEVERAGE_CAP` now defaults to 1000, which means no cap. Setting a lower value brings back the
  cap tick and the "Proceed above my cap" step.

Two copy rules from the passdown are knowingly set aside here and marked `[Degen]` in `order-ticket-copy.ts`: the
tier names are playful and the doubling line states what a favourable move would pay.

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
- `pnpm --filter @the-chop/web e2e:funds` runs the deposit and withdraw browser test (T5): a fake Imperial and a fake
  Solana RPC share a ledger of test USDC, and the test wallet signs real wire-format transactions. It checks a deposit
  and a withdrawal end to end, that each transaction is sent once, blocked amounts, a declined and an altered
  signature, Imperial's refusal text, axe on the dialog, and the phone menu. No network and no real funds.
  chop-api reads Solana through `CHOP_API_SOLANA_RPC_URL` (default: the public mainnet endpoint).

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
