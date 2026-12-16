// File: apps/web/scripts/audit-app-shell.mjs
// Purpose: browser check of the U1 app shell (passdown 2.9 "navigates at 1440, 1024, 390; footer lines
// present"). At each width it follows every primary destination through the navigation a person would use
// there (top bar from 1024px, bottom tabs and the menu sheet below), and checks: the URL and page heading,
// aria-current on the current link, the execution and risk lines in the footer, the DataChip state, the
// /trade redirect and symbol handling, that Earn is shown greyed out as coming soon and is not a link (top
// bar from 1024px, menu sheet below), that the page never scrolls sideways, that axe finds no serious or
// critical WCAG 2.2 AA issue, and that the console stays free of errors.
//
// Default mode starts `next dev` with NEXT_PUBLIC_CHOP_API_URL pointing at an address nothing listens
// on, and answers the browser's /health requests inside Playwright with a body in chop-api's exact shape,
// so the audit needs neither chop-api nor Imperial. That canned body lives only in this script; nothing in
// the app ships it. A second pass aborts those requests and checks the chip reports Offline.
//
// Usage: pnpm --filter @the-chop/web audit:shell [--screenshots <directory>] [--base-url <url>]
//   --base-url  audit an already running site (for example `next start` beside a live chop-api) without
//               intercepting /health; the DataChip then shows whatever chop-api reports.
// Environment: CHOP_AUDIT_SHELL_PORT (default 3108); CHOP_CHROMIUM_EXECUTABLE_PATH for a preinstalled Chromium.

import { mkdir } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { startDevelopmentServer, stopDevelopmentServer, waitForUrl } from "./next-dev-server.mjs";

const EXECUTION_NOTICE = "Orders placed through The Chop execute on Imperial.";
const LEVERAGE_RISK_NOTICE = "Leveraged perpetuals carry a high risk of loss.";

/** Address the dev server is told chop-api lives at. Nothing listens there; Playwright answers instead. */
const INTERCEPTED_CHOP_API_ORIGIN = "http://127.0.0.1:8799";

const BLOCKING_IMPACTS = new Set(["serious", "critical"]);
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

const VIEWPORTS = [
  { name: "desktop-1440", width: 1440, height: 900, navigation: "top-bar" },
  { name: "laptop-1024", width: 1024, height: 768, navigation: "top-bar" },
  { name: "phone-390", width: 390, height: 844, navigation: "phone" },
];

/**
 * Every primary destination, the path it lands on and the heading it shows. The phone-only Markets tab
 * scrolls the Board to its market list, so the Board stays the current tab (currentLabel).
 */
const DESTINATIONS = [
  { label: "Trade", expectedPath: "/trade/BTC", heading: "BTC", isPhoneTab: true },
  { label: "Portfolio", expectedPath: "/portfolio", heading: "Portfolio", isPhoneTab: true },
  { label: "Rewards", expectedPath: "/rewards", heading: "Rewards", isPhoneTab: true },
  {
    label: "Markets",
    expectedPath: "/",
    expectedHash: "#markets",
    heading: "The Chop",
    isPhoneTab: true,
    isPhoneOnly: true,
    currentLabel: "Board",
  },
  {
    label: "Transparency",
    expectedPath: "/transparency",
    heading: "Transparency",
    isPhoneTab: false,
  },
  { label: "Board", expectedPath: "/", heading: "The Chop", isPhoneTab: true },
];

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

/** A /health body in the exact shape apps/chop-api/src/routes/health.ts returns, stamped with now. */
function buildInterceptedHealthBody() {
  const now = Date.now();
  return {
    status: "ok",
    service: "chop-api",
    uptimeSeconds: 60,
    timestamp: new Date(now).toISOString(),
    marketData: {
      state: "live",
      priceSource: "stream",
      pricesUpdatedAt: new Date(now - 1000).toISOString(),
      priceAgeMilliseconds: 1000,
      catalogUpdatedAt: new Date(now - 20_000).toISOString(),
      catalogAgeMilliseconds: 20_000,
      marketCount: 342,
      streamConnected: true,
      rateLimitedUntil: null,
    },
  };
}

