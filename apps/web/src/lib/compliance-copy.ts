// File: apps/web/src/lib/compliance-copy.ts
// Purpose: single source for the required notices from plan sections 4.1 and 5.5, so every screen shows
// identical wording and a change is made in one place.

/** Must appear on every chart and regime card (plan section 4.1). */
export const CHOP_INDEX_DISCLAIMER =
  "The CHOP Index describes how a market has moved. It is not a trade signal.";

/**
 * Plain statement that orders execute on Imperial (plan section 4.1).
 * [Open] Imperial's name is used only in this plain statement, and its logo not at all, until Imperial
 * approves branding use (plan section 7, question 8).
 */
export const EXECUTION_NOTICE = "Orders placed through The Chop execute on Imperial.";

/** Visible risk line for trading screens (plan section 5.5). */
export const LEVERAGE_RISK_NOTICE = "Leveraged perpetuals carry a high risk of loss.";
