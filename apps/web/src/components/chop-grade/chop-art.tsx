// File: apps/web/src/components/chop-grade/chop-art.tsx
// Purpose: next/image wrapper for a catalogued Snibbu piece, with its real pixel size so layout does not jump.

import Image from "next/image";
import type { ArtPiece } from "./art";

export interface ChopArtProps {
  readonly piece: ArtPiece;
  readonly className?: string;
  readonly sizes?: string;
  /** Loads this image early. Use for the one image in the first screen. */
  readonly preload?: boolean;
}

export function ChopArt({ piece, className, sizes, preload = false }: ChopArtProps) {
  return (
    <Image
      src={piece.src}
      alt={piece.alt}
      width={piece.width}
      height={piece.height}
      sizes={sizes}
      preload={preload}
      className={className}
    />
  );
}
