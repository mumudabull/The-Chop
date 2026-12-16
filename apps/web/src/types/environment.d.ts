// File: apps/web/src/types/environment.d.ts
// Purpose: declares the public environment variables the web app reads, so they can be accessed with the
// literal `process.env.NAME` form that Next.js inlines into browser bundles (the strict compiler option
// noPropertyAccessFromIndexSignature would otherwise force bracket access, which Next.js does not inline).

declare namespace NodeJS {
  interface ProcessEnv {
    /** Browser-facing chop-api origin, for example https://api.thechop.fun. See apps/web/.env.example. */
    readonly NEXT_PUBLIC_CHOP_API_URL?: string;
    /** The deployment base path ("" or for example "/chop"), copied from CHOP_WEB_BASE_PATH by next.config.ts. */
    readonly NEXT_PUBLIC_CHOP_WEB_BASE_PATH?: string;
  }
}
