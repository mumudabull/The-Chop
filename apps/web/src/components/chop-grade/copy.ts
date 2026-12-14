// File: apps/web/src/components/chop-grade/copy.ts
// Purpose: user-facing CHOP grade copy. Sentence case, no em dashes, no buy or sell framing, no promised
// returns. The disclaimer line itself lives in lib/compliance-copy and is rendered beside every grade.

export const CHOP_GRADE_COPY = {
  indexHeading: "CHOP Index",
  indexLead: "A grade for how sideways a market has been over the last 14 finished days.",
  connectsWhenLive: "CHOP data connects when the API is live.",
  scoreLabel: "Score",
  letterLabel: "Letter",
  tierLabel: "Tier",
  regimeLabel: "Regime",
  streakLabel: "Streak",
  notAvailable: "Not available",
  boardHeading: "Grade board",
  boardCatalogNote:
    "These seven markets are the CHOP board, in catalog order. They will sort by CHOP score, highest first, when grades connect. Nothing here is ranked yet.",
  boardRankedNote:
    "Ranked by CHOP score, highest first. A higher score means a choppier window. This is not a ranking by profit.",
  guideHeading: "How the grade works",
  exampleCaption: "Example, not a live reading.",
  guideScore:
    "The score runs from 0 to 100. It is the Choppiness Index on daily mark candles that close at 00:00 UTC. A high score means the window moved back and forth inside a range. A low score means the window was a cleaner directional move.",
  guideLetter:
    "The letter names the score band. It describes the window. It is not a ranking by profit.",
  guideShock:
    "A day whose move is at least three times the usual daily swing is Dodo for that one day. The score is still shown. The streak goes back to one.",
  guideStreak:
    "A streak counts consecutive finished days with the same regime. A regime change or a Dodo day sets it back to one.",
  shockTier: "Shock day",
  shockRange: "Any score, for one day",
  driftTier: "Drift",
  castHeading: "The four regimes",
  moreCastHeading: "More of the cast",
  gradeBoardLink: "Grade board",
  guideLink: "How the grade works",
  illustrationCaption: "Illustration. Not a market chart.",
  bannerCaption: "Banner art. Not a live chart.",
  castArtCaption: "Cast art.",
  missingGrade: "No grade for this market yet.",
  emptyReading: "The grade service returned no markets.",
  markerWaiting: "The marker appears when a score connects.",
  gradedMarkets: "markets graded",
  asOfLabel: "as of",
} as const;
