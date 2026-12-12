// File: packages/imperial-client/scripts/generate-imperial-types.ts
// Purpose: `pnpm gen:imperial` entry point. Downloads Imperial's official OpenAPI spec, writes the committed
// snapshot, regenerates src/generated/imperial.ts, and reports on plan endpoints the spec does not list.
// `--from-snapshot` skips the download and regenerates from the committed snapshot (offline, deterministic).

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  GENERATED_TYPES_FILE_PATH,
  IMPERIAL_OPENAPI_URL,
  SNAPSHOT_FILE_PATH,
  assertOpenApiDocument,
  buildSnapshotText,
  describePlanEndpointCoverage,
  generateTypeScriptSource,
  readSnapshotDocument,
} from "./imperial-type-generation.js";

const DOWNLOAD_TIMEOUT_MILLISECONDS = 30_000;

function writeLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

/**
 * Fetches the spec with plain fetch. The typed client cannot be used here because the spec document itself is
 * not one of the paths it describes.
 */
async function downloadSpecification(): Promise<string> {
  const response = await fetch(IMPERIAL_OPENAPI_URL, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MILLISECONDS),
  });
  if (!response.ok) {
    throw new Error(`Downloading ${IMPERIAL_OPENAPI_URL} failed with HTTP ${response.status}`);
  }
  return response.text();
}

async function main(): Promise<void> {
  const fromSnapshot = process.argv.includes("--from-snapshot");

  if (!fromSnapshot) {
    const upstreamBytes = await downloadSpecification();
    const snapshotText = buildSnapshotText(upstreamBytes, new Date());
    await mkdir(path.dirname(SNAPSHOT_FILE_PATH), { recursive: true });
    await writeFile(SNAPSHOT_FILE_PATH, snapshotText, "utf8");
    writeLine(`Saved snapshot: ${SNAPSHOT_FILE_PATH}`);
  }

  const snapshotDocument = await readSnapshotDocument();
  assertOpenApiDocument(snapshotDocument);
  const generatedSource = await generateTypeScriptSource(snapshotDocument);
  await mkdir(path.dirname(GENERATED_TYPES_FILE_PATH), { recursive: true });
  await writeFile(GENERATED_TYPES_FILE_PATH, generatedSource, "utf8");

  writeLine(`Generated types: ${GENERATED_TYPES_FILE_PATH}`);
  writeLine(
    `Spec ${snapshotDocument.info.title} ${snapshotDocument.info.version}, ${Object.keys(snapshotDocument.paths).length} paths.`,
  );
  writeLine("Plan endpoints to watch:");
  for (const coverage of describePlanEndpointCoverage(snapshotDocument)) {
    const status =
      coverage.matchingPaths.length === 0
        ? "[Open] not in the spec's paths"
        : `present: ${coverage.matchingPaths.join(", ")}`;
    writeLine(`  ${coverage.label}: ${status}`);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `gen:imperial failed: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
