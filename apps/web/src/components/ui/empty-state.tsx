// File: apps/web/src/components/ui/empty-state.tsx
// Purpose: empty and disconnected states (passdown 2.6), for example "No open positions" with "Trade a
// market", or "Connect a wallet to see your positions" with Connect wallet and Explore markets. One primary
// and at most one secondary action. Mascot art is allowed only on non-trading screens and only once the
// owner supplies it; until then a lucide icon is used.

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { joinClassNames } from "@/lib/class-names";

export interface EmptyStateProps {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description?: string;
  readonly primaryAction?: ReactNode;
  readonly secondaryAction?: ReactNode;
  /** Heading level so the state fits the surrounding document outline. */
  readonly headingLevel?: 2 | 3 | 4;
  readonly className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  primaryAction,
  secondaryAction,
  headingLevel = 3,
  className,
}: EmptyStateProps) {
  const HeadingTag = `h${String(headingLevel)}` as "h2" | "h3" | "h4";
  return (
    <div
      className={joinClassNames(
        "flex flex-col items-center gap-3 px-4 py-8 text-center",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-6 text-ink-muted" strokeWidth={1.5} />
      <div className="flex flex-col gap-1">
        <HeadingTag className="text-heading text-ink">{title}</HeadingTag>
        {description !== undefined ? (
          <p className="max-w-sm text-body text-ink-muted">{description}</p>
        ) : null}
      </div>
      {primaryAction !== undefined || secondaryAction !== undefined ? (
        <div className="flex flex-col items-center gap-2 md:flex-row">
          {primaryAction}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}
