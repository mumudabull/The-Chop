// File: apps/web/src/components/chop-index/chop-market-grades.tsx
// Purpose: ChopMarketGrades, one row per CHOP Index market with its grade, score and 30-day sparkline,
// regime badge and streak, 14-day move, today's live preview and a Trade link (passdown 2.4 a). A table
// from 768px; stacked cards on phones with 44px touch targets. Mark price, 24h change and funding join
// these rows when the Board reads live prices from chop-api (T9). A market without a reading keeps its
// row and says why, so a gap is never hidden.

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ChopMarketReading, ChopMarketResult } from "@/lib/chop-index/chop-market-reading";
import { closeTimeOfDay } from "@/lib/chop-index/daily-candles";
import { getButtonClassNames } from "@/components/ui/button";
import { NumberText, PercentText } from "@/components/ui/number-text";
import { RegimeBadge } from "@/components/ui/regime-badge";
import { CHOP_INDEX_COPY } from "@/lib/interface-copy";
import { buildTradePath } from "@/lib/navigation";
import { TIME_LOCALE, UTC_TIME_ZONE } from "@/lib/time-format";
import { ChopGradeMark } from "./chop-grade-mark";
import { ChopScoreSparkline } from "./chop-score-sparkline";

export interface ChopMarketGradesProps {
  readonly markets: readonly ChopMarketResult[];
  /** Day start of the newest finished reading across markets; rows from an older close show their date. */
  readonly newestDayStartUnixSeconds: number | null;
}

function marketOf(result: ChopMarketResult) {
  return result.status === "ready" ? result.reading.market : result.market;
}

/** "Dec 12": month and day of a 00:00 UTC close, short enough to sit under the market name. */
const CLOSE_DATE_FORMAT = new Intl.DateTimeFormat(TIME_LOCALE, {
  month: "short",
  day: "numeric",
  timeZone: UTC_TIME_ZONE,
});

/** Date of the close that finished the candle starting at dayStartUnixSeconds (the next UTC day). */
function formatCloseDate(dayStartUnixSeconds: number): string {
  return CLOSE_DATE_FORMAT.format(new Date(closeTimeOfDay(dayStartUnixSeconds) * 1000));
}

function MarketName({
  result,
  newestDayStartUnixSeconds,
}: {
  readonly result: ChopMarketResult;
  readonly newestDayStartUnixSeconds: number | null;
}) {
  const market = marketOf(result);
  const readingDay =
    result.status === "ready" ? result.reading.latestDay.dayStartUnixSeconds : null;
  const isOlderClose =
    readingDay !== null &&
    newestDayStartUnixSeconds !== null &&
    readingDay < newestDayStartUnixSeconds;
  return (
    <div className="flex flex-col">
      <span className="text-body font-semibold">{market.symbol}</span>
      <span className="text-caption whitespace-nowrap text-ink-muted">
        {market.displayName}
        {isOlderClose ? ` · ${formatCloseDate(readingDay)} close` : null}
      </span>
    </div>
  );
}

function StreakText({ reading }: { readonly reading: ChopMarketReading }) {
  const { streakDays, streakReachesHistoryStart } = reading.latestDay;
  return (
    <span className="text-caption whitespace-nowrap text-ink-muted tabular-nums">
      day {streakDays}
      {streakReachesHistoryStart ? CHOP_INDEX_COPY.streakApproximateSuffix : null}
    </span>
  );
}

function RegimeCell({ reading }: { readonly reading: ChopMarketReading }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <RegimeBadge
        regime={reading.latestDay.regime}
        showSummary={reading.latestDay.regime === "dodo"}
      />
      <StreakText reading={reading} />
    </span>
  );
}

