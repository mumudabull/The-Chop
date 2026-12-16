// File: apps/web/scripts/e2e-support/e2e-processes.mjs
// Purpose: TEST ONLY. Process helpers shared by the browser end-to-end tests (e2e-wallet-sign-in.mjs, e2e-funds.mjs):
// start chop-api or next dev in its own process group while keeping everything it prints, stop the whole group, and
// wait until a server answers 200. Never imported by the app; the web build does not include scripts/.

import { spawn } from "node:child_process";

/** How long a server may take to answer its first 200 (next dev compiles on first request). */
export const SERVER_READY_TIMEOUT_MS = 180_000;

/** Starts a long-running process in its own group and keeps everything it prints. */
export function startProcess(command, commandArguments, options) {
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

export function stopProcess(child) {
  if (child.pid !== undefined && child.exitCode === null) {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // The process group already exited.
    }
  }
}

export async function waitForUrl(url, readOutput, label) {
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
