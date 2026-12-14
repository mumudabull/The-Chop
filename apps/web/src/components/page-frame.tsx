// File: apps/web/src/components/page-frame.tsx
// Purpose: page-level layout pieces shared by routes: PageContainer (width, gutters and vertical rhythm on
// the 4px grid) and RoutePlaceholder (an honest "not built yet" panel for destinations whose screens later
// tasks build). Placeholders never show sample numbers, so nothing on them can be mistaken for market data.
// Non-trading placeholders can show Snibbu's avatar beside their description.

import { Construction } from "lucide-react";
import type { ReactNode } from "react";
import { SnibbuAvatar } from "@/components/art/snibbu-art";
import { Chip } from "@/components/ui/chip";
import { joinClassNames } from "@/lib/class-names";
import { PLACEHOLDER_COPY } from "@/lib/interface-copy";

export interface PageContainerProps {
  readonly children: ReactNode;
  readonly className?: string;
}

/** Centred column, 16px gutters on phones and 24px from 1024px, 32px or 48px top and bottom. */
export function PageContainer({ children, className }: PageContainerProps) {
  return (
    <div
      className={joinClassNames(
        "mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 lg:gap-12 lg:px-6 lg:py-12",
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface RoutePlaceholderProps {
  readonly title: string;
  readonly description: string;
  /** Extra content under the panel, for example the risk line on trade screens. */
  readonly children?: ReactNode;
  /**
   * Shows Snibbu's avatar in the panel. Off by default and never set on trade screens, which carry no
   * mascot art (passdown 2.3).
   */
  readonly showSnibbu?: boolean;
}

export function RoutePlaceholder({
  title,
  description,
  children,
  showSnibbu = false,
}: RoutePlaceholderProps) {
  return (
    <PageContainer>
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-title">{title}</h1>
        <Chip icon={Construction}>{PLACEHOLDER_COPY.notBuiltYet}</Chip>
      </header>
      <section className="flex items-center gap-4 rounded-card border bg-surface p-3 md:p-4">
        {showSnibbu ? <SnibbuAvatar size={64} isDecorative /> : null}
        <p className="max-w-2xl text-body text-ink-muted">{description}</p>
      </section>
      {children}
    </PageContainer>
  );
}
