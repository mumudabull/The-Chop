// File: packages/imperial-client/scripts/fetch-markets.ts
// Purpose: `pnpm --filter @the-chop/imperial-client fetch:markets`. Calls GET /api/v1/armada/markets live through
// ImperialClient, prints every market's symbol and max leverage, and checks that the seven markets the plan
// assumes (section 6) are listed. This is T2's "done when" check against the real API, not a test fixture.

import { ImperialApiError, ImperialClient, armadaMarketSummaryListSchema } from "../src/index.js";

/**
 * [Assumption] Plan section 6: the CHOP board's seven markets. Kept here (not in the client) because it is a
 * product choice, not part of Imperial's API.
 */
const PLAN_MARKET_SYMBOLS = ["BTC", "ETH", "SOL", "SPY", "QQQ", "NVDA", "TSLA"] as const;

function writeLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

/** Leverage prints with up to two decimals, as Imperial lists it (for example 232.46 or 99). */
function formatLeverage(maxLeverage: number): string {
  return `${Number(maxLeverage.toFixed(2)).toString()}x`;
}

async function main(): Promise<void> {
  const client = new ImperialClient();
  const response = await client.getValidated(
    "/api/v1/armada/markets",
    armadaMarketSummaryListSchema,
  );
  const markets = response.data;

  if (markets.length === 0) {
    // The spec says the list "may be briefly empty right after a server restart".
    writeLine("Imperial returned an empty market list. Try again in a few seconds.");
    process.exitCode = 1;
    return;
  }

  const symbolColumnWidth = Math.max(6, ...markets.map((market) => market.symbol.length));
  writeLine(`${"SYMBOL".padEnd(symbolColumnWidth)}  MAX LEVERAGE  STATUS`);
  for (const market of markets) {
    writeLine(
      `${market.symbol.padEnd(symbolColumnWidth)}  ${formatLeverage(market.maxLeverage).padStart(12)}  ${market.reduceOnly ? "reduce-only" : "open"}`,
    );
  }
  writeLine("");
  writeLine(`${markets.length} markets listed by Imperial.`);

  const marketsBySymbol = new Map(markets.map((market) => [market.symbol, market]));
  writeLine("");
  writeLine("Plan section 6 markets:");
  let missingCount = 0;
  for (const symbol of PLAN_MARKET_SYMBOLS) {
    const market = marketsBySymbol.get(symbol);
    if (market === undefined) {
      missingCount += 1;
      writeLine(`  ${symbol.padEnd(5)} MISSING`);
    } else {
      writeLine(
        `  ${symbol.padEnd(5)} present, max leverage ${formatLeverage(market.maxLeverage)}${market.reduceOnly ? ", reduce-only" : ""}`,
      );
    }
  }
  writeLine(
    missingCount === 0
      ? "All seven plan markets are listed."
      : `${missingCount} of seven plan markets are not listed.`,
  );
  if (missingCount > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  const description =
    error instanceof ImperialApiError
      ? `${error.failure.kind}: ${error.message}`
      : error instanceof Error
        ? error.message
        : String(error);
  process.stderr.write(`fetch:markets failed: ${description}\n`);
  process.exitCode = 1;
});
