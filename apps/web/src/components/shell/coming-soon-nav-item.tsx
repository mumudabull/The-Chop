// File: apps/web/src/components/shell/coming-soon-nav-item.tsx
// Purpose: a navigation entry announced before its page exists, such as Earn (gold desktop pass of 2026-12-15).
// It is greyed out, carries a "Soon" tag, and is not a link or a button, so it cannot be followed or activated.
// Screen readers hear "Earn, coming soon" in place of the visible label and tag; the title attribute gives
// pointer users the same words on hover. Two looks: "bar" for the gold desktop top bar and "menu" for the
// phone menu sheet.

import { joinClassNames } from "@/lib/class-names";
import { SHELL_COPY } from "@/lib/interface-copy";
import type { ComingSoonDestination } from "@/lib/navigation";

export type ComingSoonNavItemPlacement = "bar" | "menu";

export interface ComingSoonNavItemProps {
  readonly destination: ComingSoonDestination;
  readonly placement: ComingSoonNavItemPlacement;
}

export function ComingSoonNavItem({ destination, placement }: ComingSoonNavItemProps) {
  const DestinationIcon = destination.icon;
  const accessibleName = SHELL_COPY.comingSoonLabel(destination.label);
  return (
    <span
      aria-disabled="true"
      title={SHELL_COPY.comingSoonTooltip}
      data-coming-soon={destination.label}
      className={joinClassNames(
        "flex cursor-not-allowed items-center select-none",
        placement === "bar"
          ? // Greyed against the gold bar: the soft ink at 55% opacity reads as unavailable next to the live links.
            "h-9 gap-1.5 rounded-full px-3 text-body font-medium text-gold-ink-soft/55"
          : "h-11 gap-3 rounded-input px-2 text-body text-ink-muted/70",
      )}
    >
      {placement === "menu" ? (
        <DestinationIcon aria-hidden="true" className="size-5" strokeWidth={1.75} />
      ) : null}
      <span aria-hidden="true">{destination.label}</span>
      <span
        aria-hidden="true"
        className={joinClassNames(
          "rounded-full px-1.5 text-phone-tag font-black uppercase",
          placement === "bar"
            ? "border border-gold-ink-soft/30 text-gold-ink-soft/70"
            : "border border-hairline text-ink-muted",
        )}
      >
        {SHELL_COPY.comingSoonTag}
      </span>
      <span className="sr-only">{accessibleName}</span>
    </span>
  );
}
