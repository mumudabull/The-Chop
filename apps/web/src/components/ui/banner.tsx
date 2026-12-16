// File: apps/web/src/components/ui/banner.tsx
// Purpose: inline status banner (stale price, market closed, halted, data unavailable, order refused).
// White surface with a 3px left border: ink-muted for info and notices, ink with bold title for critical
// states (passdown 2.3). Regime colours are never used here, because they describe markets, not risk.

import { CircleAlert, Info, OctagonAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { joinClassNames } from "@/lib/class-names";

export type BannerTone = "info" | "notice" | "critical";

export interface BannerProps {
  readonly tone: BannerTone;
  readonly title: string;
  readonly children?: ReactNode;
  /** Optional action, for example a Retry button. */
  readonly action?: ReactNode;
  /**
   * Announce the banner to screen readers when it appears. Use for banners that arrive after load
   * (prices going stale, an order refusal); leave false for banners present on first render.
   */
  readonly isLiveAnnouncement?: boolean;
  /**
   * Where the action sits. "responsive" (default) puts it beside the text from the md breakpoint up;
   * "below" always stacks it under the text, for banners inside narrow columns such as the order ticket,
   * where the viewport is wide but the container is not.
   */
  readonly actionPlacement?: "responsive" | "below";
  readonly className?: string;
}

interface BannerToneStyle {
  readonly icon: LucideIcon;
  readonly borderClassName: string;
  readonly titleClassName: string;
}

const BANNER_TONE_STYLES: Readonly<Record<BannerTone, BannerToneStyle>> = {
  info: { icon: Info, borderClassName: "border-l-ink-muted", titleClassName: "font-medium" },
  notice: {
    icon: CircleAlert,
    borderClassName: "border-l-ink-muted",
    titleClassName: "font-medium",
  },
  critical: {
    icon: OctagonAlert,
    borderClassName: "border-l-ink",
    titleClassName: "font-semibold",
  },
};

export function Banner({
  tone,
  title,
  children,
  action,
  isLiveAnnouncement = false,
  actionPlacement = "responsive",
  className,
}: BannerProps) {
  const toneStyle = BANNER_TONE_STYLES[tone];
  const ToneIcon = toneStyle.icon;
  // Critical banners interrupt (alert); others wait politely (status).
  const liveRole = isLiveAnnouncement ? (tone === "critical" ? "alert" : "status") : undefined;
  return (
    <div
      role={liveRole}
      className={joinClassNames(
        "flex flex-col gap-3 rounded-card border border-l-[3px] border-hairline bg-surface px-4 py-3",
        actionPlacement === "responsive"
          ? "md:flex-row md:items-start md:justify-between"
          : undefined,
        toneStyle.borderClassName,
        className,
      )}
    >
      <div className="flex items-start gap-2">
        <ToneIcon
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-ink"
          strokeWidth={1.75}
        />
        <div className="flex flex-col gap-0.5 text-body">
          <p className={joinClassNames("text-ink", toneStyle.titleClassName)}>{title}</p>
          {children !== undefined ? <div className="text-ink-muted">{children}</div> : null}
        </div>
      </div>
      {action !== undefined ? (
        <div
          className={joinClassNames(
            "shrink-0 pl-6",
            actionPlacement === "responsive" ? "md:pl-0" : undefined,
          )}
        >
          {action}
        </div>
      ) : null}
    </div>
  );
}
