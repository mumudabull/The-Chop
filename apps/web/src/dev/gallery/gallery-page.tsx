// File: apps/web/src/dev/gallery/gallery-page.tsx
// Purpose: DEVELOPMENT ONLY. Composes the /dev/ui component gallery: tokens, primitives, the passdown 2.6
// state matrix and the T4 wallet sign-in components. Rendered only by app/dev/ui/page.dev.tsx, which exists only under `next dev`.

import { Chip } from "@/components/ui/chip";
import { DEV_FIXTURE_SENTINEL } from "@/dev/fixtures/gallery-fixtures";
import { PrimitivesSection } from "./primitives-section";
import { SignInSection } from "./sign-in-section";
import { StateMatrixSection } from "./state-matrix-section";
import { TokensSection } from "./tokens-section";

const GALLERY_ANCHORS = [
  { anchorId: "tokens", label: "Tokens" },
  { anchorId: "primitives", label: "Primitives" },
  { anchorId: "states", label: "State matrix" },
  { anchorId: "sign-in", label: "Wallet sign-in" },
] as const;

export function GalleryPage() {
  return (
    <div
      className="mx-auto flex max-w-7xl flex-col gap-12 px-3 py-8 md:px-6"
      data-dev-fixture={DEV_FIXTURE_SENTINEL}
    >
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-title">Component gallery</h1>
          <Chip>Development only</Chip>
        </div>
        <p className="max-w-3xl text-body text-ink-muted">
          U0 design system for The Chop. Values on this page are fixtures for layout and state
          checks, not market data. This route does not exist in production builds.
        </p>
        <nav aria-label="Gallery sections">
          <ul className="flex flex-wrap gap-4 text-body">
            {GALLERY_ANCHORS.map((anchor) => (
              <li key={anchor.anchorId}>
                <a
                  href={`#${anchor.anchorId}`}
                  className="text-accent underline underline-offset-4"
                >
                  {anchor.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <TokensSection />
      <PrimitivesSection />
      <StateMatrixSection />
      <SignInSection />
    </div>
  );
}
