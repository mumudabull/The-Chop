// File: apps/web/scripts/audit-market-list.mjs
// Purpose: browser check of U2, the All markets list and the trade page's MarketChip strip (passdown 2.9 U2
// "Lists 200+ markets with live prices; skeleton, error and rate-limited states verified"). It starts `next dev`
// and drives one scenario per state at 1440, 1024 and 390 wide:
//   ready           every recorded market listed, prices merge live, search, category chips, sort, halted chip,
//                   no sideways scroll, axe finds no serious or critical WCAG 2.2 AA issue, console clean;
//   loading         /v1/markets held open: the skeleton shows (aria-busy) and is replaced once the list arrives;
//   error           /v1/markets refused with no data on screen (error state with Retry), and /v1/prices refused
//                   after a good load (banner over the last known list, rows kept);
//   rate-limited    429 with Retry-After before any data and after a good load, chop-api's own rate_limited
//                   state, and a 503 UPSTREAM_RATE_LIMITED halt answer that pauses halt checks;
//   empty           chop-api answers with no markets;
//   strip           /trade/BTC strip marks the current market, the picker searches and navigates, and an
//                   unlisted symbol shows its banner.
//
// Default mode answers the browser's chop-api requests inside Playwright from e2e-support/recorded-market-list.json
// (a real chop-api body recorded from Imperial's live API), so the audit needs neither chop-api nor Imperial.
// Nothing in the app ships that recording.
//
// Usage: pnpm --filter @the-chop/web audit:markets [--screenshots <directory>] [--chop-api-url <url>]
//   --chop-api-url  run the ready checks against a running chop-api instead (for example
//                   http://127.0.0.1:8787): at least 200 markets must list and visible prices must change.
// Environment: CHOP_AUDIT_MARKETS_PORT (default 3109); CHOP_CHROMIUM_EXECUTABLE_PATH for a preinstalled Chromium.

import { mkdir } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import {
  buildHaltBody,
  buildLiveHealthBody,
  fulfillJson,
  interceptMarketList,
  loadRecordedMarketList,
} from "./e2e-support/market-list-intercepts.mjs";
import { startDevelopmentServer, stopDevelopmentServer, waitForUrl } from "./next-dev-server.mjs";

/** Address the dev server is told chop-api lives at in default mode. Nothing listens there; Playwright answers. */
const INTERCEPTED_CHOP_API_ORIGIN = "http://127.0.0.1:8798";

const MINIMUM_LIVE_MARKET_COUNT = 200;
const BLOCKING_IMPACTS = new Set(["serious", "critical"]);
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const STATE_TIMEOUT_MS = 15_000;

const VIEWPORTS = [
  { name: "desktop-1440", width: 1440, height: 900, isPhone: false },
  { name: "laptop-1024", width: 1024, height: 768, isPhone: false },
  { name: "phone-390", width: 390, height: 844, isPhone: true },
];

/** Interface strings the audit looks for; they mirror src/lib/interface-copy.ts. */
const COPY = {
  sectionTitle: "All markets",
  searchLabel: "Search markets",
  categoryGroupLabel: "Filter by category",
  marketDataUnavailable: "Market data is unavailable",
  retry: "Retry",
  rateLimitedPrefix: "Rate-limited, retrying in",
  pricesDelayed: "Prices delayed",
  noMarketsReturned: "No markets returned",
  haltChecksPausedPrefix: "Halt checks are paused",
  halted: "Halted",
  stripLabel: "Markets",
  allMarketsButton: "All markets",
  pickerTitle: "Choose a market",
  notListedSuffix: "is not listed on Imperial",
  noSearchMatchPrefix: "No market matches",
};

function readFlagValue(flagName) {
  const flagIndex = process.argv.indexOf(flagName);
  if (flagIndex === -1) {
    return undefined;
  }
  const flagValue = process.argv[flagIndex + 1];
  if (flagValue === undefined) {
    throw new Error(`${flagName} needs a value`);
  }
  return flagValue;
}

function writeLine(text) {
  process.stdout.write(`${text}\n`);
}

function sortedSymbols(marketList) {
  // Same ordering as sortMarketsBySymbol in src/lib/market-list/market-list-poller.ts (code unit order).
  return marketList.markets
    .map((market) => market.symbol)
    .sort((first, second) => (first < second ? -1 : first > second ? 1 : 0));
}

