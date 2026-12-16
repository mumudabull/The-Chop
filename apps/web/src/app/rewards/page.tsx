// File: apps/web/src/app/rewards/page.tsx
// Purpose: /rewards route. Shows the Rewards screen: Imperial Points (live from Imperial for the signed-in wallet)
// beside Snibbu Points (coming soon, no number), Imperial's published earning rules, and the Earn teaser. Nothing
// here shows a contract address, a promised value or a leaderboard.

import type { Metadata } from "next";
import { PageContainer } from "@/components/page-frame";
import { RewardsOverview } from "@/components/rewards/rewards-overview";
import { REWARDS_COPY } from "@/lib/interface-copy";

export const metadata: Metadata = { title: REWARDS_COPY.title };

export default function RewardsPage() {
  return (
    <PageContainer>
      <RewardsOverview />
    </PageContainer>
  );
}
