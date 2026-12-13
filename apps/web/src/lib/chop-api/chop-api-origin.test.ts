// File: apps/web/src/lib/chop-api/chop-api-origin.test.ts
// Purpose: checks how the browser's chop-api origin is resolved from NEXT_PUBLIC_CHOP_API_URL.

import { describe, expect, it } from "vitest";
import { resolveChopApiOrigin } from "./chop-api-origin";

describe("resolveChopApiOrigin", () => {
  it("is null when unset or empty, so sign-in reports it is not set up", () => {
    expect(resolveChopApiOrigin(undefined)).toBeNull();
    expect(resolveChopApiOrigin("  ")).toBeNull();
  });

  it("accepts a bare origin, with or without a trailing slash", () => {
    expect(resolveChopApiOrigin("https://api.thechop.fun")).toBe("https://api.thechop.fun");
    expect(resolveChopApiOrigin("https://api.thechop.fun/")).toBe("https://api.thechop.fun");
    expect(resolveChopApiOrigin("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787");
  });

  it.each([
    "https://api.thechop.fun/v1",
    "https://user:secret@api.thechop.fun",
    "https://api.thechop.fun?x=1",
    "ftp://api.thechop.fun",
    "not a url",
  ])("refuses %s", (value) => {
    expect(resolveChopApiOrigin(value)).toBeNull();
  });
});
