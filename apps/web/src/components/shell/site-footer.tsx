// File: apps/web/src/components/shell/site-footer.tsx
// Purpose: footer on every page (passdown 1.4 item 12 and 2.1): the plain execution line, the leverage risk
// line, the DataChip as a line of text, and links. No venue logo, no "powered by", no contract address and
// no token ticker. External links open in a new tab and say so to assistive technology.

import { ExternalLink } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { CHOP_ART } from "@/components/chop-grade/art";
import { ExecutionLine, RiskLine } from "@/components/ui/compliance-lines";
import { SHELL_COPY } from "@/lib/interface-copy";
import { TRANSPARENCY_DESTINATION } from "@/lib/navigation";
import { DataChip } from "./data-chip";

/** Brand links named in the project brief. */
const EXTERNAL_FOOTER_LINKS = [
  { href: "https://snibbu.fun", label: SHELL_COPY.snibbuSiteLink },
  { href: "https://x.com/snibbu_the_crab", label: SHELL_COPY.snibbuXLink },
] as const;

const FOOTER_LINK_CLASS_NAME =
  "inline-flex h-11 items-center gap-1 text-caption text-accent underline-offset-4 hover:underline lg:h-auto";

export function SiteFooter() {
  return (
    <footer className="border-t bg-surface">
      <div className="flex w-full flex-col gap-4 px-4 py-6 lg:px-6">
        <div className="flex items-center gap-2">
          <Image
            src={CHOP_ART.mascot.src}
            alt=""
            width={32}
            height={32}
            className="size-8 rounded-card object-cover"
          />
          <span className="text-caption text-ink">{SHELL_COPY.wordmark}</span>
        </div>
        <div className="flex flex-col gap-1 md:flex-row md:justify-between md:gap-6">
          <ExecutionLine />
          <RiskLine />
        </div>
        <DataChip variant="line" />
        <nav aria-label={SHELL_COPY.footerNavigationLabel}>
          <ul className="flex flex-wrap gap-x-6">
            <li>
              <Link href={TRANSPARENCY_DESTINATION.href} className={FOOTER_LINK_CLASS_NAME}>
                {TRANSPARENCY_DESTINATION.label}
              </Link>
            </li>
            {EXTERNAL_FOOTER_LINKS.map((externalLink) => (
              <li key={externalLink.href}>
                <a
                  href={externalLink.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={FOOTER_LINK_CLASS_NAME}
                >
                  {externalLink.label}
                  <ExternalLink aria-hidden="true" className="size-3" strokeWidth={1.75} />
                  <span className="sr-only"> {SHELL_COPY.opensInNewTab}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
