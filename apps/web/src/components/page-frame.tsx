// File: apps/web/src/components/page-frame.tsx
// Purpose: page-level layout pieces shared by routes: PageContainer (width, gutters and vertical rhythm on
// the 4px grid) and RoutePlaceholder (an honest "not built yet" panel for destinations whose screens later
// tasks build). Placeholders never show sample numbers, so nothing on them can be mistaken for market data.
// Non-trading placeholders can show Snibbu's avatar beside their description.

import { Construction } from "lucide-react";
import type { ReactNode } from "react";
import { SnibbuArtFigure, type SnibbuArtName } from "@/components/art/snibbu-art";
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

/**
 * Centred column, 16px gutters on phones and 24px from 1024px, 32px or 48px top and bottom. Below 1024px
 * the gold phone shell keeps content at most 560px wide and centred (design brief section 4), so tablets
 * get the phone layout instead of stretched cards. From 1024px the column is 1024px, or 1280px when wide.
 */
export function PageContainer({ children, width = "default", className }: PageContainerProps) {
  return (
    <div
      className={joinClassNames(
        "mx-auto flex w-full max-w-[35rem] flex-col gap-8 px-4 py-6 lg:gap-12 lg:px-6 lg:py-12",
        width === "wide" ? "lg:max-w-7xl" : "lg:max-w-5xl",
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface RoutePlaceholderProps {
  readonly title: string;
  /**
   * A header drawn below 1024px in place of the title row, for routes whose gold phone layout has its own
   * header carrying the page heading (the trade screen's PhoneTradeHeader). The title row then shows from
   * 1024px only, so the page always has exactly one visible heading.
   */
  readonly phoneHeader?: ReactNode;
  readonly description: string;
  /** Extra content under the panel, for example the risk line on trade screens. */
  readonly children?: ReactNode;
  /**
   * A piece of Snibbu art shown beside the description. Off by default and never set on trade screens,
   * which carry no mascot art (passdown 2.3).
   */
  readonly art?: SnibbuArtName;
}

export function RoutePlaceholder({
  title,
  description,
  children,
  art,
  phoneHeader,
}: RoutePlaceholderProps) {
  const hasPhoneHeader = phoneHeader !== undefined;
  return (
    <PageContainer>
      {hasPhoneHeader ? <div className="lg:hidden">{phoneHeader}</div> : null}
      <header
        className={joinClassNames(
          "flex-wrap items-center gap-3",
          hasPhoneHeader ? "hidden lg:flex" : "flex",
        )}
      >
        <h1 className="text-title">{title}</h1>
        <Chip icon={Construction}>{PLACEHOLDER_COPY.notBuiltYet}</Chip>
      </header>
      <section className="flex flex-col gap-4 rounded-card border bg-surface p-3 md:flex-row md:items-center md:p-4">
        {art !== undefined ? (
          <SnibbuArtFigure art={art} sizes="160px" className="w-32 shrink-0 md:w-40" />
        ) : null}
        <p className="max-w-2xl text-body text-ink-muted">{description}</p>
      </section>
      {children}
    </PageContainer>
  );
}
