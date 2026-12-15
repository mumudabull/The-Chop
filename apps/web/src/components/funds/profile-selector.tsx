"use client";

// File: apps/web/src/components/funds/profile-selector.tsx
// Purpose: the profile selector (T5; passdown 2.5 ProfileSwitcher, profiles 0 to 5). A native select, so keyboard,
// screen reader and phone pickers work without custom code. Each option names the profile (Imperial's name when the
// user set one), its idle USDC and its margin mode when known. Presentation only: the caller passes the profiles and
// the selected index.

import { ChevronDown } from "lucide-react";
import { useId } from "react";
import { FUNDS_COPY } from "@/lib/interface-copy";
import { formatUsdcBaseUnits } from "@/lib/number-format";
import { joinClassNames } from "@/lib/class-names";
import { Field, TEXT_CONTROL_CLASS_NAMES } from "@/components/ui/field";

export interface ProfileOption {
  readonly profileIndex: number;
  readonly name: string | null;
  /** "isolated" or "unified" (Cross), or null when unknown. */
  readonly marginMode: string | null;
  /** Idle USDC in base units, or null while unknown. */
  readonly idleUsdcBaseUnits: number | null;
}

export interface ProfileSelectorProps {
  readonly label: string;
  readonly profiles: readonly ProfileOption[];
  readonly value: number;
  readonly onValueChange: (profileIndex: number) => void;
  readonly disabled?: boolean;
  readonly className?: string;
}

/** Imperial names Cross margin "unified"; the interface says Cross (spec: `"unified"` (cross)). */
function describeMarginMode(marginMode: string | null): string | null {
  if (marginMode === null) {
    return null;
  }
  if (marginMode === "unified") {
    return FUNDS_COPY.crossMode;
  }
  if (marginMode === "isolated") {
    return FUNDS_COPY.isolatedMode;
  }
  return marginMode;
}

/** "Profile 0 · 1,204.55 USDC · Cross", or with the profile's own name in front when it has one. */
export function describeProfileOption(profile: ProfileOption): string {
  const indexLabel = FUNDS_COPY.profileOption(profile.profileIndex);
  const nameLabel =
    profile.name !== null && profile.name.trim() !== ""
      ? `${profile.name.trim()} (${indexLabel})`
      : indexLabel;
  const parts = [
    nameLabel,
    profile.idleUsdcBaseUnits === null
      ? null
      : `${formatUsdcBaseUnits(profile.idleUsdcBaseUnits)} USDC`,
    describeMarginMode(profile.marginMode),
  ].filter((part): part is string => part !== null);
  return parts.join(" · ");
}

export function ProfileSelector({
  label,
  profiles,
  value,
  onValueChange,
  disabled = false,
  className,
}: ProfileSelectorProps) {
  const baseId = useId();
  const fieldIds = {
    controlId: `${baseId}-control`,
    helperId: `${baseId}-helper`,
    errorId: `${baseId}-error`,
  };
  return (
    <Field fieldIds={fieldIds} label={label} className={className}>
      <div className="relative">
        <select
          id={fieldIds.controlId}
          value={String(value)}
          disabled={disabled}
          data-testid="profile-selector"
          onChange={(event) => {
            const nextIndex = Number(event.target.value);
            if (Number.isInteger(nextIndex)) {
              onValueChange(nextIndex);
            }
          }}
          className={joinClassNames(TEXT_CONTROL_CLASS_NAMES, "appearance-none pr-9 tabular-nums")}
        >
          {profiles.map((profile) => (
            <option key={profile.profileIndex} value={String(profile.profileIndex)}>
              {describeProfileOption(profile)}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-3 my-auto size-4 text-ink-muted"
          strokeWidth={1.75}
        />
      </div>
    </Field>
  );
}
