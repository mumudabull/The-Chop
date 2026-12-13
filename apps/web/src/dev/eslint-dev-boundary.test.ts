// File: apps/web/src/dev/eslint-dev-boundary.test.ts
// Purpose: proves the ESLint development boundary (eslint.dev-boundary.js) rejects fixture and gallery
// imports from production files and allows them from src/dev and .dev.tsx routes.

import { Linter } from "eslint";
import { describe, expect, it } from "vitest";
import { developmentBoundaryConfig } from "../../eslint.dev-boundary.js";

const linter = new Linter({ configType: "flat" });

/** Lints one import statement as if it lived at the given path, returning the rule ids that fired. */
function lintImport(importSource: string, filePath: string): string[] {
  const sourceText = `import { value } from "${importSource}";\nexport const exported = value;\n`;
  return linter
    .verify(
      sourceText,
      [
        { languageOptions: { ecmaVersion: "latest", sourceType: "module" } },
        ...developmentBoundaryConfig,
      ],
      { filename: filePath },
    )
    .map((message) => message.ruleId ?? "parse-error");
}

describe("development-only import boundary", () => {
  it.each([
    ["@/dev/fixtures/gallery-fixtures", "src/components/ui/button.js"],
    ["@/dev/gallery/gallery-page", "src/app/page.js"],
    ["../dev/fixtures/gallery-fixtures", "src/lib/regimes.js"],
    ["../../dev/gallery/preview-table", "src/components/ui/banner.js"],
    ["@/dev/design-token-contrast", "src/app/layout.js"],
  ])("blocks %s from production file %s", (importSource, filePath) => {
    expect(lintImport(importSource, filePath)).toContain("no-restricted-imports");
  });

  it.each([
    ["@/dev/fixtures/gallery-fixtures", "src/dev/gallery/area-previews.js"],
    ["@/dev/gallery/gallery-page", "src/app/dev/ui/page.dev.tsx"],
    ["./preview-table", "src/dev/gallery/state-matrix-section.js"],
  ])("allows %s from development file %s", (importSource, filePath) => {
    expect(lintImport(importSource, filePath)).not.toContain("no-restricted-imports");
  });

  it("does not block ordinary production imports", () => {
    expect(lintImport("@/components/ui/button", "src/app/page.js")).toEqual([]);
    expect(lintImport("lucide-react", "src/components/ui/banner.js")).toEqual([]);
  });
});
