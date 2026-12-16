"use client";

// File: apps/web/src/components/rewards/rewards-overview.tsx
// Purpose: the Rewards screen (gold desktop pass of 2026-12-15; passdown 2.4 d). Two point balances side by side,
// each labelled with whose it is: Imperial Points, read live from Imperial for the signed-in wallet through
// chop-api, and Snibbu Points, shown as coming soon with no number because nothing is counted yet. Below them,
// Imperial's published earning rules and rank ladder (quoted with the read date and a source link, never applied
// to the user's figure), and the Earn teaser that matches the greyed-out Earn link in the navigation. On desktop
// the two balances sit in one row, like the stat cards on Imperial's own Points page; on phones they stack.

import { Clock, Coins, ExternalLink, RotateCw, Shell, Sparkles, Wallet } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Skeleton } from "@/components/ui/skeleton";
import {
  CONNECT_COPY,
  POINTS_PILL_COPY,
  REWARDS_COPY,
  SESSION_COPY,
  SHELL_COPY,
} from "@/lib/interface-copy";
import { formatNumber } from "@/lib/number-format";
import {
  formatBoostMultiplier,
  IMPERIAL_POINTS_DOCS_URL,
  IMPERIAL_RANKS,
} from "@/lib/rewards/imperial-points-rules";
import { useImperialPoints, type ImperialPointsState } from "@/lib/session/use-imperial-points";

/** Card frame shared by the two balances: white on the cream page, gold hairline, 24px padding. */
const BALANCE_CARD_CLASS_NAME = "flex flex-col gap-4 rounded-card border bg-surface p-6";

function OwnerKicker({ owner }: { readonly owner: string }) {
  return <p className="text-caption font-semibold text-ink-muted">{owner}</p>;
}

/** The big figure row: number and unit, or a stand-in while there is no number. */
function BalanceFigure({ children }: { readonly children: ReactNode }) {
  return <div className="flex min-h-10 items-baseline gap-2">{children}</div>;
}

interface ImperialPointsBodyProps {
  readonly pointsState: ImperialPointsState;
  readonly onRetry: () => void;
}

function ImperialPointsBody({ pointsState, onRetry }: ImperialPointsBodyProps) {
  switch (pointsState.status) {
    case "idle":
    case "loading":
      return (
        <div role="status" className="flex flex-col gap-2">
          <Skeleton className="h-10 w-40" />
          <span className="sr-only">{REWARDS_COPY.imperialLoading}</span>
        </div>
      );
    case "failed":
      return (
        <div className="flex flex-col items-start gap-3">
          <p className="text-body text-ink" role="status">
            {REWARDS_COPY.imperialUnavailable}
          </p>
          <Button variant="secondary" leadingIcon={RotateCw} onClick={onRetry}>
            {REWARDS_COPY.imperialRetry}
          </Button>
        </div>
      );
    case "loaded": {
      const { points } = pointsState;
      if (points.seasonName === null) {
        return <p className="text-body text-ink">{REWARDS_COPY.imperialNoSeason}</p>;
      }
      return (
        <div className="flex flex-col gap-1">
          <BalanceFigure>
            <span className="text-display text-ink" data-testid="rewards-imperial-points">
              {formatNumber(points.seasonPoints)}
            </span>
            <span className="text-body text-ink-muted">{POINTS_PILL_COPY.pointsUnit}</span>
          </BalanceFigure>
          <p className="text-caption text-ink-muted">
            {REWARDS_COPY.imperialSeasonCaption(points.seasonName)}
          </p>
        </div>
      );
    }
  }
}

function ImperialPointsCard() {
  const { session, openConnect, reopenExpiredSheet } = useAuth();
  const [refreshNumber, setRefreshNumber] = useState(0);
  const signedInWallet = session.status === "signed_in" ? session.wallet : null;
  const pointsState = useImperialPoints(signedInWallet, refreshNumber);

  return (
    <section aria-labelledby="rewards-imperial-heading" className={BALANCE_CARD_CLASS_NAME}>
      <header className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <OwnerKicker owner={REWARDS_COPY.imperialOwner} />
          <h2 id="rewards-imperial-heading" className="flex items-center gap-2 text-title">
            <Sparkles aria-hidden="true" className="size-5 text-accent" strokeWidth={1.75} />
            {REWARDS_COPY.imperialTitle}
          </h2>
        </div>
      </header>

      {session.status === "signed_out" ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-body text-ink-muted">{REWARDS_COPY.imperialSignedOut}</p>
          <Button leadingIcon={Wallet} onClick={openConnect}>
            {CONNECT_COPY.connectWallet}
          </Button>
        </div>
      ) : session.status === "expired" ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-body text-ink-muted">{REWARDS_COPY.imperialSignedOut}</p>
          <Button variant="secondary" leadingIcon={RotateCw} onClick={reopenExpiredSheet}>
            {SESSION_COPY.signInAgain}
          </Button>
        </div>
      ) : (
        <ImperialPointsBody
          pointsState={pointsState}
          onRetry={() => {
            setRefreshNumber((currentNumber) => currentNumber + 1);
          }}
        />
      )}

      <div className="mt-auto flex flex-col gap-1 border-t pt-4">
        <p className="flex items-start gap-2 text-caption text-ink-muted">
          <Clock aria-hidden="true" className="mt-px size-3.5 shrink-0" strokeWidth={1.75} />
          {REWARDS_COPY.imperialCreditNote}
        </p>
        {signedInWallet !== null ? (
          <p className="text-caption text-ink-muted">{REWARDS_COPY.imperialSourceNote}</p>
        ) : null}
      </div>
    </section>
  );
}

