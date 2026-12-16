// File: apps/web/scripts/e2e-wallet-sign-in.mjs
// Purpose: end-to-end check of wallet sign-in (T4) in a real browser, against the real chop-api and the real web
// app. A test wallet registered through the Wallet Standard (scripts/e2e-support/test-wallet-init-script.js) signs
// in; the test then proves the T4 acceptance criteria: the wallet signs in and reads its balances, the JWT is in
// none of localStorage, sessionStorage, cookies, IndexedDB, the Cache API, the URL, the page HTML, the console
// or chop-api's trace log, and a reload ends the session. It also exercises session expiry, a session Imperial
// rejects, the re-sign sheet, and disconnect with revoke.
//
// Default mode uses a local fake Imperial (scripts/e2e-support/fake-imperial-auth-server.mjs) so CI needs no
// network. `--live` points chop-api at https://api.imperial.trade instead: a throwaway in-browser key signs in for
// real, reads its (empty) balances and is revoked. Live mode never moves funds and needs no account.
//
// Usage: pnpm --filter @the-chop/web e2e:sign-in [--live] [--screenshots <directory>]
// Environment: CHOP_E2E_WEB_PORT (3117), CHOP_E2E_API_PORT (8797), CHOP_E2E_IMPERIAL_PORT (8798);
// CHOP_CHROMIUM_EXECUTABLE_PATH to use a preinstalled Chromium. Behind an HTTP proxy, live mode needs
// NODE_USE_ENV_PROXY=1 so chop-api's fetch uses it.

import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { FAKE_SEASON_POINTS, startFakeImperial } from "./e2e-support/fake-imperial-auth-server.mjs";

const scriptsDirectory = path.dirname(fileURLToPath(import.meta.url));
const webAppDirectory = path.resolve(scriptsDirectory, "..");
const chopApiDirectory = path.resolve(webAppDirectory, "../chop-api");

const isLive = process.argv.includes("--live");
const webPort = Number(process.env["CHOP_E2E_WEB_PORT"] ?? "3117");
const apiPort = Number(process.env["CHOP_E2E_API_PORT"] ?? "8797");
const fakeImperialPort = Number(process.env["CHOP_E2E_IMPERIAL_PORT"] ?? "8798");
const webOrigin = `http://127.0.0.1:${String(webPort)}`;
const apiOrigin = `http://127.0.0.1:${String(apiPort)}`;

const SERVER_READY_TIMEOUT_MS = 180_000;
/** Matches SESSION_EXPIRY_MARGIN_MILLISECONDS in src/lib/session/session-store.ts. */
const SESSION_EXPIRY_MARGIN_SECONDS = 60;
/** Any compact JWT, to catch a token other than the one the test knows about. */
const ANY_JWT_PATTERN = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/;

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

/** Starts a long-running process in its own group and keeps everything it prints. */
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

/** Everything the page could have persisted, gathered inside the browser. */
async function collectBrowserState(page, context) {
  const pageState = await page.evaluate(async () => {
    const readStorage = (storage) => {
      const entries = [];
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (key !== null) {
          entries.push(`${key}=${storage.getItem(key) ?? ""}`);
        }
      }
      return entries;
    };

    const indexedDatabaseRecords = [];
    const databases = typeof indexedDB.databases === "function" ? await indexedDB.databases() : [];
    for (const databaseInfo of databases) {
      if (databaseInfo.name === undefined) {
        continue;
      }
      const database = await new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseInfo.name);
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(request.error ?? new Error("indexedDB open failed"));
        };
      });
      for (const storeName of Array.from(database.objectStoreNames)) {
        const records = await new Promise((resolve, reject) => {
          const request = database
            .transaction(storeName, "readonly")
            .objectStore(storeName)
            .getAll();
          request.onsuccess = () => {
            resolve(request.result);
          };
          request.onerror = () => {
            reject(request.error ?? new Error("indexedDB read failed"));
          };
        });
        indexedDatabaseRecords.push(`${databaseInfo.name}/${storeName}:${JSON.stringify(records)}`);
      }
      database.close();
    }

    const cacheEntries = [];
    if ("caches" in window) {
      for (const cacheName of await caches.keys()) {
        const cache = await caches.open(cacheName);
        for (const request of await cache.keys()) {
          const response = await cache.match(request);
          cacheEntries.push(
            `${cacheName} ${request.url} ${response === undefined ? "" : await response.text()}`,
          );
        }
      }
    }

    const serviceWorkers =
      "serviceWorker" in navigator ? (await navigator.serviceWorker.getRegistrations()).length : 0;

    return {
      localStorage: readStorage(window.localStorage),
      sessionStorage: readStorage(window.sessionStorage),
      documentCookie: document.cookie,
      indexedDatabaseRecords,
      indexedDatabaseNames: databases.map((databaseInfo) => databaseInfo.name ?? ""),
      cacheEntries,
      serviceWorkers,
      url: window.location.href,
      windowName: window.name,
      historyState: JSON.stringify(window.history.state),
      html: document.documentElement.outerHTML,
    };
  });
  const browserCookies = await context.cookies();
  return {
    ...pageState,
    browserCookies: browserCookies.map((cookie) => `${cookie.name}=${cookie.value}`),
  };
}

