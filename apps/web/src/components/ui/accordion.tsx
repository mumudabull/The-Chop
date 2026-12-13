"use client";

// File: apps/web/src/components/ui/accordion.tsx
// Purpose: disclosure list for long explanations ("How it works" on Rewards, fee details on Transparency).
// Each header is a button with aria-expanded controlling a labelled region; several items may be open.

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { joinClassNames } from "@/lib/class-names";

export interface AccordionItem {
  readonly value: string;
  readonly title: string;
  readonly content: ReactNode;
}

export interface AccordionProps {
  readonly items: readonly AccordionItem[];
  readonly defaultOpenValues?: readonly string[];
  /** Heading level for item titles so the outline of the page stays correct. */
  readonly headingLevel?: 2 | 3 | 4;
  readonly className?: string;
}

export function Accordion({
  items,
  defaultOpenValues = [],
  headingLevel = 3,
  className,
}: AccordionProps) {
  const baseId = useId();
  const [openValues, setOpenValues] = useState<ReadonlySet<string>>(
    () => new Set(defaultOpenValues),
  );
  const HeadingTag = `h${String(headingLevel)}` as "h2" | "h3" | "h4";

  function toggleItem(itemValue: string): void {
    setOpenValues((previousOpenValues) => {
      const nextOpenValues = new Set(previousOpenValues);
      if (nextOpenValues.has(itemValue)) {
        nextOpenValues.delete(itemValue);
      } else {
        nextOpenValues.add(itemValue);
      }
      return nextOpenValues;
    });
  }

  return (
    <div
      className={joinClassNames(
        "divide-y divide-hairline rounded-card border border-hairline bg-surface",
        className,
      )}
    >
      {items.map((item) => {
        const isOpen = openValues.has(item.value);
        const buttonId = `${baseId}-${item.value}-button`;
        const regionId = `${baseId}-${item.value}-region`;
        return (
          <div key={item.value}>
            <HeadingTag className="text-body font-medium">
              <button
                type="button"
                id={buttonId}
                aria-expanded={isOpen}
                aria-controls={regionId}
                onClick={() => {
                  toggleItem(item.value);
                }}
                className="flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left hover:bg-canvas md:min-h-10"
              >
                <span>{item.title}</span>
                <ChevronDown
                  aria-hidden="true"
                  strokeWidth={1.75}
                  className={joinClassNames(
                    "size-4 shrink-0 text-ink-muted transition-transform duration-150",
                    isOpen && "rotate-180",
                  )}
                />
              </button>
            </HeadingTag>
            <div
              id={regionId}
              role="region"
              aria-labelledby={buttonId}
              hidden={!isOpen}
              className="px-4 pb-4 text-body text-ink-muted"
            >
              {item.content}
            </div>
          </div>
        );
      })}
    </div>
  );
}
