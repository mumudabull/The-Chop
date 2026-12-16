"use client";

// File: apps/web/src/components/shell/points-pill.tsx
// Purpose: the desktop gold top bar's points pill (gold desktop pass of 2026-12-15), modelled on the Rewards entry
// in Imperial's own header. Signed in, it shows the wallet's Imperial Points for the active season beside Snibbu
// Points (not live yet, so "Soon"), and links to /rewards. The caller sets the display class (TopNav shows it from
// 1440px only, where the signed-in bar has room for it). Signed out, or after a session ended, it renders
// nothing: there are no points to show and the bar's Connect button is the call to action. Each figure is named
// in text so points are never mistaken for each other or for USDC.

import { Shell, Sparkles } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/components/auth/auth-provider";
import { joinClassNames } from "@/lib/class-names";
import { POINTS_PILL_COPY } from "@/lib/interface-copy";
import { formatNumber } from "@/lib/number-format";
import { useImperialPoints, type ImperialPointsState } from "@/lib/session/use-imperial-points";

interface ImperialFigure {
  readonly visibleText: string;
  readonly accessibleText: string;
}

function imperialFigure(pointsState: ImperialPointsState): ImperialFigure {
  switch (pointsState.status) {
    case "loaded": {
      const formattedPoints = formatNumber(pointsState.points.seasonPoints);
      return {
        visibleText: formattedPoints,
        accessibleText: POINTS_PILL_COPY.imperialAccessible(formattedPoints),
      };
    }
    case "failed":
      return {
        visibleText: POINTS_PILL_COPY.notAvailable,
        accessibleText: POINTS_PILL_COPY.imperialUnavailableAccessible,
      };
    case "idle":
    case "loading":
      return {
        visibleText: POINTS_PILL_COPY.notAvailable,
        accessibleText: POINTS_PILL_COPY.imperialLoadingAccessible,
      };
  }
}

export interface PointsPillProps {
  readonly className?: string;
}

export function PointsPill({ className }: PointsPillProps) {
  const { session } = useAuth();
  const signedInWallet = session.status === "signed_in" ? session.wallet : null;
  const pointsState = useImperialPoints(signedInWallet);
  if (signedInWallet === null) {
    return null;
  }
  const imperial = imperialFigure(pointsState);
  return (
    <Link
      href="/rewards"
      aria-label={`${POINTS_PILL_COPY.linkLabel}. ${imperial.accessibleText}. ${POINTS_PILL_COPY.snibbuAccessible}.`}
      data-testid="points-pill"
      className={joinClassNames(
        "h-9 items-center gap-3 rounded-full border border-gold-600 bg-surface-raised px-3 text-caption text-ink transition-colors duration-150 hover:bg-surface-raised",
        className,
      )}
    >
      <span className="inline-flex items-center gap-1.5">
        <Sparkles aria-hidden="true" className="size-3.5" strokeWidth={2} />
        <span className="text-ink-muted">{POINTS_PILL_COPY.imperialShortLabel}</span>
        <span className="font-semibold" data-testid="points-pill-imperial">
          {imperial.visibleText}
        </span>
        <span className="text-ink-muted">{POINTS_PILL_COPY.pointsUnit}</span>
      </span>
      <span aria-hidden="true" className="h-4 w-px bg-gold-line" />
      <span className="inline-flex items-center gap-1.5">
        <Shell aria-hidden="true" className="size-3.5" strokeWidth={2} />
        <span className="text-ink-muted">{POINTS_PILL_COPY.snibbuShortLabel}</span>
        <span className="font-semibold">{POINTS_PILL_COPY.snibbuNotLive}</span>
      </span>
    </Link>
  );
}