/** Fails if `jwt` (or any JWT) appears anywhere the page could keep it between loads, or in the page itself. */
function assertNoJwtPersisted(state, jwt, label, problems) {
  const places = {
    localStorage: state.localStorage.join("\n"),
    sessionStorage: state.sessionStorage.join("\n"),
    "document.cookie": state.documentCookie,
    "browser cookies": state.browserCookies.join("\n"),
    IndexedDB: state.indexedDatabaseRecords.join("\n"),
    "Cache API": state.cacheEntries.join("\n"),
    URL: state.url,
    "window.name": state.windowName,
    "history.state": state.historyState,
    "page HTML": state.html,
  };
  for (const [place, content] of Object.entries(places)) {
    if (content.includes(jwt)) {
      problems.push(`[${label}] the session JWT was found in ${place}.`);
    } else if (ANY_JWT_PATTERN.test(content)) {
      problems.push(`[${label}] a JWT-shaped value was found in ${place}.`);
    }
  }
  if (state.serviceWorkers !== 0) {
    problems.push(`[${label}] a service worker is registered; none should exist.`);
  }
}

/**
 * Waits until chop-api refuses `jwt` for a signed read. Imperial applies revocations after a delay (seen live on
 * 2026-12-13: anywhere from under a second to over 8 s), so live mode polls for up to a minute; the fake revokes
 * at once. Returns the seconds it took, or null if the JWT was still accepted at the deadline.
 */
async function waitForSessionRejected(jwt, address) {
  const startedAt = Date.now();
  const deadline = startedAt + (isLive ? 60_000 : 2_000);
  for (;;) {
    const response = await fetch(`${apiOrigin}/v1/account/balances?wallet=${address}`, {
      headers: { authorization: `Bearer ${jwt}`, origin: webOrigin },
    });
    if (response.status === 401) {
      return (Date.now() - startedAt) / 1000;
    }
    if (Date.now() > deadline) {
      return null;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 2_000);
    });
  }
}

/**
 * The desktop top bar's account control. The phone menu sheet holds a second instance inside a closed dialog,
 * so test-id lookups are scoped to the top-bar slot.
 */
function topBarAccount(page) {
  return page.locator('[data-account-slot="top-bar"]');
}

async function capture(page, screenshotDirectory, name) {
  if (screenshotDirectory !== undefined) {
    // Let the 150 ms button colour transitions finish so the image shows the settled state.
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(screenshotDirectory, `${name}.png`), fullPage: false });
  }
}

