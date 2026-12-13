// File: apps/web/src/lib/eligibility-copy.ts
// Purpose: every word of the trading eligibility gate in one place, so Imperial's required wording can replace it
// in a single edit (passdown 2.4 e step 4, plan T11). [Open] Imperial has not yet given its required terms and
// jurisdiction wording, the jurisdiction list, or the meaning of AcceptanceScope and AcceptanceDevice (plan
// section 7, question 6). Until it does, these statements are [Proposed] drafts based on Imperial's published
// terms (clauses 3.3, 4.2.8, 4.2.15 and 4.2.18), and T11 replaces them. No geo-bypass or VPN wording, ever.

export const IMPERIAL_TERMS_URL = "https://docs.imperial.trade/legal/terms-of-service";

export const ELIGIBILITY_GATE_COPY = {
  title: "Before you trade",
  introduction:
    "Orders placed through The Chop execute on Imperial and are covered by Imperial's terms. Confirm each statement to continue.",
  termsStatement: "I have read and accept Imperial's Terms of Service.",
  termsLinkLabel: "Read Imperial's Terms of Service",
  jurisdictionStatement:
    "I am not a resident of, or located in, a jurisdiction where Imperial's services are prohibited, and I am not a sanctioned person.",
  ageStatement: "I am an adult under the laws that apply to me.",
  continueLabel: "Continue",
  declineLabel: "I cannot confirm these",
  declinedTitle: "Trading is not available to you",
  declinedBody:
    "Trading through The Chop needs all three statements. Market data and the CHOP Index stay available.",
  reviewAgainLabel: "Review the statements again",
  connectTitle: "Connect a wallet to trade",
  connectBody: "Market data works without a wallet. Trading needs a wallet signature.",
} as const;
