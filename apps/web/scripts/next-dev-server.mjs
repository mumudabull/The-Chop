// File: apps/web/scripts/next-dev-server.mjs
// Purpose: shared helpers for the browser audit scripts (audit-dev-gallery.mjs and audit-app-shell.mjs):
// start `next dev` in its own process group, wait until a URL answers 200, and stop the whole process tree.

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const webAppDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const SERVER_READY_TIMEOUT_MS = 180_000;

/**
 * Starts `next dev` on 127.0.0.1 in its own process group so the whole tree can be stopped afterwards.
 * Extra environment variables (for example NEXT_PUBLIC_CHOP_API_BASE_URL) are passed through.
 */
export function startDevelopmentServer(port, extraEnvironment = {}) {
  const serverProcess = spawn(
    "pnpm",
    ["exec", "next", "dev", "--port", String(port), "--hostname", "127.0.0.1"],
    {
      cwd: webAppDirectory,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", ...extraEnvironment },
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

export function stopDevelopmentServer(serverProcess) {
  if (serverProcess.pid !== undefined && serverProcess.exitCode === null) {
    try {
      process.kill(-serverProcess.pid, "SIGTERM");
    } catch {
      // The process group already exited.
    }
  }
}

/** Polls the URL until the dev server compiles it and answers 200. */
export async function waitForUrl(url, readServerOutput) {
  const deadline = Date.now() + SERVER_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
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
    `${url} did not respond with 200 within ${String(SERVER_READY_TIMEOUT_MS)}ms.\n${readServerOutput()}`,
  );
}