/** Runs the connect flow from the Connect wallet button to a signed-in account control. Returns the JWT. */
async function signInThroughModal(page, screenshotDirectory, problems, label) {
  await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
  const dialog = page.locator("dialog[open]");
  await dialog.getByRole("heading", { name: "Connect a wallet" }).waitFor({ timeout: 10_000 });
  if (
    !(await dialog
      .getByText("The Chop never asks for your private key or seed phrase.")
      .isVisible())
  ) {
    problems.push(`[${label}] the connect modal does not show the private key notice.`);
  }
  await dialog.getByRole("button", { name: /Chop Test Wallet/ }).waitFor({ timeout: 10_000 });
  await capture(page, screenshotDirectory, `${label}-01-connect-modal`);
  await dialog.getByRole("button", { name: /Chop Test Wallet/ }).click();

  const messageBlock = dialog.getByTestId("sign-in-message");
  await messageBlock.waitFor({ timeout: 10_000 });
  const address = await page.evaluate(() => window.__chopTestWallet.address);
  const messageText = (await messageBlock.textContent()) ?? "";
  const expectedMessage = new RegExp(`^imperial:mobile-connect:${address}:[0-9]{13}$`);
  if (!expectedMessage.test(messageText)) {
    problems.push(
      `[${label}] the message preview "${messageText}" is not the sign-in message for ${address}.`,
    );
  }
  if (
    !(await dialog.getByText("This is a message, not a transaction. It costs nothing.").isVisible())
  ) {
    problems.push(`[${label}] the sign-in step does not say the message is not a transaction.`);
  }
  await capture(page, screenshotDirectory, `${label}-02-sign-in-step`);

  const signInResponse = page.waitForResponse(
    (response) =>
      response.url() === `${apiOrigin}/v1/auth/sign-in` && response.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: "Sign message", exact: true }).click();
  const response = await signInResponse;
  const body = await response.json();
  if (response.status() !== 200) {
    throw new Error(
      `[${label}] sign-in failed with HTTP ${String(response.status())}: ${JSON.stringify(body)}`,
    );
  }
  const cacheControl = response.headers()["cache-control"];
  if (cacheControl !== "no-store") {
    problems.push(
      `[${label}] the sign-in response is cacheable (cache-control: ${String(cacheControl)}).`,
    );
  }
  await topBarAccount(page).getByTestId("account-menu-button").waitFor({ timeout: 10_000 });
  await page
    .locator("dialog[open]")
    .waitFor({ state: "detached", timeout: 5_000 })
    .catch(() => undefined);
  return { jwt: body.session.jwt, address };
}

async function openAccountMenuAndReadBalance(page, problems, label) {
  await topBarAccount(page).getByTestId("account-menu-button").click();
  const balance = topBarAccount(page).getByTestId("account-menu-idle-usdc");
  await balance.waitFor({ timeout: 15_000 });
  const text = (await balance.textContent()) ?? "";
  if (!/^[0-9,]+\.[0-9]{2} USDC$/.test(text)) {
    problems.push(`[${label}] the idle USDC reads "${text}".`);
  }
  return text;
}

