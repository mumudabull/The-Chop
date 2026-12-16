// File: apps/web/scripts/e2e-funds.mjs
// Purpose: end-to-end check of deposit and withdraw (T5) in a real browser, against the real chop-api and the real
// web app, with no network and no real funds. A local fake Imperial (e2e-support/fake-imperial-auth-server.mjs) and a
// fake Solana JSON-RPC node (e2e-support/fake-solana-funds.mjs) share a ledger of test USDC; the test wallet
// (e2e-support/test-wallet-init-script.js) signs with a non-extractable in-page key. The test proves that a deposit
// and a withdrawal go from the header button through the wallet prompt to a confirmed result with an explorer link,
// that each signed transaction is sent to Solana exactly once, that the ledger and the header balance move by the
// amount chosen, that a submit whose answer is lost is followed by signature rather than rebuilt, that amounts above
// the maximum are blocked, that a declined or altered signature sends nothing,
// that Imperial's refusal text is shown verbatim, that the open dialog passes axe, that the phone menu opens the
// dialog on its own, and that no JWT reaches the console or the server logs.
//
// Usage: pnpm --filter @the-chop/web e2e:funds [--screenshots <directory>]
// Environment: CHOP_E2E_WEB_PORT (3127), CHOP_E2E_API_PORT (8807), CHOP_E2E_IMPERIAL_PORT (8808),
// CHOP_E2E_SOLANA_RPC_PORT (8809); CHOP_CHROMIUM_EXECUTABLE_PATH to use a preinstalled Chromium.

import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "playwright";
import { startProcess, stopProcess, waitForUrl } from "./e2e-support/e2e-processes.mjs";
import { startFakeImperial } from "./e2e-support/fake-imperial-auth-server.mjs";
import { createFundsLedger, startFakeSolanaRpc } from "./e2e-support/fake-solana-funds.mjs";

const scriptsDirectory = path.dirname(fileURLToPath(import.meta.url));
const webAppDirectory = path.resolve(scriptsDirectory, "..");
const chopApiDirectory = path.resolve(webAppDirectory, "../chop-api");

const webPort = Number(process.env["CHOP_E2E_WEB_PORT"] ?? "3127");
const apiPort = Number(process.env["CHOP_E2E_API_PORT"] ?? "8807");
const fakeImperialPort = Number(process.env["CHOP_E2E_IMPERIAL_PORT"] ?? "8808");
const fakeSolanaRpcPort = Number(process.env["CHOP_E2E_SOLANA_RPC_PORT"] ?? "8809");
const webOrigin = `http://127.0.0.1:${String(webPort)}`;
const apiOrigin = `http://127.0.0.1:${String(apiPort)}`;

/** Test USDC the in-page wallet starts with, in base units (25 USDC). Not real funds: it exists only in the ledger. */
const STARTING_WALLET_USDC = 25_000_000;
const STEP_TIMEOUT_MS = 20_000;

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

async function capture(page, screenshotDirectory, name) {
  if (screenshotDirectory !== undefined) {
    // Let the 150 ms colour transitions settle so the image shows the final state.
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(screenshotDirectory, `${name}.png`), fullPage: false });
  }
}

/**
 * Signs in through the connect modal with the test wallet. `connectScope` holds the visible Connect wallet button
 * (the top bar on desktop, the menu sheet on phones). Returns the wallet address and the session JWT.
 */
async function signIn(page, connectScope) {
  await connectScope.getByRole("button", { name: "Connect wallet", exact: true }).click();
  const dialog = page.locator("dialog[open]");
  await dialog
    .getByRole("button", { name: /Chop Test Wallet/ })
    .click({ timeout: STEP_TIMEOUT_MS });
  await dialog.getByTestId("sign-in-message").waitFor({ timeout: STEP_TIMEOUT_MS });
  const signInResponse = page.waitForResponse(
    (response) =>
      response.url() === `${apiOrigin}/v1/auth/sign-in` && response.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: "Sign message", exact: true }).click();
  const body = await (await signInResponse).json();
  await page
    .locator("dialog[open]")
    .waitFor({ state: "detached", timeout: 5_000 })
    .catch(() => undefined);
  const address = await page.evaluate(() => window.__chopTestWallet.address);
  return { address, jwt: body.session.jwt };
}

