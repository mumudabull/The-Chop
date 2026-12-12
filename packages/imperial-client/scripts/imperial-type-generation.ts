// File: packages/imperial-client/scripts/imperial-type-generation.ts
// Purpose: shared logic for turning Imperial's official OpenAPI document into the committed snapshot
// (openapi/imperial-openapi.json) and the generated TypeScript types (src/generated/imperial.ts). Used by the
// gen:imperial script and by the test that keeps the committed generated file in sync with the snapshot.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import openapiTS, { astToString } from "openapi-typescript";

/** The only source of Imperial request and response types (engineering passdown, section 3 rule 7). */
export const IMPERIAL_OPENAPI_URL = "https://api.imperial.trade/api/v1/openapi.json";

const PACKAGE_ROOT = path.resolve(import.meta.dirname, "..");

/** Committed snapshot of the spec. Committing it keeps CI deterministic and makes spec changes show as diffs. */
export const SNAPSHOT_FILE_PATH = path.join(PACKAGE_ROOT, "openapi", "imperial-openapi.json");

/** Generated types consumed by src/client.ts. Never edited by hand. */
export const GENERATED_TYPES_FILE_PATH = path.join(PACKAGE_ROOT, "src", "generated", "imperial.ts");

/**
 * OpenAPI allows vendor extensions (`x-` keys) at the document root, so snapshot provenance lives under this key
 * without changing anything openapi-typescript reads. JSON has no comments, so the File/Purpose header required
 * on every file goes in its "//" field, the same convention package.json uses.
 */
const SNAPSHOT_PROVENANCE_KEY = "x-the-chop-snapshot";

export interface SnapshotProvenance {
  readonly "//": string;
  readonly sourceUrl: string;
  readonly fetchedAt: string;
  /** SHA-256 of the exact bytes Imperial served, so a re-fetch can tell a real spec change from reformatting. */
  readonly upstreamSha256: string;
}