function PreviewCell({ reading }: { readonly reading: ChopMarketReading }) {
  if (reading.preview === null) {
    return (
      <span className="text-caption text-ink-muted">{CHOP_INDEX_COPY.previewNotAvailable}</span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 text-ink-muted">
      <span className="font-medium text-ink">{reading.preview.grade}</span>
      <NumberText value={reading.preview.score} minimumFractionDigits={1} />
    </span>
  );
}

function TradeLink({ symbol }: { readonly symbol: string }) {
  return (
    <Link
      href={buildTradePath(symbol)}
      className={getButtonClassNames("secondary", "compact")}
      aria-label={`${CHOP_INDEX_COPY.tradeAction} ${symbol}`}
    >
      {CHOP_INDEX_COPY.tradeAction}
      <ArrowRight aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
    </Link>
  );
}

function scoresOf(reading: ChopMarketReading): (number | null)[] {
  return reading.historyDays.map((historyDay) => historyDay.score);
}

/** Table layout, 768px and up. */
function MarketGradesTable({ markets, newestDayStartUnixSeconds }: ChopMarketGradesProps) {
  return (
    <div className="relative hidden overflow-x-auto rounded-card border bg-surface md:block">
      <table className="w-full text-table">
        <thead>
          <tr className="border-b text-left text-caption whitespace-nowrap text-ink-muted">
            <th scope="col" className="px-3 py-2 font-medium">
              {CHOP_INDEX_COPY.marketColumn}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              {CHOP_INDEX_COPY.gradeColumn}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              {CHOP_INDEX_COPY.scoreColumn}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              {CHOP_INDEX_COPY.regimeColumn}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              {CHOP_INDEX_COPY.moveColumn}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              {CHOP_INDEX_COPY.previewColumn}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              <span className="sr-only">{CHOP_INDEX_COPY.tradeColumn}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {markets.map((result) => {
            const market = marketOf(result);
            return (
              <tr key={market.symbol} className="border-b last:border-b-0">
                <th scope="row" className="px-3 py-3 text-left font-normal">
                  <MarketName
                    result={result}
                    newestDayStartUnixSeconds={newestDayStartUnixSeconds}
                  />
                </th>
                {result.status === "ready" ? (
                  <>
                    <td className="px-3 py-3">
                      <ChopGradeMark grade={result.reading.latestDay.grade} />
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex items-center gap-3">
                        <NumberText
                          value={result.reading.latestDay.score}
                          minimumFractionDigits={1}
                          className="w-10 text-right"
                        />
                        <ChopScoreSparkline scores={scoresOf(result.reading)} />
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <RegimeCell reading={result.reading} />
                    </td>
                    <td className="px-3 py-3 text-right">
                      <PercentText
                        value={result.reading.latestDay.fourteenDayMovePercent}
                        fractionDigits={1}
                        isSigned
                      />
                    </td>
                    <td className="px-3 py-3">
                      <PreviewCell reading={result.reading} />
                    </td>
                  </>
                ) : (
                  <td colSpan={5} className="px-3 py-3 text-ink-muted">
                    <span className="font-medium text-ink">
                      {CHOP_INDEX_COPY.marketUnavailable}.
                    </span>{" "}
                    {result.reason}
                  </td>
                )}
                <td className="px-3 py-3 text-right">
                  <TradeLink symbol={market.symbol} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Card layout below 768px. */
function MarketGradeCards({ markets, newestDayStartUnixSeconds }: ChopMarketGradesProps) {
  return (
    <ul className="flex flex-col gap-3 md:hidden">
      {markets.map((result) => {
        const market = marketOf(result);
        return (
          <li
            key={market.symbol}
            className="flex flex-col gap-3 rounded-card border bg-surface p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <MarketName result={result} newestDayStartUnixSeconds={newestDayStartUnixSeconds} />
              {result.status === "ready" ? (
                <ChopGradeMark grade={result.reading.latestDay.grade} showName />
              ) : null}
            </div>
            {result.status === "ready" ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-title">
                    <NumberText value={result.reading.latestDay.score} minimumFractionDigits={1} />
                  </span>
                  <ChopScoreSparkline scores={scoresOf(result.reading)} />
                </div>
                <RegimeCell reading={result.reading} />
                <dl className="grid grid-cols-2 gap-2 text-caption">
                  <div className="flex flex-col">
                    <dt className="text-ink-muted">{CHOP_INDEX_COPY.moveColumn}</dt>
                    <dd className="text-body">
                      <PercentText
                        value={result.reading.latestDay.fourteenDayMovePercent}
                        fractionDigits={1}
                        isSigned
                      />
                    </dd>
                  </div>
                  <div className="flex flex-col">
                    <dt className="text-ink-muted">{CHOP_INDEX_COPY.previewColumn}</dt>
                    <dd className="text-body">
                      <PreviewCell reading={result.reading} />
                    </dd>
                  </div>
                </dl>
              </>
            ) : (
              <p className="text-body text-ink-muted">
                <span className="font-medium text-ink">{CHOP_INDEX_COPY.marketUnavailable}.</span>{" "}
                {result.reason}
              </p>
            )}
            <TradeLink symbol={market.symbol} />
          </li>
        );
      })}
    </ul>
  );
}

export function ChopMarketGrades(props: ChopMarketGradesProps) {
  return (
    <>
      <MarketGradesTable {...props} />
      <MarketGradeCards {...props} />
    </>
  );
}

/** Day key of the newest finished reading among ready markets, or null when none is ready. */
export function newestReadingDayStart(markets: readonly ChopMarketResult[]): number | null {
  let newestDayStart: number | null = null;
  for (const result of markets) {
    if (result.status === "ready") {
      const dayStart = result.reading.latestDay.dayStartUnixSeconds;
      newestDayStart = newestDayStart === null ? dayStart : Math.max(newestDayStart, dayStart);
    }
  }
  return newestDayStart;
}
