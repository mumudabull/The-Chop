// File: apps/web/src/components/art/snibbu-art.tsx
// Purpose: the Snibbu art used across The Chop and the components that place it. Every piece comes from
// the owner's Market Memes / Snibbu Drive archive, resized and compressed for the web; nothing is
// generated or redrawn. Art appears on explanatory and placeholder
// screens only. Passdown 2.3 keeps mascot illustrations off the order ticket, positions table and chart,
// so no component here is used on a trading screen. Images are framed by a hairline card border so the
// light page palette stays in charge, and next/image serves sized, lazily loaded copies. The regime
// portraits and the Snip Snap cutout are the round crops the gold phone design brief (2026-12-15) maps
// from gallery #026, #025, #022, #063 and #013; the phone shell's RegimePortrait badge also reads them.

import Image, { type StaticImageData } from "next/image";
import { joinClassNames } from "@/lib/class-names";
import type { RegimeLabel } from "@/lib/regimes";
import castBullsRunBearsSleepImage from "@/assets/art/cast-bulls-run-bears-sleep.webp";
import castSnipSnapImage from "@/assets/art/cast-snip-snap.webp";
import regimeBoboImage from "@/assets/art/regime-bobo.webp";
import regimeDodoImage from "@/assets/art/regime-dodo.webp";
import regimeMumuImage from "@/assets/art/regime-mumu.webp";
import snibbuCoffeeImage from "@/assets/art/snibbu-coffee.webp";
import snibbuCrabWeatherImage from "@/assets/art/snibbu-crab-weather.webp";
import snibbuLaptopImage from "@/assets/art/snibbu-laptop.webp";
import snibbuMascotImage from "@/assets/art/snibbu-mascot.webp";
import snibbuMeditatingImage from "@/assets/art/snibbu-meditating.webp";
import snibbuPfpImage from "@/assets/art/snibbu-pfp.webp";
import snibbuStudySidewardsImage from "@/assets/art/snibbu-study-sidewards.jpg";

export type SnibbuArtName =
  | "mascot"
  | "bullsRunBearsSleep"
  | "crabWeather"
  | "studySidewards"
  | "laptop"
  | "coffee"
  | "meditating"
  | "snibbuPfp"
  | "mumuPortrait"
  | "boboPortrait"
  | "dodoPortrait"
  | "castSnipSnap";

interface SnibbuArtEntry {
  readonly image: StaticImageData;
  /** Describes the picture for screen readers; decorative placements pass an empty alt instead. */
  readonly alternativeText: string;
}

/**
 * Catalog of art in the app, all from the Market Memes / Snibbu Drive archive. Archive numbers follow
 * the art audit that picked them: 077 mascot, 001 hero, 004 crab weather, 145 laptop, 528 coffee,
 * 142 meditating; Study Sidewards is the @snibbu_the_crab post of 2024-11-14. Regime portraits are
 * square crops of 026 (the canonical Snibbu PFP, 200px source), 025 Mumu, 022 Bobo and 063 Dodo; 013
 * is the Snip Snap cast cutout with a transparent background.
 * The hero keeps the caption drawn into the art, which names the ticker; no contract address appears.
 */
