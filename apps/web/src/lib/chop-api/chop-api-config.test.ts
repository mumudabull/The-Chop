// File: apps/web/src/lib/chop-api/chop-api-config.test.ts
// Purpose: checks that only a bare http(s) origin is accepted as the browser-facing chop-api address, so a
// path, query or embedded credentials can never be inlined into a browser bundle.

import { describe, expect, it } from "vitest";
import { describeChopApiBaseUrlProblem, parseChopApiBaseUrl } from "./chop-api-config";

describe("chop-api base URL", () => {
  it("accepts origins and drops a trailing slash", () => {
    expect(parseChopApiBaseUrl("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787");
    expect(parseChopApiBaseUrl(" https://api.thechop.fun/ ")).toBe("https://api.thechop.fun");
  });

  it("treats an empty or missing value as not configured", () => {
    expect(parseChopApiBaseUrl(undefined)).toBeNull();
    expect(parseChopApiBaseUrl("   ")).toBeNull();
  });

  it("rejects anything that is not a bare http(s) origin", () => {
    expect(describeChopApiBaseUrlProblem("api.thechop.fun")).toBe("is not an absolute URL");
    expect(describeChopApiBaseUrlProblem("ftp://api.thechop.fun")).toBe("must use http or https");
    expect(describeChopApiBaseUrlProblem("https://user:secret@api.thechop.fun")).toBe(
      "must not contain credentials",
    );
    expect(describeChopApiBaseUrlProblem("https://api.thechop.fun/v1")).not.toBeNull();
    expect(describeChopApiBaseUrlProblem("https://api.thechop.fun/?key=1")).not.toBeNull();
    expect(parseChopApiBaseUrl("https://api.thechop.fun/v1")).toBeNull();
  });
});
