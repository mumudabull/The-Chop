// File: apps/web/scripts/e2e-order-ticket.mjs
// Purpose: end-to-end check of the order ticket (T6) in a real browser, against the real chop-api and the real web app,
// with a local fake Imperial (scripts/e2e-support/fake-imperial-trading-server.mjs) so no network, account or funds
// are involved. It proves the T6 rules that can be proven without real money: the ticket is visible and fillable
// signed out with no invented fees; signed in, both fees (Imperial's and The Chop's) and Imperial's liquidation price
// are on screen before submit at desktop and phone widths; Review runs Imperial's preflight; Confirm sends exactly one
// order with the builder code only when Imperial confirms it, and the quoteId; a refusal shows Imperial's text byte for
// byte; an unknown outcome leads to a status check and never to a second POST; a position closes in two steps; a
// cross margin profile blocks opens and asks for no quote; the Armada balance counts as available; One tap is off
// until turned on, then sends one order per press after the preflight passes and nothing when it is refused. With
// --screenshots it saves the states for review.
//
// The real-funds test (a small order opened and closed on Imperial) is not part of this script: it needs the owner's
// explicit approval and a funded wallet.
//
// Usage: pnpm --filter @the-chop/web e2e:order-ticket [--builder-fee off] [--screenshots <directory>]
// Environment: CHOP_E2E_WEB_PORT (3127), CHOP_E2E_API_PORT (8807), CHOP_E2E_IMPERIAL_PORT (8808, and 8809 for the
// sign-in fake); CHOP_CHROMIUM_EXECUTABLE_PATH to use a preinstalled Chromium.

import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startFakeImperialTrading } from "./e2e-support/fake-imperial-trading-server.mjs";

const scriptsDirectory = path.dirname(fileURLToPath(import.meta.url));
const webAppDirectory = path.resolve(scriptsDirectory, "..");
const chopApiDirectory = path.resolve(webAppDirectory, "../chop-api");

const webPort = Number(process.env["CHOP_E2E_WEB_PORT"] ?? "3127");
const apiPort = Number(process.env["CHOP_E2E_API_PORT"] ?? "8807");
const fakeImperialPort = Number(process.env["CHOP_E2E_IMPERIAL_PORT"] ?? "8808");
const webOrigin = `http://127.0.0.1:${String(webPort)}`;
const apiOrigin = `http://127.0.0.1:${String(apiPort)}`;

const SERVER_READY_TIMEOUT_MS = 180_000;
const TEST_BUILDER_CODE = "E2E-TEST";
const TEST_BUILDER_FEE_BPS = 2;
const isBuilderFeeOff =
  process.argv.includes("--builder-fee") &&
  process.argv[process.argv.indexOf("--builder-fee") + 1] === "off";
/** A refusal with characters that would expose any paraphrase or escaping: quotes, an ampersand, a long dash. */
const IMPERIAL_REFUSAL_TEXT =
  'Order rejected: "fill price" outside slippage tolerance & market moved ≤ 1%, retry later';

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

function startProcess(command, commandArguments, options) {
  const child = spawn(command, commandArguments, {
    ...options,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += String(chunk);
  });
  child.stderr.on("data", (chunk) => {
    output += String(chunk);
  });
  return { child, readOutput: () => output };
}

function stopProcess(child) {
  if (child.pid !== undefined && child.exitCode === null) {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // The process group already exited.
    }
  }
}

async function waitForUrl(url, readOutput, label) {
  const deadline = Date.now() + SERVER_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.status === 200) {
        return;
      }
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 500);
    });
  }
  throw new Error(`${label} did not answer 200 at ${url} in time.\n${readOutput()}`);
}

async function capture(page, screenshotDirectory, name) {
  if (screenshotDirectory !== undefined) {
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(screenshotDirectory, `${name}.png`), fullPage: false });
  }
}

