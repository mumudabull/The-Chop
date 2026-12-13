// File: apps/web/next.config.ts
// Purpose: Next.js build and runtime configuration for The Chop front end: deployment base path, the chop-api
// origin check, baseline security headers, and the development-only page extension that keeps /dev/ui out of
// production builds.

import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";

/**
 * Reads and validates CHOP_WEB_BASE_PATH at build time.
 * [Open] Hosting is undecided: under snibbu.fun at `/chop` (set CHOP_WEB_BASE_PATH=/chop) or on the
 * subdomain chop.snibbu.fun (leave it empty). [Assumption] snibbu.fun's current host can serve either.
 * Next.js requires a base path to start with "/" and not end with one, so anything else fails the build.
 */
function resolveBasePath(rawBasePath: string | undefined): string {
  const basePath = rawBasePath?.trim() ?? "";
  if (basePath === "") {
    return "";
  }
  if (!/^(\/[a-z0-9-]+)+$/.test(basePath)) {
    throw new Error(
      `CHOP_WEB_BASE_PATH must be empty or look like "/chop" (lowercase segments, no trailing slash); got "${basePath}"`,
    );
  }
  return basePath;
}

/**
 * Validates NEXT_PUBLIC_CHOP_API_URL at build time (the browser bundle inlines it). Empty is allowed: sign-in then
 * says the server is not set up (src/lib/chop-api/chop-api-origin.ts). When set it must be an origin only, and a
 * production build requires https, because the session JWT travels to that origin.
 */
function validateChopApiOrigin(rawOrigin: string | undefined, isProductionBuild: boolean): void {
  const origin = rawOrigin?.trim() ?? "";
  if (origin === "") {
    return;
  }
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error(`NEXT_PUBLIC_CHOP_API_URL is not a URL: "${origin}"`);
  }
  if (
    (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.pathname !== "/" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    throw new Error(
      `NEXT_PUBLIC_CHOP_API_URL must be an http(s) origin only (no path, query, hash or credentials); got "${origin}"`,
    );
  }
  if (isProductionBuild && parsed.protocol !== "https:") {
    throw new Error(
      `NEXT_PUBLIC_CHOP_API_URL must use https in a production build; got "${origin}"`,
    );
  }
}

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Trading screens must not be framed by other sites (clickjacking protection for order buttons).
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

/** Route files that only exist in the dev server, for example app/dev/ui/page.dev.tsx. */
const DEVELOPMENT_ONLY_PAGE_EXTENSION = "dev.tsx";

/** Page extensions used by every build. Only TypeScript files may define routes. */
const PRODUCTION_PAGE_EXTENSIONS = ["tsx", "ts"];

/**
 * Next.js calls this with the current phase. Only `next dev` (PHASE_DEVELOPMENT_SERVER) registers the
 * ".dev.tsx" page extension; `next build` and `next start` never see those files as routes, so the gallery
 * and its fixtures are not compiled into production output (checked by scripts/verify-build-excludes-dev.mjs).
 */
export default function createNextConfig(phase: string): NextConfig {
  const isDevelopmentServer = phase === PHASE_DEVELOPMENT_SERVER;
  validateChopApiOrigin(process.env.NEXT_PUBLIC_CHOP_API_URL, phase === PHASE_PRODUCTION_BUILD);
  return {
    basePath: resolveBasePath(process.env["CHOP_WEB_BASE_PATH"]),
    reactStrictMode: true,
    poweredByHeader: false,
    pageExtensions: isDevelopmentServer
      ? [...PRODUCTION_PAGE_EXTENSIONS, DEVELOPMENT_ONLY_PAGE_EXTENSION]
      : PRODUCTION_PAGE_EXTENSIONS,
    headers() {
      return Promise.resolve([{ source: "/:path*", headers: securityHeaders }]);
    },
  };
}
