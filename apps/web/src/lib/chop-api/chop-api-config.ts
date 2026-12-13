// File: apps/web/src/lib/chop-api/chop-api-config.ts
// Purpose: resolves the browser-facing chop-api origin from NEXT_PUBLIC_CHOP_API_BASE_URL. Next.js inlines
// NEXT_PUBLIC_ variables at build time, so the variable must be read with a literal property access. A
// missing value is a supported state (the DataChip says the data service is not configured); a malformed
// value is a configuration error and fails loudly in next.config.ts before any page is built.

/** Why a configured value was rejected, or null when it is acceptable. */
export function describeChopApiBaseUrlProblem(rawValue: string): string | null {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawValue);
  } catch {
    return "is not an absolute URL";
  }
  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    return "must use http or https";
  }
  if (parsedUrl.username !== "" || parsedUrl.password !== "") {
    return "must not contain credentials";
  }
  if (parsedUrl.pathname !== "/" || parsedUrl.search !== "" || parsedUrl.hash !== "") {
    return "must be an origin only (scheme, host and optional port), with no path, query or hash";
  }
  return null;
}

/**
 * Normalizes the raw environment value to an origin such as "https://api.thechop.fun", or null when it is
 * empty or invalid. next.config.ts rejects invalid values at build time, so null here means "not set".
 */
export function parseChopApiBaseUrl(rawValue: string | undefined): string | null {
  const trimmedValue = rawValue?.trim() ?? "";
  if (trimmedValue === "" || describeChopApiBaseUrlProblem(trimmedValue) !== null) {
    return null;
  }
  return new URL(trimmedValue).origin;
}

/** The chop-api origin the browser calls, or null when the deployment has not configured one. */
export function getChopApiBaseUrl(): string | null {
  // Literal access so Next.js can inline the value into the client bundle.
  return parseChopApiBaseUrl(process.env.NEXT_PUBLIC_CHOP_API_BASE_URL);
}
