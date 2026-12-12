// File: packages/imperial-client/src/operation-types.ts
// Purpose: type-level helpers that derive each Imperial operation's path, query, path-parameter, request-body
// and success-response types from the generated `paths` interface. No Imperial type is written by hand here:
// everything is looked up from src/generated/imperial.ts, so a spec change flows through on regeneration.

import type { paths } from "./generated/imperial.js";

/** HTTP methods Imperial's spec uses. */
export type ImperialHttpMethod = "get" | "post" | "put";

/** Every path template in the spec, for example "/api/v1/armada/markets". */
export type ImperialPath = keyof paths;

/**
 * Path templates that define the given method. openapi-typescript writes absent methods as optional `never`
 * properties (`post?: never`), and an optional property never matches the required property in the
 * conditional below, so only real operations are kept.
 */
export type ImperialPathWithMethod<Method extends ImperialHttpMethod> = {
  [Path in ImperialPath]: paths[Path] extends Record<Method, infer Operation>
    ? Operation extends object
      ? Path
      : never
    : never;
}[ImperialPath];

/** The generated operation object for a method and path. */
export type ImperialOperation<
  Method extends ImperialHttpMethod,
  Path extends ImperialPathWithMethod<Method>,
> = paths[Path] extends Record<Method, infer Operation> ? Operation : never;

/**
 * An options fragment that adds nothing. `object` (rather than `{}`) is the identity element for the
 * intersections below and is what the lint rules accept.
 */
type NoOptions = object;

type ParametersOf<Operation> = Operation extends { parameters: infer Parameters }
  ? Parameters
  : never;

/**
 * Builds the `query` or `path` options fragment for an operation:
 * required when the spec marks the parameter object required, optional when it is optional, absent when the
 * operation takes none (`?: never`).
 */
type ParameterOption<Operation, Location extends "query" | "path"> =
  ParametersOf<Operation> extends Record<Location, infer Required>
    ? [Required] extends [never]
      ? NoOptions
      : Readonly<Record<Location, Required>>
    : ParametersOf<Operation> extends Partial<Record<Location, infer Optional>>
      ? [Exclude<Optional, undefined>] extends [never]
        ? NoOptions
        : Readonly<Partial<Record<Location, Exclude<Optional, undefined>>>>
      : NoOptions;

/** The JSON request body fragment, required or optional exactly as the spec declares it. */
type BodyOption<Operation> = Operation extends {
  requestBody: { content: { "application/json": infer Body } };
}
  ? { readonly body: Body }
  : Operation extends { requestBody?: { content: { "application/json": infer Body } } }
    ? { readonly body?: Body }
    : NoOptions;

/** Success statuses Imperial's spec uses. POST /armada/risk-acceptances answers 200 or 201. */
type SuccessStatus = 200 | 201;

/** The JSON body of every success response of an operation, as a union. */
export type ImperialSuccessBody<Operation> = Operation extends { responses: infer Responses }
  ? {
      [Status in keyof Responses & SuccessStatus]: Responses[Status] extends {
        content: { "application/json": infer Body };
      }
        ? Body
        : never;
    }[keyof Responses & SuccessStatus]
  : never;

/**
 * Credentials for a JWT-gated call. The JWT is used for this one request and never stored by the client.
 * The wallet keys the client-side rate limiter: Imperial meters signed requests per wallet (spec, "Rate limits"),
 * and keying by wallet avoids ever using the JWT itself as a map key.
 */
export interface ImperialAuthorization {
  readonly jwt: string;
  readonly wallet: string;
}

/** Options every call accepts, whatever the operation. */
export interface ImperialCommonRequestOptions {
  readonly authorization?: ImperialAuthorization;
  /** Cancels the call (and any pending retry or rate-limit wait). */
  readonly signal?: AbortSignal;
  /** Overrides the client's per-attempt timeout for this call. */
  readonly timeoutMilliseconds?: number;
}

/** Full options for one operation: its parameters and body as the spec declares them, plus common options. */
export type ImperialRequestOptions<Operation> = ParameterOption<Operation, "query"> &
  ParameterOption<Operation, "path"> &
  BodyOption<Operation> &
  ImperialCommonRequestOptions;

/**
 * Makes the options argument optional when nothing in it is required, so `client.get("/api/v1/armada/markets")`
 * needs no second argument while `client.get("/api/v1/armada/halt", { query: { asset } })` does.
 */
export type ImperialOptionsArgument<Options> = NoOptions extends Options
  ? [options?: Options]
  : [options: Options];

/** A runtime validator for a response body. Zod schemas satisfy this interface directly. */
export interface ImperialResponseValidator<Validated> {
  parse(input: unknown): Validated;
}

/** A successful response. `headers` is kept for cache hints (`cache-control`) and Imperial's `x-chart-stale`. */
export interface ImperialResponse<Body> {
  readonly status: number;
  readonly data: Body;
  readonly headers: Headers;
}