/** A promise with its resolver exposed, used to hold an intercepted request open. */
function createGate() {
  let release;
  const opened = new Promise((resolve) => {
    release = resolve;
  });
  return { opened, release };
}

async function runAxe(page) {
  const axeResults = await new AxeBuilder({ page })
    .withTags(AXE_TAGS)
    .exclude("nextjs-portal")
    .analyze();
  return axeResults.violations.filter((violation) => BLOCKING_IMPACTS.has(violation.impact ?? ""));
}

function marketSection(page) {
  return page.getByRole("region", { name: COPY.sectionTitle });
}

function marketRows(page) {
  return marketSection(page).locator("[data-market-symbol]");
}

/** Scrolls the All markets section to the top of the viewport, so its first rows are on screen. */
async function scrollToMarketList(page) {
  await page.getByRole("heading", { name: COPY.sectionTitle, level: 2 }).evaluate((heading) => {
    heading.scrollIntoView({ block: "start" });
  });
}

async function waitForRowCount(page, predicate, description) {
  const deadline = Date.now() + STATE_TIMEOUT_MS;
  let lastCount = 0;
  while (Date.now() < deadline) {
    lastCount = await marketRows(page).count();
    if (predicate(lastCount)) {
      return lastCount;
    }
    await page.waitForTimeout(250);
  }
  throw new Error(`Expected ${description}, found ${String(lastCount)} rows.`);
}

async function expectVisibleText(page, text, description, scope = page) {
  try {
    await scope
      .getByText(text, { exact: false })
      .first()
      .waitFor({ state: "visible", timeout: STATE_TIMEOUT_MS });
  } catch {
    throw new Error(`${description}: "${String(text)}" never appeared.`);
  }
}

async function checkNoSidewaysScroll(page) {
  const horizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  if (horizontalOverflow > 0) {
    throw new Error(`Page scrolls sideways by ${String(horizontalOverflow)}px.`);
  }
}

async function checkAccessibility(page) {
  const violations = await runAxe(page);
  if (violations.length > 0) {
    throw new Error(
      violations
        .map(
          (violation) =>
            `${String(violation.impact)} ${violation.id} (${violation.help}) at ${violation.nodes
              .map((node) => node.target.join(" "))
              .slice(0, 3)
              .join(", ")}`,
        )
        .join("; "),
    );
  }
}

async function takeScreenshot(page, options, name, viewport, fullPage = false) {
  if (options.screenshotDirectory === undefined) {
    return;
  }
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(options.screenshotDirectory, `u2-${name}-${String(viewport.width)}.png`),
    fullPage,
  });
}

/** Reads one row's mark price cell, used to see a live price merge without depending on formatting. */
async function readMarkText(page, symbol) {
  return (
    (await marketSection(page)
      .locator(`[data-market-symbol="${symbol}"] [data-live-value="mark"]`)
      .first()
      .textContent()) ?? ""
  );
}

// Scenarios. Each returns nothing and throws with a readable message on the first failed expectation.

