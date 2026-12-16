// File: apps/web/src/components/phone/promo-card.tsx
// Purpose: PromoCard, the CRAB SEASON slot of the gold phone Board (design brief section 2, open choice 5):
// a 150px gold card with an ink NEW tag, the two-word title (the second word white with an ink outline),
// one line about the regimes and the Snip Snap cast art bleeding off the right edge. The whole card links
// to the regime explainer on the Board. The art is decorative because the link text already says where it
// goes.

import Image from "next/image";
import Link from "next/link";
import { SNIBBU_ART } from "@/components/art/snibbu-art";
import { PHONE_BOARD_COPY } from "@/lib/interface-copy";
import { BOARD_REGIMES_ANCHOR } from "@/lib/navigation";

export function PromoCard() {
  return (
    <Link
      href={`#${BOARD_REGIMES_ANCHOR}`}
      className="phone-promo-card relative isolate flex h-[9.375rem] overflow-hidden rounded-phone-card border-[1.5px] border-gold-600 shadow-phone-card"
    >
      <div className="relative z-10 flex w-[54%] flex-col justify-center gap-1.5 py-4 pl-4">
        <span className="self-start rounded-full bg-gold-ink px-2 py-0.5 text-phone-tag font-black text-gold-300 uppercase">
          {PHONE_BOARD_COPY.promoTag}
        </span>
        <span className="font-[family-name:var(--font-display)] text-phone-promo font-extrabold tracking-tight text-gold-ink uppercase">
          {PHONE_BOARD_COPY.promoTitleFirstWord}{" "}
          <span className="phone-outlined-title">{PHONE_BOARD_COPY.promoTitleSecondWord}</span>
        </span>
        <span className="text-phone-meta font-bold text-gold-ink-soft">
          {PHONE_BOARD_COPY.promoDescription}
        </span>
      </div>
      <Image
        src={SNIBBU_ART.castSnipSnap.image}
        alt=""
        sizes="208px"
        className="absolute right-[-2.25rem] bottom-2 h-auto w-[13rem] max-w-none"
      />
    </Link>
  );
}
