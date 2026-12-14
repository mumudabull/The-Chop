// File: apps/web/src/components/chop-grade/art.ts
// Purpose: sized WebP art for the CHOP grade screens. Files live in public/art. Archive 019 (the old dark
// neon scorecard) is a style reference only and is not shipped. Sand, glow, and neon are not part of the UI.

export interface ArtPiece {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
}

export const CHOP_ART = {
  mascot: {
    src: "/art/077-mascot-pfp.webp",
    width: 512,
    height: 512,
    alt: "Snibbu, a crab in a suit with chart-shaped glasses.",
  },
  cutout: {
    src: "/art/013-cutout.webp",
    width: 1100,
    height: 472,
    alt: "Snibbu the crab with Mumu the bull and Bobo the bear.",
  },
  banner: {
    src: "/art/009-banner.webp",
    width: 1400,
    height: 466,
    alt: "A drawn chart with Snibbu, Mumu, and Bobo. Not a live chart.",
  },
  crabsWalkWide: {
    src: "/art/002-hero-crabs-walk.webp",
    width: 1200,
    height: 672,
    alt: "Mumu running, Bobo asleep, and Snibbu walking. The drawing is captioned: Bulls run. Bears sleep. Crabs walk. $SNIBBU",
  },
  crabsWalk: {
    src: "/art/001-crabs-walk.webp",
    width: 800,
    height: 800,
    alt: "Mumu running, Bobo asleep, and Snibbu walking. The drawing is captioned: Bulls run. Bears sleep. Crabs walk. $SNIBBU",
  },
  snibbuStamp: {
    src: "/art/026-snibbu.webp",
    width: 200,
    height: 200,
    alt: "Snibbu the crab.",
  },
  snibbuCoffee: {
    src: "/art/078-snibbu.webp",
    width: 640,
    height: 640,
    alt: "Snibbu holding a cup.",
  },
  snibbuWatching: {
    src: "/art/114-snibbu.webp",
    width: 720,
    height: 720,
    alt: "Snibbu watching Mumu and Bobo.",
  },
  mumuHead: {
    src: "/art/024-mumu.webp",
    width: 400,
    height: 400,
    alt: "Mumu the bull.",
  },
  mumu: {
    src: "/art/025-mumu.webp",
    width: 640,
    height: 580,
    alt: "Mumu the bull in a suit.",
  },
  bobo: {
    src: "/art/022-bobo.webp",
    width: 640,
    height: 640,
    alt: "Bobo the bear at a grill.",
  },
  boboFace: {
    src: "/art/062-bobo.webp",
    width: 480,
    height: 480,
    alt: "Bobo the bear.",
  },
  boboAlt: {
    src: "/art/066-bobo.webp",
    width: 480,
    height: 480,
    alt: "Bobo the bear.",
  },
  dodo: {
    src: "/art/063-dodo.webp",
    width: 640,
    height: 640,
    alt: "Dodo the bird.",
  },
  dodoSuit: {
    src: "/art/071-dodo.webp",
    width: 480,
    height: 480,
    alt: "Dodo in a suit.",
  },
  dodoAlt: {
    src: "/art/082-dodo.webp",
    width: 480,
    height: 480,
    alt: "Dodo the bird.",
  },
  lineup: {
    src: "/art/048-cast-lineup.webp",
    width: 900,
    height: 900,
    alt: "Mumu, Dodo, Snibbu, and Bobo standing together.",
  },
  marketMemes: {
    src: "/art/124-market-memes-16x9.webp",
    width: 960,
    height: 540,
    alt: "Market memes cast key art.",
  },
  castKey: {
    src: "/art/121-cast-moneybags.webp",
    width: 960,
    height: 592,
    alt: "Market memes cast key art.",
  },
  boboverse: {
    src: "/art/031-boboverse.webp",
    width: 800,
    height: 450,
    alt: "Boboverse.",
  },
  weather: {
    src: "/art/004-crab-weather.webp",
    width: 720,
    height: 720,
    alt: "Snibbu as a news anchor, waiting on a reading.",
  },
  coffee: {
    src: "/art/528-snibbu-coffee-calm.webp",
    width: 640,
    height: 640,
    alt: "Snibbu sitting with a cup.",
  },
  meditating: {
    src: "/art/142-snibbu-meditating.webp",
    width: 640,
    height: 640,
    alt: "Snibbu sitting quietly.",
  },
  laptop: {
    src: "/art/145-snibbu-laptop.webp",
    width: 640,
    height: 640,
    alt: "Snibbu at a laptop.",
  },
  parachute: {
    src: "/art/531-parachute-crabs-candles.webp",
    width: 900,
    height: 712,
    alt: "Crabs with parachutes over a drawing of candles. Not a market chart.",
  },
  trio: {
    src: "/art/133-mumu-bobo-dodo.webp",
    width: 640,
    height: 640,
    alt: "Mumu, Bobo, and Dodo.",
  },
  beach: {
    src: "/art/003-beach.webp",
    width: 800,
    height: 800,
    alt: "Snibbu at the beach.",
  },
} as const satisfies Record<string, ArtPiece>;

export type ChopArtName = keyof typeof CHOP_ART;
