// File: apps/chop-api/src/market-data/market-directory.test.ts
// Purpose: checks chop-api's maintained market directory: every symbol is a valid Imperial symbol listed once,
// the seven CHOP Index markets and the recorded fixture markets are categorized, unknown symbols get nulls rather
// than a guess, and Imperial's full live list of 2026-12-13 is covered except the symbols deliberately left out.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MARKET_CATEGORIES, describeMarket, listMarketDirectory } from "./market-directory.js";

/** Every symbol GET /api/v1/armada/markets listed on 2026-12-13 (342 markets). */
const LIVE_SYMBOLS_2026_12_13 =
  `0G 1000BONK 1000FLOKI 1000LUNC 1000NEIRO 1000NOT 1000PEPE 1000SHIB 1000TOSHI 2Z AAOI AAPL
AAVE ACE ADA AERO AI AIXBT ALGO ALT AMAT AMD AMZN ANIME ANSEM ANT APE APEX APT AR ARB ARC ARM ASELS ASML ASTER ATOM
AUDUSD AVAX AVGO AVNT AXS AXTI AZTEC BABA BABY BANANA BB BCH BE BERA BIGTIME BIO BIRB BIRD BLUR BMNR BNB BOME BOT
BRENTOIL BRETT BSV BTC BVIV BX CAKE CAMBRICON CAP CASHCAT CBRS CC CELO CFX CHIP COIN COMP COST CRCL CRO CRV CRWD CRWV
CTR CVX CXMT DASH DATA DELL DIA DKNG DOGE DOT DRAM DRV DUSK DYDX DYM EBAY EIGEN ENA ENS ETC ETH ETHFI EURUSD EVAA EWJ
EWT EWY EWZ FARTCOIN FET FF FIL FOLKS GALA GAS GBPUSD GEV GIGADEV GLW GME GMT GMX GOAT GOOGL GRAM GRASS GRIFFAIN H100
HBAR HEMI HIMS HO HOOD HYPE HYPER HYUNDAIUSD IBM ICP IMX INIT INJ INTC IO IOTA IREN IWM JIO JP225 JTO JUP KAITO KAS
KIOXIA KORU KR200 KSTR LAYER LDO LINEA LINK LIT LITE LLY LRCX LTC LYTE MAGS MANTA ME MEGA MELANIA MEME MERL MET META
MINA MINIMAX MNT MON MOODENG MORPHO MOVE MRNA MRVL MSFT MSTR MU MUU NATGAS NBIS NCLD NEAR NEO NET NFLX NIFTY NIGHT NIL
NMR NOW NVDA NXPC NZDUSD ONDO OP OPENAI ORCL ORDI PANW PAXG PENDLE PENGU PEOPLE PFG PIPPIN PLTR PNUT POL POLYX PONS
POPCAT PRL PUMP PURRDAT PYTH QCOM QNT QQQ RAIL RAY RDDT RENDER REZ RIVER RIVN RKLB ROBO RSR RUNE S SAGA SAMSUNGUSD
SAND SEI SHAZ SHEIN SKHY SKHYNIXUSD SKR SKY SMH SMIC SNDK SNX SNXX SOFTBANK SOL SOPH SOXL SOXS SOXX SPCX SPX SPY
STABLE STABLECOINX STBL STONK STRC STRK STX SUI SUPER SUSHI SYRUP TAO TENCENT TIA TLT TNSR TQQQ TRB TRUMP TRX TSLA TSM
TTWO TUR30 TURBO TWST UMA UMC UNI UNITREE URNM US100 US10Y US500 USAR USDCAD USDCHF USDJPY USDKRW USELESS USUAL
VARIATIONAL VIRTUAL VVV W WCT WDC WEN WIF WLD WLFI WTI XAG XAI XAU XBI XCU XIAOMI XLE XLM XMR XPD XPL XPT XRP XTEN YGG
ZEC ZEN ZETA ZHIPU ZK ZM ZORA ZRO`
    .split(/\s+/)
    .filter((symbol) => symbol.length > 0);

