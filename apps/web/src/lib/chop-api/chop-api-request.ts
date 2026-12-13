// File: apps/web/src/lib/chop-api/chop-api-request.ts
// Purpose: the browser's one function for calling chop-api. It sends JSON, never cookies, never caches, passes the
// session JWT only in the Authorization header when a caller supplies it, validates every response body with a
// Zod schema, and turns every failure into a typed result instead of throwing. It never logs anything, so the JWT
// cannot reach the console.

import { z } from "zod";
import { getChopApiBaseUrl } from "./chop-api-config";

/** chop-api's error body: { error: { code, message } }. */
const errorBodySchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

/** Why a chop-api call failed. `http` carries chop-api's own code and message, which are safe to show. */
export interface ChopApiFailure {
  readonly kind: "http" | "network" | "invalid_response" | "aborted";
  /** HTTP status, or null when no response arrived. */
  readonly status: number | null;
  /** chop-api's error code (for example SESSION_INVALID), or a local one for network and parse failures. */
  readonly code: string;
  readonly message: string;
  /** From the Retry-After header, in whole seconds, when chop-api sent one. */
  readonly retryAfterSeconds: number | null;
}

export type ChopApiResult<Data> =
  | { readonly ok: true; readonly data: Data }
  | { readonly ok: false; readonly failure: ChopApiFailure };

export interface ChopApiRequestOptions<Data> {
  readonly method?: "GET" | "POST";
  /** Path under the chop-api origin, starting with "/", including any query string. */
  readonly path: string;
  readonly body?: unknown;
  /** The session JWT. Sent only as `Authorization: Bearer <jwt>`. */
  readonly bearerToken?: string;
  readonly responseSchema: z.ZodType<Data>;
  readonly signal?: AbortSignal;
  /** Lets the request finish after the page unloads (used to revoke the session when the tab closes). */
  readonly keepalive?: boolean;
}

const NETWORK_FAILURE_MESSAGE =
  "The Chop's server could not be reached. Check your connection and try again.";
const NOT_CONFIGURED_MESSAGE =
  "Sign-in is not set up on this deployment yet: no address for The Chop's server is configured.";
const INVALID_RESPONSE_MESSAGE = "The Chop's server sent an answer this page could not read.";

function readRetryAfterSeconds(response: Response): number | null {
  const header = response.headers.get("retry-after");
  if (header === null) {
    return null;
  }
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : null;
}

export async function requestChopApi<Data>(
  options: ChopApiRequestOptions<Data>,
): Promise<ChopApiResult<Data>> {
  const headers = new Headers({ accept: "application/json" });
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  if (options.bearerToken !== undefined) {
    headers.set("authorization", `Bearer ${options.bearerToken}`);
  }

  const chopApiOrigin = getChopApiBaseUrl();
  if (chopApiOrigin === null) {
    return {
      ok: false,
      failure: {
        kind: "network",
        status: null,
        code: "CHOP_API_NOT_CONFIGURED",
        message: NOT_CONFIGURED_MESSAGE,
        retryAfterSeconds: null,
      },
    };
  }

  let response: Response;
  try {
    response = await fetch(`${chopApiOrigin}${options.path}`, {
      method: options.method ?? "GET",
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      // No cookies in either direction, no HTTP cache, no Referer: the session lives only in this page's memory.
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      mode: "cors",
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      ...(options.keepalive === true ? { keepalive: true } : {}),
    });
  } catch (error: unknown) {
    const aborted = error instanceof DOMException && error.name === "AbortError";
    return {
      ok: false,
      failure: {
        kind: aborted ? "aborted" : "network",
        status: null,
        code: aborted ? "ABORTED" : "NETWORK_ERROR",
        message: aborted ? "The request was cancelled." : NETWORK_FAILURE_MESSAGE,
        retryAfterSeconds: null,
      },
    };
  }

  let parsedBody: unknown;
  try {
    parsedBody = await response.json();
  } catch {
    parsedBody = undefined;
  }

  if (!response.ok) {
    const errorBody = errorBodySchema.safeParse(parsedBody);
    return {
      ok: false,
      failure: {
        kind: "http",
        status: response.status,
        code: errorBody.success ? errorBody.data.error.code : `HTTP_${String(response.status)}`,
        message: errorBody.success ? errorBody.data.error.message : INVALID_RESPONSE_MESSAGE,
        retryAfterSeconds: readRetryAfterSeconds(response),
      },
    };
  }

  const data = options.responseSchema.safeParse(parsedBody);
  if (!data.success) {
    return {
      ok: false,
      failure: {
        kind: "invalid_response",
        status: response.status,
        code: "INVALID_RESPONSE",
        message: INVALID_RESPONSE_MESSAGE,
        retryAfterSeconds: null,
      },
    };
  }
  return { ok: true, data: data.data };
}
