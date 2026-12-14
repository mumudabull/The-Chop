// File: apps/web/src/app/transparency/page.tsx
// Purpose: /transparency skeleton (passdown 2.9 U1 and 1.4 item 7, adapted from Hermes' vault page). Market
// data rows are live from chop-api /health. Fees and the Shell Points ledger have no source yet (builder
// fee summary needs Imperial's builder code; the ledger needs Rewards), so those rows say so plainly
// instead of showing numbers. The custody statements are fixed facts about how The Chop works.

import type { Metadata } from "next";
import { Check } from "lucide-react";
import { CHOP_ART } from "@/components/chop-grade/art";
import { ChopArt } from "@/components/chop-grade/chop-art";
import { PageContainer } from "@/components/page-frame";
import { DetailRows, TransparencySection } from "@/components/transparency/detail-rows";
import { MarketDataPanel } from "@/components/transparency/market-data-panel";
import { TRANSPARENCY_COPY } from "@/lib/interface-copy";
import { TRANSPARENCY_MARKET_DATA_ANCHOR } from "@/lib/navigation";

export const metadata: Metadata = { title: TRANSPARENCY_COPY.title };

function NotLiveValue({ text }: { readonly text: string }) {
  return <span className="text-ink-muted">{text}</span>;
}

export default function TransparencyPage() {
  return (
    <PageContainer>
      <header className="flex flex-col gap-2">
        <h1 className="text-title">{TRANSPARENCY_COPY.title}</h1>
        <p className="max-w-2xl text-body text-ink-muted">{TRANSPARENCY_COPY.introduction}</p>
      </header>

      <ChopArt
        piece={CHOP_ART.weather}
        className="h-auto w-full max-w-xs rounded-card border"
        sizes="320px"
      />

      <TransparencySection
        id={TRANSPARENCY_MARKET_DATA_ANCHOR}
        heading={TRANSPARENCY_COPY.dataSourcesHeading}
        description={TRANSPARENCY_COPY.dataSourcesDescription}
      >
        <MarketDataPanel />
      </TransparencySection>

      <TransparencySection
        id="fees"
        heading={TRANSPARENCY_COPY.feesHeading}
        description={TRANSPARENCY_COPY.feesDescription}
      >
        <DetailRows
          rows={[
            {
              label: TRANSPARENCY_COPY.imperialFeeRow,
              value: <NotLiveValue text={TRANSPARENCY_COPY.feesNotLive} />,
            },
            {
              label: TRANSPARENCY_COPY.builderFeeRow,
              value: <NotLiveValue text={TRANSPARENCY_COPY.feesNotLive} />,
            },
            {
              label: TRANSPARENCY_COPY.builderFeesCollectedRow,
              value: <NotLiveValue text={TRANSPARENCY_COPY.feesNotLive} />,
            },
          ]}
        />
      </TransparencySection>

      <TransparencySection id="custody" heading={TRANSPARENCY_COPY.custodyHeading}>
        <ul className="flex flex-col gap-2 rounded-card border bg-surface p-3 md:p-4">
          {TRANSPARENCY_COPY.custodyStatements.map((statement) => (
            <li key={statement} className="flex items-start gap-2 text-body">
              <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
              <span>{statement}</span>
            </li>
          ))}
        </ul>
      </TransparencySection>

      <TransparencySection
        id="shell-points-ledger"
        heading={TRANSPARENCY_COPY.ledgerHeading}
        description={TRANSPARENCY_COPY.ledgerDescription}
      >
        <DetailRows
          rows={[
            {
              label: TRANSPARENCY_COPY.ledgerHeading,
              value: <NotLiveValue text={TRANSPARENCY_COPY.ledgerNotLive} />,
            },
          ]}
        />
      </TransparencySection>
    </PageContainer>
  );
}
