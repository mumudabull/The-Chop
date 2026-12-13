"use client";

// File: apps/web/src/components/ui/tabs.tsx
// Purpose: WAI-ARIA tabs (Positions / Orders / History / Funding, Board market tabs). Roving tabindex with
// arrow keys, Home and End; selection follows focus. Works controlled (value + onValueChange) or
// uncontrolled (defaultValue). The selected tab is marked by a 2px accent underline and ink text.

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { joinClassNames } from "@/lib/class-names";

export interface TabItem<TabValue extends string> {
  readonly value: TabValue;
  readonly label: string;
  /** Optional count shown after the label, for example Positions (2). */
  readonly count?: number;
  readonly content: ReactNode;
}

export interface TabsProps<TabValue extends string> {
  /** Accessible name for the tab list, for example "Account tables". */
  readonly label: string;
  readonly items: readonly TabItem<TabValue>[];
  readonly value?: TabValue;
  readonly defaultValue?: TabValue;
  readonly onValueChange?: (nextValue: TabValue) => void;
  readonly className?: string;
}

export function Tabs<TabValue extends string>({
  label,
  items,
  value,
  defaultValue,
  onValueChange,
  className,
}: TabsProps<TabValue>) {
  const baseId = useId();
  const firstItem = items[0];
  const [uncontrolledValue, setUncontrolledValue] = useState<TabValue | undefined>(
    defaultValue ?? firstItem?.value,
  );
  const selectedValue = value ?? uncontrolledValue;
  const tabButtonRefs = useRef(new Map<TabValue, HTMLButtonElement>());

  if (firstItem === undefined) {
    return null;
  }

  function selectTab(nextValue: TabValue, shouldFocus: boolean): void {
    if (value === undefined) {
      setUncontrolledValue(nextValue);
    }
    onValueChange?.(nextValue);
    if (shouldFocus) {
      tabButtonRefs.current.get(nextValue)?.focus();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number): void {
    const lastIndex = items.length - 1;
    let nextIndex: number | undefined;
    switch (event.key) {
      case "ArrowRight":
        nextIndex = currentIndex === lastIndex ? 0 : currentIndex + 1;
        break;
      case "ArrowLeft":
        nextIndex = currentIndex === 0 ? lastIndex : currentIndex - 1;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = lastIndex;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextItem = items[nextIndex];
    if (nextItem !== undefined) {
      selectTab(nextItem.value, true);
    }
  }

  const getTabId = (tabValue: TabValue): string => `${baseId}-tab-${tabValue}`;
  const getPanelId = (tabValue: TabValue): string => `${baseId}-panel-${tabValue}`;

  return (
    <div className={joinClassNames("flex flex-col", className)}>
      <div
        role="tablist"
        aria-label={label}
        className="flex gap-4 overflow-x-auto border-b border-hairline"
      >
        {items.map((item, itemIndex) => {
          const isSelected = item.value === selectedValue;
          return (
            <button
              key={item.value}
              ref={(element) => {
                if (element === null) {
                  tabButtonRefs.current.delete(item.value);
                } else {
                  tabButtonRefs.current.set(item.value, element);
                }
              }}
              type="button"
              role="tab"
              id={getTabId(item.value)}
              aria-selected={isSelected}
              aria-controls={getPanelId(item.value)}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => {
                selectTab(item.value, false);
              }}
              onKeyDown={(event) => {
                handleKeyDown(event, itemIndex);
              }}
              className={joinClassNames(
                "-mb-px flex h-11 shrink-0 items-center gap-1 border-b-2 text-body font-medium whitespace-nowrap transition-colors duration-150 md:h-9",
                isSelected
                  ? "border-accent text-ink"
                  : "border-transparent text-ink-muted hover:text-ink",
              )}
            >
              {item.label}
              {item.count !== undefined ? <span>({item.count})</span> : null}
            </button>
          );
        })}
      </div>
      {items.map((item) => (
        <div
          key={item.value}
          role="tabpanel"
          id={getPanelId(item.value)}
          aria-labelledby={getTabId(item.value)}
          hidden={item.value !== selectedValue}
          // Panels take focus so keyboard users can reach non-interactive panel content directly.
          tabIndex={0}
          className="pt-3"
        >
          {item.value === selectedValue ? item.content : null}
        </div>
      ))}
    </div>
  );
}
