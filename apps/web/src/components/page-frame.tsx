// File: apps/web/src/components/page-frame.tsx
// Purpose: page-level layout pieces shared by routes: PageContainer (width, gutters and vertical rhythm on
// the 4px grid) and RoutePlaceholder (an honest "not built yet" panel for destinations whose screens later
// tasks build). Placeholders never show sample numbers, so nothing on them can be mistaken for market data.

import { Construction } from "lucide-react";
import type { ReactNode } from "react";
import { Chip } from "@/components/ui/chip";
import { joinClassNames } from "@/lib/class-names";
import { PLACEHOLDER_COPY } from "@/lib/interface-copy";

export interface PageContainerProps {
  readonly children: ReactNode;
  /**
   * "default" is a 1024px reading column; "wide" is 1280px for full-width tables such as the Board's market list
   * (passdown 2.7: "Board table full width" at 1440).
   */
  readonly width?: "default" | "wide";
  readonly className?: string;
}

/** Centred column, 16px gutters on phones and 24px from 1024px, 32px or 48px top and bottom. */
export function PageContainer({ children, width = "default", className }: PageContainerProps) {
  return (
    <div
      className={joinClassNames(
        "mx-auto flex w-full flex-col gap-8 px-4 py-8 lg:gap-12 lg:px-6 lg:py-12",
        width === "wide" ? "max-w-7xl" : "max-w-5xl",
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
}

export function RoutePlaceholder({ title, description, children }: RoutePlaceholderProps) {
  return (
    <PageContainer>
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-title">{title}</h1>
        <Chip icon={Construction}>{PLACEHOLDER_COPY.notBuiltYet}</Chip>
      </header>
      <section className="rounded-card border bg-surface p-3 md:p-4">
        <p className="max-w-2xl text-body text-ink-muted">{description}</p>
      </section>
      {children}
    </PageContainer>
  );
}
