// File: apps/web/src/components/auth/wallet-option-list.tsx
// Purpose: the list of Solana wallets found in this browser, one full-width row per wallet (44px touch target),
// with the wallet's own icon when it supplied an image. Shows the no-wallet state when nothing registered. Pure
// presentation: the parent decides what choosing a wallet does.

import { ChevronRight, LoaderCircle, Wallet } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { SIGN_IN_COPY } from "@/lib/interface-copy";

export interface WalletOption {
  readonly id: string;
  readonly name: string;
  readonly iconDataUri: string | null;
}

export interface WalletOptionListProps {
  readonly wallets: readonly WalletOption[];
  readonly onChoose: (walletId: string) => void;
  /** The wallet whose prompt is open; its row shows a spinner and every row is disabled. */
  readonly busyWalletId?: string | null;
}

export function WalletOptionList({
  wallets,
  onChoose,
  busyWalletId = null,
}: WalletOptionListProps) {
  if (wallets.length === 0) {
    return (
      <EmptyState
        icon={Wallet}
        headingLevel={3}
        title={SIGN_IN_COPY.noWalletsTitle}
        description={SIGN_IN_COPY.noWalletsBody}
      />
    );
  }
  return (
    <ul aria-label={SIGN_IN_COPY.walletListLabel} className="flex flex-col gap-2">
      {wallets.map((walletOption) => {
        const isBusy = walletOption.id === busyWalletId;
        return (
          <li key={walletOption.id}>
            <button
              type="button"
              disabled={busyWalletId !== null}
              aria-busy={isBusy || undefined}
              onClick={() => {
                onChoose(walletOption.id);
              }}
              className="flex min-h-11 w-full items-center gap-3 rounded-input border border-hairline bg-surface px-3 py-2 text-left text-body text-ink transition-colors duration-150 hover:bg-canvas disabled:cursor-not-allowed disabled:text-ink-muted"
            >
              {walletOption.iconDataUri !== null ? (
                // The icon is a data: URI the wallet extension supplies about itself; next/image cannot optimise
                // data URIs, and an <img> cannot run script from an SVG.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={walletOption.iconDataUri}
                  alt=""
                  width={24}
                  height={24}
                  className="size-6 rounded-chip"
                />
              ) : (
                <Wallet aria-hidden="true" className="size-6 text-ink-muted" strokeWidth={1.5} />
              )}
              <span className="flex-1 font-medium">{walletOption.name}</span>
              {isBusy ? (
                <span className="flex items-center gap-2 text-caption text-ink-muted">
                  <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                  {SIGN_IN_COPY.openingWallet(walletOption.name)}
                </span>
              ) : (
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 text-ink-muted"
                  strokeWidth={1.75}
                />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
