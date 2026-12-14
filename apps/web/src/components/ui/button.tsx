// File: apps/web/src/components/ui/button.tsx
// Purpose: Button and IconButton primitives (passdown 2.3 and 2.5). Primary is the accent fill with white
// text (7.09:1), secondary is white with an ink-muted border, ghost is accent text, and gain and loss are the
// direction fills used by the degen ticket's one-tap send button. Buttons are 44px tall
// on touch layouts and 36px from the md breakpoint up. Loading keeps the label so the width never jumps.

import { LoaderCircle, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { joinClassNames } from "@/lib/class-names";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "gain" | "loss";

export type ButtonSize = "default" | "compact";

interface ButtonVisualProps {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  /** Shows a spinner, sets aria-busy and blocks clicks while an action is in flight. */
  readonly isLoading?: boolean;
}

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">, ButtonVisualProps {
  readonly children: ReactNode;
  /** Optional lucide icon drawn before the label. */
  readonly leadingIcon?: LucideIcon;
  /** Replaces the label while loading, for example "Sending to Imperial". */
  readonly loadingLabel?: string;
  readonly ref?: Ref<HTMLButtonElement>;
}

const VARIANT_CLASS_NAMES: Readonly<Record<ButtonVariant, string>> = {
  primary: "border border-accent bg-accent text-white hover:bg-accent/90",
  secondary: "border border-ink-muted bg-surface text-ink hover:bg-canvas",
  ghost: "border border-transparent bg-transparent text-accent hover:bg-canvas",
  // Direction fills for the degen ticket's send button: Long (6.29:1 under white) and Short (6.54:1).
  gain: "border border-gain bg-gain text-white hover:bg-gain/90",
  loss: "border border-loss bg-loss text-white hover:bg-loss/90",
};

/** Disabled styling is shared by every variant so a disabled control never looks pressable. */
const DISABLED_CLASS_NAMES =
  "disabled:cursor-not-allowed disabled:border-hairline disabled:bg-canvas disabled:text-ink-muted";

const SIZE_CLASS_NAMES: Readonly<Record<ButtonSize, string>> = {
  default: "h-11 px-4 md:h-9",
  // Compact buttons sit inside table rows; the row itself provides the 44px touch target on phones.
  compact: "h-9 px-3 md:h-8",
};

/** Class names shared by Button and anything that must look like one (for example a link styled as a button). */
export function getButtonClassNames(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "default",
): string {
  return joinClassNames(
    "inline-flex shrink-0 select-none items-center justify-center gap-2 rounded-input text-body font-medium whitespace-nowrap transition-colors duration-150",
    VARIANT_CLASS_NAMES[variant],
    SIZE_CLASS_NAMES[size],
    DISABLED_CLASS_NAMES,
  );
}

export function Button({
  variant = "primary",
  size = "default",
  isLoading = false,
  leadingIcon: LeadingIcon,
  loadingLabel,
  children,
  className,
  disabled,
  type = "button",
  ref,
  ...buttonAttributes
}: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled === true || isLoading}
      aria-busy={isLoading || undefined}
      className={joinClassNames(getButtonClassNames(variant, size), className)}
      {...buttonAttributes}
    >
      {isLoading ? (
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
      ) : LeadingIcon !== undefined ? (
        <LeadingIcon aria-hidden="true" className="size-4" strokeWidth={1.75} />
      ) : null}
      <span>{isLoading && loadingLabel !== undefined ? loadingLabel : children}</span>
    </button>
  );
}

export interface IconButtonProps
  extends
    Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label">,
    Omit<ButtonVisualProps, "isLoading"> {
  readonly icon: LucideIcon;
  /** Required: icon-only buttons must have an accessible name (passdown 2.7). */
  readonly label: string;
  readonly ref?: Ref<HTMLButtonElement>;
}

const ICON_BUTTON_SIZE_CLASS_NAMES: Readonly<Record<ButtonSize, string>> = {
  default: "size-11 md:size-9",
  compact: "size-9 md:size-8",
};

export function IconButton({
  icon: Icon,
  label,
  variant = "ghost",
  size = "default",
  className,
  type = "button",
  ref,
  ...buttonAttributes
}: IconButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={joinClassNames(
        "inline-flex shrink-0 items-center justify-center rounded-input transition-colors duration-150",
        VARIANT_CLASS_NAMES[variant],
        ICON_BUTTON_SIZE_CLASS_NAMES[size],
        DISABLED_CLASS_NAMES,
        className,
      )}
      {...buttonAttributes}
    >
      <Icon aria-hidden="true" className="size-4" strokeWidth={1.75} />
    </button>
  );
}