function topBarFunds(page) {
  return page.locator("header").getByRole("group", { name: "Profile balance and transfers" });
}

/** Waits until the top bar's balance reads `expectedText` (for example "10.50 USDC"). */
async function waitForHeaderBalance(page, expectedText, problems, label) {
  const group = topBarFunds(page);
  try {
    await group.getByText(expectedText, { exact: true }).waitFor({ timeout: STEP_TIMEOUT_MS });
  } catch {
    problems.push(
      `[${label}] the header balance never read "${expectedText}"; it reads "${await group.innerText()}".`,
    );
  }
}

/** Waits for the open dialog's amount field to be ready (the overview has loaded). */
async function waitForForm(dialog) {
  await dialog.getByRole("textbox", { name: "Amount" }).waitFor({ timeout: STEP_TIMEOUT_MS });
  await dialog
    .getByText(/Wallet balance|Withdrawable now/)
    .first()
    .waitFor({ timeout: STEP_TIMEOUT_MS });
}

/** Types an amount, submits, and returns the open dialog locator. */
async function submitAmount(dialog, amountText) {
  const amountField = dialog.getByRole("textbox", { name: "Amount" });
  await amountField.fill(amountText);
  await dialog.getByTestId("transfer-submit").click();
}

async function run() {
  const screenshotDirectory = readScreenshotDirectory();
  if (screenshotDirectory !== undefined) {
    await mkdir(screenshotDirectory, { recursive: true });
  }
  const problems = [];
  const ledger = createFundsLedger();
  const fakeImperial = await startFakeImperial(fakeImperialPort, { fundsLedger: ledger });
  const fakeSolanaRpc = await startFakeSolanaRpc(fakeSolanaRpcPort, ledger);
  writeLine(`Fake Imperial at ${fakeImperial.origin}, fake Solana RPC at ${fakeSolanaRpc.origin}.`);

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
        CHOP_API_SOLANA_RPC_URL: fakeSolanaRpc.origin,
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
  const issuedJwts = [];
  const consoleLines = [];
  try {
    await waitForUrl(`${apiOrigin}/health`, chopApi.readOutput, "chop-api");
    await waitForUrl(`${webOrigin}/`, webServer.readOutput, "next dev");
    writeLine("chop-api and next dev are up.");

    browser = await chromium.launch(executablePath === undefined ? {} : { executablePath });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript({
      content: await readFile(
        path.join(scriptsDirectory, "e2e-support/test-wallet-init-script.js"),
        "utf8",
      ),
    });
    const page = await context.newPage();
    page.on("console", (message) => {
      consoleLines.push(message.text());
    });
    page.on("pageerror", (error) => {
      problems.push(`Uncaught page error: ${error.message}`);
    });

    // 1. Sign in; the header shows profile 0's idle USDC and the Deposit button.
    await page.goto(`${webOrigin}/`);
    await page.waitForFunction(() => window.__chopTestWallet !== undefined);
    const walletAddress = await page.evaluate(() => window.__chopTestWallet.address);
    ledger.setWalletUsdc(walletAddress, STARTING_WALLET_USDC);
    const session = await signIn(page, page.locator("header"));
    issuedJwts.push(session.jwt);
    writeLine(`Signed in as ${session.address}.`);
    await waitForHeaderBalance(page, "0.00 USDC", problems, "signed in");
    await capture(page, screenshotDirectory, "desktop-01-header-balance");

    // 1b. The signed-in gold desktop bar must fit every desktop width without pushing the account control off
    // screen (the bar gained the balance and Deposit in T5, next to the points pill from the gold desktop pass).
    for (const width of [1024, 1280, 1440, 1760, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(200);
      const layout = await page.evaluate(() => {
        const account = document.querySelector('header [data-account-slot="top-bar"]');
        const bar = account?.parentElement?.parentElement ?? null;
        return {
          accountRight: account?.getBoundingClientRect().right ?? null,
          barScrollWidth: bar?.scrollWidth ?? null,
          barClientWidth: bar?.clientWidth ?? null,
          accountButtonHeight:
            account?.querySelector('[data-testid="account-menu-button"]')?.getBoundingClientRect()
              .height ?? null,
          pageScrollWidth: document.documentElement.scrollWidth,
        };
      });
      if (process.env["CHOP_E2E_PRINT_LAYOUT"] === "1") {
        writeLine(`[layout ${String(width)}] ${JSON.stringify(layout)}`);
      }
      if (
        layout.accountRight === null ||
        // Nothing may be cut off at the right edge, and the account button must stay on one line.
        layout.accountRight > width ||
        (layout.accountButtonHeight ?? 0) > 44 ||
        layout.pageScrollWidth > width ||
        (layout.barScrollWidth ?? 0) > (layout.barClientWidth ?? 0)
      ) {
        problems.push(
          `[layout ${String(width)}] the signed-in top bar overflows: ${JSON.stringify(layout)}`,
        );
      }
      await capture(page, screenshotDirectory, `desktop-00-top-bar-${String(width)}`);
    }
    // At 1024px the bar has no room for the balance, so Deposit and Withdraw live in the account menu.
    {
      await page.setViewportSize({ width: 1024, height: 900 });
      const accountSlot = page.locator('header [data-account-slot="top-bar"]');
      await accountSlot.getByTestId("account-menu-button").click();
      await accountSlot.getByRole("button", { name: "Withdraw", exact: true }).click();
      const menuDialog = page.locator("dialog[open]");
      await menuDialog
        .getByRole("heading", { name: "Withdraw USDC" })
        .waitFor({ timeout: STEP_TIMEOUT_MS });
      await capture(page, screenshotDirectory, "desktop-00-account-menu-withdraw-1024");
      await menuDialog.getByRole("button", { name: /close/i }).first().click();
      await menuDialog.waitFor({ state: "detached", timeout: 5_000 }).catch(() => undefined);
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // 2. Deposit 10.5 USDC from the header button.
    await topBarFunds(page).getByRole("button", { name: "Deposit", exact: true }).click();
    const dialog = page.locator("dialog[open]");
    await dialog
      .getByRole("heading", { name: "Deposit USDC" })
      .waitFor({ timeout: STEP_TIMEOUT_MS });
    await waitForForm(dialog);
    for (const expectedText of [
      "Only USDC can be deposited here. Native SOL is not supported.",
      "Wallet balance 25.00 USDC",
      "Paid by Imperial",
      "One transaction in your wallet",
    ]) {
      if (!(await dialog.getByText(expectedText, { exact: false }).first().isVisible())) {
        problems.push(`[deposit form] "${expectedText}" is not shown.`);
      }
    }
    const axeResults = await new AxeBuilder({ page }).include("dialog[open]").analyze();
    for (const violation of axeResults.violations) {
      problems.push(
        `[deposit form] axe ${violation.id}: ${violation.help} (${String(violation.nodes.length)} nodes)`,
      );
    }
    await capture(page, screenshotDirectory, "desktop-02-deposit-form");

    // Above the wallet's USDC: blocked in the form, nothing is built.
    await dialog.getByRole("textbox", { name: "Amount" }).fill("100");
    await dialog
      .getByText("That is more than your wallet holds (25.00 USDC).")
      .waitFor({ timeout: 5_000 });
    if (await dialog.getByTestId("transfer-submit").isEnabled()) {
      problems.push(
        "[deposit form] the submit button is enabled for an amount above the wallet's USDC.",
      );
    }
    await capture(page, screenshotDirectory, "desktop-03-deposit-above-wallet");

    await submitAmount(dialog, "10.5");
    const depositResult = dialog.getByTestId("transfer-result");
    await depositResult.waitFor({ timeout: STEP_TIMEOUT_MS });
    const depositResultText = (await depositResult.textContent()) ?? "";
    if (depositResultText !== "Deposited 10.50 USDC to profile 0") {
      problems.push(`[deposit] the result reads "${depositResultText}".`);
    }
    const explorerHref = await dialog
      .getByRole("link", { name: /View on Solana Explorer/ })
      .getAttribute("href");
    const signatureText = (await dialog.getByTestId("transfer-signature").textContent()) ?? "";
    if (explorerHref !== `https://explorer.solana.com/tx/${signatureText}`) {
      problems.push(
        `[deposit] the explorer link ${String(explorerHref)} does not match the signature ${signatureText}.`,
      );
    }
    await capture(page, screenshotDirectory, "desktop-04-deposit-confirmed");
    if (fakeSolanaRpc.sentTransactions.length !== 1) {
      problems.push(
        `[deposit] Solana received ${String(fakeSolanaRpc.sentTransactions.length)} transactions; expected 1.`,
      );
    }
    if (
      ledger.readProfileUsdc(walletAddress, 0) !== 10_500_000 ||
      ledger.readWalletUsdc(walletAddress) !== 14_500_000
    ) {
      problems.push(
        "[deposit] the ledger did not move exactly 10.5 USDC from the wallet to profile 0.",
      );
    }
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await waitForHeaderBalance(page, "10.50 USDC", problems, "after deposit");
    // Regression guard: pressing Done once re-submitted the reset form and sent a second deposit. Give any stray
    // submit time to reach Solana, then require that nothing more was sent.
    await page.waitForTimeout(3_000);
    if (
      fakeSolanaRpc.sentTransactions.length !== 1 ||
      ledger.readProfileUsdc(walletAddress, 0) !== 10_500_000
    ) {
      problems.push("[deposit] closing the dialog with Done started another transfer.");
    }
    if (
      !(await topBarFunds(page).getByRole("button", { name: "Deposit", exact: true }).isVisible())
    ) {
      problems.push("[deposit] the header does not offer Deposit again after Done.");
    }
    writeLine("Deposit of 10.5 USDC confirmed; the header shows 10.50 USDC.");

    // 3. A declined signature sends nothing and offers Try again.
    await topBarFunds(page).getByRole("button", { name: "Deposit", exact: true }).click();
    await waitForForm(dialog);
    await page.evaluate(() => {
      window.__chopTestWallet.nextTransactionAnswer = "decline";
    });
    await submitAmount(dialog, "1");
    await dialog
      .getByText("You declined the signature in your wallet.")
      .waitFor({ timeout: STEP_TIMEOUT_MS });
    if (!(await dialog.getByText("User rejected the request.", { exact: false }).isVisible())) {
      problems.push("[decline] the wallet's own message is not shown.");
    }
    await capture(page, screenshotDirectory, "desktop-05-declined");

    // 4. A wallet that alters the transaction is refused before anything is sent.
    await page.evaluate(() => {
      window.__chopTestWallet.nextTransactionAnswer = "alter";
    });
    await dialog.getByRole("button", { name: "Try again", exact: true }).click();
    await dialog
      .getByText(/Your wallet changed the transaction before signing it/)
      .waitFor({ timeout: STEP_TIMEOUT_MS });
    if (fakeSolanaRpc.sentTransactions.length !== 1) {
      problems.push(
        "[decline and alter] a transaction reached Solana after a declined or altered signature.",
      );
    }
    writeLine("Declined and altered signatures sent nothing to Solana.");

    // 5. Withdraw: Imperial's refusal is shown verbatim, then a withdrawal of 4 USDC confirms.
    await dialog.getByRole("button", { name: "Edit amount", exact: true }).click();
    // A person presses the visible label; the radio input itself sits underneath it.
    await dialog
      .getByRole("group", { name: "Deposit or withdraw" })
      .getByText("Withdraw", { exact: true })
      .click();
    await dialog
      .getByRole("heading", { name: "Withdraw USDC" })
      .waitFor({ timeout: STEP_TIMEOUT_MS });
    await waitForForm(dialog);
    const withdrawableText = (await dialog.getByTestId("withdrawable-now").textContent()) ?? "";
    if (!withdrawableText.startsWith("10.50")) {
      problems.push(
        `[withdraw form] Withdrawable now reads "${withdrawableText}"; expected 10.50 USDC.`,
      );
    }
    if (
      !(await dialog
        .getByText("Some realized profit can be held for a few hours", { exact: false })
        .isVisible())
    ) {
      problems.push("[withdraw form] the profit-hold notice is not shown.");
    }
    await capture(page, screenshotDirectory, "desktop-06-withdraw-form");
    const refusalText = "This profile is being liquidated, so withdrawals are paused.";
    ledger.refuseNextBuild({
      error: refusalText,
      errorCode: "LiquidationPending",
      errorDetails: { code: "LiquidationPending", message: refusalText },
    });
    await submitAmount(dialog, "4");
    await dialog
      .getByText("Imperial did not accept this request")
      .waitFor({ timeout: STEP_TIMEOUT_MS });
    if (!(await dialog.getByText(refusalText, { exact: true }).isVisible())) {
      problems.push("[refusal] Imperial's refusal text is not shown verbatim.");
    }
    await capture(page, screenshotDirectory, "desktop-07-refused");
    await dialog.getByRole("button", { name: "Try again", exact: true }).click();
    const withdrawResult = dialog.getByTestId("transfer-result");
    await withdrawResult.waitFor({ timeout: STEP_TIMEOUT_MS });
    const withdrawResultText = (await withdrawResult.textContent()) ?? "";
    if (withdrawResultText !== "Withdrew 4.00 USDC from profile 0") {
      problems.push(`[withdraw] the result reads "${withdrawResultText}".`);
    }
    if (fakeSolanaRpc.sentTransactions.length !== 2) {
      problems.push(
        `[withdraw] Solana received ${String(fakeSolanaRpc.sentTransactions.length)} transactions; expected 2.`,
      );
    }
    if (
      ledger.readProfileUsdc(walletAddress, 0) !== 6_500_000 ||
      ledger.readWalletUsdc(walletAddress) !== 18_500_000
    ) {
      problems.push(
        "[withdraw] the ledger did not move exactly 4 USDC from profile 0 to the wallet.",
      );
    }
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await waitForHeaderBalance(page, "6.50 USDC", problems, "after withdraw");
    writeLine("Imperial's refusal was shown verbatim; a withdrawal of 4 USDC confirmed.");

    // 5b. The submit reaches chop-api and Solana, but its answer never reaches the browser. The dialog must follow
    // the transaction by the signature it read before submitting, reach the confirmed result, and send nothing twice.
    {
      const submitUrl = `${apiOrigin}/v1/funds/transfers/submit`;
      await page.route(submitUrl, async (route) => {
        await route.fetch();
        await route.abort("connectionreset");
      });
      await topBarFunds(page).getByRole("button", { name: "Deposit", exact: true }).click();
      await waitForForm(dialog);
      await submitAmount(dialog, "1");
      const lostAnswerResult = dialog.getByTestId("transfer-result");
      await lostAnswerResult.waitFor({ timeout: STEP_TIMEOUT_MS });
      const lostAnswerText = (await lostAnswerResult.textContent()) ?? "";
      if (lostAnswerText !== "Deposited 1.00 USDC to profile 0") {
        problems.push(`[lost answer] the result reads "${lostAnswerText}".`);
      }
      await page.unroute(submitUrl);
      if (fakeSolanaRpc.sentTransactions.length !== 3) {
        problems.push(
          `[lost answer] Solana received ${String(fakeSolanaRpc.sentTransactions.length)} transactions; expected 3.`,
        );
      }
      if (ledger.readProfileUsdc(walletAddress, 0) !== 7_500_000) {
        problems.push("[lost answer] the ledger did not move exactly 1 USDC into profile 0.");
      }
      await dialog.getByRole("button", { name: "Done", exact: true }).click();
      await waitForHeaderBalance(page, "7.50 USDC", problems, "after lost answer");
      writeLine(
        "A lost submit answer was followed by signature to the confirmed result, sent once.",
      );
    }

    // 6. The submit route never resends: a replay of an already submitted transaction is answered without a send.
    {
      const replay = await fetch(`${apiOrigin}/v1/funds/transfers/submit`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${session.jwt}`,
          "content-type": "application/json",
          origin: webOrigin,
        },
        body: JSON.stringify({
          wallet: walletAddress,
          transaction: fakeSolanaRpc.sentTransactions[0],
        }),
      });
      const replayBody = await replay.json();
      if (fakeSolanaRpc.sentTransactions.length !== 3 || replayBody.outcome === "submitted") {
        problems.push(
          `[replay] a replayed transaction was sent again (HTTP ${String(replay.status)}).`,
        );
      }
    }

    // 7. Phone width: Deposit in the menu sheet closes the sheet and opens the dialog as a bottom sheet. Each page
    // generates its own in-page key, so the phone page is a second wallet with its own test USDC.
    {
      const phonePage = await context.newPage();
      await phonePage.setViewportSize({ width: 390, height: 844 });
      await phonePage.goto(`${webOrigin}/`);
      await phonePage.waitForFunction(() => window.__chopTestWallet !== undefined);
      const phoneWalletAddress = await phonePage.evaluate(() => window.__chopTestWallet.address);
      ledger.setWalletUsdc(phoneWalletAddress, 5_000_000);
      await phonePage.getByRole("button", { name: "Open menu", exact: true }).click();
      const phoneSession = await signIn(phonePage, phonePage.locator("dialog[open]"));
      issuedJwts.push(phoneSession.jwt);
      await phonePage.getByRole("button", { name: "Open menu", exact: true }).click();
      const menuSheet = phonePage.locator("dialog[open]");
      await menuSheet.getByText("0.00 USDC", { exact: true }).waitFor({ timeout: STEP_TIMEOUT_MS });
      await capture(phonePage, screenshotDirectory, "phone-01-menu-balance");
      await menuSheet.getByRole("button", { name: "Deposit", exact: true }).click();
      const phoneSheet = phonePage.locator("dialog[open]");
      await phoneSheet
        .getByRole("heading", { name: "Deposit USDC" })
        .waitFor({ timeout: STEP_TIMEOUT_MS });
      const openDialogCount = await phonePage.locator("dialog[open]").count();
      if (openDialogCount !== 1) {
        problems.push(
          `[phone] ${String(openDialogCount)} dialogs are open; expected only the deposit sheet.`,
        );
      }
      await waitForForm(phoneSheet);
      if (!(await phoneSheet.getByText("Wallet balance 5.00 USDC", { exact: false }).isVisible())) {
        problems.push("[phone] the deposit sheet does not show the phone wallet's 5.00 USDC.");
      }
      await capture(phonePage, screenshotDirectory, "phone-02-deposit-sheet");
      await phonePage.close();
      writeLine("Phone menu: Deposit closed the menu sheet and opened the deposit sheet.");
    }

    // 8. No JWT in the console or the server logs.
    for (const jwt of issuedJwts) {
      if (consoleLines.some((line) => line.includes(jwt))) {
        problems.push("A session JWT was written to the browser console.");
      }
      if (chopApi.readOutput().includes(jwt)) {
        problems.push("A session JWT was written to chop-api's log.");
      }
      if (webServer.readOutput().includes(jwt)) {
        problems.push("A session JWT was written to the web server's log.");
      }
    }
  } catch (error) {
    // Keep a picture of every open page at the moment of failure when screenshots were asked for.
    if (screenshotDirectory !== undefined && browser !== undefined) {
      const openPages = browser.contexts().flatMap((browserContext) => browserContext.pages());
      for (const [pageIndex, openPage] of openPages.entries()) {
        await openPage
          .screenshot({
            path: path.join(screenshotDirectory, `failure-page-${String(pageIndex)}.png`),
          })
          .catch(() => undefined);
      }
    }
    throw error;
  } finally {
    await browser?.close();
    stopProcess(webServer.child);
    stopProcess(chopApi.child);
    await fakeImperial.close();
    await fakeSolanaRpc.close();
  }

  if (process.env["CHOP_E2E_PRINT_API_LOG"] === "1") {
    writeLine(chopApi.readOutput());
  }
  if (problems.length > 0) {
    writeLine(`\n${String(problems.length)} problem(s):`);
    for (const problem of problems) {
      writeLine(`- ${problem}`);
    }
    process.exitCode = 1;
    return;
  }
  writeLine(
    `\nDeposit and withdraw passed (${String(fakeSolanaRpc.sentTransactions.length)} transactions sent, each once).`,
  );
}

run().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exitCode = 1;
});
