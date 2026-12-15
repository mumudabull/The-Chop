<!--
  File: docs/deployment.md
  Purpose: how The Chop is deployed for previews and, later, production: the web app on Vercel and chop-api as an
  always-on container (Railway recommended). Exact project settings, environment variables, how the two connect,
  and what a preview does and does not show. Contains no secrets and must never contain any.
-->

# Deploying The Chop

The Chop has two deployable parts with different hosting needs. `apps/web` is a Next.js app and belongs on Vercel,
which builds it from GitHub on every push. `apps/chop-api` is a long-running Fastify process that keeps a WebSocket
open to Imperial (`wss://api.imperial.trade/ws/market`) and holds the market-data cache in memory, so it must run as
one always-on container. Vercel Functions are request-scoped and cannot hold that connection or that cache, so
chop-api does not go on Vercel.

As of this document the web app does not call chop-api yet (the home page is static), so a web-only deployment is a
complete preview today. chop-api only has to be live before the first screen that reads market data lands (T5,
the Board).

The final domain is `thechop.fun`. Nothing here changes DNS; attaching the domain is a separate, later step.

## 1. Web app on Vercel

Create the project from the Vercel dashboard with **Add New, Project**, import `mumudabull/the-chop` from GitHub
(this installs the Vercel GitHub app on the repository if it is not installed yet), and set the following before
the first deploy.

| Setting                                               | Value                                                                                  |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Project name                                          | `the-chop` (gives `https://the-chop.vercel.app` if free)                               |
| Framework preset                                      | Next.js                                                                                |
| Root Directory                                        | `apps/web`                                                                             |
| Include files outside the root directory (Build Step) | Enabled (the default; the app extends `packages/tsconfig`)                             |
| Install Command                                       | default (`pnpm install`, detected from `pnpm-lock.yaml`)                               |
| Build Command                                         | default (`pnpm run build`, which is `next build` plus the dev-gallery exclusion check) |
| Output Directory                                      | default (`.next`)                                                                      |
| Node.js version (Settings, Build and Deployment)      | 22.x (matches CI and the root `engines` range)                                         |
| Production Branch (Settings, Git)                     | `main`                                                                                 |

Environment variables for the web project (Settings, Environment Variables, all environments):

