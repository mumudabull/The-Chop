// File: packages/imperial-client/scripts/imperial-type-generation.test.ts
// Purpose: keeps the committed generated types in lockstep with the committed OpenAPI snapshot, and checks the
// snapshot guard that stops a bad download from replacing the spec.

import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  GENERATED_TYPES_FILE_PATH,
  assertOpenApiDocument,
  buildSnapshotText,
  describePlanEndpointCoverage,
  generateTypeScriptSource,
  readSnapshotDocument,
  readSnapshotProvenance,
} from "./imperial-type-generation.js";

describe("Imperial type generation", () => {
  it("committed src/generated/imperial.ts matches a fresh generation from the committed snapshot", async () => {
    const snapshotDocument = await readSnapshotDocument();
    const expectedSource = await generateTypeScriptSource(snapshotDocument);
    const committedSource = await readFile(GENERATED_TYPES_FILE_PATH, "utf8");

    // A failure here means someone edited the generated file or the snapshot by hand. Run
    // `pnpm --filter @the-chop/imperial-client gen:imperial:offline` and commit the result.
    expect(committedSource).toBe(expectedSource);
  });

  it("records provenance in the snapshot without altering the upstream document", () => {
    const upstream = JSON.stringify({
      openapi: "3.1.0",
      info: { title: "Imperial Trading API", version: "0.1.0" },
      paths: { "/api/v1/status": {} },
    });
    const snapshot: unknown = JSON.parse(
      buildSnapshotText(upstream, new Date("2026-12-12T00:00:00.000Z")),
    );
    assertOpenApiDocument(snapshot);

    const provenance = readSnapshotProvenance(snapshot);
    expect(provenance.fetchedAt).toBe("2026-12-12T00:00:00.000Z");
    expect(provenance.upstreamSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(snapshot.paths).toEqual({ "/api/v1/status": {} });
  });

  it.each([
    ["an HTML error page", "<html>Bad gateway</html>"],
    ["a JSON array", "[]"],
    [
      "Swagger 2",
      JSON.stringify({ swagger: "2.0", info: { title: "t", version: "1" }, paths: {} }),
    ],
    [
      "a document without paths",
      JSON.stringify({ openapi: "3.1.0", info: { title: "t", version: "1" }, paths: {} }),
    ],
  ])("refuses to snapshot %s", (_description, upstreamBytes) => {
    expect(() => buildSnapshotText(upstreamBytes, new Date())).toThrow();
  });

  it("reports which watched plan endpoints the committed spec lists", async () => {
    const coverage = describePlanEndpointCoverage(await readSnapshotDocument());
    const tradePreview = coverage.find((entry) => entry.label.includes("trade-preview"));

    // [Open] As of the 2026-12-12 snapshot GET /trade-preview is described in the spec's prose but is not a
    // listed path. If Imperial adds it, this assertion fails on the next regeneration so the client can adopt it.
    expect(tradePreview?.matchingPaths).toEqual([]);
  });
});