function SnibbuPointsCard() {
  return (
    <section aria-labelledby="rewards-snibbu-heading" className={BALANCE_CARD_CLASS_NAME}>
      <header className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <OwnerKicker owner={REWARDS_COPY.snibbuOwner} />
          <h2 id="rewards-snibbu-heading" className="flex items-center gap-2 text-title">
            <Shell aria-hidden="true" className="size-5 text-accent" strokeWidth={1.75} />
            {REWARDS_COPY.snibbuTitle}
          </h2>
        </div>
        <Chip className="border-gold-600 bg-surface-raised">{REWARDS_COPY.snibbuComingSoon}</Chip>
      </header>
      <p className="text-body text-ink-muted">{REWARDS_COPY.snibbuDescription}</p>
      <div className="mt-auto border-t pt-4">
        <p className="text-caption text-ink-muted">{REWARDS_COPY.snibbuPointsFooter}</p>
      </div>
    </section>
  );
}

function ImperialRulesSection() {
  return (
    <section
      aria-labelledby="rewards-imperial-rules-heading"
      className="grid gap-6 rounded-card border bg-surface p-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
    >
      <div className="flex flex-col gap-4">
        <h2 id="rewards-imperial-rules-heading" className="text-heading">
          {REWARDS_COPY.howImperialHeading}
        </h2>
        <ul className="flex flex-col gap-3">
          {REWARDS_COPY.imperialFacts.map((fact) => (
            <li key={fact} className="flex items-start gap-2 text-body text-ink">
              <span
                aria-hidden="true"
                className="mt-2 size-1.5 shrink-0 rounded-full bg-surface-raised0"
              />
              {fact}
            </li>
          ))}
        </ul>
        <p className="text-caption text-ink-muted">
          {REWARDS_COPY.howImperialSource}{" "}
          <a
            href={IMPERIAL_POINTS_DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-accent underline-offset-4 hover:underline"
          >
            {REWARDS_COPY.howImperialSourceLink}
            <ExternalLink aria-hidden="true" className="size-3" strokeWidth={1.75} />
            <span className="sr-only"> {SHELL_COPY.opensInNewTab}</span>
          </a>
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-heading">{REWARDS_COPY.ranksHeading}</h3>
        <table className="w-full text-table">
          <thead>
            <tr className="border-b text-left text-caption text-ink-muted">
              <th scope="col" className="py-2 font-medium">
                {REWARDS_COPY.rankColumn}
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                {REWARDS_COPY.seasonPointsColumn}
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                {REWARDS_COPY.boostColumn}
              </th>
            </tr>
          </thead>
          <tbody>
            {IMPERIAL_RANKS.map((rank) => (
              <tr key={rank.name} className="border-b last:border-b-0">
                <th scope="row" className="py-2 text-left font-medium text-ink">
                  {rank.name}
                </th>
                <td className="py-2 text-right text-ink">
                  {formatNumber(rank.seasonPointsThreshold)}
                </td>
                <td className="py-2 text-right text-ink-muted">
                  {rank.boostMultiplier === 0
                    ? REWARDS_COPY.noBoost
                    : formatBoostMultiplier(rank.boostMultiplier)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function EarnTeaser() {
  return (
    <section
      aria-labelledby="rewards-earn-heading"
      className="flex flex-col gap-3 rounded-card border border-dashed border-gold-line bg-surface-raised p-6 md:flex-row md:items-center md:justify-between"
    >
      <div className="flex items-start gap-3">
        <Coins
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-ink-muted"
          strokeWidth={1.75}
        />
        <div className="flex flex-col gap-1">
          <h2 id="rewards-earn-heading" className="text-heading text-ink">
            {REWARDS_COPY.earnHeading}
          </h2>
          <p className="text-body text-ink-muted">{REWARDS_COPY.earnDescription}</p>
        </div>
      </div>
      <Chip className="self-start border-ink-muted md:self-center">
        {REWARDS_COPY.snibbuComingSoon}
      </Chip>
    </section>
  );
}

export function RewardsOverview() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-title">{REWARDS_COPY.title}</h1>
        <p className="max-w-3xl text-body text-ink-muted">{REWARDS_COPY.introduction}</p>
      </header>
      <div className="grid gap-6 lg:grid-cols-2">
        <ImperialPointsCard />
        <SnibbuPointsCard />
      </div>
      <ImperialRulesSection />
      <EarnTeaser />
    </div>
  );
}
