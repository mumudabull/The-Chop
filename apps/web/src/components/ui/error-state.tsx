// File: apps/web/src/components/ui/error-state.tsx
// Purpose: error state for a whole region that has no last-known data to show (passdown 2.6), for example
// "Chart data failed to load" with Retry. When last-known data exists, show it dimmed with an "as of" time
// and a Banner instead; never blank useful data.

import { CircleAlert, RotateCw } from "lucide-react";
import { joinClassNames } from "@/lib/class-names";
import { ERROR_STATE_COPY } from "@/lib/interface-copy";
import { Button } from "./button";

export interface ErrorStateProps {
  readonly title: string;
  readonly description?: string;
  /** When provided, a Retry button is shown. */
  readonly onRetry?: () => void;
  readonly isRetrying?: boolean;
  readonly headingLevel?: 2 | 3 | 4;
  readonly className?: string;
}

export function ErrorState({
  title,
  description,
  onRetry,
  isRetrying = false,
  headingLevel = 3,
  className,
}: ErrorStateProps) {
  const HeadingTag = `h${String(headingLevel)}` as "h2" | "h3" | "h4";
  return (
    <div
      className={joinClassNames(
        "flex flex-col items-center gap-3 px-4 py-8 text-center",
        className,
      )}
    >
      <CircleAlert aria-hidden="true" className="size-6 text-ink" strokeWidth={1.5} />
      <div className="flex flex-col gap-1">
        <HeadingTag className="text-heading text-ink">{title}</HeadingTag>
        {description !== undefined ? (
          <p className="max-w-sm text-body text-ink-muted">{description}</p>
        ) : null}
      </div>
      {onRetry !== undefined ? (
        <Button variant="secondary" leadingIcon={RotateCw} isLoading={isRetrying} onClick={onRetry}>
          {ERROR_STATE_COPY.retry}
        </Button>
      ) : null}
    </div>
  );
}
