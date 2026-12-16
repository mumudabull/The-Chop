// File: apps/web/src/components/ui/chip.tsx
// Purpose: Chip (static status label such as "Market closed" or "Preview") and ToggleChip (filter and
// preset chips such as category filters or 25% / 50% / Max). Radius 6, ink-muted control border, accent
// fill when pressed. Regime colours never appear here; regime chips use RegimeBadge.

import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import type { LucideIcon } from "lucide-react";
import { joinClassNames } from "@/lib/class-names";

export interface ChipProps {
  readonly children: ReactNode;
  readonly icon?: LucideIcon;
  readonly className?: string;
}

/** Non-interactive status label with an ink-muted border so it reads clearly on surface and canvas. */
export function Chip({ children, icon: Icon, className }: ChipProps) {
  return (
    <span
      className={joinClassNames(
        "inline-flex h-6 items-center gap-1 rounded-chip border border-ink-muted bg-surface px-2 text-caption font-medium whitespace-nowrap text-ink",
        className,
      )}
    >
      {Icon !== undefined ? (
        <Icon aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
      ) : null}
      {children}
    </span>
  );
}

export interface ToggleChipProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-pressed" | "children"
> {
  readonly children: ReactNode;
  readonly isPressed: boolean;
  readonly ref?: Ref<HTMLButtonElement>;
}

/** Pressable chip with aria-pressed, used for filters and quick-fill presets. */
export function ToggleChip({
  children,
  isPressed,
  className,
  type = "button",
  ref,
  ...buttonAttributes
}: ToggleChipProps) {
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={isPressed}
      className={joinClassNames(
        "inline-flex h-11 items-center rounded-chip border px-3 text-caption font-medium whitespace-nowrap transition-colors duration-150 md:h-7",
        isPressed
          ? "border-accent bg-accent text-gold-ink"
          : "border-ink-muted bg-surface text-ink hover:bg-canvas",
        "disabled:cursor-not-allowed disabled:border-hairline disabled:bg-canvas disabled:text-ink-muted",
        className,
      )}
      {...buttonAttributes}
    >
      {children}
    </button>
  );
}
