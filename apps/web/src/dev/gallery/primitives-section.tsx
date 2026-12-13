"use client";

// File: apps/web/src/dev/gallery/primitives-section.tsx
// Purpose: DEVELOPMENT ONLY. Renders every U0 primitive in each of its variants and states (default, hover
// via pointer, focus via keyboard, disabled, loading, error) with local state so they can be operated.

import { CircleHelp, Plus, RefreshCw, Search, Wallet } from "lucide-react";
import { useState } from "react";
import { Accordion } from "@/components/ui/accordion";
import { Banner } from "@/components/ui/banner";
import { Button, IconButton } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Chip, ToggleChip } from "@/components/ui/chip";
import { DisclaimerLine, ExecutionLine, RiskLine } from "@/components/ui/compliance-lines";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { CopyButton } from "@/components/ui/copy-button";
import { BottomSheet, Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { NumberText, PercentText, PriceText, SignedNumberText } from "@/components/ui/number-text";
import { RegimeBadge, StreakLabel } from "@/components/ui/regime-badge";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton, SkeletonGroup, SkeletonText } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Tabs } from "@/components/ui/tabs";
import { AsOfText, TimeText } from "@/components/ui/time-text";
import { Tooltip } from "@/components/ui/tooltip";
import { FIXTURE_AS_OF_MS, FIXTURE_VERBATIM_ERROR_TEXT } from "@/dev/fixtures/gallery-fixtures";
import {
  CONNECT_COPY,
  EMPTY_STATE_COPY,
  ERROR_STATE_COPY,
  SESSION_COPY,
} from "@/lib/interface-copy";
import { REGIME_DISPLAY_ORDER } from "@/lib/regimes";
import { GallerySection, Specimen } from "./gallery-section";

type OrderSide = "long" | "short";
type MarginMode = "isolated" | "cross";
type CategoryFilter = "crypto" | "equities" | "commodities";

const LEVERAGE_PRESETS = [1, 2, 3, 5, 10] as const;
const COLLATERAL_PRESETS = ["25%", "50%", "75%", "Max"] as const;

