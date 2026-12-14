// File: apps/web/src/components/art/snibbu-art.tsx
// Purpose: the Snibbu art used across The Chop and the components that place it. Every piece comes from
// Snibbu's own X media archive (Drive: Market Memes / Snibbu art pack and profile folder), cropped and
// resized for the web; nothing is generated or redrawn. Art appears on explanatory and placeholder
// screens only. Passdown 2.3 keeps mascot illustrations off the order ticket, positions table and chart,
// so no component here is used on a trading screen. Images are framed by a hairline card border so the
// light page palette stays in charge, and next/image serves sized, lazily loaded copies.

import Image, { type StaticImageData } from "next/image";
import { joinClassNames } from "@/lib/class-names";
import snibbuAvatarImage from "@/assets/art/snibbu-avatar.png";
import snibbuBeachLoungerImage from "@/assets/art/snibbu-beach-lounger.jpg";
import snibbuSidewaysCrabbyImage from "@/assets/art/snibbu-sideways-crabby.jpg";
import snibbuStudySidewardsImage from "@/assets/art/snibbu-study-sidewards.jpg";

export type SnibbuArtName = "avatar" | "beachLounger" | "sidewaysCrabby" | "studySidewards";

interface SnibbuArtEntry {
  readonly image: StaticImageData;
  /** Describes the picture for screen readers; decorative placements pass an empty alt instead. */
  readonly alternativeText: string;
}

/** Catalog of art in the app. Sources: @snibbu_the_crab profile avatar and header, posts of 2024-11-14 and 2026-03-13. */
export const SNIBBU_ART: Readonly<Record<SnibbuArtName, SnibbuArtEntry>> = {
  avatar: {
    image: snibbuAvatarImage,
    alternativeText: "Snibbu the crab, grinning, with a sideways arrow behind him",
  },
  beachLounger: {
    image: snibbuBeachLoungerImage,
    alternativeText:
      "Snibbu the crab in sunglasses on a beach lounger with a drink, under an umbrella at sunset",
  },
  sidewaysCrabby: {
    image: snibbuSidewaysCrabbyImage,
    alternativeText:
      "A row of Snibbu crabs walking sideways along a flat run of candles, with two more parachuting in",
  },
  studySidewards: {
    image: snibbuStudySidewardsImage,
    alternativeText: "Snibbu the crab in a library reading a book titled Study Sidewards",
  },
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
  /** Rendered size in pixels; the 200px source covers up to 96px at 2x. */
  readonly size: 20 | 24 | 28 | 32 | 48 | 64 | 96;
  /** Decorative avatars beside the wordmark or a heading pass true so screen readers skip them. */
  readonly isDecorative?: boolean;
  readonly className?: string;
}

/** Snibbu's round profile avatar, the brand mark. */
export function SnibbuAvatar({ size, isDecorative = false, className }: SnibbuAvatarProps) {
  return (
    <Image
      src={SNIBBU_ART.avatar.image}
      alt={isDecorative ? "" : SNIBBU_ART.avatar.alternativeText}
      width={size}
      height={size}
      className={joinClassNames("shrink-0 rounded-full border", className)}
    />
  );
}
