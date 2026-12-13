// File: apps/web/src/app/icon.tsx
// Purpose: generates the site favicon (32px PNG) at build time with next/og, so browsers stop requesting a
// missing /favicon.ico. It uses only palette tokens: an ink "C" on the canvas colour with a hairline frame.
// Replace with the owner's Snibbu badge art when it is supplied (passdown 2.10 item 8).

import { ImageResponse } from "next/og";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#FAFAF9",
        border: "2px solid #E7E5E4",
        borderRadius: 6,
        color: "#1C1917",
        fontSize: 22,
        fontWeight: 600,
      }}
    >
      C
    </div>,
    size,
  );
}
