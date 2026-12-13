// File: apps/web/scripts/verify-build-excludes-dev.mjs
// Purpose: post-build guard (runs after `next build`) proving the production build excludes the
// development-only /dev/ui gallery and its fixtures (passdown 2.9 U0 "build excludes fixtures"). It fails the
// build when the /dev/ui route was compiled, when any route manifest lists it, or when the fixture sentinel
// string appears in any emitted file.

import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webAppDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const buildDirectory = path.join(webAppDirectory, ".next");
const fixturesSourcePath = path.join(webAppDirectory, "src/dev/fixtures/gallery-fixtures.ts");

/** Directories inside .next that hold caches or dev-server output rather than the production build. */
const ignoredBuildDirectoryNames = new Set(["cache", "dev"]);

/** Reads DEV_FIXTURE_SENTINEL from the fixtures source so the value is defined in one place only. */
async function readFixtureSentinel() {
  const fixturesSource = await readFile(fixturesSourcePath, "utf8");
  const sentinelMatch = /DEV_FIXTURE_SENTINEL\s*=\s*"([^"]+)"/.exec(fixturesSource);
  if (sentinelMatch === null || sentinelMatch[1] === undefined) {
    throw new Error(`Could not find DEV_FIXTURE_SENTINEL in ${fixturesSourcePath}`);
  }
  return sentinelMatch[1];
}

/** Lists every file under a directory, skipping ignored cache directories. */
async function listBuildFiles(directoryPath) {
  const directoryEntries = await readdir(directoryPath, { withFileTypes: true });
  const filePaths = [];
  for (const directoryEntry of directoryEntries) {
    const entryPath = path.join(directoryPath, directoryEntry.name);
    if (directoryEntry.isDirectory()) {
      if (!ignoredBuildDirectoryNames.has(directoryEntry.name)) {
        filePaths.push(...(await listBuildFiles(entryPath)));
      }
    } else if (directoryEntry.isFile()) {
      filePaths.push(entryPath);
    }
  }
  return filePaths;
}

async function pathExists(candidatePath) {
  try {
    await stat(candidatePath);
    return true;
  } catch {
    return false;
  }
}

async function verifyBuildExcludesDevelopmentCode() {
  if (!(await pathExists(buildDirectory))) {
    throw new Error(`No build output at ${buildDirectory}. Run next build first.`);
  }
  const fixtureSentinel = await readFixtureSentinel();
  const problems = [];

  for (const compiledRouteDirectory of ["server/app/dev"]) {
    if (await pathExists(path.join(buildDirectory, compiledRouteDirectory))) {
      problems.push(
        `The development-only route was compiled: .next/${compiledRouteDirectory} exists.`,
      );
    }
  }

  const buildFiles = await listBuildFiles(buildDirectory);
  for (const buildFilePath of buildFiles) {
    const fileContents = await readFile(buildFilePath);
    const relativePath = path.relative(webAppDirectory, buildFilePath);
    if (fileContents.includes(fixtureSentinel)) {
      problems.push(`Fixture sentinel found in ${relativePath}.`);
    }
    if (buildFilePath.endsWith("manifest.json") && fileContents.includes("/dev/ui")) {
      problems.push(`Route manifest ${relativePath} lists /dev/ui.`);
    }
  }

  if (problems.length > 0) {
    process.stderr.write(
      `Production build includes development-only code:\n${problems.map((problem) => `  ${problem}`).join("\n")}\n`,
    );
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    `Verified: ${String(buildFiles.length)} build files checked; /dev/ui and gallery fixtures are not in the production build.\n`,
  );
}

await verifyBuildExcludesDevelopmentCode();
