// File: apps/web/src/lib/chop-api/chop-api-origin.ts
// Purpose: resolves the chop-api origin the browser calls, from NEXT_PUBLIC_CHOP_API_URL (the same variable the
// U1 app shell's DataChip reads). The browser talks only to chop-api, never to Imperial (passdown section 3, rule
// 8). Unset means this deployment has no chop-api configured: sign-in then says so instead of calling anything. A
// malformed value fails in next.config.ts before any page is built.

/** The origin for a configured value, or null when it is empty or not a bare http(s) origin. */
export function resolveChopApiOrigin(rawValue: string | undefined): string | null {
  const trimmed = rawValue?.trim() ?? "";
  if (trimmed === "") {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const isBareOrigin =
    (parsed.protocol === "https:" || parsed.protocol === "http:") &&
    parsed.username === "" &&
    parsed.password === "" &&
    parsed.pathname === "/" &&
    parsed.search === "" &&
    parsed.hash === "";
  return isBareOrigin ? parsed.origin : null;
}

/**
 * The chop-api origin every browser request uses, or null when the deployment has not configured one. Read with a
 * literal property access so Next.js inlines it into the client bundle.
 */
export const CHOP_API_ORIGIN = resolveChopApiOrigin(process.env.NEXT_PUBLIC_CHOP_API_URL);
