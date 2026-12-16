// File: apps/web/src/components/board-hero.tsx
// Purpose: the Board's opening section (snibbu.fun pass of 2026-12-16). Desktop: the page heading, the
// description and two actions on the left, the 3D Snibbu on the right, and three plain highlights below.
// Phone: a compact stage above a shorter heading, so the Connect card stays near the top. The 3D stage falls
// back to the 2D cast art when WebGL is unavailable. No numbers here: market data lives in the CHOP Index.

import Link from "next/link";
import { SnibbuArtFigure } from "@/components/art/snibbu-art";
import { SnibbuStage } from "@/components/art/snibbu-stage";
import { getButtonClassNames } from "@/components/ui/button";
import { BOARD_HERO_COPY } from "@/lib/interface-copy";
import { BOARD_CHOP_INDEX_ANCHOR, BOARD_REGIMES_ANCHOR } from "@/lib/navigation";

const STAGE_FALLBACK = (
  <SnibbuArtFigure
    art="bullsRunBearsSleep"
    sizes="(min-width: 1024px) 420px, 60vw"
    isAboveTheFold
    className="mx-auto max-w-80"
  />
);

export function BoardHero() {
  return (
    <section className="hidden flex-col gap-10 lg:flex" aria-labelledby="board-hero-title">
      <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_26rem] xl:grid-cols-[minmax(0,1fr)_30rem]">
        <div className="flex animate-rise-in flex-col gap-5">
          <p className="inline-flex items-center gap-2 self-start rounded-full border border-gold-line bg-surface px-3 py-1 text-caption font-medium text-accent">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
            {BOARD_HERO_COPY.kicker}
          </p>
          <h1
            id="board-hero-title"
            className="text-[clamp(3rem,6vw,5.5rem)] leading-[0.92] font-extrabold tracking-[-0.045em]"
          >
            {BOARD_HERO_COPY.title}
          </h1>
          <p className="max-w-xl text-[1.0625rem] leading-relaxed text-ink-muted">
            {BOARD_HERO_COPY.description}
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href={`#${BOARD_CHOP_INDEX_ANCHOR}`} className={getButtonClassNames("primary")}>
              {BOARD_HERO_COPY.chopIndexAction}
            </Link>
            <Link href={`#${BOARD_REGIMES_ANCHOR}`} className={getButtonClassNames("secondary")}>
              {BOARD_HERO_COPY.regimesAction}
            </Link>
          </div>
        </div>
        <SnibbuStage fallback={STAGE_FALLBACK} className="aspect-square w-full" />
      </div>

      <ul aria-label={BOARD_HERO_COPY.highlightsLabel} className="grid gap-3 md:grid-cols-3">
        {BOARD_HERO_COPY.highlights.map((highlight) => (
          <li
            key={highlight.title}
            className="flex flex-col gap-1 rounded-card border border-hairline bg-surface p-4 shadow-card"
          >
            <span className="font-[family-name:var(--font-display)] text-heading font-bold tracking-tight">
              {highlight.title}
            </span>
            <span className="text-body text-ink-muted">{highlight.description}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Phone layout: a compact 3D stage and the wordmark, above the Connect card. */
export function PhoneBoardHero() {
  return (
    <section
      aria-labelledby="phone-board-hero-title"
      className="flex flex-col items-center text-center"
    >
      <SnibbuStage fallback={STAGE_FALLBACK} className="-mb-6 aspect-[4/3] w-full max-w-80" />
      <p className="text-phone-meta font-bold text-accent">{BOARD_HERO_COPY.kicker}</p>
      <h1
        id="phone-board-hero-title"
        className="text-[2.75rem] leading-none font-extrabold tracking-[-0.045em]"
      >
        {BOARD_HERO_COPY.title}
      </h1>
    </section>
  );
}
