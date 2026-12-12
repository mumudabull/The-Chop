// File: packages/imperial-client/src/test-support/scripted-fetch.ts
// Purpose: test helpers for driving ImperialClient without a network: a fetch that answers from a script of
// responses and records every request, plus a manual clock whose sleep advances time instantly. Test-only; the
// build excludes this folder.

import type { FetchImplementation } from "../client.js";

export interface RecordedRequest {
  readonly url: URL;
  readonly method: string;
  readonly headers: Headers;
  readonly body: string | null;
  readonly redirect: RequestInit["redirect"];
}

/** One scripted answer: a Response to return, or a function that may throw or wait on the request signal. */
export type ScriptedAnswer =
  Response | ((request: RecordedRequest, init: RequestInit) => Promise<Response>);

export interface ScriptedFetch {
  readonly fetch: FetchImplementation;
  readonly requests: RecordedRequest[];
}

/** Builds a fetch that returns the scripted answers in order and fails the test if called too many times. */
export function createScriptedFetch(answers: readonly ScriptedAnswer[]): ScriptedFetch {
  const queue = [...answers];
  const requests: RecordedRequest[] = [];

  const fetchImplementation: FetchImplementation = async (input, init) => {
    const recorded: RecordedRequest = {
      url: input,
      method: init.method ?? "GET",
      headers: new Headers(init.headers),
      body: typeof init.body === "string" ? init.body : null,
      redirect: init.redirect,
    };
    requests.push(recorded);
    const answer = queue.shift();
    if (answer === undefined) {
      throw new Error(`Unexpected request #${requests.length}: ${recorded.method} ${input.href}`);
    }
    return typeof answer === "function" ? answer(recorded, init) : answer;
  };

  return { fetch: fetchImplementation, requests };
}

/** JSON response helper. */
export function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** Plain-text response helper, for error pages that are not JSON. */
export function textResponse(
  status: number,
  body: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(body, { status, headers: { "content-type": "text/plain", ...headers } });
}

/** A fetch answer that never resolves until the request's signal aborts, then rejects like real fetch does. */
export function hangUntilAborted(_request: RecordedRequest, init: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init.signal;
    if (signal === undefined || signal === null) {
      reject(new Error("hangUntilAborted needs a signal"));
      return;
    }
    signal.addEventListener(
      "abort",
      () => {
        reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
      },
      { once: true },
    );
  });
}

export interface ManualClock {
  readonly now: () => number;
  /** Resolves immediately, advancing the clock; rejects if the signal is already aborted. */
  readonly sleep: (milliseconds: number, signal: AbortSignal | undefined) => Promise<void>;
  readonly sleeps: number[];
  advance(milliseconds: number): void;
}

export function createManualClock(startMilliseconds = Date.UTC(2026, 11, 12)): ManualClock {
  let current = startMilliseconds;
  const sleeps: number[] = [];
  return {
    now: () => current,
    sleep: (milliseconds, signal) => {
      if (signal?.aborted === true) {
        return Promise.reject(new Error("aborted"));
      }
      sleeps.push(milliseconds);
      current += milliseconds;
      return Promise.resolve();
    },
    sleeps,
    advance(milliseconds) {
      current += milliseconds;
    },
  };
}