export const SNIBBU_ART: Readonly<Record<SnibbuArtName, SnibbuArtEntry>> = {
  mascot: {
    image: snibbuMascotImage,
    alternativeText: "Snibbu the crab in a suit, wearing glasses with candles on the lenses",
  },
  bullsRunBearsSleep: {
    image: castBullsRunBearsSleepImage,
    alternativeText:
      "Mumu the bull running up a green line, Bobo the bear asleep on a red line, and Snibbu walking sideways. Caption: Bulls run. Bears sleep. Crabs walk. $SNIBBU",
  },
  crabWeather: {
    image: snibbuCrabWeatherImage,
    alternativeText:
      "Snibbu as a television weather presenter in front of a map of sideways arrows. Caption: Nothing moving? Perfect. Crab weather.",
  },
  studySidewards: {
    image: snibbuStudySidewardsImage,
    alternativeText: "Snibbu the crab in a library reading a book titled Study Sidewards",
  },
  laptop: {
    image: snibbuLaptopImage,
    alternativeText: "Snibbu the crab working at a laptop",
  },
  coffee: {
    image: snibbuCoffeeImage,
    alternativeText: "Snibbu the crab resting his head on a claw beside a cup of coffee",
  },
  meditating: {
    image: snibbuMeditatingImage,
    alternativeText: "Snibbu the crab sitting cross-legged, meditating beside a stick of incense",
  },
  snibbuPfp: {
    image: snibbuPfpImage,
    alternativeText: "Snibbu the crab, yellow, with both claws raised and a wide open mouth",
  },
  mumuPortrait: {
    image: regimeMumuImage,
    alternativeText: "Mumu the bull in a suit and red tie",
  },
  boboPortrait: {
    image: regimeBoboImage,
    alternativeText: "Bobo the bear in a red shirt",
  },
  dodoPortrait: {
    image: regimeDodoImage,
    alternativeText: "Dodo, a dark bird with a red bill",
  },
  castSnipSnap: {
    image: castSnipSnapImage,
    alternativeText:
      "Snibbu between Mumu and Bobo, pinching each one by the nose. Captions: snip, snap",
  },
};

/** The badge art for each regime's mascot, used by the regime legend and the phone regime badges. */
export const REGIME_MASCOT_ART: Readonly<Record<RegimeLabel, SnibbuArtName>> = {
  snibbu: "snibbuPfp",
  mumu: "mumuPortrait",
  bobo: "boboPortrait",
  dodo: "dodoPortrait",
};

export interface SnibbuArtFigureProps {
  readonly art: SnibbuArtName;
  /** Rendered width range in CSS, used to pick the image size the browser downloads. */
  readonly sizes: string;
  /** Short caption under the picture. Omit for none. */
  readonly caption?: string;
  /** Loads eagerly with high priority; only for art visible on first paint. */
  readonly isAboveTheFold?: boolean;
  readonly className?: string;
  readonly imageClassName?: string;
}

/** A framed piece of art with optional caption. The image fills the frame width at its own aspect ratio. */
export function SnibbuArtFigure({
  art,
  sizes,
  caption,
  isAboveTheFold = false,
  className,
  imageClassName,
}: SnibbuArtFigureProps) {
  const artEntry = SNIBBU_ART[art];
  return (
    <figure className={joinClassNames("flex flex-col gap-2", className)}>
      <div className="overflow-hidden rounded-card border bg-surface">
        <Image
          src={artEntry.image}
          alt={artEntry.alternativeText}
          sizes={sizes}
          placeholder="blur"
          preload={isAboveTheFold}
          className={joinClassNames("h-auto w-full", imageClassName)}
        />
      </div>
      {caption !== undefined ? (
        <figcaption className="text-caption text-ink-muted">{caption}</figcaption>
      ) : null}
    </figure>
  );
}

export interface SnibbuAvatarProps {
  /** Rendered size in pixels; the 512px mascot source covers every size here at 2x. */
  readonly size: 20 | 24 | 28 | 32 | 40 | 48 | 64 | 96;
  /** Which piece to show in the round frame. Defaults to the Snibbu mascot, the brand mark. */
  readonly art?: SnibbuArtName;
  /** Decorative avatars beside the wordmark or a heading pass true so screen readers skip them. */
  readonly isDecorative?: boolean;
  readonly className?: string;
}

/**
 * A round badge of a cast member, by default the Snibbu mascot used as the brand mark. The image is
 * cropped to a circle with object-cover, so non-square art keeps its proportions.
 */
export function SnibbuAvatar({
  size,
  art = "mascot",
  isDecorative = false,
  className,
}: SnibbuAvatarProps) {
  const artEntry = SNIBBU_ART[art];
  return (
    <Image
      src={artEntry.image}
      alt={isDecorative ? "" : artEntry.alternativeText}
      width={size}
      height={size}
      // Inline size: next/image keeps the source aspect ratio otherwise, and the circle needs a square box.
      style={{ width: size, height: size }}
      className={joinClassNames("shrink-0 rounded-full border bg-surface object-cover", className)}
    />
  );
}
