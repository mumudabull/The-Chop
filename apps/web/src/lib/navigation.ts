// File: apps/web/src/lib/navigation.ts
// Purpose: single definition of The Chop's primary destinations (UX/UI passdown v2 section 2.2) shared by the
// desktop TopNav, the phone BottomTabBar, the phone menu sheet and the footer, plus the rule that decides
// which destination is current for a pathname. Keeping routes, labels and icons here means a restyle or a
// renamed route touches one file. The gold phone shell (design brief of 2026-12-15) adds a Markets tab that
// points at the Board's market list and puts Trade in the raised centre slot of a five-tab bar. The gold
// desktop shell (2026-12-15) adds Earn as a coming-soon entry: drawn greyed out in the desktop bar and the
// phone menu sheet, never a link, because there is no Earn page yet.

import {
  ChartCandlestick,
  ChartLine,
  Coins,
  LayoutGrid,
  ScanSearch,
  Shell,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/** Every primary route the shell links to. Dynamic routes are listed by their entry path. */
export type PrimaryRoutePath = "/" | "/trade" | "/portfolio" | "/rewards" | "/transparency";

/** Anchor of the market list on the Board's phone layout; the phone Markets tab and Explore markets link there. */
export const BOARD_MARKETS_ANCHOR = "markets";

/** id of the desktop CHOP Index section on the Board, the target of the hero's first action. */
export const BOARD_CHOP_INDEX_ANCHOR = "chop-index";

/** Anchor of the regime explainer on the Board; the promo card and the floating mascot link there. */
export const BOARD_REGIMES_ANCHOR = "regimes";

/** A link target in the shell: a primary route, or a section of the Board reached by its anchor. */
export type NavigationHref = PrimaryRoutePath | `/#${string}`;

export interface NavigationDestination {
  readonly href: NavigationHref;
  readonly label: string;
  readonly icon: LucideIcon;
  /**
   * Whether the destination appears in the phone bottom tab bar. Passdown 2.2: Board, Trade, Portfolio and
   * Rewards are tabs at 390; Transparency lives in the menu sheet instead.
   */
  readonly isPhoneTab: boolean;
  /** Drawn as the raised centre button of the phone tab bar (Trade only). */
  readonly isPhoneCenterTab?: boolean;
}

/** Also linked from the footer, so it is exported on its own. */
export const TRANSPARENCY_DESTINATION: NavigationDestination = {
  href: "/transparency",
  label: "Transparency",
  icon: ScanSearch,
  isPhoneTab: false,
};

const BOARD_DESTINATION: NavigationDestination = {
  href: "/",
  label: "Board",
  icon: LayoutGrid,
  isPhoneTab: true,
};

const TRADE_DESTINATION: NavigationDestination = {
  href: "/trade",
  label: "Trade",
  icon: ChartCandlestick,
  isPhoneTab: true,
  isPhoneCenterTab: true,
};

const PORTFOLIO_DESTINATION: NavigationDestination = {
  href: "/portfolio",
  label: "Portfolio",
  icon: Wallet,
  isPhoneTab: true,
};

const REWARDS_DESTINATION: NavigationDestination = {
  href: "/rewards",
  label: "Rewards",
  icon: Shell,
  isPhoneTab: true,
};

/**
 * Phone-only tab for the Board's market list. There is no /markets route yet (design brief section 6, open
 * choice 2), so it scrolls the Board to its market list; it never takes aria-current because the Board
 * stays the current page.
 */
export const MARKETS_DESTINATION: NavigationDestination = {
  href: `/#${BOARD_MARKETS_ANCHOR}`,
  label: "Markets",
  icon: ChartLine,
  isPhoneTab: true,
};

/** Desktop order from passdown 2.2: Board, Trade, Portfolio, Rewards, Transparency. */
export const PRIMARY_NAVIGATION: readonly NavigationDestination[] = [
  BOARD_DESTINATION,
  TRADE_DESTINATION,
  PORTFOLIO_DESTINATION,
  REWARDS_DESTINATION,
  TRANSPARENCY_DESTINATION,
];

/**
 * A destination announced in the navigation before its page exists. It has no href on purpose: the shell
 * renders it as disabled text with a "Soon" tag, so nobody can follow it to a missing page.
 */
export interface ComingSoonDestination {
  readonly label: string;
  readonly icon: LucideIcon;
}

/**
 * Earn: where Imperial Points and Snibbu Points will be earned from tasks and campaigns. Greyed out until the
 * page ships (matthew, 2026-12-15).
 */
export const EARN_COMING_SOON: ComingSoonDestination = {
  label: "Earn",
  icon: Coins,
};

/** Coming-soon entries, drawn after the live destinations in the desktop bar and the phone menu sheet. */
export const COMING_SOON_DESTINATIONS: readonly ComingSoonDestination[] = [EARN_COMING_SOON];

/** Anchor of the market data section on /transparency; the top-bar DataChip links there. */
export const TRANSPARENCY_MARKET_DATA_ANCHOR = "market-data";

/**
 * Bottom tabs on phones, left to right (design brief section 3): Board, Markets, Trade in the raised centre,
 * Portfolio, Rewards.
 */
export const PHONE_TAB_DESTINATIONS: readonly NavigationDestination[] = [
  BOARD_DESTINATION,
  MARKETS_DESTINATION,
  TRADE_DESTINATION,
  PORTFOLIO_DESTINATION,
  REWARDS_DESTINATION,
];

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
 * destination also matches its sub-routes, so /trade/ETH highlights Trade. A destination that is a section
 * of a page (an anchor link) is never the current page.
 */
export function isDestinationActive(destination: NavigationDestination, pathname: string): boolean {
  if (destination.href.includes("#")) {
    return false;
  }
  const normalizedPathname = normalizePathname(pathname);
  if (destination.href === "/") {
    return normalizedPathname === "/";
  }
  return (
    normalizedPathname === destination.href || normalizedPathname.startsWith(`${destination.href}/`)
  );
}
