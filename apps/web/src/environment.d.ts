// File: apps/web/src/environment.d.ts
// Purpose: types the public environment variables the browser bundle reads, so they can be accessed with dot
// syntax (`process.env.NEXT_PUBLIC_...`), the form Next.js inlines at build time. Values are documented in
// apps/web/.env.example. Nothing secret may ever be added here: every NEXT_PUBLIC_ value ships to browsers.

declare namespace NodeJS {
  interface ProcessEnv {
    /** Browser-facing chop-api origin, for example https://api.thechop.fun. Empty: not configured. */
    readonly NEXT_PUBLIC_CHOP_API_URL?: string;
  }
}
