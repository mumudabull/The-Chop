"use client";

// File: apps/web/src/components/ui/time-text.tsx
// Purpose: TimeText and AsOfText (passdown 2.5 and 2.6). Every product time shows in the viewer's local
// zone with the UTC equivalent on hover. The server cannot know the viewer's zone, so the server render and
// the first client render use UTC (labelled "UTC"), then React switches to the local zone right after
// hydration via useSyncExternalStore. That avoids a hydration mismatch and never shows an unlabelled time.

import { useSyncExternalStore } from "react";
import { joinClassNames } from "@/lib/class-names";
import { DATA_LABEL_COPY } from "@/lib/interface-copy";
import {
  formatTimeInZone,
  formatUtcTitle,
  UTC_TIME_ZONE,
  type TimeDisplayFormat,
} from "@/lib/time-format";

// The viewer's time zone does not change during a session, so there is nothing to subscribe to.
function subscribeToTimeZone(): () => void {
  return () => undefined;
}

function getViewerTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function getServerTimeZone(): string {
  return UTC_TIME_ZONE;
}

/** The viewer's IANA time zone after hydration; "UTC" during server rendering and hydration. */
export function useViewerTimeZone(): string {
  return useSyncExternalStore(subscribeToTimeZone, getViewerTimeZone, getServerTimeZone);
}

export interface TimeTextProps {
  /** A Date or epoch milliseconds. */
  readonly value: Date | number;
  readonly displayFormat?: TimeDisplayFormat;
  readonly className?: string;
}

export function TimeText({ value, displayFormat = "time", className }: TimeTextProps) {
  const viewerTimeZone = useViewerTimeZone();
  const dateValue = typeof value === "number" ? new Date(value) : value;
  if (Number.isNaN(dateValue.getTime())) {
    return (
      <span className={joinClassNames("text-ink-muted", className)}>
        {DATA_LABEL_COPY.notAvailable}
      </span>
    );
  }
  const isUtcFallback = viewerTimeZone === UTC_TIME_ZONE;
  const formattedTime = formatTimeInZone(dateValue, displayFormat, viewerTimeZone);
  return (
    <time
      dateTime={dateValue.toISOString()}
      title={formatUtcTitle(dateValue)}
      className={joinClassNames("tabular-nums whitespace-nowrap", className)}
    >
      {isUtcFallback ? `${formattedTime} UTC` : formattedTime}
    </time>
  );
}

export interface AsOfTextProps {
  readonly value: Date | number;
  readonly className?: string;
}

/** "as of 14:05:09", used beside last-known values (passdown 2.6). */
export function AsOfText({ value, className }: AsOfTextProps) {
  return (
    <span className={joinClassNames("text-caption text-ink-muted", className)}>
      {DATA_LABEL_COPY.asOf} <TimeText value={value} />
    </span>
  );
}