/** True for a request to the intercepted chop-api origin on any path other than /health, which this audit answers. */
function isUnansweredChopApiReadUrl(url) {
  if (!url.startsWith(`${INTERCEPTED_CHOP_API_ORIGIN}/`)) {
    return false;
  }
  return new URL(url).pathname !== "/health";
}

async function interceptHealth(context, mode) {
  await context.route(`${INTERCEPTED_CHOP_API_ORIGIN}/health`, async (route) => {
    if (mode === "offline") {
      await route.abort("connectionrefused");
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*", "cache-control": "no-store" },
      body: JSON.stringify(buildInterceptedHealthBody()),
    });
  });
}

async function runAxe(page) {
  const axeResults = await new AxeBuilder({ page })
    .withTags(AXE_TAGS)
    .exclude("nextjs-portal")
    .analyze();
  return axeResults.violations.map((violation) => ({
    impact: violation.impact ?? "unknown",
    ruleId: violation.id,
    help: violation.help,
    targets: violation.nodes.map((node) => node.target.join(" ")).slice(0, 5),
  }));
}

/** Checks that apply on every page: heading, footer lines, sideways scroll and axe. */
async function checkPage(page, viewport, expectedHeading, problems) {
  const pageLabel = `[${viewport.name} ${new URL(page.url()).pathname}]`;
  const heading = page.getByRole("heading", { level: 1 });
  await heading.first().waitFor({ timeout: 15_000 });
  const headingText = (await heading.first().textContent())?.trim();
  if (headingText !== expectedHeading) {
    problems.push(
      `${pageLabel} Expected heading "${expectedHeading}", found "${String(headingText)}".`,
    );
  }
  const footer = page.locator("footer");
  for (const requiredLine of [EXECUTION_NOTICE, LEVERAGE_RISK_NOTICE]) {
    if ((await footer.getByText(requiredLine, { exact: true }).count()) !== 1) {
      problems.push(`${pageLabel} Footer is missing "${requiredLine}".`);
    }
  }
  const horizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  if (horizontalOverflow > 0) {
    problems.push(`${pageLabel} Page scrolls sideways by ${String(horizontalOverflow)}px.`);
  }
  for (const violation of await runAxe(page)) {
    if (BLOCKING_IMPACTS.has(violation.impact)) {
      problems.push(
        `${pageLabel} ${violation.impact} ${violation.ruleId} (${violation.help}) at ${violation.targets.join(", ")}`,
      );
    }
  }
}

/** The link a person at this width would use to reach the destination, opening the menu sheet if needed. */
async function findNavigationLink(page, viewport, destination) {
  if (viewport.navigation === "top-bar") {
    return page.getByRole("navigation", { name: "Primary" }).getByRole("link", {
      name: destination.label,
      exact: true,
    });
  }
  if (destination.isPhoneTab) {
    return page.getByRole("navigation", { name: "Sections" }).getByRole("link", {
      name: destination.label,
      exact: true,
    });
  }
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  const menuSheet = page.locator("dialog[open]");
  await menuSheet.waitFor({ state: "visible", timeout: 5000 });
  return menuSheet.getByRole("link", { name: destination.label, exact: true });
}

async function checkCurrentLink(page, viewport, destination, problems) {
  const currentLinks =
    viewport.navigation === "top-bar"
      ? page.getByRole("navigation", { name: "Primary" }).locator('[aria-current="page"]')
      : page.getByRole("navigation", { name: "Sections" }).locator('[aria-current="page"]');
  const expectedCurrentCount = viewport.navigation === "phone" && !destination.isPhoneTab ? 0 : 1;
  const currentCount = await currentLinks.count();
  if (currentCount !== expectedCurrentCount) {
    problems.push(
      `[${viewport.name}] ${destination.label}: expected ${String(expectedCurrentCount)} aria-current link, found ${String(currentCount)}.`,
    );
    return;
  }
  if (expectedCurrentCount === 1) {
    const currentText = (await currentLinks.first().textContent())?.trim();
    const expectedCurrentLabel = destination.currentLabel ?? destination.label;
    if (currentText !== expectedCurrentLabel) {
      problems.push(
        `[${viewport.name}] aria-current is on "${String(currentText)}", expected "${expectedCurrentLabel}".`,
      );
    }
  }
}