| Name                           | Value  | Why                                                                                                                                         |
| ------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1`    | Makes Vercel use the exact pnpm pinned in the root `packageManager` field (pnpm 10.33.4).                                                   |
| `NEXT_TELEMETRY_DISABLED`      | `1`    | Same as CI.                                                                                                                                 |
| `CHOP_WEB_BASE_PATH`           | unset  | Empty serves the app at the domain root, which is what `thechop.fun` needs.                                                                 |
| `CHOP_CANDLES_API_KEY`         | secret | Pyth Pro API key for the CHOP Index daily candles. Mark it Sensitive. Without it the Board shows "CHOP grades are not available right now". |

The only secret in the web project is `CHOP_CANDLES_API_KEY`. It is read by server code only (the Board renders on
the server and revalidates every 15 minutes), so it never reaches a browser. Never give it a `NEXT_PUBLIC_` prefix:
anything with that prefix is shipped to every browser.

To get the key, sign up for a free Pyth Terminal account at https://app.pyth.com and use "View your API key"
(https://docs.pyth.network/price-feeds/pro/acquire-api-key). Pyth retired the free Benchmarks TradingView endpoint
on 2026-08-26; the Pyth Pro History API that replaced it needs this key. After adding or changing the variable,
redeploy production so the Board is rendered again with it. `CHOP_CANDLES_BASE_URL` is for tests only and stays unset.

With this setup every merge to `main` redeploys the production deployment, whose stable address is the project's
`*.vercel.app` domain. Every pull request also gets its own preview URL, posted on the pull request by the Vercel
bot. Vercel's default Deployment Protection puts pull request previews behind a Vercel login while the production
deployment stays public, so the `*.vercel.app` production address is the link to share.

The repository needs no `vercel.json`: Vercel detects Next.js and pnpm from `apps/web` and the root lockfile. This was
checked by installing from a clean checkout inside `apps/web` and running `pnpm run build` there, which is what Vercel
runs.

## 2. chop-api as a container (Railway recommended)

`apps/chop-api/Dockerfile` builds a production image from the repository root. It installs only chop-api and
`packages/imperial-client`, compiles both, keeps production dependencies only, runs as the unprivileged `node` user,
binds `0.0.0.0`, honours the platform's `PORT` variable, and shuts down gracefully on `SIGTERM`. It runs on any host
that builds Dockerfiles. Build and run it locally with:

```bash
docker build --file apps/chop-api/Dockerfile --tag the-chop/chop-api .
docker run --rm -p 8787:8787 -e CHOP_API_ALLOWED_ORIGINS=https://thechop.fun the-chop/chop-api
curl http://127.0.0.1:8787/health
```

Railway is the recommended host: it builds from GitHub on each push, keeps the process running without sleeping on
the Hobby plan ($5 a month including $5 of usage at the time of writing), and gives an HTTPS address. Its Free plan
lets idle services sleep, which would drop the Imperial stream, so use Hobby or above. Render (Starter instance or
above, since free instances spin down when idle) and Fly.io (machine with auto-stop turned off) work with the same
Dockerfile.

Railway setup: create a project, **Deploy from GitHub repo**, pick `mumudabull/the-chop`, and in the service settings
leave Root Directory empty (the build needs the whole workspace), set the branch to `main`, set Healthcheck Path to
`/health`, and under Networking generate a public domain. Then add these service variables:

| Name                       | Value                                                                                                                                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RAILWAY_DOCKERFILE_PATH`  | `apps/chop-api/Dockerfile`                                                                                                                                                                                                                                         |
| `CHOP_API_ALLOWED_ORIGINS` | The web app's production origin, for example `https://the-chop.vercel.app`; later also `https://thechop.fun` (comma-separated, no trailing slash)                                                                                                                  |
| `CHOP_API_LOG_LEVEL`       | `info`                                                                                                                                                                                                                                                             |
| `CHOP_API_SOLANA_RPC_URL`  | Deposit and withdraw (T5): an https Solana mainnet RPC endpoint from a provider (Helius, Triton, QuickNode). Optional; the default is the public endpoint, which is rate-limited. A provider URL usually contains an API key, so it is a secret: set it only here. |

The image already sets `NODE_ENV=production`, `CHOP_API_HOST=0.0.0.0` and `CHOP_API_TRUST_PROXY=true` (Railway,
Render and Fly all sit behind a proxy, and the per-visitor rate limit needs the real visitor address). Every other
variable in `apps/chop-api/.env.example` has a safe default. The only value that can be a secret is a provider's
`CHOP_API_SOLANA_RPC_URL`; it, and anything a later task adds, goes into the host's variables, never into the
repository. chop-api never logs or returns the RPC URL. Optionally set Watch Paths to `apps/chop-api/**`,
`packages/imperial-client/**` and `pnpm-lock.yaml` so web-only merges do not redeploy the API.

Startup fails with a clear message if `CHOP_API_ALLOWED_ORIGINS` is missing or not https in production, so a bad
configuration shows up in the deploy logs instead of as a silently broken site. Once deployed,
`https://<railway-domain>/health` should report `"state":"live"` and `"streamConnected":true` within a few seconds.

## 3. How the web app reaches chop-api

The browser talks only to chop-api, never to Imperial. When the first data screen lands, the web app will read the
chop-api origin from a public build-time variable, set on the Vercel project to the Railway HTTPS address. The name
is fixed by the task that adds that call; `NEXT_PUBLIC_CHOP_API_URL` is the proposed name. Because chop-api allows
exact origins only, the per-pull-request preview URLs (which change every deploy) are not in its allow list, so data
screens load on the production `*.vercel.app` address and on `thechop.fun`, not on individual pull request
previews. A stable custom subdomain such as `api.thechop.fun` can replace the Railway address once DNS is set up.

## 4. What a preview shows

Today the preview shows the home page from T1 and U0, in the Section 4.3 light theme. The `/dev/ui` component gallery
is development-only and is deliberately absent from every deployed build. The app shell appears once U1 merges, and
live market data once T5 merges with chop-api deployed. There is no wallet sign-in or trading until T4 and the
order-ticket tasks land, so nothing in a preview can place an order or move funds.
