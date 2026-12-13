// File: apps/chop-api/scripts/check-market-directory.ts
// Purpose: `pnpm --filter @the-chop/chop-api check:market-directory`. Calls Imperial's live market list and reports
// which listed symbols chop-api's market directory (src/market-data/market-directory.ts) has no category for, and
// which directory symbols Imperial no longer lists. Run it after Imperial adds markets; it exits 1 when any listed
// symbol is uncategorized so it can gate a scheduled job. It reads only public data and changes nothing.

import { ImperialClient, armadaMarketSummaryListSchema } from "@the-chop/imperial-client";
import {
  MARKET_CATEGORIES,
  describeMarket,
  listMarketDirectory,
  type MarketCategory,
} from "../src/market-data/market-directory.js";

function writeLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

async function main(): Promise<void> {
  const client = new ImperialClient();
  const response = await client.getValidated(
    "/api/v1/armada/markets",
    armadaMarketSummaryListSchema,
  );
  const listedSymbols = response.data.map((market) => market.symbol);
  if (listedSymbols.length === 0) {
    writeLine("Imperial returned an empty market list. Try again in a few seconds.");
    process.exitCode = 1;
    return;
  }

  const countsByCategory = new Map<MarketCategory, number>(
    MARKET_CATEGORIES.map((category) => [category, 0]),
  );
  const uncategorized: string[] = [];
  for (const symbol of listedSymbols) {
    const { category } = describeMarket(symbol);
    if (category === null) {
      uncategorized.push(symbol);
    } else {
      countsByCategory.set(category, (countsByCategory.get(category) ?? 0) + 1);
    }
  }

  const listedSet = new Set(listedSymbols);
  const noLongerListed = [...listMarketDirectory().keys()].filter(
    (symbol) => !listedSet.has(symbol),
  );

  writeLine(`${String(listedSymbols.length)} markets listed by Imperial.`);
  for (const [category, count] of countsByCategory) {
    writeLine(`  ${category.padEnd(12)} ${String(count)}`);
  }
  writeLine(
    `  ${"other".padEnd(12)} ${String(uncategorized.length)} (no category in the directory)`,
  );
  writeLine("");
  writeLine(
    uncategorized.length === 0
      ? "Every listed market has a category."
      : `Uncategorized: ${uncategorized.sort().join(" ")}`,
  );
  writeLine(
    noLongerListed.length === 0
      ? "Every directory symbol is still listed."
      : `In the directory but not listed by Imperial now: ${noLongerListed.sort().join(" ")}`,
  );
  if (uncategorized.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Market directory check failed: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
