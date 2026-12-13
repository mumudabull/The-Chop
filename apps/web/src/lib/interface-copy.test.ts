// File: apps/web/src/lib/interface-copy.test.ts
// Purpose: checks the passdown 2.6 and 2.8 copy rules: exact wording for the standard messages, countdown
// formatting, and no em dashes in any user-facing string.

import { describe, expect, it } from "vitest";
import * as complianceCopy from "./compliance-copy";
import * as interfaceCopy from "./interface-copy";

/** Collects every string, and every string produced by a copy function, from a copy module. */
function collectCopyStrings(copyModule: Record<string, unknown>): string[] {
  const collectedStrings: string[] = [];
  const visit = (value: unknown): void => {
    if (typeof value === "string") {
      collectedStrings.push(value);
    } else if (typeof value === "function") {
      collectedStrings.push(String((value as (seconds: number) => unknown)(12)));
    } else if (typeof value === "object" && value !== null) {
      Object.values(value).forEach(visit);
    }
  };
  Object.values(copyModule).forEach(visit);
  return collectedStrings;
}

describe("interface copy", () => {
  it("uses the passdown's standard messages verbatim", () => {
    expect(interfaceCopy.STATUS_BANNER_COPY.stalePrice(9)).toBe(
      "Prices are delayed by 9s. Orders are paused until prices refresh.",
    );
    expect(interfaceCopy.STATUS_BANNER_COPY.marketClosed).toBe(
      "This market is closed. It reopens with the underlying market.",
    );
    expect(interfaceCopy.STATUS_BANNER_COPY.halted).toBe(
      "Trading in this market is halted. Open orders may be affected. See Imperial for details.",
    );
    expect(interfaceCopy.RATE_LIMIT_COPY.quotesSlowed(12)).toBe(
      "Quotes are slowed. Try again in 12s.",
    );
    expect(interfaceCopy.CONNECT_COPY.positionsPrompt).toBe(
      "Connect a wallet to see your positions.",
    );
    expect(interfaceCopy.TICKET_COPY.refusalHeading).toBe("Imperial did not accept this order");
  });

  it("formats the quote countdown as minutes and seconds", () => {
    expect(interfaceCopy.TICKET_COPY.quoteExpiresIn(17)).toBe(
      "This quote is an estimate. It expires in 0:17.",
    );
    expect(interfaceCopy.TICKET_COPY.quoteExpiresIn(65)).toBe(
      "This quote is an estimate. It expires in 1:05.",
    );
    expect(interfaceCopy.TICKET_COPY.quoteExpiresIn(-3)).toBe(
      "This quote is an estimate. It expires in 0:00.",
    );
  });

  it("never contains an em dash", () => {
    const allCopy = [...collectCopyStrings(interfaceCopy), ...collectCopyStrings(complianceCopy)];
    expect(allCopy.length).toBeGreaterThan(40);
    for (const copyString of allCopy) {
      expect(copyString).not.toContain("\u2014");
    }
  });
});