async function scenarioReady(page, context, viewport, options) {
  const { marketList } = options;
  const symbols = sortedSymbols(marketList);
  const haltedSymbol = symbols[1];
  await interceptMarketList(context, INTERCEPTED_CHOP_API_ORIGIN, marketList, {
    haltFlags: { [haltedSymbol]: { halted: true, haltedSince: new Date().toISOString() } },
  });
  await page.goto(`${options.baseUrl}/`);
  const expectedCount = marketList.markets.length;
  await waitForRowCount(page, (count) => count === expectedCount, `${String(expectedCount)} rows`);
  // The list sits below the CHOP explainer; bring it on screen so the halt tracker checks its first rows.
  await scrollToMarketList(page);

  // Live merge: the intercepted price feed moves the recording's first market one tick on every poll.
  const tickingSymbol = marketList.markets.find((market) => market.markPrice !== null)?.symbol;
  if (tickingSymbol === undefined) {
    throw new Error("The recording has no market with a mark price.");
  }
  const markTextBefore = await readMarkText(page, tickingSymbol);
  await page.waitForTimeout(4500);
  if ((await readMarkText(page, tickingSymbol)) === markTextBefore) {
    throw new Error(`${tickingSymbol} did not update after two price polls.`);
  }

  // The halt tracker checks rows on screen; the second row is reported halted.
  await expectVisibleText(
    page,
    COPY.halted,
    `Halted chip for ${haltedSymbol}`,
    marketSection(page).locator(`[data-market-symbol="${haltedSymbol}"]`),
  );

  await checkNoSidewaysScroll(page);
  await checkAccessibility(page);
  await takeScreenshot(page, options, "board-ready", viewport);

  // Search by name: "gold" finds the gold markets by display name.
  const searchField = page.getByRole("searchbox", { name: COPY.searchLabel });
  await searchField.fill("gold");
  await waitForRowCount(page, (count) => count > 0 && count < 10, "a short list for gold");
  const goldSymbols = await marketRows(page).evaluateAll((rows) =>
    rows.map((row) => row.getAttribute("data-market-symbol")),
  );
  if (!goldSymbols.includes("XAU") && !goldSymbols.includes("PAXG")) {
    throw new Error(`Search "gold" returned ${goldSymbols.join(", ")} without XAU or PAXG.`);
  }
  if (!new URL(page.url()).searchParams.has("q")) {
    throw new Error("Search was not mirrored into the address.");
  }
  await takeScreenshot(page, options, "board-search", viewport);

  // A search with no match shows the empty result with a way back.
  await searchField.fill("zzzz-no-such-market");
  await expectVisibleText(page, COPY.noSearchMatchPrefix, "No search match", marketSection(page));
  await page.getByRole("button", { name: "Clear search" }).last().click();
  await waitForRowCount(
    page,
    (count) => count === expectedCount,
    "every row after clearing search",
  );

  // Category chips: Equities narrows the list to the equities count shown on the chip.
  const categoryGroup = page.getByRole("group", { name: COPY.categoryGroupLabel });
  const equitiesChip = categoryGroup.getByRole("button", { name: /Equities/ });
  await equitiesChip.click();
  if ((await equitiesChip.getAttribute("aria-pressed")) !== "true") {
    throw new Error("Equities chip did not show as pressed.");
  }
  const expectedEquities = marketList.markets.filter(
    (market) => market.category === "equities",
  ).length;
  await waitForRowCount(
    page,
    (count) => count === expectedEquities,
    `${String(expectedEquities)} equities rows`,
  );
  await takeScreenshot(page, options, "board-equities", viewport);
  await categoryGroup.getByRole("button", { name: /^All/ }).click();
  await waitForRowCount(page, (count) => count === expectedCount, "every row after choosing All");

  // Sorting exists on the wide table only; the phone list keeps symbol order.
  if (!viewport.isPhone) {
    const leverageHeader = marketSection(page).getByRole("button", { name: /Max lev/ });
    await leverageHeader.click();
    const sortedHeader = marketSection(page).locator("th[aria-sort]:not([aria-sort='none'])");
    if (
      (await sortedHeader.count()) !== 1 ||
      !(await sortedHeader.textContent())?.includes("Max lev")
    ) {
      throw new Error("Sorting by Max leverage did not set aria-sort on its header.");
    }
  }
}

async function scenarioLiveChopApi(page, _context, viewport, options) {
  await page.goto(`${options.baseUrl}/`);
  const count = await waitForRowCount(
    page,
    (rowCount) => rowCount >= MINIMUM_LIVE_MARKET_COUNT,
    `at least ${String(MINIMUM_LIVE_MARKET_COUNT)} rows from the live chop-api`,
  );
  await scrollToMarketList(page);
  // Compares only the mark price cells of the first rows, so a halt status arriving does not count as a change.
  const readFirstMarks = () =>
    marketRows(page).evaluateAll((rows) =>
      rows.slice(0, 40).map((row) => ({
        symbol: row.getAttribute("data-market-symbol") ?? "",
        mark: row.querySelector('[data-live-value="mark"]')?.textContent ?? "",
      })),
    );
  const marksBefore = await readFirstMarks();
  const deadline = Date.now() + 30_000;
  let changedSymbol;
  while (changedSymbol === undefined && Date.now() < deadline) {
    await page.waitForTimeout(2000);
    const marksNow = await readFirstMarks();
    changedSymbol = marksNow.find(
      (entry, index) =>
        entry.symbol === marksBefore[index]?.symbol && entry.mark !== marksBefore[index]?.mark,
    )?.symbol;
  }
  if (changedSymbol === undefined) {
    throw new Error("No mark price on screen changed within 30 seconds against the live chop-api.");
  }
  writeLine(`  ${viewport.name}: ${String(count)} live markets; ${changedSymbol} updated.`);
  await checkNoSidewaysScroll(page);
  await checkAccessibility(page);
  await takeScreenshot(page, options, "board-live", viewport);
}