/**
 * Listed markets deliberately left out of the directory on 2026-12-13 because their asset class could not be
 * confirmed (for example a pre-IPO name that may have listed since, or a symbol with no public reference). They are
 * served with category null and shown under "Other" until someone confirms them.
 */
const DELIBERATELY_UNCATEGORIZED = [
  "ANT",
  "BIRD",
  "BOT",
  "BVIV",
  "CBRS",
  "CXMT",
  "DRAM",
  "H100",
  "JIO",
  "LYTE",
  "NCLD",
  "PURRDAT",
  "SHAZ",
  "STABLECOINX",
  "STONK",
  "UNITREE",
];

/** Same pattern chop-api's routes accept (routes/markets.ts SYMBOL_PATTERN), but uppercase only. */
const IMPERIAL_SYMBOL_PATTERN = /^[A-Z0-9]{1,32}$/;

interface RecordedMarketList {
  readonly body: readonly { readonly symbol: string }[];
}

describe("market directory", () => {
  it("lists only uppercase Imperial-shaped symbols with non-empty names", () => {
    for (const [symbol, entry] of listMarketDirectory()) {
      expect(symbol).toMatch(IMPERIAL_SYMBOL_PATTERN);
      expect(MARKET_CATEGORIES).toContain(entry.category);
      if (entry.displayName !== null) {
        expect(entry.displayName.trim()).toBe(entry.displayName);
        expect(entry.displayName.length).toBeGreaterThan(0);
        // Interface copy rule: no em dashes anywhere a visitor can read.
        expect(entry.displayName).not.toContain("—");
      }
    }
  });

  it("categorizes the seven CHOP Index markets", () => {
    expect(describeMarket("BTC")).toEqual({ category: "crypto", displayName: "Bitcoin" });
    expect(describeMarket("ETH").category).toBe("crypto");
    expect(describeMarket("SOL").category).toBe("crypto");
    expect(describeMarket("SPY")).toEqual({ category: "equities", displayName: "S&P 500 ETF" });
    expect(describeMarket("QQQ").category).toBe("equities");
    expect(describeMarket("NVDA").category).toBe("equities");
    expect(describeMarket("TSLA").category).toBe("equities");
  });

  it("follows Imperial's documented examples for each category", () => {
    expect(describeMarket("XAU")).toEqual({ category: "commodities", displayName: "Gold" });
    expect(describeMarket("EURUSD").category).toBe("fx");
    expect(describeMarket("US10Y").category).toBe("rates");
    expect(describeMarket("SPCX")).toEqual({ category: "pre_ipo", displayName: "SpaceX" });
    expect(describeMarket("US500").category).toBe("equities");
    expect(describeMarket("1000BONK").category).toBe("crypto");
  });

  it("returns nulls for a symbol it does not list instead of guessing", () => {
    expect(describeMarket("NOTAMARKET")).toEqual({ category: null, displayName: null });
    expect(describeMarket("btc")).toEqual({ category: null, displayName: null });
  });

  it("covers every recorded fixture market", () => {
    const recorded = JSON.parse(
      readFileSync(
        new URL("../test-support/recorded-armada-markets.json", import.meta.url),
        "utf8",
      ),
    ) as RecordedMarketList;
    for (const market of recorded.body) {
      expect(describeMarket(market.symbol).category, market.symbol).not.toBeNull();
    }
  });

  it("covers Imperial's 2026-12-13 list except the symbols deliberately left uncategorized", () => {
    expect(LIVE_SYMBOLS_2026_12_13).toHaveLength(342);
    const uncategorized = LIVE_SYMBOLS_2026_12_13.filter(
      (symbol) => describeMarket(symbol).category === null,
    );
    expect(uncategorized).toEqual(DELIBERATELY_UNCATEGORIZED);
  });
});
