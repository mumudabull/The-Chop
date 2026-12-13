// File: apps/chop-api/src/auth/bearer-token.ts
// Purpose: reads the user's Imperial JWT from an `Authorization: Bearer <jwt>` header for the routes that forward
// it to Imperial. The token is only shape-checked (Imperial verifies it) and is never logged: Fastify's request
// serializer omits headers, and server.ts redacts authorization paths as a second line of defence.

/** Upper bound on an accepted token, far above the ~300 characters Imperial's JWTs use, to refuse junk early. */
const MAX_JWT_LENGTH = 4_096;

const COMPACT_JWT_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/;

/** The JWT from a Bearer header, or null when the header is missing or is not a compact JWT. */
export function readBearerToken(authorizationHeader: string | undefined): string | null {
  if (authorizationHeader === undefined) {
    return null;
  }
  const match = /^Bearer ([^\s]+)$/i.exec(authorizationHeader.trim());
  const token = match?.[1];
  if (token === undefined || token.length > MAX_JWT_LENGTH || !COMPACT_JWT_PATTERN.test(token)) {
    return null;
  }
  return token;
}
