"use client";

// File: apps/web/src/components/phone/connect-card.tsx
// Purpose: ConnectCard, the signed-out hero of the gold phone Board (design brief section 2): a glass card
// over a blurred, decorative copy of the Snip Snap cast art, with Snibbu, a lock well, the Connect wallet
// title and description, a full-width gold Connect wallet button and an Explore markets link to the
// Board's market list. After a session has ended the button reopens the sign-again sheet instead. No
// streak or claim copy until those features exist.

import { Lock, RotateCw, Wallet } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { SNIBBU_ART } from "@/components/art/snibbu-art";
import { useAuth } from "@/components/auth/auth-provider";
import { CONNECT_COPY, PHONE_BOARD_COPY, SESSION_COPY } from "@/lib/interface-copy";
import { BOARD_MARKETS_ANCHOR } from "@/lib/navigation";

export function ConnectCard() {
  const { session, openConnect, reopenExpiredSheet } = useAuth();
  const isExpired = session.status === "expired";
  const ActionIcon = isExpired ? RotateCw : Wallet;
  const snibbuArt = SNIBBU_ART.snibbuPfp;
  return (
    <section
      aria-labelledby="phone-connect-title"
      className="relative isolate overflow-hidden rounded-phone-card border-[1.5px] border-gold-line shadow-phone-card"
    >
      {/* Decorative backdrop: the cast art blurred behind the glass. Hidden from assistive technology. */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 opacity-55">
        <Image
          src={SNIBBU_ART.castSnipSnap.image}
          alt=""
          fill
          sizes="(min-width: 768px) 560px, 100vw"
          className="scale-110 object-cover blur-[14px]"
        />
      </div>
      <div className="phone-glass-card flex min-h-[28.25rem] flex-col items-center gap-4 px-5 pt-6 pb-5 text-center">
        <div className="relative">
          <Image
            src={snibbuArt.image}
            alt={snibbuArt.alternativeText}
            width={150}
            height={150}
            preload
            placeholder="blur"
            className="size-[9.375rem] rounded-[2rem] border-4 border-gold-line object-cover shadow-phone-pill"
          />
          <span
            aria-hidden="true"
            className="absolute -right-5 -bottom-4 flex size-16 items-center justify-center rounded-full border-2 border-gold-line bg-gold-100 text-gold-ink shadow-phone-pill"
          >
            <Lock className="size-[1.875rem]" strokeWidth={2.2} />
          </span>
        </div>
        <div className="mt-3 flex flex-col gap-2">
          <h2
            id="phone-connect-title"
            className="text-phone-h1 font-extrabold tracking-tight text-ink max-[389px]:text-[1.625rem]"
          >
            {isExpired ? SESSION_COPY.expiredTitle : PHONE_BOARD_COPY.connectTitle}
          </h2>
          <p className="text-phone-body font-bold text-ink-muted">
            {PHONE_BOARD_COPY.connectDescription}
          </p>
        </div>
        <button
          type="button"
          onClick={isExpired ? reopenExpiredSheet : openConnect}
          className="phone-gold-button mt-auto inline-flex h-14 w-full items-center justify-center gap-2 rounded-phone-control text-phone-body font-black"
        >
          <ActionIcon aria-hidden="true" className="size-5" strokeWidth={2.2} />
          {isExpired ? SESSION_COPY.signInAgain : CONNECT_COPY.connectWallet}
        </button>
        <Link
          href={`#${BOARD_MARKETS_ANCHOR}`}
          className="inline-flex min-h-11 items-center px-3 text-phone-body font-extrabold text-accent underline decoration-accent/50 decoration-2 underline-offset-4"
        >
          {CONNECT_COPY.exploreMarkets}
        </Link>
      </div>
    </section>
  );
}
