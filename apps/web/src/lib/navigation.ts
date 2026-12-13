// File: apps/web/src/lib/navigation.ts
// Purpose: single definition of The Chop's primary destinations (UX/UI passdown v2 section 2.2) shared by the
// desktop TopNav, the phone BottomTabBar, the phone menu sheet and the footer, plus the rule that decides
// which destination is current for a pathname. Keeping routes, labels and icons here means a restyle or a
// renamed route touches one file.

import {
  ChartCandlestick,
  LayoutGrid,
  ScanSearch,
  Shell,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/** Every primary route the shell links to. Dynamic routes are listed by their entry path. */
export type PrimaryRoutePath = "/" | "/trade" | "/portfolio" | "/rewards" | "/transparency";

export interface NavigationDestination {
  readonly href: PrimaryRoutePath;
  readonly label: string;
  readonly icon: LucideIcon;
  /**
   * Whether the destination appears in the phone bottom tab bar. Passdown 2.2: Board, Trade, Portfolio and
   * Rewards are tabs at 390; Transparency lives in the menu sheet instead.
   */
  readonly isPhoneTab: boolean;
}

/** Also linked from the footer, so it is exported on its own. */
export const TRANSPARENCY_DESTINATION: NavigationDestination = {
  href: "/transparency",
  label: "Transparency",
  icon: ScanSearch,
  isPhoneTab: false,
};

/** Desktop order from passdown 2.2: Board, Trade, Portfolio, Rewards, Transparency. */
export const PRIMARY_NAVIGATION: readonly NavigationDestination[] = [
  { href: "/", label: "Board", icon: LayoutGrid, isPhoneTab: true },
  { href: "/trade", label: "Trade", icon: ChartCandlestick, isPhoneTab: true },
  { href: "/portfolio", label: "Portfolio", icon: Wallet, isPhoneTab: true },
  { href: "/rewards", label: "Rewards", icon: Shell, isPhoneTab: true },
  TRANSPARENCY_DESTINATION,
];

/** Anchor of the market data section on /transparency; the top-bar DataChip links there. */
export const TRANSPARENCY_MARKET_DATA_ANCHOR = "market-data";

/** Destinations shown as bottom tabs on phones. */
export const PHONE_TAB_DESTINATIONS: readonly NavigationDestination[] = PRIMARY_NAVIGATION.filter(
  (destination) => destination.isPhoneTab,
);

/** Destinations reachable only from the phone menu sheet. */
export const PHONE_MENU_DESTINATIONS: readonly NavigationDestination[] = PRIMARY_NAVIGATION.filter(
  (destination) => !destination.isPhoneTab,
);

/**
 * Symbol used when someone opens /trade without one. Passdown 2.2: "last visited, else BTC". Remembering
 * the last visited market arrives with the trade terminal (T10); until then /trade always opens BTC.
 */
export const DEFAULT_TRADE_SYMBOL = "BTC";

/**
 * Market symbols as chop-api accepts them (apps/chop-api/src/routes/markets.ts SYMBOL_PATTERN): 1 to 32
 * ASCII letters or digits. The web app shows symbols upper-cased, matching chop-api's responses.
 */
const MARKET_SYMBOL_PATTERN = /^[A-Za-z0-9]{1,32}$/;

/** Returns the canonical upper-case symbol, or null when the path segment cannot be a market symbol. */
export function normalizeMarketSymbol(rawSymbol: string): string | null {
  return MARKET_SYMBOL_PATTERN.test(rawSymbol) ? rawSymbol.toUpperCase() : null;
}

/** Path of the trade terminal for one market, for example "/trade/BTC". */
export function buildTradePath(symbol: string): string {
  return `/trade/${encodeURIComponent(symbol)}`;
}

/**
 * Removes a trailing slash (except on the root) so "/portfolio/" and "/portfolio" compare equal. The
 * pathname from next/navigation never includes the deployment base path, so none is stripped here.
 */
function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.replace(/\/+$/, "") || "/";
  }
  return pathname;
}

/**
 * True when the pathname belongs to the destination. The Board matches only the root; every other
 * destination also matches its sub-routes, so /trade/ETH highlights Trade.
 */
export function isDestinationActive(destination: NavigationDestination, pathname: string): boolean {
  const normalizedPathname = normalizePathname(pathname);
  if (destination.href === "/") {
    return normalizedPathname === "/";
  }
  return (
    normalizedPathname === destination.href || normalizedPathname.startsWith(`${destination.href}/`)
  );
}