async function scenarioLoading(page, context, viewport, options) {
  const gate = createGate();
  await interceptMarketList(context, INTERCEPTED_CHOP_API_ORIGIN, options.marketList, {
    scenario: {
      markets: async () => {
        await gate.opened;
        return false;
      },
    },
  });
  await page.goto(`${options.baseUrl}/`);
  const skeleton = marketSection(page).locator('[aria-busy="true"]');
  await skeleton.first().waitFor({ state: "visible", timeout: STATE_TIMEOUT_MS });
  await scrollToMarketList(page);
  await checkNoSidewaysScroll(page);
  await takeScreenshot(page, options, "board-loading", viewport);
  gate.release();
  await waitForRowCount(
    page,
    (count) => count === options.marketList.markets.length,
    "every row after loading",
  );
  if ((await skeleton.count()) !== 0) {
    throw new Error("Skeleton stayed on screen after the list loaded.");
  }
}

async function scenarioErrorWithoutData(page, context, viewport, options) {
  let refuse = true;
  await interceptMarketList(context, INTERCEPTED_CHOP_API_ORIGIN, options.marketList, {
    scenario: {
      markets: async (route) => {
        if (refuse) {
          await route.abort("connectionrefused");
          return true;
        }
        return false;
      },
    },
  });
  await page.goto(`${options.baseUrl}/`);
  await expectVisibleText(
    page,
    COPY.marketDataUnavailable,
    "Error state without data",
    marketSection(page),
  );
  await scrollToMarketList(page);
  await checkNoSidewaysScroll(page);
  await checkAccessibility(page);
  await takeScreenshot(page, options, "board-error", viewport);
  // Retry recovers once the service answers again.
  refuse = false;
  await marketSection(page).getByRole("button", { name: COPY.retry }).click();
  await waitForRowCount(
    page,
    (count) => count === options.marketList.markets.length,
    "every row after Retry",
  );
}

async function scenarioErrorWithData(page, context, viewport, options) {
  await interceptMarketList(context, INTERCEPTED_CHOP_API_ORIGIN, options.marketList, {
    scenario: {
      prices: async (route, pollNumber) => {
        if (pollNumber > 1) {
          await route.abort("connectionrefused");
          return true;
        }
        return false;
      },
    },
  });
  await page.goto(`${options.baseUrl}/`);
  await waitForRowCount(
    page,
    (count) => count === options.marketList.markets.length,
    "every row before the outage",
  );
  await scrollToMarketList(page);
  await expectVisibleText(
    page,
    COPY.marketDataUnavailable,
    "Banner over last known prices",
    marketSection(page),
  );
  if ((await marketRows(page).count()) !== options.marketList.markets.length) {
    throw new Error(
      "Rows were removed when prices stopped arriving; the last known list should stay.",
    );
  }
  await checkNoSidewaysScroll(page);
  await checkAccessibility(page);
  await takeScreenshot(page, options, "board-error-last-known", viewport);
}

async function scenarioRateLimitedWithoutData(page, context, viewport, options) {
  await interceptMarketList(context, INTERCEPTED_CHOP_API_ORIGIN, options.marketList, {
    scenario: {
      markets: async (route) => {
        await fulfillJson(
          route,
          429,
          { error: { code: "RATE_LIMITED", message: "Too many requests." } },
          { "retry-after": "20" },
        );
        return true;
      },
    },
  });
  await page.goto(`${options.baseUrl}/`);
  await expectVisibleText(
    page,
    COPY.rateLimitedPrefix,
    "Rate-limited state without data",
    marketSection(page),
  );
  await scrollToMarketList(page);
  await checkNoSidewaysScroll(page);
  await checkAccessibility(page);
  await takeScreenshot(page, options, "board-rate-limited", viewport);
}

async function scenarioRateLimitedWithData(page, context, viewport, options) {
  await interceptMarketList(context, INTERCEPTED_CHOP_API_ORIGIN, options.marketList, {
    scenario: {
      prices: async (route, pollNumber) => {
        if (pollNumber > 1) {
          await fulfillJson(
            route,
            429,
            { error: { code: "RATE_LIMITED", message: "Too many requests." } },
            { "retry-after": "20" },
          );
          return true;
        }
        return false;
      },
    },
  });
  await page.goto(`${options.baseUrl}/`);
  await waitForRowCount(
    page,
    (count) => count === options.marketList.markets.length,
    "every row before the 429",
  );
  await scrollToMarketList(page);
  await expectVisibleText(
    page,
    COPY.rateLimitedPrefix,
    "Rate-limited banner over the list",
    marketSection(page),
  );
  await takeScreenshot(page, options, "board-rate-limited-last-known", viewport);
}

