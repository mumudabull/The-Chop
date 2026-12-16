"use client";

// File: apps/web/src/lib/use-media-query.ts
// Purpose: subscribes a component to a CSS media query (for example "(min-width: 768px)") through
// useSyncExternalStore, so a layout choice such as dialog versus bottom sheet follows the viewport. Server rendering
// and hydration see `serverValue`, so markup matches until the browser has measured.

import { useCallback, useSyncExternalStore } from "react";

export function useMediaQuery(query: string, serverValue = false): boolean {
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      const mediaQueryList = window.matchMedia(query);
      mediaQueryList.addEventListener("change", onChange);
      return () => {
        mediaQueryList.removeEventListener("change", onChange);
      };
    },
    [query],
  );
  const getSnapshot = useCallback((): boolean => window.matchMedia(query).matches, [query]);
  const getServerSnapshot = useCallback((): boolean => serverValue, [serverValue]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
