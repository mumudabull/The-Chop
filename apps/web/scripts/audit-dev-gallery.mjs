// File: apps/web/scripts/audit-dev-gallery.mjs
// Purpose: accessibility and completeness audit of the development-only /dev/ui gallery (passdown 2.9 U0
// "gallery renders all states; axe has 0 serious issues"). Starts `next dev`, opens the gallery at 1440,
// 1280 and 390 wide, and fails when axe-core reports any serious or critical WCAG 2.2 AA violation, when a
// state-matrix cell is missing, when the page scrolls sideways, when the console logs an error (for
// example a hydration mismatch), or when the dialog and bottom sheet fail to open, trap and return focus.
//
// Usage: pnpm --filter @the-chop/web audit:a11y [--screenshots <directory>]
// Environment: CHOP_AUDIT_PORT (default 3107); CHOP_CHROMIUM_EXECUTABLE_PATH to use a preinstalled Chromium.

import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";

const webAppDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const auditPort = Number(process.env["CHOP_AUDIT_PORT"] ?? "3107");
const galleryUrl = `http://127.0.0.1:${String(auditPort)}/dev/ui`;

/** Ten areas times five columns in the passdown 2.6 matrix. */
const EXPECTED_STATE_CELL_COUNT = 50;
const SERVER_READY_TIMEOUT_MS = 180_000;
const BLOCKING_IMPACTS = new Set(["serious", "critical"]);
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

const VIEWPORTS = [
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "laptop-1280", width: 1280, height: 800 },
  { name: "phone-390", width: 390, height: 844 },
];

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

/** Starts `next dev` in its own process group so the whole tree can be stopped afterwards. */
function startDevelopmentServer() {
  const serverProcess = spawn(
    "pnpm",
    ["exec", "next", "dev", "--port", String(auditPort), "--hostname", "127.0.0.1"],
    {
      cwd: webAppDirectory,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
    },
  );
  let serverOutput = "";
  serverProcess.stdout.on("data", (chunk) => {
    serverOutput += String(chunk);
  });
  serverProcess.stderr.on("data", (chunk) => {
    serverOutput += String(chunk);
  });
  return { serverProcess, readServerOutput: () => serverOutput };
}

function stopDevelopmentServer(serverProcess) {
  if (serverProcess.pid !== undefined && serverProcess.exitCode === null) {
    try {
      process.kill(-serverProcess.pid, "SIGTERM");
    } catch {
      // The process group already exited.
    }
  }
}

/** Polls the gallery until the dev server compiles it and answers 200. */
async function waitForGallery(readServerOutput) {
  const deadline = Date.now() + SERVER_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(galleryUrl);
      if (response.status === 200) {
        return;
      }
    } catch {
      // Server not listening yet.
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 1000);
    });
  }
  throw new Error(
    `The gallery did not respond with 200 within ${String(SERVER_READY_TIMEOUT_MS)}ms.\n${readServerOutput()}`,
  );
}

/** Runs axe on the page (or a selector) and returns violations with impact, rule and targets. */
async function runAxe(page, includeSelector) {
  let axeBuilder = new AxeBuilder({ page }).withTags(AXE_TAGS).exclude("nextjs-portal");
  if (includeSelector !== undefined) {
    axeBuilder = axeBuilder.include(includeSelector);
  }
  const axeResults = await axeBuilder.analyze();
  return axeResults.violations.map((violation) => ({
    impact: violation.impact ?? "unknown",
    ruleId: violation.id,
    help: violation.help,
    targets: violation.nodes.map((node) => node.target.join(" ")).slice(0, 5),
    nodeCount: violation.nodes.length,
  }));
}

/** Opens a modal by its trigger, audits it, checks it is modal, closes with Escape and checks focus returns. */
async function auditModal(page, triggerName, problems, viewportName) {
  const trigger = page.getByRole("button", { name: triggerName, exact: true }).first();
  await trigger.scrollIntoViewIfNeeded();
  await trigger.focus();
  await page.keyboard.press("Enter");
  const openDialog = page.locator("dialog[open]");
  await openDialog.waitFor({ state: "visible", timeout: 5000 });
  const isModal = await openDialog.evaluate((dialogElement) => dialogElement.matches(":modal"));
  if (!isModal) {
    problems.push(`[${viewportName}] "${triggerName}" did not open a modal dialog.`);
  }
  const focusInsideDialog = await openDialog.evaluate((dialogElement) =>
    dialogElement.contains(document.activeElement),
  );
  if (!focusInsideDialog) {
    problems.push(
      `[${viewportName}] Focus did not move into the dialog opened by "${triggerName}".`,
    );
  }
  const modalViolations = await runAxe(page, "dialog[open]");
  for (const violation of modalViolations) {
    if (BLOCKING_IMPACTS.has(violation.impact)) {
      problems.push(
        `[${viewportName}] ${triggerName}: ${violation.impact} ${violation.ruleId} (${violation.help}) at ${violation.targets.join(", ")}`,
      );
    }
  }
  await page.keyboard.press("Escape");
  await openDialog.waitFor({ state: "detached", timeout: 5000 }).catch(() => undefined);
  if ((await page.locator("dialog[open]").count()) !== 0) {
    problems.push(`[${viewportName}] Escape did not close the dialog opened by "${triggerName}".`);
  }
  const focusReturned = await trigger.evaluate(
    (triggerElement) => document.activeElement === triggerElement,
  );
  if (!focusReturned) {
    problems.push(`[${viewportName}] Focus did not return to "${triggerName}" after closing.`);
  }
  return modalViolations;
}