async function scenarioServiceRateLimited(page, context, viewport, options) {
  const rateLimitedList = {
    ...options.marketList,
    status: { ...options.marketList.status, state: "rate_limited" },
  };
  await interceptMarketList(context, INTERCEPTED_CHOP_API_ORIGIN, rateLimitedList, {
    scenario: {
      halt: async (route, symbol) => {
        await fulfillJson(
          route,
          503,
          {
            error: {
              code: "UPSTREAM_RATE_LIMITED",
              message: `Halt checks are slowed for ${symbol}.`,
            },
          },
          { "retry-after": "30" },
        );
        return true;
      },
    },
  });
  await page.goto(`${options.baseUrl}/`);
  await waitForRowCount(page, (count) => count === options.marketList.markets.length, "every row");
  await scrollToMarketList(page);
  await expectVisibleText(
    page,
    COPY.pricesDelayed,
    "Service rate_limited banner",
    marketSection(page),
  );
  await expectVisibleText(
    page,
    COPY.haltChecksPausedPrefix,
    "Halt checks paused note",
    marketSection(page),
  );
  await checkNoSidewaysScroll(page);
  await takeScreenshot(page, options, "board-service-rate-limited", viewport);
}

async function scenarioEmpty(page, context, viewport, options) {
  await interceptMarketList(
    context,
    INTERCEPTED_CHOP_API_ORIGIN,
    { ...options.marketList, markets: [] },
    {},
  );
  await page.goto(`${options.baseUrl}/`);
  await expectVisibleText(page, COPY.noMarketsReturned, "Empty state", marketSection(page));
  await scrollToMarketList(page);
  await checkNoSidewaysScroll(page);
  await checkAccessibility(page);
  await takeScreenshot(page, options, "board-empty", viewport);
}

async function scenarioStrip(page, context, viewport, options) {
  await interceptMarketList(context, INTERCEPTED_CHOP_API_ORIGIN, options.marketList, {
    scenario: {
      halt: async (route, symbol) => {
        await fulfillJson(route, 200, buildHaltBody(symbol));
        return true;
      },
    },
  });
  await page.goto(`${options.baseUrl}/trade/BTC`);
  const strip = page.getByRole("navigation", { name: COPY.stripLabel });
  await strip.waitFor({ state: "visible", timeout: STATE_TIMEOUT_MS });
  const currentChip = strip.locator('[aria-current="page"]');
  await currentChip.first().waitFor({ state: "visible", timeout: STATE_TIMEOUT_MS });
  if (!(await currentChip.first().textContent())?.includes("BTC")) {
    throw new Error("The strip does not mark BTC as the current market.");
  }
  await checkNoSidewaysScroll(page);
  await checkAccessibility(page);
  await takeScreenshot(page, options, "trade-strip", viewport);

  await strip.getByRole("button", { name: COPY.allMarketsButton }).click();
  const picker = page.getByRole("dialog", { name: COPY.pickerTitle });
  await picker.waitFor({ state: "visible", timeout: STATE_TIMEOUT_MS });
  await page.waitForTimeout(200);
  await page.keyboard.type("gold");
  await picker.locator('[data-market-symbol="XAU"], [data-market-symbol="PAXG"]').first().waitFor({
    state: "visible",
    timeout: STATE_TIMEOUT_MS,
  });
  await checkAccessibility(page);
  await takeScreenshot(page, options, "trade-picker", viewport);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => /^\/trade\/(XAU|PAXG)$/.test(url.pathname), {
    timeout: STATE_TIMEOUT_MS,
  });

  await page.goto(`${options.baseUrl}/trade/NOTREAL`);
  await expectVisibleText(page, COPY.notListedSuffix, "Not listed banner");
  await takeScreenshot(page, options, "trade-not-listed", viewport);
}