async function signIn(page) {
  await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
  const dialog = page.locator("dialog[open]");
  await dialog.getByRole("button", { name: /Chop Test Wallet/ }).click();
  await dialog.getByTestId("sign-in-message").waitFor({ timeout: 10_000 });
  const signInResponse = page.waitForResponse(
    (response) =>
      response.url() === `${apiOrigin}/v1/auth/sign-in` && response.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: "Sign message", exact: true }).click();
  const response = await signInResponse;
  if (response.status() !== 200) {
    throw new Error(`sign-in failed with HTTP ${String(response.status())}`);
  }
  await page
    .locator("dialog[open]")
    .waitFor({ state: "detached", timeout: 10_000 })
    .catch(() => undefined);
}

/** Confirms the three eligibility statements inside `scope` (the ticket column or the sheet). */
async function confirmEligibility(scope) {
  const checkboxes = scope.getByRole("checkbox");
  await checkboxes.first().waitFor({ timeout: 10_000 });
  const count = await checkboxes.count();
  for (let index = 0; index < count; index += 1) {
    await checkboxes.nth(index).check();
  }
  await scope.getByRole("button", { name: "Continue", exact: true }).click();
}

/** Waits for a live quote in `scope`: the countdown line appears. */
async function waitForQuote(scope) {
  await scope
    .getByText(/This quote is an estimate\. It expires in/)
    .first()
    .waitFor({ timeout: 15_000 });
}

