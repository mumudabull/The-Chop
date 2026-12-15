// File: apps/web/src/components/ui/switch.tsx
// Purpose: Switch primitive: a labelled on and off control (role "switch") for a setting that takes effect at once,
// for example One tap on the order ticket. The whole row is the button, so the touch target is 44px tall on touch
// layouts. The track is ink with a white thumb when on and hairline with an ink-muted thumb when off; the label states the setting and
// aria-checked states its value, so colour is never the only signal.

import type { ButtonHTMLAttributes, Ref } from "react";
import { joinClassNames } from "@/lib/class-names";

export interface SwitchProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-checked" | "children" | "onChange" | "role" | "type"
> {
  readonly label: string;
  readonly isChecked: boolean;
  readonly onCheckedChange: (isChecked: boolean) => void;
  readonly ref?: Ref<HTMLButtonElement>;
}

export function Switch({
  label,
  isChecked,
  onCheckedChange,
  className,
  ref,
  ...buttonAttributes
}: SwitchProps) {
  return (
    <button
      ref={ref}
      type="button"
      role="switch"
      aria-checked={isChecked}
      className={joinClassNames(
        "inline-flex min-h-11 items-center gap-2 text-body font-medium text-ink md:min-h-6",
        "disabled:cursor-not-allowed disabled:text-ink-muted",
        className,
      )}
      onClick={() => {
        onCheckedChange(!isChecked);
      }}
      {...buttonAttributes}
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className={joinClassNames(
          "relative inline-block h-5 w-9 shrink-0 rounded-full border transition-colors duration-150",
          isChecked ? "border-ink bg-ink" : "border-ink-muted bg-hairline",
        )}
      >
        <span
          className={joinClassNames(
            "absolute top-0.5 size-3.5 rounded-full transition-[left,background-color] duration-150",
            // Off: an ink-muted thumb on the hairline track (3.82:1). On: a white thumb on the ink track.
            isChecked ? "left-[1.125rem] bg-white" : "left-0.5 bg-ink-muted",
          )}
        />
      </span>
    </button>
  );
}
