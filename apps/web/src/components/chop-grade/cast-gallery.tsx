// File: apps/web/src/components/chop-grade/cast-gallery.tsx
// Purpose: the rest of the Snibbu art pack, under the grade. Chart-like drawings are captioned so they
// cannot be read as live prices. Archive 019 is not included.

import { CHOP_ART, type ArtPiece } from "./art";
import { ChopArt } from "./chop-art";
import { CHOP_GRADE_COPY } from "./copy";

const GALLERY: readonly { readonly piece: ArtPiece; readonly caption: string }[] = [
  { piece: CHOP_ART.snibbuStamp, caption: "Snibbu" },
  { piece: CHOP_ART.snibbuWatching, caption: "Snibbu with Mumu and Bobo" },
  { piece: CHOP_ART.mumuHead, caption: "Mumu" },
  { piece: CHOP_ART.boboFace, caption: "Bobo" },
  { piece: CHOP_ART.boboAlt, caption: "Bobo" },
  { piece: CHOP_ART.dodoSuit, caption: "Dodo" },
  { piece: CHOP_ART.dodoAlt, caption: "Dodo" },
  { piece: CHOP_ART.trio, caption: "Mumu, Bobo, and Dodo" },
];

export function CastGallery() {
  return (
    <section aria-labelledby="chop-cast-heading" className="flex min-w-0 flex-col gap-6">
      <h2 id="chop-cast-heading" className="text-title">
        {CHOP_GRADE_COPY.moreCastHeading}
      </h2>
      <figure className="overflow-hidden rounded-card border bg-canvas">
        <ChopArt piece={CHOP_ART.lineup} className="mx-auto h-auto w-full max-w-md" sizes="28rem" />
        <figcaption className="px-4 py-3 text-caption text-ink-muted">
          Mumu, Dodo, Snibbu, and Bobo.
        </figcaption>
      </figure>

      <figure className="overflow-hidden rounded-card border bg-surface">
        <ChopArt
          piece={CHOP_ART.crabsWalkWide}
          className="h-auto w-full"
          sizes="(min-width: 1024px) 64rem, 100vw"
        />
        <figcaption className="px-4 py-3 text-caption text-ink-muted">
          {CHOP_GRADE_COPY.castArtCaption}
        </figcaption>
      </figure>

      <div className="grid gap-4 sm:grid-cols-2">
        <Framed piece={CHOP_ART.crabsWalk} caption={CHOP_GRADE_COPY.castArtCaption} />
        <Framed piece={CHOP_ART.beach} caption="Snibbu at the beach." />
      </div>

      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {GALLERY.map((item) => (
          <li key={item.piece.src} className="overflow-hidden rounded-card border bg-canvas">
            <ChopArt piece={item.piece} className="h-auto w-full" sizes="240px" />
            <p className="px-3 py-2 text-caption text-ink-muted">{item.caption}</p>
          </li>
        ))}
      </ul>

      <div className="grid gap-4 md:grid-cols-2">
        <Framed piece={CHOP_ART.marketMemes} caption="Market memes." />
        <Framed piece={CHOP_ART.castKey} caption="Market memes." />
      </div>
      <Framed piece={CHOP_ART.boboverse} caption="Boboverse." />
      <Framed piece={CHOP_ART.banner} caption={CHOP_GRADE_COPY.bannerCaption} />
    </section>
  );
}

function Framed({ piece, caption }: { readonly piece: ArtPiece; readonly caption: string }) {
  return (
    <figure className="overflow-hidden rounded-card border bg-surface">
      <ChopArt piece={piece} className="h-auto w-full" sizes="(min-width: 768px) 32rem, 100vw" />
      <figcaption className="px-4 py-3 text-caption text-ink-muted">{caption}</figcaption>
    </figure>
  );
}
