"use client";

// File: apps/web/src/components/auth/trading-gate.tsx
// Purpose: the gate in front of trading views (passdown 2.4 e, steps 1 and 4). Signed out: a connect prompt, while
// market data elsewhere stays usable. Signed in: the eligibility statements from lib/eligibility-copy.ts must all
// be confirmed before the children render. [Open] This is the T4 placeholder for T11: Imperial's required wording,
// whether acceptance must be recorded with Imperial (GET/POST /armada/risk-acceptances), and the edge geo gate
// and /blocked page all arrive with T11. Until then acceptance is held in this tab's memory for the signed-in
// wallet only, like the session itself. When a session expires or is refused under a view that was already
// open, the view stays mounted but inert (no input, hidden from assistive technology) behind the re-sign sheet,
// so a half-filled ticket survives signing again with the same wallet.

import { ExternalLink, ShieldAlert, Wallet } from "lucide-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { ELIGIBILITY_GATE_COPY, IMPERIAL_TERMS_URL } from "@/lib/eligibility-copy";
import { CONNECT_COPY } from "@/lib/interface-copy";
import { useAuth } from "./auth-provider";

/** Wallets that confirmed the statements in this tab. Memory only, like the session. */
class EligibilityAcknowledgements {
  readonly #wallets = new Set<string>();
  readonly #listeners = new Set<() => void>();
  #version = 0;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly getVersion = (): number => this.#version;

  has(wallet: string): boolean {
    return this.#wallets.has(wallet);
  }

  add(wallet: string): void {
    this.#wallets.add(wallet);
    this.#version += 1;
    for (const listener of this.#listeners) {
      listener();
    }
  }
}

const eligibilityAcknowledgements = new EligibilityAcknowledgements();
const SERVER_VERSION = (): number => 0;

/**
 * True once `wallet` has confirmed the eligibility statements in this tab. For views that place parts of a gated
 * screen outside the gate's own subtree (the phone ticket sheet's sticky footer), so they render only when the gate
 * would render its children.
 */
export function useHasConfirmedEligibility(wallet: string | null): boolean {
  useSyncExternalStore(
    eligibilityAcknowledgements.subscribe,
    eligibilityAcknowledgements.getVersion,
    SERVER_VERSION,
  );
  return wallet !== null && eligibilityAcknowledgements.has(wallet);
}

export interface EligibilityStatementsProps {
  readonly onConfirm: () => void;
}

/** The three statements, each with its own checkbox, and Continue enabled only when all are checked. */
export function EligibilityStatements({ onConfirm }: EligibilityStatementsProps) {
  const [acceptsTerms, setAcceptsTerms] = useState(false);
  const [confirmsJurisdiction, setConfirmsJurisdiction] = useState(false);
  const [confirmsAge, setConfirmsAge] = useState(false);
  const [hasDeclined, setHasDeclined] = useState(false);
  const allConfirmed = acceptsTerms && confirmsJurisdiction && confirmsAge;

  if (hasDeclined) {
    return (
      <section className="flex flex-col items-start gap-3 rounded-card border border-hairline bg-surface p-4">
        <h2 className="flex items-center gap-2 text-heading text-ink">
          <ShieldAlert aria-hidden="true" className="size-4 text-ink-muted" strokeWidth={1.75} />
          {ELIGIBILITY_GATE_COPY.declinedTitle}
        </h2>
        <p className="text-body text-ink-muted">{ELIGIBILITY_GATE_COPY.declinedBody}</p>
        <Button
          variant="ghost"
          onClick={() => {
            setHasDeclined(false);
          }}
        >
          {ELIGIBILITY_GATE_COPY.reviewAgainLabel}
        </Button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4 rounded-card border border-hairline bg-surface p-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-heading text-ink">{ELIGIBILITY_GATE_COPY.title}</h2>
        <p className="text-body text-ink-muted">{ELIGIBILITY_GATE_COPY.introduction}</p>
      </div>
      <a
        href={IMPERIAL_TERMS_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 self-start text-body text-accent underline underline-offset-4"
      >
        {ELIGIBILITY_GATE_COPY.termsLinkLabel}
        <ExternalLink aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
      </a>
      <div className="flex flex-col gap-2">
        <Checkbox
          label={ELIGIBILITY_GATE_COPY.termsStatement}
          checked={acceptsTerms}
          onChange={(event) => {
            setAcceptsTerms(event.currentTarget.checked);
          }}
        />
        <Checkbox
          label={ELIGIBILITY_GATE_COPY.jurisdictionStatement}
          checked={confirmsJurisdiction}
          onChange={(event) => {
            setConfirmsJurisdiction(event.currentTarget.checked);
          }}
        />
        <Checkbox
          label={ELIGIBILITY_GATE_COPY.ageStatement}
          checked={confirmsAge}
          onChange={(event) => {
            setConfirmsAge(event.currentTarget.checked);
          }}
        />
      </div>
      <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
        <Button
          variant="secondary"
          onClick={() => {
            setHasDeclined(true);
          }}
        >
          {ELIGIBILITY_GATE_COPY.declineLabel}
        </Button>
        <Button disabled={!allConfirmed} onClick={onConfirm}>
          {ELIGIBILITY_GATE_COPY.continueLabel}
        </Button>
      </div>
    </section>
  );
}

export interface TradingGateProps {
  /** The trading view (ticket, positions with actions, deposit). Rendered only once every condition is met. */
  readonly children: ReactNode;
}

export function TradingGate({ children }: TradingGateProps) {
  const { session, openConnect } = useAuth();
  // Re-render when a wallet confirms the statements.
  useSyncExternalStore(
    eligibilityAcknowledgements.subscribe,
    eligibilityAcknowledgements.getVersion,
    SERVER_VERSION,
  );

  if (session.status === "expired" && eligibilityAcknowledgements.has(session.wallet)) {
    // Keep the existing view and its local state; `inert` blocks every action until the wallet signs again.
    return (
      <div inert aria-hidden="true" data-testid="trading-gate-suspended">
        {children}
      </div>
    );
  }

  if (session.status !== "signed_in") {
    return (
      <EmptyState
        icon={Wallet}
        title={ELIGIBILITY_GATE_COPY.connectTitle}
        description={ELIGIBILITY_GATE_COPY.connectBody}
        primaryAction={
          <Button leadingIcon={Wallet} onClick={openConnect}>
            {CONNECT_COPY.connectWallet}
          </Button>
        }
      />
    );
  }

  if (!eligibilityAcknowledgements.has(session.wallet)) {
    return (
      <EligibilityStatements
        onConfirm={() => {
          eligibilityAcknowledgements.add(session.wallet);
        }}
      />
    );
  }

  return <>{children}</>;
}
