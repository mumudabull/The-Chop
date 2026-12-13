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
| `apps/chop-api`            | Fastify backend: cached Imperial market-data proxy (see its README); trading later.  |
| `packages/imperial-client` | Typed Imperial API client generated from the official OpenAPI spec (see its README). |
| `packages/tsconfig`        | Shared strict TypeScript presets (`base`, `node`, `nextjs`).                         |
| `packages/eslint-config`   | Shared ESLint flat configs (strict type-aware TypeScript, plus Next.js rules).       |
| `.github/workflows`        | CI: install, format check, typecheck, lint, test and build on every push and PR.     |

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

| Command             | Effect                                                   |
| ------------------- | -------------------------------------------------------- |
| `pnpm dev`          | Runs every app in watch mode.                            |
| `pnpm build`        | Builds chop-api to `apps/chop-api/dist` and the web app. |
| `pnpm typecheck`    | `tsc --noEmit` in every package.                         |
| `pnpm lint`         | ESLint with zero warnings allowed.                       |
| `pnpm test`         | Vitest suites (chop-api, imperial-client).               |
| `pnpm format:check` | Prettier check (`pnpm format` rewrites files).           |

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
- **[Open]** Imperial's CORS policy for third-party origins. The design assumes all calls go through chop-api.
- **[Open]** Use of Imperial's name and logo. Only the plain execution statement in the footer for now.
- **[Open]** Imperial spec gaps (builder fee preview, candles, revoke-all, idempotency keys) are listed in
  `packages/imperial-client/README.md`.
- **[Open]** No bulk halt endpoint, so chop-api fetches halt status per market on demand under a budget (see
  `apps/chop-api/README.md`).