async function run() {
  const screenshotDirectory = readScreenshotDirectory();
  if (screenshotDirectory !== undefined) {
    await mkdir(screenshotDirectory, { recursive: true });
  }
  const problems = [];
  const fakeImperial = await startFakeImperialTrading(fakeImperialPort, {
    builderSummary: {
      code: TEST_BUILDER_CODE,
      feeBps: TEST_BUILDER_FEE_BPS,
      feeRate1e6: TEST_BUILDER_FEE_BPS * 100,
      active: true,
    },
  });
  writeLine(
    `Fake Imperial at ${fakeImperial.origin}; builder fee ${isBuilderFeeOff ? "not configured" : "configured"}.`,
  );

  const chopApi = startProcess(
    "pnpm",
    ["exec", "tsx", "--conditions=@the-chop/source", "src/index.ts"],
    {
      cwd: chopApiDirectory,
      env: {
        ...process.env,
        NODE_ENV: "development",
        CHOP_API_HOST: "127.0.0.1",
        CHOP_API_PORT: String(apiPort),
        CHOP_API_ALLOWED_ORIGINS: webOrigin,
        CHOP_API_LOG_LEVEL: "trace",
        CHOP_API_MARKET_STREAM_ENABLED: "false",
        CHOP_API_IMPERIAL_BASE_URL: fakeImperial.origin,
        ...(isBuilderFeeOff
          ? {}
          : {
              CHOP_API_BUILDER_CODE: TEST_BUILDER_CODE,
              CHOP_API_BUILDER_FEE_BPS: String(TEST_BUILDER_FEE_BPS),
            }),
      },
    },
  );
  const webServer = startProcess(
    "pnpm",
    ["exec", "next", "dev", "--port", String(webPort), "--hostname", "127.0.0.1"],
    {
      cwd: webAppDirectory,
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_CHOP_API_URL: apiOrigin },
    },
  );

  const executablePath = process.env["CHOP_CHROMIUM_EXECUTABLE_PATH"];
  let browser;
  try {
    await waitForUrl(`${apiOrigin}/health`, chopApi.readOutput, "chop-api");
    await waitForUrl(`${webOrigin}/`, webServer.readOutput, "next dev");
    writeLine("chop-api and next dev are up.");

    browser = await chromium.launch(executablePath === undefined ? {} : { executablePath });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.addInitScript({
      content: await readFile(
        path.join(scriptsDirectory, "e2e-support/test-wallet-init-script.js"),
        "utf8",
      ),
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => {
      problems.push(`Uncaught page error: ${error.message}`);
    });

    // 1. Signed out: the ticket is visible and fillable, the button connects, and no fee numbers are invented.
    await page.goto(`${webOrigin}/trade/SOL`);
    const ticket = page.locator('aside[aria-label="Order ticket"]');
    await ticket
      .getByRole("button", { name: "Connect wallet to trade" })
      .waitFor({ timeout: 30_000 });
    await ticket.getByLabel("Collateral").fill("40");
    if ((await ticket.getByText("Connect to see exact fees").count()) < 2) {
      problems.push(
        "[signed out] the ticket does not say 'Connect to see exact fees' for both fees.",
      );
    }
    if ((await ticket.getByText(/\$\d/).count()) !== 0) {
      problems.push("[signed out] the ticket shows a dollar figure without a quote.");
    }
    await capture(page, screenshotDirectory, "desktop-1440-01-signed-out");
    writeLine("Signed out: ticket visible and fillable, no fee numbers shown.");

    // 2. Sign in and confirm the eligibility statements; the draft survives.
    await signIn(page);
    await confirmEligibility(ticket);
    const collateralValue = await ticket.getByLabel("Collateral").inputValue();
    if (collateralValue !== "40") {
      problems.push(
        `[sign in] the collateral draft was "${collateralValue}" after signing in, expected "40".`,
      );
    }

    // 3. A live quote: both fees, liquidation, countdown.
    // The ticket opens at the market maximum; type 5x so the amounts below stay 40 USDC at 5x = 200 USD.
    const leverageField = ticket.getByLabel("Leverage", { exact: true });
    await leverageField.fill("5");
    await leverageField.press("Enter");
    await waitForQuote(ticket);
    const imperialFeeRow = ticket
      .locator("div", { has: page.locator("dt", { hasText: "Imperial fee" }) })
      .last();
    if (!(await imperialFeeRow.textContent())?.includes("$0.02")) {
      problems.push(
        `[quote] Imperial's fee row reads "${String(await imperialFeeRow.textContent())}", expected $0.02 on 200 USD.`,
      );
    }
    const builderFeeRow = ticket
      .locator("div", { has: page.locator("dt", { hasText: "The Chop fee" }) })
      .last();
    const builderFeeText = (await builderFeeRow.textContent()) ?? "";
    if (
      isBuilderFeeOff ? !builderFeeText.includes("Not charged") : !builderFeeText.includes("$0.04")
    ) {
      problems.push(`[quote] The Chop fee row reads "${builderFeeText}".`);
    }
    if ((await ticket.getByText("Liquidation (est.)").count()) === 0) {
      problems.push("[quote] the liquidation row is missing before submit.");
    }
    await capture(
      page,
      screenshotDirectory,
      `desktop-1440-02-draft-with-quote${isBuilderFeeOff ? "-builder-off" : ""}`,
    );
    writeLine(`Quote shown: ${builderFeeText.replace(/\s+/g, " ").trim()}`);

    // 4. Review runs the preflight; Confirm sends one order with the quoteId and the verified builder code.
    await ticket.getByRole("button", { name: "Review long order" }).click();
    await ticket.getByText("Imperial's pre-check passed.").waitFor({ timeout: 10_000 });
    await capture(page, screenshotDirectory, "desktop-1440-03-review");
    await ticket.getByRole("button", { name: "Confirm long order" }).click();
    await ticket.getByText("Imperial accepted this order").waitFor({ timeout: 15_000 });
    await capture(page, screenshotDirectory, "desktop-1440-04-accepted");
    const firstPosts = fakeImperial.orderPosts();
    if (firstPosts.length !== 1) {
      problems.push(
        `[confirm] ${String(firstPosts.length)} order POSTs reached Imperial, expected 1.`,
      );
    }
    const firstOrder = firstPosts[0]?.body ?? {};
    if (
      isBuilderFeeOff ? "builderCode" in firstOrder : firstOrder.builderCode !== TEST_BUILDER_CODE
    ) {
      problems.push(
        `[confirm] builderCode on the order was ${JSON.stringify(firstOrder.builderCode)}.`,
      );
    }
    if (typeof firstOrder.quoteId !== "string") {
      problems.push("[confirm] the order carried no quoteId.");
    }
    if (
      firstOrder.collateralAmount !== 40_000_000 ||
      firstOrder.sizeUsd !== 200_000_000 ||
      firstOrder.leverage !== 5
    ) {
      problems.push(
        `[confirm] unexpected amounts ${JSON.stringify({ collateral: firstOrder.collateralAmount, size: firstOrder.sizeUsd, leverage: firstOrder.leverage })}.`,
      );
    }
    const preflights = fakeImperial.requests.filter(
      (entry) => entry.path === "/api/v1/mobile/orders/preflight",
    );
    if (preflights.length !== 1 || "quoteId" in (preflights[0]?.body ?? {})) {
      problems.push("[review] expected one preflight without a quoteId.");
    }
    writeLine("Review and Confirm placed exactly one order.");

    // 5. A refusal shows Imperial's message byte for byte, and nothing is resent.
    await ticket.getByRole("button", { name: "New order", exact: true }).click();
    fakeImperial.scriptNextOrder({
      kind: "refuse",
      message: IMPERIAL_REFUSAL_TEXT,
      code: "SlippageExceeded",
    });
    await ticket.getByLabel("Collateral").fill("30");
    await waitForQuote(ticket);
    await ticket.getByRole("button", { name: "Review long order" }).click();
    await ticket.getByText("Imperial's pre-check passed.").waitFor({ timeout: 10_000 });
    await ticket.getByRole("button", { name: "Confirm long order" }).click();
    const refusal = ticket.getByTestId("refusal-message");
    await refusal.waitFor({ timeout: 15_000 });
    const shownRefusal = await refusal.textContent();
    if (shownRefusal !== IMPERIAL_REFUSAL_TEXT) {
      problems.push(`[refusal] shown "${String(shownRefusal)}" instead of Imperial's exact text.`);
    }
    await capture(page, screenshotDirectory, "desktop-1440-05-refused");
    if (fakeImperial.orderPosts().length !== 2) {
      problems.push(
        `[refusal] ${String(fakeImperial.orderPosts().length)} order POSTs in total, expected 2.`,
      );
    }
    writeLine("Refusal shown verbatim.");

    // 6. Unknown outcome: Imperial places the order but answers 503. The ticket checks and never resends.
    await ticket.getByRole("button", { name: "Back to ticket", exact: true }).click();
    fakeImperial.scriptNextOrder({ kind: "server_error_after_placing" });
    await waitForQuote(ticket);
    await ticket.getByRole("button", { name: "Review long order" }).click();
    await ticket.getByText("Imperial's pre-check passed.").waitFor({ timeout: 10_000 });
    await ticket.getByRole("button", { name: "Confirm long order" }).click();
    await ticket
      .getByText("Imperial shows activity since you confirmed")
      .waitFor({ timeout: 20_000 });
    await capture(page, screenshotDirectory, "desktop-1440-06-unknown-outcome-checked");
    await page.waitForTimeout(3_000);
    if (fakeImperial.orderPosts().length !== 3) {
      problems.push(
        `[unknown] ${String(fakeImperial.orderPosts().length)} order POSTs in total, expected 3 (no resend).`,
      );
    }
    writeLine("Unknown outcome led to a status check; nothing was resent.");

    // 7. Close a position in two steps: Close position, then Confirm close.
    await ticket.getByRole("button", { name: "Back to ticket", exact: true }).click();
    await ticket
      .getByRole("button", { name: "Close position", exact: true })
      .waitFor({ timeout: 35_000 });
    await capture(page, screenshotDirectory, "desktop-1440-07-position");
    await ticket.getByRole("button", { name: "Close position", exact: true }).click();
    await ticket
      .getByRole("button", { name: "Confirm close", exact: true })
      .waitFor({ timeout: 10_000 });
    await ticket.getByText("Imperial's pre-check passed.").waitFor({ timeout: 10_000 });
    await capture(page, screenshotDirectory, "desktop-1440-08-close-review");
    // The account read after this close is the next one the ticket makes, so the funding and margin mode changes
    // checked in step 7b are staged now: an Armada balance to draw from, and a cross (unified) profile.
    fakeImperial.setArmadaDrawableUsd(30);
    fakeImperial.setProfileMarginMode("unified");
    await ticket.getByRole("button", { name: "Confirm close", exact: true }).click();
    await ticket
      .getByText(/Position closed|Imperial accepted this order/)
      .waitFor({ timeout: 15_000 });
    const closeOrder = fakeImperial.orderPosts().at(-1)?.body ?? {};
    if (closeOrder.action !== 1 || closeOrder.closeBps !== 10_000) {
      problems.push(
        `[close] the close order was ${JSON.stringify({ action: closeOrder.action, closeBps: closeOrder.closeBps })}.`,
      );
    }
    await capture(page, screenshotDirectory, "desktop-1440-09-closed");
    writeLine("Position closed through Review and Confirm close.");
    await ticket.getByRole("button", { name: "New order", exact: true }).click();

    // 7b. A cross margin profile blocks opens (banner, no quote, no Review), and the available amount counts the
    // Armada balance an isolated open draws from. Then the profile returns to isolated for the remaining steps.
    await ticket.getByText("Cross margin not supported yet").waitFor({ timeout: 15_000 });
    await ticket.getByText("Available 280.00 USDC").waitFor({ timeout: 5_000 });
    const quoteRequestsBeforeCross = fakeImperial.requests.filter(
      (entry) => entry.path === "/api/v1/armada/quote",
    ).length;
    await ticket.getByLabel("Collateral").fill("20");
    await page.waitForTimeout(2_000);
    const quoteRequestsAfterCross = fakeImperial.requests.filter(
      (entry) => entry.path === "/api/v1/armada/quote",
    ).length;
    if (quoteRequestsAfterCross !== quoteRequestsBeforeCross) {
      problems.push("[cross] the ticket asked for a quote on a cross margin profile.");
    }
    if (!(await ticket.getByRole("button", { name: /^Review / }).isDisabled())) {
      problems.push("[cross] Review was enabled on a cross margin profile.");
    }
    await capture(page, screenshotDirectory, "desktop-1440-10-cross-margin");
    fakeImperial.setProfileMarginMode("isolated");
    fakeImperial.setArmadaDrawableUsd(0);
    // The account is re-read on its 30 s poll.
    await ticket
      .getByText("Cross margin not supported yet")
      .waitFor({ state: "detached", timeout: 40_000 });
    writeLine("Cross margin profile blocked opens; Armada balance counted as available.");

    // 7c. One tap (degen ticket): off by default; once on, one press sends one market open after Imperial's
    // preflight passes, with no Confirm press, and the order carries the same quoteId and amounts as a reviewed one.
    const oneTapSwitch = ticket.getByRole("switch", { name: "One tap", exact: true });
    if ((await oneTapSwitch.getAttribute("aria-checked")) !== "false") {
      problems.push("[one tap] One tap was on before the trader turned it on.");
    }
    await oneTapSwitch.click();
    await ticket.getByLabel("Collateral").fill("20");
    await waitForQuote(ticket);
    const orderPostsBeforeOneTap = fakeImperial.orderPosts().length;
    const preflightsBeforeOneTap = fakeImperial.requests.filter(
      (entry) => entry.path === "/api/v1/mobile/orders/preflight",
    ).length;
    await capture(page, screenshotDirectory, "desktop-1440-11-one-tap-draft");
    await ticket.getByRole("button", { name: "Long SOL 5x now", exact: true }).click();
    await ticket.getByText("Imperial accepted this order").waitFor({ timeout: 15_000 });
    const oneTapPosts = fakeImperial.orderPosts().slice(orderPostsBeforeOneTap);
    const oneTapPreflights =
      fakeImperial.requests.filter((entry) => entry.path === "/api/v1/mobile/orders/preflight")
        .length - preflightsBeforeOneTap;
    if (oneTapPosts.length !== 1 || oneTapPreflights !== 1) {
      problems.push(
        `[one tap] ${String(oneTapPosts.length)} order POSTs and ${String(oneTapPreflights)} preflights reached Imperial, expected 1 and 1.`,
      );
    }
    const oneTapOrder = oneTapPosts[0]?.body ?? {};
    if (
      oneTapOrder.collateralAmount !== 20_000_000 ||
      oneTapOrder.sizeUsd !== 100_000_000 ||
      oneTapOrder.leverage !== 5 ||
      typeof oneTapOrder.quoteId !== "string"
    ) {
      problems.push(
        `[one tap] unexpected order ${JSON.stringify({ collateral: oneTapOrder.collateralAmount, size: oneTapOrder.sizeUsd, leverage: oneTapOrder.leverage, quoteId: oneTapOrder.quoteId })}.`,
      );
    }
    await capture(page, screenshotDirectory, "desktop-1440-12-one-tap-accepted");
    await ticket.getByRole("button", { name: "New order", exact: true }).click();
    // A refused preflight stops a one-tap press in Review: nothing is sent and Imperial's words are shown.
    fakeImperial.setPreflightRefusal({ message: IMPERIAL_REFUSAL_TEXT, code: "SlippageExceeded" });
    await ticket.getByLabel("Collateral").fill("21");
    await waitForQuote(ticket);
    const orderPostsBeforeRefusal = fakeImperial.orderPosts().length;
    await ticket.getByRole("button", { name: "Long SOL 5x now", exact: true }).click();
    await ticket.getByText(IMPERIAL_REFUSAL_TEXT, { exact: true }).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(1_500);
    if (fakeImperial.orderPosts().length !== orderPostsBeforeRefusal) {
      problems.push("[one tap] an order was sent although Imperial's preflight refused it.");
    }
    await capture(page, screenshotDirectory, "desktop-1440-13-one-tap-preflight-refused");
    fakeImperial.setPreflightRefusal(null);
    await ticket.getByRole("button", { name: "Back", exact: true }).click();
    await oneTapSwitch.click();
    writeLine("One tap sent exactly one order per press and stopped on a refusal.");

    // 8. Other widths: 1280 and 1024 keep the column; 390 uses the sticky bar and the sheet with a sticky footer.
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await ticket.getByLabel("Collateral").fill("50");
      await waitForQuote(ticket);
      await capture(page, screenshotDirectory, `desktop-${String(width)}-draft`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Short", exact: true }).first().click();
    const sheet = page.locator("dialog[open]");
    await sheet.getByRole("heading", { name: "Trade SOL" }).waitFor({ timeout: 10_000 });
    const sheetCollateral = sheet.getByLabel("Collateral");
    await sheetCollateral.fill("25");
    await waitForQuote(sheet);
    const footerText = (await sheet.locator("div.border-t").last().textContent()) ?? "";
    for (const required of [
      "Liquidation (est.)",
      "Imperial fee",
      "The Chop fee",
      "Leveraged perpetuals carry a high risk of loss.",
    ]) {
      if (!footerText.includes(required)) {
        problems.push(`[phone] the sheet's sticky footer is missing "${required}".`);
      }
    }
    await capture(page, screenshotDirectory, "phone-390-01-sheet");
    await sheet.getByRole("button", { name: "Review short order" }).click();
    await sheet.getByText("Imperial's pre-check passed.").waitFor({ timeout: 10_000 });
    await capture(page, screenshotDirectory, "phone-390-02-sheet-review");
    writeLine("Phone sheet shows liquidation, both fees and the risk line in its sticky footer.");

    // 9. No order POSTs beyond the ones the test made: four reviewed orders and one one-tap order.
    if (fakeImperial.orderPosts().length !== 5) {
      problems.push(`[total] ${String(fakeImperial.orderPosts().length)} order POSTs, expected 5.`);
    }
    for (const jwt of fakeImperial.auth.issuedJwts) {
      if (chopApi.readOutput().includes(jwt)) {
        problems.push("A session JWT was written to chop-api's log.");
      }
    }
    if (chopApi.readOutput().includes(TEST_BUILDER_CODE)) {
      problems.push("The builder code was written to chop-api's log.");
    }
  } finally {
    await browser?.close();
    stopProcess(webServer.child);
    stopProcess(chopApi.child);
    await fakeImperial.close();
  }

  if (problems.length > 0) {
    for (const problem of problems) {
      writeLine(`FAIL ${problem}`);
    }
    process.exitCode = 1;
    return;
  }
  writeLine("Order ticket end-to-end check passed.");
}

await run();