async function checkDataChip(page, viewport, expectedState, problems) {
  const barChip = page.locator("header [data-data-chip-state]");
  try {
    await page.waitForFunction(
      (stateName) =>
        document
          .querySelector("header [data-data-chip-state]")
          ?.getAttribute("data-data-chip-state") === stateName,
      expectedState,
      { timeout: 15_000 },
    );
  } catch {
    problems.push(
      `[${viewport.name}] DataChip shows "${String(await barChip.getAttribute("data-data-chip-state"))}", expected "${expectedState}".`,
    );
  }
}

/**
 * Earn is announced before its page exists: it must be visible, marked aria-disabled, named "Earn, coming soon",
 * and must not be a link anywhere in the navigation a person uses at this width.
 */
async function checkEarnComingSoon(page, viewport, problems) {
  let container;
  if (viewport.navigation === "top-bar") {
    container = page.getByRole("navigation", { name: "Primary" });
  } else {
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    container = page.locator("dialog[open]");
    await container.waitFor({ state: "visible", timeout: 5000 });
  }
  const earnItem = container.locator('[data-coming-soon="Earn"]');
  if ((await earnItem.count()) !== 1 || !(await earnItem.isVisible())) {
    problems.push(`[${viewport.name}] Earn (coming soon) is not shown in the navigation.`);
  } else {
    if ((await earnItem.getAttribute("aria-disabled")) !== "true") {
      problems.push(`[${viewport.name}] Earn is not marked aria-disabled.`);
    }
    const accessibleText = (await earnItem.locator(".sr-only").textContent())?.trim();
    if (accessibleText !== "Earn, coming soon") {
      problems.push(`[${viewport.name}] Earn's accessible name is "${String(accessibleText)}".`);
    }
  }
  if ((await container.getByRole("link", { name: /earn/i }).count()) !== 0) {
    problems.push(`[${viewport.name}] Earn is a link, but its page does not exist yet.`);
  }
  if (viewport.navigation !== "top-bar") {
    await page.keyboard.press("Escape");
    await page.locator("dialog[open]").waitFor({ state: "detached", timeout: 5000 });
  }
}

