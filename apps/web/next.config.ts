// File: apps/web/next.config.ts
// Purpose: Next.js build and runtime configuration for The Chop front end: deployment base path and
// baseline security headers.

import type { NextConfig } from "next";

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

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Trading screens must not be framed by other sites (clickjacking protection for order buttons).
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  basePath: resolveBasePath(process.env["CHOP_WEB_BASE_PATH"]),
  reactStrictMode: true,
  poweredByHeader: false,
  headers() {
    return Promise.resolve([{ source: "/:path*", headers: securityHeaders }]);
  },
};

export default nextConfig;
