// File: apps/web/src/lib/navigation.test.ts
// Purpose: checks the shell's destination list against passdown 2.2 (order, phone tabs, menu-only
// Transparency, Earn as coming soon), the active-destination rule used for aria-current, and market symbol normalization.

import { describe, expect, it } from "vitest";
import {
  buildTradePath,
  COMING_SOON_DESTINATIONS,
  isDestinationActive,
  MARKETS_DESTINATION,
  normalizeMarketSymbol,
  PHONE_MENU_DESTINATIONS,
  PHONE_TAB_DESTINATIONS,
  PRIMARY_NAVIGATION,
  type NavigationDestination,
} from "./navigation";

function destinationFor(href: NavigationDestination["href"]): NavigationDestination {
  const destination = PRIMARY_NAVIGATION.find((candidate) => candidate.href === href);
  if (destination === undefined) {
    throw new Error(`No destination for ${href}`);
  }
  return destination;
}

describe("primary navigation", () => {
  it("lists the passdown 2.2 destinations in order", () => {
    expect(PRIMARY_NAVIGATION.map((destination) => destination.label)).toEqual([
      "Board",
      "Trade",
      "Portfolio",
      "Rewards",
      "Transparency",
    ]);
  });

  it("puts five tabs in the phone bar, Trade in the centre, and Transparency in the menu sheet", () => {
    expect(PHONE_TAB_DESTINATIONS.map((destination) => destination.label)).toEqual([
      "Board",
      "Markets",
      "Trade",
      "Portfolio",
      "Rewards",
    ]);
    expect(
      PHONE_TAB_DESTINATIONS.filter((destination) => destination.isPhoneCenterTab === true).map(
        (destination) => destination.label,
      ),
    ).toEqual(["Trade"]);
    expect(PHONE_TAB_DESTINATIONS[2]?.label).toBe("Trade");
    expect(PHONE_MENU_DESTINATIONS.map((destination) => destination.label)).toEqual([
      "Transparency",
    ]);
  });

  it("announces Earn as coming soon, with no link and outside the live destinations", () => {
    expect(COMING_SOON_DESTINATIONS.map((destination) => destination.label)).toEqual(["Earn"]);
    for (const destination of COMING_SOON_DESTINATIONS) {
      expect(destination).not.toHaveProperty("href");
      expect(PRIMARY_NAVIGATION.map((live) => live.label)).not.toContain(destination.label);
    }
  });

  it("keeps the Markets tab out of the desktop navigation and never marks it current", () => {
    expect(PRIMARY_NAVIGATION).not.toContain(MARKETS_DESTINATION);
    expect(MARKETS_DESTINATION.href).toBe("/#markets");
    for (const pathname of ["/", "/trade/BTC", "/portfolio"]) {
      expect(isDestinationActive(MARKETS_DESTINATION, pathname)).toBe(false);
    }
  });

  it("matches the Board only on the root path", () => {
    const board = destinationFor("/");
    expect(isDestinationActive(board, "/")).toBe(true);
    expect(isDestinationActive(board, "/trade/BTC")).toBe(false);
    expect(isDestinationActive(board, "/portfolio")).toBe(false);
  });

  it("matches other destinations and their sub-routes, with or without a trailing slash", () => {
    const trade = destinationFor("/trade");
    expect(isDestinationActive(trade, "/trade")).toBe(true);
    expect(isDestinationActive(trade, "/trade/")).toBe(true);
    expect(isDestinationActive(trade, "/trade/ETH")).toBe(true);
    expect(isDestinationActive(trade, "/trades")).toBe(false);
    expect(isDestinationActive(destinationFor("/portfolio"), "/portfolio/")).toBe(true);
    expect(isDestinationActive(destinationFor("/transparency"), "/rewards")).toBe(false);
  });

  it("marks exactly one destination active for each primary route", () => {
    for (const pathname of ["/", "/trade/BTC", "/portfolio", "/rewards", "/transparency"]) {
      const activeDestinations = PRIMARY_NAVIGATION.filter((destination) =>
        isDestinationActive(destination, pathname),
      );
      expect(activeDestinations).toHaveLength(1);
    }
  });
});

describe("market symbols", () => {
  it("upper-cases symbols in chop-api's accepted shape", () => {
    expect(normalizeMarketSymbol("btc")).toBe("BTC");
    expect(normalizeMarketSymbol("1000PEPE")).toBe("1000PEPE");
  });

  it("rejects anything that cannot be a symbol", () => {
    expect(normalizeMarketSymbol("")).toBeNull();
    expect(normalizeMarketSymbol("BTC-USD")).toBeNull();
    expect(normalizeMarketSymbol("../admin")).toBeNull();
    expect(normalizeMarketSymbol("A".repeat(33))).toBeNull();
  });

  it("builds trade paths", () => {
    expect(buildTradePath("SOL")).toBe("/trade/SOL");
  });
});