async function auditViewport(browser, baseUrl, viewport, options, problems) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    reducedMotion: "reduce",
    timezoneId: "Asia/Bangkok",
    deviceScaleFactor: options.screenshotDirectory === undefined ? 1 : 2,
  });
  if (options.interceptMode !== undefined) {
    await interceptHealth(context, options.interceptMode);
  }
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => {
    // In offline mode the aborted /health requests are the point of the check, not a fault.
    // The deliberate /trade/not-a-symbol visit logs its own 404 document load, which is expected.
    const isExpectedNotFound = message.location().url.includes("/trade/not-a-symbol");
    // Only /health is answered here. The trade page's order ticket also reads markets and trading config from
    // chop-api; those requests reach the unanswered origin and fail by design (the ticket shows its own
    // unavailable state). The order ticket's own browser test, e2e:order-ticket, covers them against a fake Imperial.
    const isUnansweredChopApiRead = isUnansweredChopApiReadUrl(message.location().url);
    if (
      message.type() === "error" &&
      options.interceptMode !== "offline" &&
      !isExpectedNotFound &&
      !isUnansweredChopApiRead
    ) {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(error.message);
  });

  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  await checkDataChip(page, viewport, options.expectedChipState, problems);

  if (options.interceptMode !== "offline") {
    await checkEarnComingSoon(page, viewport, problems);
    for (const destination of DESTINATIONS) {
      if (destination.isPhoneOnly === true && viewport.navigation !== "phone") {
        continue;
      }
      const navigationLink = await findNavigationLink(page, viewport, destination);
      await navigationLink.click();
      await page.waitForURL(
        (url) =>
          url.pathname === destination.expectedPath &&
          (destination.expectedHash === undefined || url.hash === destination.expectedHash),
        { timeout: 15_000 },
      );
      await page
        .locator("dialog[open]")
        .waitFor({ state: "detached", timeout: 5000 })
        .catch(() => {
          problems.push(`[${viewport.name}] The menu sheet stayed open after following a link.`);
        });
      await checkCurrentLink(page, viewport, destination, problems);
      await checkPage(page, viewport, destination.heading, problems);
      if (options.screenshotDirectory !== undefined) {
        const pageName =
          destination.expectedHash !== undefined
            ? destination.expectedHash.slice(1)
            : destination.expectedPath === "/"
              ? "board"
              : destination.expectedPath.split("/")[1];
        await page.waitForTimeout(300);
        await page.screenshot({
          path: path.join(
            options.screenshotDirectory,
            `u1-${pageName}-${String(viewport.width)}.png`,
          ),
          // Phone shots show the first screen, so the fixed tab bar sits where a person sees it.
          fullPage: viewport.navigation === "top-bar",
        });
      }
    }

    // Symbol handling: lower case is canonicalised, impossible symbols are a 404 inside the shell.
    await page.goto(`${baseUrl}/trade/eth`, { waitUntil: "networkidle" });
    if (new URL(page.url()).pathname !== "/trade/ETH") {
      problems.push(`[${viewport.name}] /trade/eth did not redirect to /trade/ETH.`);
    }
    const notFoundResponse = await page.goto(`${baseUrl}/trade/not-a-symbol`, {
      waitUntil: "networkidle",
    });
    if (notFoundResponse?.status() !== 404) {
      problems.push(
        `[${viewport.name}] /trade/not-a-symbol answered ${String(notFoundResponse?.status())}, expected 404.`,
      );
    }
    await checkPage(page, viewport, "Page not found", problems);
  } else if (options.screenshotDirectory !== undefined) {
    await page.screenshot({
      path: path.join(options.screenshotDirectory, `u1-offline-${String(viewport.width)}.png`),
    });
  }

  for (const consoleError of consoleErrors) {
    problems.push(`[${viewport.name}] Console error: ${consoleError.slice(0, 300)}`);
  }
  writeLine(`${viewport.name}: checked (${options.interceptMode ?? "live chop-api"})`);
  await context.close();
}

async function main() {
  const screenshotArgument = readFlagValue("--screenshots");
  const screenshotDirectory =
    screenshotArgument === undefined ? undefined : path.resolve(screenshotArgument);
  if (screenshotDirectory !== undefined) {
    await mkdir(screenshotDirectory, { recursive: true });
  }
  const externalBaseUrl = readFlagValue("--base-url");
  const problems = [];
  let developmentServer;
  let browser;
  try {
    let baseUrl = externalBaseUrl?.replace(/\/+$/, "");
    if (baseUrl === undefined) {
      const auditPort = Number(process.env["CHOP_AUDIT_SHELL_PORT"] ?? "3108");
      baseUrl = `http://127.0.0.1:${String(auditPort)}`;
      developmentServer = startDevelopmentServer(auditPort, {
        NEXT_PUBLIC_CHOP_API_URL: INTERCEPTED_CHOP_API_ORIGIN,
      });
      await waitForUrl(`${baseUrl}/`, developmentServer.readServerOutput);
    }
    const executablePath = process.env["CHOP_CHROMIUM_EXECUTABLE_PATH"];
    browser = await chromium.launch(
      executablePath !== undefined && executablePath !== "" ? { executablePath } : {},
    );
    const passes =
      externalBaseUrl === undefined
        ? [
            { interceptMode: "live", expectedChipState: "live" },
            { interceptMode: "offline", expectedChipState: "offline" },
          ]
        : [{ interceptMode: undefined, expectedChipState: "live" }];
    for (const pass of passes) {
      for (const viewport of VIEWPORTS) {
        await auditViewport(browser, baseUrl, viewport, { ...pass, screenshotDirectory }, problems);
      }
    }
  } finally {
    await browser?.close();
    if (developmentServer !== undefined) {
      stopDevelopmentServer(developmentServer.serverProcess);
    }
  }
  if (problems.length > 0) {
    process.stderr.write(
      `App shell audit failed:\n${problems.map((problem) => `  ${problem}`).join("\n")}\n`,
    );
    process.exitCode = 1;
    return;
  }
  writeLine("App shell audit passed: every destination reachable at 1440, 1024 and 390 wide.");
}

await main();
