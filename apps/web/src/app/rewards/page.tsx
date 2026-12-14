// File: apps/web/src/app/rewards/page.tsx
// Purpose: /rewards route placeholder. The Rewards screen (Imperial Points and Shell Points kept separate,
// staking preview) is the R-track and waits on owner decisions (passdown 2.10 item 6); nothing here shows
// points, tiers or a contract address.

import type { Metadata } from "next";
import { CHOP_ART } from "@/components/chop-grade/art";
import { ChopArt } from "@/components/chop-grade/chop-art";
import { RoutePlaceholder } from "@/components/page-frame";
import { PLACEHOLDER_COPY } from "@/lib/interface-copy";

export const metadata: Metadata = { title: PLACEHOLDER_COPY.rewardsTitle };

export default function RewardsPage() {
  return (
    <RoutePlaceholder
      title={PLACEHOLDER_COPY.rewardsTitle}
      description={PLACEHOLDER_COPY.rewardsDescription}
    >
      <ChopArt piece={CHOP_ART.coffee} className="mx-auto h-auto w-full max-w-xs" sizes="320px" />
    </RoutePlaceholder>
  );
}
