// File: apps/web/scripts/e2e-chop-index.mjs
// Purpose: browser check of the CHOP Index on the Board (T8 grading). Starts a local fake of the Pyth
// Pro History API (scripts/e2e-support/fake-pyth-benchmarks-server.mjs) and `next dev` pointed at it through
// CHOP_CANDLES_BASE_URL, then checks at 1440, 1024 and 390:
//   - the headline and both basket grades render with letter, score and name;
//   - all seven markets show an A to D grade, score, 30-day sparkline, regime badge with streak and a
//     Trade link to /trade/[symbol]; the shock day shows as Dodo; equities that last closed before the
//     newest crypto close show their own close date;
//   - the CHOP disclaimer and the grade scale are present;
//   - at 390 the gold phone layout (CHOP Index card and Markets rows with grade chip, score and regime
//     badge) replaces the desktop section, so the 390 checks read that layout instead;
//   - no sideways scroll, no console errors, and axe finds no serious or critical WCAG 2.2 AA issue.
// A second pass fails NVDA's candles: its row says why, the stocks basket waits on it and the headline
// shows no grade. A third pass fails every market: the section shows the unavailable state.
//
// Usage: pnpm --filter @the-chop/web e2e:chop-index [--screenshots <directory>]
// Environment: CHOP_E2E_CHOP_WEB_PORT (3121), CHOP_E2E_FAKE_PYTH_PORT (8806);
// CHOP_CHROMIUM_EXECUTABLE_PATH for a preinstalled Chromium.

import { mkdir } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import {
  FAKE_PYTH_CHANNEL_PATH,
  startFakePythBenchmarks,
} from "./e2e-support/fake-pyth-benchmarks-server.mjs";

/** Test-only key the fake requires; checks the app sends CHOP_CANDLES_API_KEY as a bearer token. */
const E2E_CANDLES_API_KEY = "e2e-chop-candles-key";
import { startDevelopmentServer, stopDevelopmentServer, waitForUrl } from "./next-dev-server.mjs";

const CHOP_INDEX_DISCLAIMER =
  "The CHOP Index describes how a market has moved. It is not a trade signal.";
const INDEX_SYMBOLS = ["BTC", "ETH", "SOL", "SPY", "QQQ", "NVDA", "TSLA"];
const ALL_PYTH_SYMBOLS = [
  "Crypto.BTC/USD",
  "Crypto.ETH/USD",
  "Crypto.SOL/USD",
  "Equity.US.SPY/USD",
  "Equity.US.QQQ/USD",
  "Equity.US.NVDA/USD",
  "Equity.US.TSLA/USD",
];
const BLOCKING_IMPACTS = new Set(["serious", "critical"]);
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900, layout: "table" },
  { name: "1024", width: 1024, height: 768, layout: "table" },
  { name: "390", width: 390, height: 844, layout: "phone" },
];

const webPort = Number(process.env["CHOP_E2E_CHOP_WEB_PORT"] ?? "3121");
const fakePythPort = Number(process.env["CHOP_E2E_FAKE_PYTH_PORT"] ?? "8806");
const webOrigin = `http://127.0.0.1:${String(webPort)}`;

function readScreenshotDirectory() {
  const flagIndex = process.argv.indexOf("--screenshots");
  if (flagIndex === -1) {
    return undefined;
  }
  const directoryArgument = process.argv[flagIndex + 1];
  if (directoryArgument === undefined) {
    throw new Error("--screenshots needs a directory argument");
  }
  return path.resolve(directoryArgument);
}

function writeLine(text) {
  process.stdout.write(`${text}\n`);
}