export function PrimitivesSection() {
  const [orderSide, setOrderSide] = useState<OrderSide>("long");
  const [marginMode, setMarginMode] = useState<MarginMode>("isolated");
  const [collateralValue, setCollateralValue] = useState("1000");
  const [leverageValue, setLeverageValue] = useState(2);
  const [isAboveCapConfirmed, setIsAboveCapConfirmed] = useState(false);
  const [activeCategories, setActiveCategories] = useState<ReadonlySet<CategoryFilter>>(
    () => new Set<CategoryFilter>(["crypto"]),
  );
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isBottomSheetOpen, setIsBottomSheetOpen] = useState(false);
  const [confirmCount, setConfirmCount] = useState(0);

  const userLeverageCap = 10;

  function toggleCategory(category: CategoryFilter): void {
    setActiveCategories((previousCategories) => {
      const nextCategories = new Set(previousCategories);
      if (nextCategories.has(category)) {
        nextCategories.delete(category);
      } else {
        nextCategories.add(category);
      }
      return nextCategories;
    });
  }

  return (
    <GallerySection
      anchorId="primitives"
      title="Primitives"
      description="Every U0 component in its variants. Hover with a pointer and tab through with the keyboard to check hover and the 2px accent focus ring."
    >
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Specimen
          title="Button"
          note="Primary, secondary, ghost; loading keeps width; disabled never looks pressable."
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button>Review long order</Button>
            <Button variant="secondary">Explore markets</Button>
            <Button variant="ghost">View details</Button>
            <Button leadingIcon={Wallet}>{CONNECT_COPY.connectWallet}</Button>
            <Button isLoading loadingLabel="Sending to Imperial">
              Confirm long order
            </Button>
            <Button disabled>Review short order</Button>
            <Button size="compact" variant="secondary">
              Trade
            </Button>
          </div>
        </Specimen>

        <Specimen
          title="IconButton, CopyButton, ConfirmButton"
          note="Icon-only buttons always carry a label. Close is two-step with a 3 second window."
        >
          <div className="flex flex-wrap items-center gap-2">
            <IconButton icon={Search} label="Search markets" />
            <IconButton icon={RefreshCw} label="Refresh" variant="secondary" />
            <IconButton icon={Plus} label="Add" variant="primary" />
            <IconButton icon={CircleHelp} label="Help" disabled />
            <CopyButton value={FIXTURE_VERBATIM_ERROR_TEXT} label="Copy message" />
            <ConfirmButton
              label="Close"
              confirmLabel="Confirm close"
              accessibleDescription="Closes the BTC long position"
              onConfirm={() => {
                setConfirmCount((previousCount) => previousCount + 1);
              }}
            />
            <span className="text-caption text-ink-muted" aria-live="polite">
              Confirmed {confirmCount} {confirmCount === 1 ? "time" : "times"}
            </span>
          </div>
        </Specimen>

        <Specimen
          title="Input and NumberInput"
          note="Ink-muted borders for WCAG 1.4.11. Number input accepts digits and one decimal point."
        >
          <div className="grid gap-4 md:grid-cols-2">
            <Input label="Search markets" placeholder="BTC, SPY, gold" />
            <Input
              label="Wallet label"
              helperText="Only stored on this device."
              defaultValue="Main"
            />
            <Input label="Limit price" errorText="Enter a price above 0." defaultValue="0" />
            <Input label="Referral link" disabled defaultValue="Pending owner confirmation" />
            <NumberInput
              label="Collateral"
              unit="USDC"
              value={collateralValue}
              onValueChange={setCollateralValue}
              maximumFractionDigits={2}
              helperText="Free collateral 2,500.00 USDC (fixture)"
            />
            <NumberInput
              label="Slippage limit"
              unit="%"
              value="0.5"
              onValueChange={() => undefined}
              disabled
            />
          </div>
        </Specimen>

        <Specimen
          title="Slider, Segmented, Checkbox, Chips"
          note="Long and Short are neutral: accent for the selected side, never red or green."
        >
          <div className="flex flex-col gap-4">
            <Segmented
              label="Order side"
              options={[
                { value: "long", label: "Long" },
                { value: "short", label: "Short" },
              ]}
              value={orderSide}
              onValueChange={setOrderSide}
              isFullWidth
            />
            <Slider
              label="Leverage"
              minimum={1}
              maximum={20}
              value={leverageValue}
              onValueChange={(nextLeverage) => {
                setLeverageValue(nextLeverage);
                if (nextLeverage <= userLeverageCap) {
                  setIsAboveCapConfirmed(false);
                }
              }}
              formatValue={(rawValue) => `${String(rawValue)}x`}
              capValue={userLeverageCap}
              marks={[
                { value: 1, label: "1x" },
                { value: 10, label: "10x" },
                { value: 20, label: "20x" },
              ]}
            />
            <div className="flex flex-wrap gap-2" role="group" aria-label="Leverage presets">
              {LEVERAGE_PRESETS.map((preset) => (
                <ToggleChip
                  key={preset}
                  isPressed={leverageValue === preset}
                  onClick={() => {
                    setLeverageValue(preset);
                  }}
                >
                  {preset}x
                </ToggleChip>
              ))}
            </div>
            {leverageValue > userLeverageCap ? (
              <Checkbox
                label="Proceed above my cap"
                helperText="These are your own limits. They are not recommendations."
                checked={isAboveCapConfirmed}
                onChange={(event) => {
                  setIsAboveCapConfirmed(event.target.checked);
                }}
              />
            ) : (
              <Checkbox
                label="Proceed above my cap"
                disabled
                helperText="Shown when leverage passes your cap."
              />
            )}
            <Segmented
              label="Margin mode"
              hideLabel={false}
              options={[
                { value: "isolated", label: "Isolated" },
                { value: "cross", label: "Cross" },
              ]}
              value={marginMode}
              onValueChange={setMarginMode}
            />
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Collateral presets"
            >
              {COLLATERAL_PRESETS.map((preset) => (
                <ToggleChip key={preset} isPressed={false}>
                  {preset}
                </ToggleChip>
              ))}
            </div>
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Category filters"
            >
              {(["crypto", "equities", "commodities"] as const).map((category) => (
                <ToggleChip
                  key={category}
                  isPressed={activeCategories.has(category)}
                  onClick={() => {
                    toggleCategory(category);
                  }}
                >
                  {category.charAt(0).toUpperCase() + category.slice(1)}
                </ToggleChip>
              ))}
              <ToggleChip isPressed={false} disabled>
                Pre-IPO
              </ToggleChip>
              <Chip>Market closed</Chip>
              <Chip>Preview</Chip>
            </div>
          </div>
        </Specimen>

        <Specimen title="Tabs" note="Arrow keys, Home and End move between tabs.">
          <Tabs
            label="Account tables"
            items={[
              {
                value: "positions",
                label: "Positions",
                count: 2,
                content: <p className="text-body text-ink-muted">Positions table lands in T7.</p>,
              },
              {
                value: "orders",
                label: "Orders",
                count: 1,
                content: <p className="text-body text-ink-muted">Orders table lands in T7.</p>,
              },
              {
                value: "history",
                label: "History",
                content: <p className="text-body text-ink-muted">History table lands in T7.</p>,
              },
              {
                value: "funding",
                label: "Funding",
                content: <p className="text-body text-ink-muted">Funding history lands in T7.</p>,
              },
            ]}
          />
        </Specimen>

        <Specimen
          title="Accordion and Tooltip"
          note="Tooltips open on hover and focus, close on Escape, and stay while hovered."
        >
          <Accordion
            headingLevel={4}
            items={[
              {
                value: "formulas",
                title: "How Shell Points are calculated",
                content: "Proposed starting parameters, not final.",
              },
              {
                value: "not-promised",
                title: "What is not promised",
                content: "Shell Points have no promised cash value.",
              },
            ]}
          />
          <div className="flex items-center gap-2 text-body">
            <span>Settled score</span>
            <Tooltip content="Close of Dec 12 (00:00 UTC). Not a trade signal.">
              {(triggerProps) => (
                <button
                  type="button"
                  aria-label="About the settled score"
                  className="inline-flex size-6 items-center justify-center rounded-full text-ink-muted hover:text-ink"
                  {...triggerProps}
                >
                  <CircleHelp aria-hidden="true" className="size-4" strokeWidth={1.75} />
                </button>
              )}
            </Tooltip>
          </div>
        </Specimen>

        <Specimen
          title="Dialog and BottomSheet"
          note="Native modal dialog: focus trapped, Escape closes, focus returns to the opener."
        >
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setIsDialogOpen(true);
              }}
            >
              Open dialog
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setIsBottomSheetOpen(true);
              }}
            >
              Open bottom sheet
            </Button>
          </div>
          <Dialog
            isOpen={isDialogOpen}
            onOpenChange={setIsDialogOpen}
            title="Connect a wallet"
            description="The Chop never asks for your private key or seed phrase."
            footer={
              <>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setIsDialogOpen(false);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    setIsDialogOpen(false);
                  }}
                >
                  Continue
                </Button>
              </>
            }
          >
            <p className="text-body text-ink-muted">Wallet list arrives with T4.</p>
          </Dialog>
          <BottomSheet
            isOpen={isBottomSheetOpen}
            onOpenChange={setIsBottomSheetOpen}
            title={SESSION_COPY.expiredTitle}
            description={SESSION_COPY.expiredBody}
            footer={
              <Button
                onClick={() => {
                  setIsBottomSheetOpen(false);
                }}
              >
                {SESSION_COPY.signAgain}
              </Button>
            }
          >
            <pre className="overflow-x-auto rounded-input border border-hairline bg-canvas p-3 text-caption">
              imperial:mobile-connect:wallet:nonce
            </pre>
          </BottomSheet>
        </Specimen>

        <Specimen
          title="Banner"
          note="3px left border: ink-muted for info and notices, ink with bold title for critical."
        >
          <div className="flex flex-col gap-2">
            <Banner tone="info" title="Quote refreshes every few seconds">
              Fees and liquidation price update with each quote.
            </Banner>
            <Banner tone="notice" title="Market closed">
              This market is closed. It reopens with the underlying market.
            </Banner>
            <Banner
              tone="critical"
              title="Imperial did not accept this order"
              action={<CopyButton value={FIXTURE_VERBATIM_ERROR_TEXT} label="Copy message" />}
            >
              {FIXTURE_VERBATIM_ERROR_TEXT}
            </Banner>
          </div>
        </Specimen>

        <Specimen
          title="Skeleton, EmptyState, ErrorState"
          note="Skeletons are static and match the final layout."
        >
          <SkeletonGroup label="market header" className="flex flex-col gap-2">
            <Skeleton className="h-6 w-40" />
            <SkeletonText lineCount={2} />
          </SkeletonGroup>
          <EmptyState
            icon={Wallet}
            headingLevel={4}
            title={EMPTY_STATE_COPY.positions}
            primaryAction={<Button variant="secondary">{CONNECT_COPY.tradeAMarket}</Button>}
          />
          <ErrorState
            headingLevel={4}
            title={ERROR_STATE_COPY.chartData}
            onRetry={() => undefined}
          />
        </Specimen>

        <Specimen
          title="Number, price, percent and time text"
          note="Signed values use sign, arrow and a hidden gain or loss word. No colour."
        >
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-body md:grid-cols-[auto_1fr] md:gap-y-2">
            <dt className="text-ink-muted">NumberText</dt>
            <dd>
              <NumberText value={2000} unit="USDC" />
            </dd>
            <dt className="text-ink-muted">PriceText</dt>
            <dd>
              <PriceText value={64210.5} fractionDigits={1} />
            </dd>
            <dt className="text-ink-muted">PriceText large</dt>
            <dd>
              <PriceText value={64210.5} fractionDigits={1} size="large" />
            </dd>
            <dt className="text-ink-muted">PercentText signed</dt>
            <dd className="flex flex-wrap gap-x-4 gap-y-1">
              <PercentText value={1.2} isSigned />
              <PercentText value={-9.02} isSigned />
              <PercentText value={0} isSigned />
            </dd>
            <dt className="text-ink-muted">SignedNumberText</dt>
            <dd className="flex flex-wrap gap-x-4 gap-y-1">
              <SignedNumberText value={12.4} unit="USDC" />
              <SignedNumberText value={-8.15} unit="USDC" />
              <SignedNumberText value={-0.001} />
            </dd>
            <dt className="text-ink-muted">Missing value</dt>
            <dd>
              <PriceText value={null} fractionDigits={2} />
            </dd>
            <dt className="text-ink-muted">TimeText</dt>
            <dd className="flex flex-wrap gap-x-4 gap-y-1">
              <TimeText value={FIXTURE_AS_OF_MS} />
              <TimeText value={FIXTURE_AS_OF_MS} displayFormat="date-time" />
            </dd>
            <dt className="text-ink-muted">AsOfText</dt>
            <dd>
              <AsOfText value={FIXTURE_AS_OF_MS} />
            </dd>
          </dl>
        </Specimen>

        <Specimen
          title="RegimeBadge and StreakLabel"
          note="Dot plus label, 16, 20 and 24px. Sand chip carries ink text. Never on the ticket or positions."
        >
          <div className="flex flex-col gap-3">
            {([16, 20, 24] as const).map((badgeSize) => (
              <div key={badgeSize} className="flex flex-wrap items-center gap-3">
                <span className="w-10 text-caption text-ink-muted">{badgeSize}px</span>
                {REGIME_DISPLAY_ORDER.map((regime) => (
                  <RegimeBadge key={regime} regime={regime} size={badgeSize} />
                ))}
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <RegimeBadge regime="snibbu" streakDays={25} />
              <RegimeBadge regime="dodo" showSummary streakDays={1} />
              <StreakLabel streakDays={4} />
            </div>
            <DisclaimerLine />
          </div>
        </Specimen>

        <Specimen
          title="DisclaimerLine, RiskLine, ExecutionLine"
          note="Rendered from lib/compliance-copy constants, never retyped."
        >
          <DisclaimerLine />
          <RiskLine />
          <ExecutionLine />
        </Specimen>
      </div>
    </GallerySection>
  );
}