/** Scenarios whose point is a refused or throttled request; the browser logs those as console errors. */
const SCENARIOS = [
  { name: "ready", run: scenarioReady, expectsFailedRequests: false },
  { name: "loading", run: scenarioLoading, expectsFailedRequests: false },
  { name: "error without data", run: scenarioErrorWithoutData, expectsFailedRequests: true },
  { name: "error with data", run: scenarioErrorWithData, expectsFailedRequests: true },
  {
    name: "rate-limited without data",
    run: scenarioRateLimitedWithoutData,
    expectsFailedRequests: true,
  },
  { name: "rate-limited with data", run: scenarioRateLimitedWithData, expectsFailedRequests: true },
  { name: "service rate-limited", run: scenarioServiceRateLimited, expectsFailedRequests: true },
  { name: "empty", run: scenarioEmpty, expectsFailedRequests: false },
  { name: "strip", run: scenarioStrip, expectsFailedRequests: false },
];

async function runScenario(browser, scenario, viewport, options, problems) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    reducedMotion: "reduce",
    timezoneId: "Asia/Bangkok",
    deviceScaleFactor: options.screenshotDirectory === undefined ? 1 : 2,
  });
  if (!options.isLive) {
    // The shell's DataChip polls /health; answer it as live so only the list's own state varies per scenario.
    await context.route(`${INTERCEPTED_CHOP_API_ORIGIN}/health`, async (route) => {
      await fulfillJson(route, 200, buildLiveHealthBody(options.marketList.markets.length));
    });
  }
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() !== "error") {
      return;
    }
    const text = message.text();
    // Failure scenarios refuse or throttle requests on purpose; the browser logs each one as a network error.
    const isExpectedNetworkError =
      text.startsWith("Failed to load resource") && scenario.expectsFailedRequests;
    if (!isExpectedNetworkError) {
      consoleErrors.push(text);
    }
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(error.message);
  });
  const label = `[${viewport.name} ${scenario.name}]`;
  try {
    await scenario.run(page, context, viewport, options);
  } catch (error) {
    problems.push(`${label} ${error instanceof Error ? error.message : String(error)}`);
  }
  for (const consoleError of consoleErrors) {
    problems.push(`${label} Console error: ${consoleError.slice(0, 300)}`);
  }
  await context.close();
  writeLine(`${label} checked`);
}

async function main() {
  const screenshotArgument = readFlagValue("--screenshots");
  const screenshotDirectory =
    screenshotArgument === undefined ? undefined : path.resolve(screenshotArgument);
  if (screenshotDirectory !== undefined) {
    await mkdir(screenshotDirectory, { recursive: true });
  }
  const liveChopApiUrl = readFlagValue("--chop-api-url")?.replace(/\/+$/, "");
  const isLive = liveChopApiUrl !== undefined;
  const marketList = await loadRecordedMarketList();
  const problems = [];
  const auditPort = Number(process.env["CHOP_AUDIT_MARKETS_PORT"] ?? "3109");
  const baseUrl = `http://127.0.0.1:${String(auditPort)}`;
  const developmentServer = startDevelopmentServer(auditPort, {
    NEXT_PUBLIC_CHOP_API_URL: liveChopApiUrl ?? INTERCEPTED_CHOP_API_ORIGIN,
  });
  let browser;
  try {
    await waitForUrl(`${baseUrl}/`, developmentServer.readServerOutput);
    // Compile the trade route once so the first scenario's timings are not spent compiling.
    await waitForUrl(`${baseUrl}/trade/BTC`, developmentServer.readServerOutput);
    const executablePath = process.env["CHOP_CHROMIUM_EXECUTABLE_PATH"];
    browser = await chromium.launch(
      executablePath !== undefined && executablePath !== "" ? { executablePath } : {},
    );
    const scenarios = isLive
      ? [{ name: "live chop-api", run: scenarioLiveChopApi, expectsFailedRequests: false }]
      : SCENARIOS;
    for (const viewport of VIEWPORTS) {
      for (const scenario of scenarios) {
        await runScenario(
          browser,
          scenario,
          viewport,
          { baseUrl, marketList, screenshotDirectory, isLive },
          problems,
        );
      }
    }
  } finally {
    await browser?.close();
    stopDevelopmentServer(developmentServer.serverProcess);
  }
  if (problems.length > 0) {
    process.stderr.write(
      `Market list audit failed:\n${problems.map((problem) => `  ${problem}`).join("\n")}\n`,
    );
    process.exitCode = 1;
    return;
  }
  writeLine(
    isLive
      ? "Market list audit passed against the live chop-api at 1440, 1024 and 390 wide."
      : "Market list audit passed: ready, loading, error, rate-limited, empty and strip states at 1440, 1024 and 390 wide.",
  );
}

await main();