function assertCondition(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function setFailingSymbols(fakeOrigin, pythSymbols) {
  const response = await fetch(`${fakeOrigin}/__failing-symbols`, {
    method: "POST",
    body: JSON.stringify(pythSymbols),
  });
  assertCondition(response.ok, "Could not configure the fake candle source");
}

async function runAxe(page) {
  const axeResults = await new AxeBuilder({ page })
    .withTags(AXE_TAGS)
    .exclude("nextjs-portal")
    .analyze();
  return axeResults.violations
    .filter((violation) => BLOCKING_IMPACTS.has(violation.impact ?? ""))
    .map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.length} nodes)`);
}

async function checkCommonPageRules(page, label) {
  const hasSidewaysScroll = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  assertCondition(!hasSidewaysScroll, `${label}: the page scrolls sideways`);
  const disclaimerCount = await page.getByText(CHOP_INDEX_DISCLAIMER, { exact: true }).count();
  assertCondition(disclaimerCount >= 1, `${label}: CHOP disclaimer missing`);
  const axeProblems = await runAxe(page);
  assertCondition(axeProblems.length === 0, `${label}: axe found\n${axeProblems.join("\n")}`);
}

/** The visible CHOP section: the desktop CHOP Index section, or the phone Markets section below 1024px. */
function chopSectionSelector(layout) {
  return layout === "table" ? "section[aria-labelledby='chop-index-heading']" : "section#markets";
}

/**
 * Table rows (desktop) or Markets rows (phone) for the visible layout, keyed by market symbol. Text
 * includes image alternative text, so the phone row's regime badge ("Dodo regime, shock day") is read.
 */
async function readMarketEntries(page, layout) {
  const entrySelector =
    layout === "table"
      ? `${chopSectionSelector(layout)} tbody tr`
      : `${chopSectionSelector(layout)} ul > li`;
  return page.locator(entrySelector).evaluateAll(
    (entries, symbolSelector) =>
      entries.map((entry) => ({
        text: [
          entry.textContent ?? "",
          ...Array.from(entry.querySelectorAll("img[alt]"), (image) => image.getAttribute("alt")),
        ].join(" "),
        symbol: entry.querySelector(symbolSelector)?.textContent?.trim() ?? "",
        tradeHref: entry.querySelector("a")?.getAttribute("href") ?? "",
        hasSparkline: entry.querySelector("svg[role='img']") !== null,
      })),
    layout === "table" ? ".font-semibold" : "[data-market-symbol]",
  );
}

async function checkHealthyBoard(page, viewport, screenshotDirectory) {
  const label = `healthy ${viewport.name}`;
  await page.goto(`${webOrigin}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "CHOP Index", level: 2, exact: true }).waitFor();
  const gradeLabels = await page.locator(".sr-only").allTextContents();
  const headlineGradeCount = gradeLabels.filter((text) => /^CHOP grade [ABCD], /.test(text)).length;
  // Headline + 2 baskets + 7 markets + 4 scale rows, at least.
  assertCondition(
    headlineGradeCount >= 14,
    `${label}: expected grade marks, found ${String(headlineGradeCount)}`,
  );
  assertCondition(
    (await page.getByText("Waiting on", { exact: false }).count()) === 0,
    `${label}: a basket is waiting on a market`,
  );
  const entries = await readMarketEntries(page, viewport.layout);
  assertCondition(
    entries.length === 7,
    `${label}: expected 7 markets, found ${String(entries.length)}`,
  );
  for (const [entryIndex, entry] of entries.entries()) {
    const expectedSymbol = INDEX_SYMBOLS[entryIndex];
    assertCondition(
      entry.symbol === expectedSymbol,
      `${label}: row ${String(entryIndex)} is ${entry.symbol}`,
    );
    assertCondition(
      entry.tradeHref === `/trade/${expectedSymbol}`,
      `${label}: ${expectedSymbol} trade link is ${entry.tradeHref}`,
    );
    // The phone rows carry grade, score and regime badge only (design brief MarketRow).
    if (viewport.layout === "table") {
      assertCondition(entry.hasSparkline, `${label}: ${expectedSymbol} has no sparkline`);
      assertCondition(/day \d+/.test(entry.text), `${label}: ${expectedSymbol} has no streak`);
    } else {
      assertCondition(
        /CHOP grade [ABCD], /.test(entry.text) && / regime, /.test(entry.text),
        `${label}: ${expectedSymbol} has no grade chip or regime badge`,
      );
    }
    assertCondition(!entry.text.includes("No grade"), `${label}: ${expectedSymbol} has no grade`);
  }
  const nvidiaEntry = entries.find((entry) => entry.symbol === "NVDA");
  assertCondition(
    nvidiaEntry?.text.includes("Dodo") === true,
    `${label}: NVDA shock day is not Dodo`,
  );
  const spyEntry = entries.find((entry) => entry.symbol === "SPY");
  const newestIsWeekend = [0, 1].includes(new Date().getUTCDay());
  // Only the desktop table names an older close date beside the market; the phone row stays compact.
  if (newestIsWeekend && viewport.layout === "table") {
    assertCondition(
      spyEntry?.text.includes("close") === true,
      `${label}: SPY does not show its own close date`,
    );
  }
  await checkCommonPageRules(page, label);
  if (screenshotDirectory !== undefined) {
    await page.screenshot({
      path: path.join(screenshotDirectory, `chop-index-board-${viewport.name}.png`),
      fullPage: true,
    });
  }
}

