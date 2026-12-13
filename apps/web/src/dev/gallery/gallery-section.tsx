// File: apps/web/src/dev/gallery/gallery-section.tsx
// Purpose: DEVELOPMENT ONLY. Section and specimen frames shared by every /dev/ui gallery section, so each
// section has a stable anchor id, an h2, and labelled specimen cards.

import type { ReactNode } from "react";
import { joinClassNames } from "@/lib/class-names";

export interface GallerySectionProps {
  readonly anchorId: string;
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
}

export function GallerySection({ anchorId, title, description, children }: GallerySectionProps) {
  return (
    <section
      aria-labelledby={`${anchorId}-heading`}
      className="flex scroll-mt-6 flex-col gap-4"
      id={anchorId}
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${anchorId}-heading`} className="text-title">
          {title}
        </h2>
        {description !== undefined ? (
          <p className="max-w-3xl text-body text-ink-muted">{description}</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export interface SpecimenProps {
  readonly title: string;
  /** Short note on what the specimen demonstrates, for example the passdown section it comes from. */
  readonly note?: string;
  readonly children: ReactNode;
  readonly className?: string;
}

export function Specimen({ title, note, children, className }: SpecimenProps) {
  return (
    <div
      className={joinClassNames(
        "flex min-w-0 flex-col gap-3 rounded-card border border-hairline bg-surface p-4",
        className,
      )}
    >
      <div className="flex flex-col gap-0.5">
        <h3 className="text-heading">{title}</h3>
        {note !== undefined ? <p className="text-caption text-ink-muted">{note}</p> : null}
      </div>
      {children}
    </div>
  );
}
