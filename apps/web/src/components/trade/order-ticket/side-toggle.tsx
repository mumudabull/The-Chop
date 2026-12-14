// File: apps/web/src/components/trade/order-ticket/side-toggle.tsx
// Purpose: the degen ticket's direction control: two large buttons, Long in the gain colour and Short in the loss
// colour. The chosen side is filled with white text (6.29:1 and 6.54:1), the other side is outlined in its colour.
// Each button carries its word and aria-pressed, so the choice never rests on colour alone.

import { joinClassNames } from "@/lib/class-names";
import { ORDER_TICKET_COPY } from "@/lib/trading/order-ticket-copy";
import type { TicketSide } from "@/lib/trading/order-ticket-state";

export interface SideToggleProps {
  readonly side: TicketSide;
  readonly disabled: boolean;
  readonly onSideChange: (side: TicketSide) => void;
}

const SIDE_OPTIONS: readonly {
  readonly side: TicketSide;
  readonly label: string;
  readonly selectedClassNames: string;
  readonly idleClassNames: string;
}[] = [
  {
    side: "long",
    label: ORDER_TICKET_COPY.sideLong,
    selectedClassNames: "border-gain bg-gain text-white",
    idleClassNames: "border-gain bg-surface text-gain hover:bg-canvas",
  },
  {
    side: "short",
    label: ORDER_TICKET_COPY.sideShort,
    selectedClassNames: "border-loss bg-loss text-white",
    idleClassNames: "border-loss bg-surface text-loss hover:bg-canvas",
  },
];

export function SideToggle({ side, disabled, onSideChange }: SideToggleProps) {
  return (
    <div role="group" aria-label={ORDER_TICKET_COPY.sideLabel} className="grid grid-cols-2 gap-2">
      {SIDE_OPTIONS.map((option) => {
        const isSelected = option.side === side;
        return (
          <button
            key={option.side}
            type="button"
            aria-pressed={isSelected}
            disabled={disabled}
            className={joinClassNames(
              "h-11 rounded-input border text-body font-semibold transition-colors duration-150",
              isSelected ? option.selectedClassNames : option.idleClassNames,
              "disabled:cursor-not-allowed disabled:border-hairline disabled:bg-canvas disabled:text-ink-muted",
            )}
            onClick={() => {
              onSideChange(option.side);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