/** The minimal structure every OpenAPI 3.x document has; everything else is left to openapi-typescript. */
export interface OpenApiDocumentShape {
  readonly openapi: string;
  readonly info: { readonly version: string; readonly title: string };
  readonly paths: Readonly<Record<string, unknown>>;
  readonly [extensionOrField: string]: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Rejects anything that is not an OpenAPI 3.x document with paths, so a proxy error page or a truncated download
 * can never overwrite the committed snapshot.
 */
export function assertOpenApiDocument(value: unknown): asserts value is OpenApiDocumentShape {
  if (!isRecord(value)) {
    throw new Error("Imperial OpenAPI document is not a JSON object");
  }
  const { openapi, info, paths } = value;
  if (typeof openapi !== "string" || !openapi.startsWith("3.")) {
    throw new Error(`Unsupported OpenAPI version: ${String(openapi)}`);
  }
  if (!isRecord(info) || typeof info["version"] !== "string" || typeof info["title"] !== "string") {
    throw new Error("Imperial OpenAPI document has no info.title / info.version");
  }
  if (!isRecord(paths) || Object.keys(paths).length === 0) {
    throw new Error("Imperial OpenAPI document has no paths");
  }
}

/** Builds the committed snapshot text: the upstream document unchanged, plus a provenance extension. */
export function buildSnapshotText(upstreamBytes: string, fetchedAt: Date): string {
  const parsed: unknown = JSON.parse(upstreamBytes);
  assertOpenApiDocument(parsed);
  const provenance: SnapshotProvenance = {
    "//": "File: packages/imperial-client/openapi/imperial-openapi.json. Purpose: committed snapshot of Imperial's official OpenAPI spec; src/generated/imperial.ts is generated from it with `pnpm gen:imperial`. Do not edit by hand.",
    sourceUrl: IMPERIAL_OPENAPI_URL,
    fetchedAt: fetchedAt.toISOString(),
    upstreamSha256: createHash("sha256").update(upstreamBytes, "utf8").digest("hex"),
  };
  // Two-space indentation keeps spec changes reviewable line by line in pull requests.
  return `${JSON.stringify({ [SNAPSHOT_PROVENANCE_KEY]: provenance, ...parsed }, null, 2)}\n`;
}

/** Reads the provenance block back out of a snapshot document. */
export function readSnapshotProvenance(document: OpenApiDocumentShape): SnapshotProvenance {
  const provenance = document[SNAPSHOT_PROVENANCE_KEY];
  if (
    !isRecord(provenance) ||
    typeof provenance["fetchedAt"] !== "string" ||
    typeof provenance["upstreamSha256"] !== "string" ||
    typeof provenance["sourceUrl"] !== "string" ||
    typeof provenance["//"] !== "string"
  ) {
    throw new Error(`Snapshot is missing a valid "${SNAPSHOT_PROVENANCE_KEY}" block`);
  }
  return {
    "//": provenance["//"],
    sourceUrl: provenance["sourceUrl"],
    fetchedAt: provenance["fetchedAt"],
    upstreamSha256: provenance["upstreamSha256"],
  };
}

/**
 * Produces the full text of src/generated/imperial.ts from a snapshot document. Deterministic: the same snapshot
 * always yields byte-identical output, which the sync test relies on.
 */
export async function generateTypeScriptSource(
  snapshotDocument: OpenApiDocumentShape,
): Promise<string> {
  const provenance = readSnapshotProvenance(snapshotDocument);
  // openapi-typescript's input type is its own OpenAPI3 interface; the document has already passed
  // assertOpenApiDocument and openapi-typescript validates the rest itself (through Redocly) before generating.
  const syntaxTree = await openapiTS(snapshotDocument as Parameters<typeof openapiTS>[0]);
  const header = [
    "// File: packages/imperial-client/src/generated/imperial.ts",
    "// Purpose: TypeScript types for Imperial's HTTP API, generated by openapi-typescript from the committed",
    "// snapshot openapi/imperial-openapi.json. Do not edit by hand: run `pnpm --filter @the-chop/imperial-client",
    "// gen:imperial` to refresh the snapshot from Imperial and regenerate this file.",
    `// Spec: ${snapshotDocument.info.title} ${snapshotDocument.info.version} (OpenAPI ${snapshotDocument.openapi}),`,
    `// fetched ${provenance.fetchedAt} from ${provenance.sourceUrl}, upstream sha256 ${provenance.upstreamSha256}.`,
    "",
  ].join("\n");
  return `${header}\n${astToString(syntaxTree)}`;
}

/** Loads and validates the committed snapshot. */
export async function readSnapshotDocument(): Promise<OpenApiDocumentShape> {
  const parsed: unknown = JSON.parse(await readFile(SNAPSHOT_FILE_PATH, "utf8"));
  assertOpenApiDocument(parsed);
  return parsed;
}

/**
 * Endpoints the plan relies on that the published spec is known not to list as paths (passdown section 5, T2
 * [Open]). The generator reports on them every time it runs so a spec update that adds them is noticed.
 */
export const PLAN_ENDPOINTS_TO_WATCH = [
  { label: "builder fee preview (plan: GET /trade-preview)", pathFragment: "/trade-preview" },
  { label: "chart candles series", pathFragment: "candle" },
  { label: "chart series (alternate naming)", pathFragment: "/chart" },
  { label: "revoke every session (named in spec prose)", pathFragment: "/mobile/revoke-all" },
] as const;

export interface PlanEndpointCoverage {
  readonly label: string;
  readonly matchingPaths: readonly string[];
}

export function describePlanEndpointCoverage(
  document: OpenApiDocumentShape,
): readonly PlanEndpointCoverage[] {
  const pathNames = Object.keys(document.paths);
  return PLAN_ENDPOINTS_TO_WATCH.map((endpoint) => ({
    label: endpoint.label,
    matchingPaths: pathNames.filter((pathName) => pathName.includes(endpoint.pathFragment)),
  }));
}
