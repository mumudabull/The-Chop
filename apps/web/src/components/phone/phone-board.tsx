// File: apps/web/src/components/phone/phone-board.tsx
// Purpose: the Board's gold phone layout below 1024px (design brief sections 2 and 4). Signed out it leads
// with the ConnectCard, then the CRAB SEASON promo, then the CHOP Index card and the Markets list; signed
// in, the CHOP Index card takes the ConnectCard's place. The page heading is kept for screen readers and
// the shell audit, because the brief's design shows the app icon instead of a visible title. Rendered on
// the server from the same CHOP snapshot as the desktop Board; only the session switch runs in the browser.

import { PhoneBoardHero } from "@/components/board-hero";
import { ChopGradeScale } from "@/components/chop-index/chop-grade-scale";
import { newestReadingDayStart } from "@/components/chop-index/chop-market-grades";
import { ErrorState } from "@/components/ui/error-state";
import type { ChopIndexSnapshot } from "@/lib/chop-index/chop-index-snapshot";
import { CHOP_INDEX_COPY } from "@/lib/interface-copy";
import { BOARD_MARKETS_ANCHOR } from "@/lib/navigation";
import { ChopIndexCard } from "./chop-index-card";
import { ConnectCard } from "./connect-card";
import { PhoneMarketList } from "./phone-market-list";
import { PromoCard } from "./promo-card";
import { SessionSwitch } from "./session-switch";

export interface PhoneBoardProps {
  readonly snapshot: ChopIndexSnapshot;
}

export function PhoneBoard({ snapshot }: PhoneBoardProps) {
  const hasAnyReading = newestReadingDayStart(snapshot.markets) !== null;
  const chopIndexCard = <ChopIndexCard headline={snapshot.headline} baskets={snapshot.baskets} />;
  return (
    <div className="flex flex-col gap-5 lg:hidden">
      <PhoneBoardHero />
      <SessionSwitch signedOut={<ConnectCard />} signedIn={chopIndexCard} />
      <PromoCard />
      {hasAnyReading ? (
        <PhoneMarketList
          markets={snapshot.markets}
          computedAtUnixSeconds={snapshot.computedAtUnixSeconds}
          leadingContent={<SessionSwitch signedOut={chopIndexCard} signedIn={null} />}
        />
      ) : (
        <section
          id={BOARD_MARKETS_ANCHOR}
          className="scroll-mt-24 rounded-phone-card border-[1.5px] border-gold-line bg-surface shadow-phone-card"
        >
          <ErrorState
            title={CHOP_INDEX_COPY.unavailableTitle}
            description={CHOP_INDEX_COPY.unavailableDescription}
            headingLevel={2}
          />
        </section>
      )}
      <ChopGradeScale />
    </div>
  );
}
