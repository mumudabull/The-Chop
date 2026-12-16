// File: apps/web/next.config.ts
// Purpose: Next.js build and runtime configuration for The Chop front end: deployment base path, the
// chop-api address check, baseline security headers, and the development-only page extension that keeps
// /dev/ui out of production builds.

import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import { describeChopApiBaseUrlProblem } from "./src/lib/chop-api/chop-api-config";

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
 * Fails the build or dev server start when NEXT_PUBLIC_CHOP_API_URL is set but malformed. Leaving it
 * empty is allowed: the DataChip then says the data service is not set up and sign-in says the server is
 * not set up, instead of calling anything. The value is inlined into browser bundles, so it is an origin
 * only and never carries credentials. A production build requires https, because the wallet session JWT
 * travels to that origin.
 */
function validateChopApiBaseUrl(rawBaseUrl: string | undefined, isProductionBuild: boolean): void {
  const trimmedBaseUrl = rawBaseUrl?.trim() ?? "";
  if (trimmedBaseUrl === "") {
    return;
  }
  const problem = describeChopApiBaseUrlProblem(trimmedBaseUrl);
  if (problem !== null) {
    throw new Error(`NEXT_PUBLIC_CHOP_API_URL ${problem}; got "${trimmedBaseUrl}"`);
  }
  if (isProductionBuild && new URL(trimmedBaseUrl).protocol !== "https:") {
    throw new Error(
      `NEXT_PUBLIC_CHOP_API_URL must use https in a production build; got "${trimmedBaseUrl}"`,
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
  validateChopApiBaseUrl(process.env.NEXT_PUBLIC_CHOP_API_URL, phase === PHASE_PRODUCTION_BUILD);
  const basePath = resolveBasePath(process.env["CHOP_WEB_BASE_PATH"]);
  return {
    basePath,
    // Files fetched by hand from public/ (the 3D model) need the base path; next/link and next/image add it
    // on their own.
    env: { NEXT_PUBLIC_CHOP_WEB_BASE_PATH: basePath },
    reactStrictMode: true,
    poweredByHeader: false,
    // The dev-only route indicator sits in the bottom-left corner on top of the phone tab bar and blocks
    // taps on Board in `next dev`. Build and runtime error overlays still appear.
    devIndicators: false,
    pageExtensions: isDevelopmentServer
      ? [...PRODUCTION_PAGE_EXTENSIONS, DEVELOPMENT_ONLY_PAGE_EXTENSION]
      : PRODUCTION_PAGE_EXTENSIONS,
    headers() {
      return Promise.resolve([{ source: "/:path*", headers: securityHeaders }]);
    },
  };
}
