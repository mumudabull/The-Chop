"use client";

// File: apps/web/src/lib/use-media-query.ts
// Purpose: subscribes a component to a CSS media query, for layouts that render different markup at different
// widths (the market table from 768px, phone rows below) instead of rendering both and hiding one, which would
// double hundreds of live rows. Server rendering and the first client render use `serverDefault`.

import { useCallback, useSyncExternalStore } from "react";

/** Breakpoints from globals.css (passdown 2.7), as media queries. */
export const MEDIA_QUERIES = {
  medium: "(min-width: 48rem)",
  large: "(min-width: 64rem)",
} as const;

export function useMediaQuery(query: string, serverDefault = false): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const mediaQueryList = window.matchMedia(query);
      mediaQueryList.addEventListener("change", listener);
      return () => {
        mediaQueryList.removeEventListener("change", listener);
      };
    },
    [query],
  );
  const readMatches = useCallback(() => window.matchMedia(query).matches, [query]);
  const readServerDefault = useCallback(() => serverDefault, [serverDefault]);
  return useSyncExternalStore(subscribe, readMatches, readServerDefault);
}