async function checkPartialOutage(page, viewport, screenshotDirectory) {
  const label = `partial ${viewport.name}`;
  await page.goto(`${webOrigin}/`, { waitUntil: "networkidle" });
  await page.locator(chopSectionSelector(viewport.layout)).getByText("Waiting on NVDA").waitFor();
  const entries = await readMarketEntries(page, viewport.layout);
  const nvidiaEntry = entries.find((entry) => entry.symbol === "NVDA");
  assertCondition(
    nvidiaEntry?.text.includes("No grade") === true,
    `${label}: NVDA row does not say No grade`,
  );
  assertCondition(
    nvidiaEntry.text.includes("Price history could not be loaded right now."),
    `${label}: NVDA row does not say why`,
  );
  const headlineText =
    viewport.layout === "table"
      ? await page.getByText("Headline index").locator("..").textContent()
      : await page.locator("section[aria-labelledby='phone-chop-index-title']").textContent();
  assertCondition(
    headlineText?.includes("No grade") === true,
    `${label}: headline still shows a grade`,
  );
  await checkCommonPageRules(page, label);
  if (screenshotDirectory !== undefined) {
    await page.screenshot({
      path: path.join(screenshotDirectory, `chop-index-partial-${viewport.name}.png`),
      fullPage: true,
    });
  }
}

async function checkFullOutage(page, viewport, screenshotDirectory) {
  const label = `outage ${viewport.name}`;
  await page.goto(`${webOrigin}/`, { waitUntil: "networkidle" });
  await page
    .locator(
      viewport.layout === "table" ? "section[aria-labelledby='chop-index-heading']" : "#markets",
    )
    .getByText("CHOP grades are not available right now")
    .waitFor();
  assertCondition(
    (await page.locator("tbody tr").count()) === 0,
    `${label}: market rows still render`,
  );
  await checkCommonPageRules(page, label);
  if (screenshotDirectory !== undefined) {
    await page.screenshot({
      path: path.join(screenshotDirectory, `chop-index-unavailable-${viewport.name}.png`),
      fullPage: true,
    });
  }
}

async function main() {
  const screenshotDirectory = readScreenshotDirectory();
  if (screenshotDirectory !== undefined) {
    await mkdir(screenshotDirectory, { recursive: true });
  }
  const fakePyth = await startFakePythBenchmarks(fakePythPort, E2E_CANDLES_API_KEY);
  const { serverProcess, readServerOutput } = startDevelopmentServer(webPort, {
    CHOP_CANDLES_BASE_URL: `${fakePyth.origin}${FAKE_PYTH_CHANNEL_PATH}`,
    CHOP_CANDLES_API_KEY: E2E_CANDLES_API_KEY,
    NEXT_PUBLIC_CHOP_API_URL: "",
  });
  let browser;
  try {
    await waitForUrl(`${webOrigin}/`, readServerOutput);
    const executablePath = process.env["CHOP_CHROMIUM_EXECUTABLE_PATH"];
    browser = await chromium.launch(
      executablePath !== undefined && executablePath !== "" ? { executablePath } : {},
    );
    const passes = [
      { name: "healthy", failingSymbols: [], check: checkHealthyBoard },
      { name: "partial", failingSymbols: ["Equity.US.NVDA/USD"], check: checkPartialOutage },
      { name: "outage", failingSymbols: ALL_PYTH_SYMBOLS, check: checkFullOutage },
    ];
    for (const pass of passes) {
      await setFailingSymbols(fakePyth.origin, pass.failingSymbols);
      for (const viewport of VIEWPORTS) {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: screenshotDirectory === undefined ? 1 : 2,
          reducedMotion: "reduce",
        });
        const page = await context.newPage();
        const consoleErrors = [];
        page.on("console", (message) => {
          if (message.type() === "error") {
            consoleErrors.push(message.text());
          }
        });
        await pass.check(page, viewport, screenshotDirectory);
        assertCondition(
          consoleErrors.length === 0,
          `${pass.name} ${viewport.name}: console errors\n${consoleErrors.join("\n")}`,
        );
        await context.close();
        writeLine(`ok  ${pass.name} at ${viewport.name}`);
      }
    }
    assertCondition(
      fakePyth.readHistoryRequestCount() > 0,
      "The page never asked the candle source",
    );
    writeLine("CHOP Index browser check passed.");
  } finally {
    await browser?.close();
    stopDevelopmentServer(serverProcess);
    await fakePyth.close();
  }
}

main().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exitCode = 1;
});