async function run() {
  const screenshotDirectory = readScreenshotDirectory();
  if (screenshotDirectory !== undefined) {
    await mkdir(screenshotDirectory, { recursive: true });
  }
  const problems = [];
  const fakeImperial = isLive ? null : await startFakeImperial(fakeImperialPort);
  writeLine(
    isLive
      ? "Mode: live Imperial (https://api.imperial.trade)"
      : `Mode: fake Imperial at ${fakeImperial.origin}`,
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
        // Trace logs everything chop-api can log; the test then proves the JWT is not in it.
        CHOP_API_LOG_LEVEL: "trace",
        CHOP_API_MARKET_STREAM_ENABLED: "false",
        ...(fakeImperial === null ? {} : { CHOP_API_IMPERIAL_BASE_URL: fakeImperial.origin }),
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

    // 1. Sign in and read balances.
    await page.goto(`${webOrigin}/`);
    const first = await signInThroughModal(page, screenshotDirectory, problems, "desktop");
    issuedJwts.push(first.jwt);
    writeLine(`Signed in as ${first.address}.`);
    const balance = await openAccountMenuAndReadBalance(page, problems, "desktop");
    writeLine(`Idle USDC read through chop-api: ${balance}.`);
    await capture(page, screenshotDirectory, "desktop-03-account-menu");
    await page.keyboard.press("Escape");

    // 1a. At 1024px the signed-in gold bar must still fit: the points pill hides below 1440px.
    await page.setViewportSize({ width: 1024, height: 768 });
    const signedInOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    if (signedInOverflow > 0) {
      problems.push(`[1024 signed in] the page scrolls sideways by ${String(signedInOverflow)}px.`);
    }
    if (await page.getByTestId("points-pill").isVisible()) {
      problems.push("[1024 signed in] the points pill shows, but it only fits from 1440px.");
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1b. The gold desktop bar's points pill and the Rewards screen show Imperial Points read through chop-api.
    // Live mode cannot know the wallet's total, so it only checks that a whole number arrives.
    const expectedPointsText = isLive ? null : FAKE_SEASON_POINTS.toLocaleString("en-US");
    const pillFigure = page.getByTestId("points-pill-imperial");
    await page
      .waitForFunction(
        () =>
          /^[0-9,]+$/.test(
            document.querySelector('[data-testid="points-pill-imperial"]')?.textContent ?? "",
          ),
        undefined,
        { timeout: 15_000 },
      )
      .catch(() => undefined);
    const pillText = (await pillFigure.textContent())?.trim() ?? "";
    if (
      expectedPointsText === null ? !/^[0-9,]+$/.test(pillText) : pillText !== expectedPointsText
    ) {
      problems.push(
        `Points pill shows "${pillText}", expected ${String(expectedPointsText ?? "a whole number")}.`,
      );
    }
    await page.getByTestId("points-pill").click();
    await page.waitForURL((url) => url.pathname === "/rewards", { timeout: 15_000 });
    const rewardsFigure = page.getByTestId("rewards-imperial-points");
    await rewardsFigure.waitFor({ timeout: 15_000 }).catch(() => undefined);
    const rewardsText = (await rewardsFigure.textContent().catch(() => ""))?.trim() ?? "";
    if (
      expectedPointsText === null
        ? !/^[0-9,]+$/.test(rewardsText)
        : rewardsText !== expectedPointsText
    ) {
      problems.push(
        `Rewards shows "${rewardsText}" Imperial Points, expected ${String(expectedPointsText ?? "a whole number")}.`,
      );
    }
    writeLine(`Imperial Points read through chop-api: ${rewardsText} (pill and Rewards).`);
    await capture(page, screenshotDirectory, "desktop-03b-rewards-signed-in");
    // Back to the Board through the bar, not page.goto: a full load would end the memory-only session.
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("link", { name: "Board", exact: true })
      .click();
    await page.waitForURL((url) => url.pathname === "/", { timeout: 15_000 });

    // 2. The JWT is in no storage while signed in.
    assertNoJwtPersisted(
      await collectBrowserState(page, context),
      first.jwt,
      "signed in",
      problems,
    );

    // 3. Reload ends the session, and nothing was left behind.
    await page.reload();
    await page
      .getByRole("button", { name: "Connect wallet", exact: true })
      .waitFor({ timeout: 15_000 });
    if ((await topBarAccount(page).getByTestId("account-menu-button").count()) !== 0) {
      problems.push("[reload] the account menu is still shown after a reload.");
    }
    assertNoJwtPersisted(
      await collectBrowserState(page, context),
      first.jwt,
      "after reload",
      problems,
    );
    // Leaving the page also revokes the session at Imperial (pagehide with keepalive).
    const reloadRevokeSeconds = await waitForSessionRejected(first.jwt, first.address);
    if (reloadRevokeSeconds === null) {
      problems.push("[reload] the JWT from before the reload was never revoked at Imperial.");
    } else if (isLive) {
      writeLine(
        `Imperial applied the reload revocation after ${reloadRevokeSeconds.toFixed(1)} s.`,
      );
    }
    writeLine("Reload cleared the session and revoked it at Imperial.");

    if (fakeImperial !== null) {
      // 4. Expiry: a session that ends 5 s after sign-in opens the re-sign sheet; signing again restores it.
      fakeImperial.setSessionLifetimeSeconds(SESSION_EXPIRY_MARGIN_SECONDS + 5);
      const shortLived = await signInThroughModal(page, undefined, problems, "expiry");
      issuedJwts.push(shortLived.jwt);
      fakeImperial.setSessionLifetimeSeconds(30 * 24 * 3600);
      const sheet = page.locator("dialog[open]");
      await sheet.getByRole("heading", { name: "Your session ended" }).waitFor({ timeout: 20_000 });
      await capture(page, screenshotDirectory, "desktop-04-session-expired-sheet");
      await sheet.getByRole("button", { name: "Sign again", exact: true }).click();
      await sheet.getByTestId("sign-in-message").waitFor({ timeout: 10_000 });
      await capture(page, screenshotDirectory, "desktop-05-resign-step");
      const resignResponse = page.waitForResponse(
        (response) => response.url() === `${apiOrigin}/v1/auth/sign-in`,
      );
      await sheet.getByRole("button", { name: "Sign message", exact: true }).click();
      const resigned = await (await resignResponse).json();
      issuedJwts.push(resigned.session.jwt);
      await topBarAccount(page).getByTestId("account-menu-button").waitFor({ timeout: 10_000 });
      writeLine("Expiry opened the re-sign sheet and signing again restored the session.");

      // 5. A session Imperial stops accepting is marked rejected on the next signed read.
      fakeImperial.revokeOutOfBand(resigned.session.jwt);
      await topBarAccount(page).getByTestId("account-menu-button").click();
      await page
        .locator("dialog[open]")
        .getByRole("heading", { name: "Your session ended" })
        .waitFor({ timeout: 10_000 });
      if (
        !(await page
          .getByText("Imperial no longer accepts this session.", { exact: false })
          .isVisible())
      ) {
        problems.push(
          "[rejected] the re-sign sheet does not explain that Imperial refused the session.",
        );
      }
      await page
        .locator("dialog[open]")
        .getByRole("button", { name: "Not now", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Sign in again", exact: true })
        .waitFor({ timeout: 5_000 });
      writeLine("A refused session opened the re-sign sheet; Not now left a Sign in again button.");
      await page.reload();
      await page
        .getByRole("button", { name: "Connect wallet", exact: true })
        .waitFor({ timeout: 15_000 });
    }

    // 6. Disconnect forgets the session and revokes it at Imperial.
    const final = await signInThroughModal(page, undefined, problems, "disconnect");
    issuedJwts.push(final.jwt);
    const signOutResponse = page.waitForResponse(
      (response) => response.url() === `${apiOrigin}/v1/auth/sign-out`,
    );
    await topBarAccount(page).getByTestId("account-menu-button").click();
    await page.getByRole("button", { name: "Disconnect", exact: true }).click();
    await page
      .getByRole("button", { name: "Connect wallet", exact: true })
      .waitFor({ timeout: 5_000 });
    const signOut = await (await signOutResponse).json();
    if (signOut.status !== "revoked") {
      problems.push(
        `[disconnect] chop-api answered ${JSON.stringify(signOut)} instead of revoked.`,
      );
    }
    if (fakeImperial !== null && !fakeImperial.revokedJwts.has(final.jwt)) {
      problems.push("[disconnect] the JWT was not revoked at Imperial.");
    }
    const disconnectRevokeSeconds = await waitForSessionRejected(final.jwt, final.address);
    if (disconnectRevokeSeconds === null) {
      problems.push("[disconnect] the revoked JWT still reads balances.");
    } else if (isLive) {
      writeLine(
        `Imperial applied the disconnect revocation after ${disconnectRevokeSeconds.toFixed(1)} s.`,
      );
    }
    writeLine("Disconnect revoked the session.");
    assertNoJwtPersisted(
      await collectBrowserState(page, context),
      final.jwt,
      "after disconnect",
      problems,
    );

    // 7. Phone width (gold phone shell): Connect wallet lives in the menu sheet; pressing it closes the sheet and
    // opens the connect dialog on its own, and the sign-in step fits. Signing in from there turns the top bar's
    // avatar into the connected account (green dot, account sheet), fills the USDC pill from chop-api, and swaps
    // the Board's Connect card for the CHOP Index card. Disconnect from the account sheet signs out again.
    {
      const phonePage = await context.newPage();
      await phonePage.setViewportSize({ width: 390, height: 844 });
      await phonePage.goto(`${webOrigin}/`);
      await phonePage.getByRole("button", { name: "Open menu", exact: true }).click();
      const menuSheet = phonePage.locator("dialog[open]");
      await menuSheet.getByRole("button", { name: "Connect wallet", exact: true }).click();
      const walletButton = phonePage
        .locator("dialog[open]")
        .getByRole("button", { name: /Chop Test Wallet/ });
      await walletButton.waitFor({ timeout: 10_000 });
      const openDialogCount = await phonePage.locator("dialog[open]").count();
      if (openDialogCount !== 1) {
        problems.push(
          `[phone] ${String(openDialogCount)} dialogs were open after Connect wallet in the menu sheet; expected only the connect dialog.`,
        );
      }
      await walletButton.click();
      await phonePage.getByTestId("sign-in-message").waitFor({ timeout: 10_000 });
      if (screenshotDirectory !== undefined) {
        await capture(phonePage, screenshotDirectory, "phone-01-sign-in-step");
      }
      writeLine("Phone menu: Connect wallet closed the sheet and opened the connect dialog.");

      const phoneSignInResponse = phonePage.waitForResponse(
        (response) =>
          response.url() === `${apiOrigin}/v1/auth/sign-in` &&
          response.request().method() === "POST",
      );
      await phonePage
        .locator("dialog[open]")
        .getByRole("button", { name: "Sign message", exact: true })
        .click();
      const phoneSignInBody = await (await phoneSignInResponse).json();
      if (typeof phoneSignInBody?.session?.jwt === "string") {
        issuedJwts.push(phoneSignInBody.session.jwt);
      }
      const avatarButton = phonePage.getByTestId("phone-avatar-button");
      await phonePage.waitForFunction(
        () =>
          /^Account .+, connected$/.test(
            document
              .querySelector('[data-testid="phone-avatar-button"]')
              ?.getAttribute("aria-label") ?? "",
          ),
        undefined,
        { timeout: 10_000 },
      );
      await phonePage
        .getByTestId("phone-balance-pill")
        .getByText(/^Available USDC: [0-9,]+\.[0-9]{2}$/)
        .waitFor({ timeout: 15_000 })
        .catch(() => {
          problems.push("[phone] the USDC pill did not show the idle balance after sign-in.");
        });
      const chopIndexHeadingCount = await phonePage
        .getByRole("heading", { name: "CHOP Index", level: 2, exact: true })
        .count();
      const connectHeadingCount = await phonePage
        .getByRole("heading", { name: "Connect wallet", level: 2, exact: true })
        .count();
      if (chopIndexHeadingCount !== 1 || connectHeadingCount !== 0) {
        problems.push(
          `[phone] the Board did not swap the Connect card for the CHOP Index card (${String(chopIndexHeadingCount)} CHOP Index and ${String(connectHeadingCount)} Connect wallet headings).`,
        );
      }
      if (screenshotDirectory !== undefined) {
        await phonePage
          .locator("dialog[open]")
          .waitFor({ state: "detached", timeout: 5_000 })
          .catch(() => undefined);
        await capture(phonePage, screenshotDirectory, "phone-02-signed-in-board");
      }

      await avatarButton.click();
      const accountSheet = phonePage.locator("dialog[open]");
      await accountSheet.getByRole("heading", { name: "Account" }).waitFor({ timeout: 5_000 });
      const sheetAddress =
        (await accountSheet.getByTestId("phone-account-address").textContent()) ?? "";
      const phoneAddress = await phonePage.evaluate(() => window.__chopTestWallet.address);
      if (sheetAddress.trim() !== phoneAddress) {
        problems.push(`[phone] the account sheet shows "${sheetAddress}", not ${phoneAddress}.`);
      }
      if (screenshotDirectory !== undefined) {
        await accountSheet
          .getByText(/USDC$/)
          .first()
          .waitFor({ timeout: 10_000 })
          .catch(() => undefined);
        await capture(phonePage, screenshotDirectory, "phone-03-account-sheet");
      }
      await accountSheet.getByRole("button", { name: "Disconnect", exact: true }).click();
      await phonePage
        .getByRole("button", { name: "Connect wallet", exact: true })
        .first()
        .waitFor({ timeout: 10_000 });
      if ((await avatarButton.getAttribute("aria-label")) !== "Connect wallet") {
        problems.push("[phone] the avatar did not return to Connect wallet after Disconnect.");
      }
      await phonePage.close();
      writeLine(
        "Phone bar: signing in filled the USDC pill and account sheet; Disconnect signed out again.",
      );
    }

    // 8. No JWT in the console or in chop-api's trace log.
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
    if (!chopApi.readOutput().includes("signed in")) {
      problems.push(
        "chop-api's trace log has no sign-in line; the log check did not see the sign-in.",
      );
    }
  } finally {
    await browser?.close();
    stopProcess(webServer.child);
    stopProcess(chopApi.child);
    await fakeImperial?.close();
  }

  if (process.env["CHOP_E2E_PRINT_API_LOG"] === "1") {
    // Debug aid: chop-api's trace log (never contains a JWT; step 8 checks that).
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
    `\nWallet sign-in passed (${String(issuedJwts.length)} sessions, ${isLive ? "live Imperial" : "fake Imperial"}).`,
  );
}

run().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exitCode = 1;
});
