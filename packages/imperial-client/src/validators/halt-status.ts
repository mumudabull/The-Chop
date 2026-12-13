// File: packages/imperial-client/src/validators/halt-status.ts
// Purpose: runtime validation for GET /api/v1/armada/halt (HaltStatus). chop-api serves halt flags to drive the
// halted, planned-halt and backup-liquidity banners, so the body is checked at the boundary. The output type is
// derived from the generated HaltStatus type so spec drift fails typecheck.

import { z } from "zod";
import type { components } from "../generated/imperial.js";

type HaltStatus = components["schemas"]["HaltStatus"];

/** HaltStatus with the optional `haltedSinceMs` normalized to an explicit null ("null while trading"). */
export type ValidatedHaltStatus = Omit<HaltStatus, "haltedSinceMs"> & {
  readonly haltedSinceMs: Exclude<HaltStatus["haltedSinceMs"], undefined>;
};

export const haltStatusSchema = z.object({
  market: z.string().min(1),
  halted: z.boolean(),
  planned: z.boolean(),
  warehoused: z.boolean(),
  failover: z.boolean(),
  haltedSinceMs: z.number().int().nonnegative().nullable().default(null),
}) satisfies z.ZodType<ValidatedHaltStatus>;
