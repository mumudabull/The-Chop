// File: apps/web/src/lib/time-format.ts
// Purpose: time formatters for product timestamps. Every product time shows in the viewer's local zone,
// with the UTC equivalent available on hover (passdown header and 2.5 TimeText).

/** Locale used for every time on screen, fixed for deterministic output. */
export const TIME_LOCALE = "en-US";

/** How much of a timestamp to show. */
export type TimeDisplayFormat = "time" | "date" | "date-time";

/** Time zone identifier used for the UTC rendering and as the server-render fallback. */
export const UTC_TIME_ZONE = "UTC";

function assertValidDate(value: Date): void {
  if (Number.isNaN(value.getTime())) {
    throw new RangeError("Time formatters received an invalid date");
  }
}

function getFormatOptions(displayFormat: TimeDisplayFormat): Intl.DateTimeFormatOptions {
  switch (displayFormat) {
    case "time":
      return { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" };
    case "date":
      return { year: "numeric", month: "short", day: "numeric" };
    case "date-time":
      return {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      };
  }
}

/** Formats a timestamp in the given IANA time zone, for example "14:05:09" or "Dec 13, 2026, 14:05". */
export function formatTimeInZone(
  value: Date,
  displayFormat: TimeDisplayFormat,
  timeZone: string,
): string {
  assertValidDate(value);
  return new Intl.DateTimeFormat(TIME_LOCALE, {
    ...getFormatOptions(displayFormat),
    timeZone,
  }).format(value);
}

/** Full UTC form used in hover titles, for example "Dec 13, 2026, 06:05:09 UTC". */
export function formatUtcTitle(value: Date): string {
  assertValidDate(value);
  const formattedUtc = new Intl.DateTimeFormat(TIME_LOCALE, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone: UTC_TIME_ZONE,
  }).format(value);
  return `${formattedUtc} UTC`;
}
