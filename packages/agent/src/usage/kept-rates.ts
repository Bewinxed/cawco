/**
 * THE MACHINE'S MODEL PRICES, SHARED WITH ITS SESSION HOSTS. A pi or
 * Antigravity session runs in a process of its own, which prices each request
 * as it runs (a request's own size and time pick its rate) and reads the cost
 * itself, for what the conversation has cost so far. models.dev's list is
 * 7.5 MB, too much for each of them to read, so the agent's loop reads it for
 * the machine and keeps its prices in one file ({@link modelPricesPath}),
 * which a host looks at each time it prices: a host outlives many refreshes.
 */
import { statSync } from "node:fs";
import { modelPricesPath } from "@cawco/core/paths/cawco";
import type { ModelTurnUsage } from "@cawco/core/session-messages";
import { readRecordSync, writeStateFile } from "@cawco/core/state-file";
import {
  layRates,
  pricedRequest,
  refreshPricing,
} from "@cawco/core/usage/pricing";
import { z } from "zod";

const rates = {
  cacheRead: z.number().optional(),
  cacheWrite: z.number().optional(),
  cacheWrite1h: z.number().optional(),
  input: z.number(),
  output: z.number(),
};
/** The file: rates by `provider/model`, per million tokens (core pricing.ts `PricingSnapshot`). */
const KeptRates = z.record(
  z.string(),
  z.object({
    ...rates,
    tiers: z.array(z.object({ ...rates, above: z.number() })).optional(),
  })
);

/** When the file last taken was written; undefined before any was. */
let taken: number | undefined;

/**
 * The kept prices laid over the bundled ones, when the file is another than
 * the last taken. One that is missing or doesn't read leaves the prices as
 * they are, as a failed fetch does.
 */
const takeKeptRates = (): void => {
  const path = modelPricesPath();
  try {
    const written = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (written === undefined || written === taken) {
      return;
    }
    taken = written;
    const kept = readRecordSync(path, KeptRates);
    if (kept) {
      layRates(kept);
    }
  } catch (error) {
    console.warn(
      `[usage] the machine's model prices were not read, so the ones held stand: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/** One request of a session's, priced in its host at the machine's prices (core `pricedRequest`). */
export const pricedInHost = (
  ...request: Parameters<typeof pricedRequest>
): ModelTurnUsage => {
  takeKeptRates();
  return pricedRequest(...request);
};

/**
 * The agent loop's prices refreshed, and kept for the hosts. The kept ones are
 * taken first, so an agent that starts with no network prices as its hosts do.
 */
export const refreshMachinePrices = async (): Promise<void> => {
  takeKeptRates();
  const listed = await refreshPricing();
  if (listed) {
    await writeStateFile(modelPricesPath(), JSON.stringify(listed));
  }
};