async function auditViewport(browser, viewport, screenshotDirectory, problems) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    reducedMotion: "reduce",
    timezoneId: "Asia/Bangkok",
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(error.message);
  });

  await page.goto(galleryUrl, { waitUntil: "networkidle" });
  await page.getByRole("heading", { level: 1, name: "Component gallery" }).waitFor();

  const stateCellCount = await page.locator("[data-gallery-state]").count();
  if (stateCellCount !== EXPECTED_STATE_CELL_COUNT) {
    problems.push(
      `[${viewport.name}] Expected ${String(EXPECTED_STATE_CELL_COUNT)} state cells, found ${String(stateCellCount)}.`,
    );
  }
  if ((await page.locator("[data-gallery-status-banners]").count()) !== 1) {
    problems.push(`[${viewport.name}] The additional status banners block is missing.`);
  }

  const horizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  if (horizontalOverflow > 0) {
    problems.push(
      `[${viewport.name}] The page scrolls sideways by ${String(horizontalOverflow)}px; only tables may scroll horizontally.`,
    );
  }

  const pageViolations = await runAxe(page, undefined);
  for (const violation of pageViolations) {
    if (BLOCKING_IMPACTS.has(violation.impact)) {
      problems.push(
        `[${viewport.name}] ${violation.impact} ${violation.ruleId} (${violation.help}) on ${String(violation.nodeCount)} nodes: ${violation.targets.join(", ")}`,
      );
    }
  }

  if (screenshotDirectory !== undefined) {
    await page.screenshot({
      path: path.join(screenshotDirectory, `dev-ui-${viewport.name}.png`),
      fullPage: true,
    });
  }

  const dialogViolations = await auditModal(page, "Open dialog", problems, viewport.name);
  const sheetViolations = await auditModal(page, "Open bottom sheet", problems, viewport.name);

  for (const consoleError of consoleErrors) {
    problems.push(`[${viewport.name}] Console error: ${consoleError.slice(0, 300)}`);
  }

  const nonBlockingViolations = [...pageViolations, ...dialogViolations, ...sheetViolations].filter(
    (violation) => !BLOCKING_IMPACTS.has(violation.impact),
  );
  writeLine(
    `${viewport.name}: ${String(stateCellCount)} state cells, axe serious or critical ${String(
      pageViolations.filter((violation) => BLOCKING_IMPACTS.has(violation.impact)).length,
    )}, moderate or minor ${String(nonBlockingViolations.length)}`,
  );
  for (const violation of nonBlockingViolations) {
    writeLine(
      `  ${violation.impact} ${violation.ruleId}: ${violation.help} (${violation.targets.join(", ")})`,
    );
  }
  await context.close();
}

async function main() {
  const screenshotDirectory = readScreenshotDirectory();
  if (screenshotDirectory !== undefined) {
    await mkdir(screenshotDirectory, { recursive: true });
  }
  const { serverProcess, readServerOutput } = startDevelopmentServer();
  const problems = [];
  let browser;
  try {
    await waitForGallery(readServerOutput);
    const executablePath = process.env["CHOP_CHROMIUM_EXECUTABLE_PATH"];
    browser = await chromium.launch(
      executablePath !== undefined && executablePath !== "" ? { executablePath } : {},
    );
    for (const viewport of VIEWPORTS) {
      await auditViewport(browser, viewport, screenshotDirectory, problems);
    }
  } finally {
    await browser?.close();
    stopDevelopmentServer(serverProcess);
  }
  if (problems.length > 0) {
    process.stderr.write(
      `Gallery audit failed:\n${problems.map((problem) => `  ${problem}`).join("\n")}\n`,
    );
    process.exitCode = 1;
    return;
  }
  writeLine("Gallery audit passed: all states rendered, no serious or critical axe violations.");
}

await main();
