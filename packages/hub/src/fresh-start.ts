/**
 * What a delegate's fresh start costs, measured: each delegate session
 * started fresh keeps its first request's tokens (db/start-requests.ts), and
 * a `delegate` call prices a new session of a type and harness by the ones
 * before it (work-items.ts `warmOwner`), against the warm session that
 * already owns the work (decide.ts `decideDispatch`).
 */
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { promptRates } from "@cawco/core/usage/pricing";
import type { DbShape } from "./db";

/** A request's tokens, as an assistant frame carries them (core `NeutralAssistantMessage`). */
interface RequestUsage {
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  input_tokens?: number;
}

/**
 * Keeps `instanceId`'s request as its fresh start when it is one: the
 * session is a delegate's (it has a type), not a fork (which reads its
 * origin's cache), and has ended no turn yet (no context or request was
 * recorded for it, so this is no resume). Only its first request is kept.
 */
export const noteStartRequest = (
  db: Pick<DbShape, "getInstancesByIds" | "startRequests">,
  instanceId: string,
  usage: RequestUsage,
  model: string | undefined,
  at: Date
): void => {
  const [row] = db.getInstancesByIds([instanceId]);
  const startModel = model ?? row?.model;
  if (
    !(row?.delegateType && startModel) ||
    row.forkedFrom !== null ||
    row.contextTokens !== null ||
    row.lastRequestAt !== null ||
    typeof usage.input_tokens !== "number"
  ) {
    return;
  }
  db.startRequests.put({
    instanceId,
    delegateType: row.delegateType,
    harness: row.harness,
    model: startModel,
    cacheTtl: row.cacheTtl,
    inputTokens: usage.input_tokens,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    at,
  });
};

/**
 * What a fresh session of `type` on `harness` running `model` pays for its
 * first request, dollars: the median of its type's fresh starts kept, each
 * one's input, cache reads and cache writes at `model`'s listed rates (the
 * writes at the lifetime that start wrote at). Null when none was measured
 * or `model` has no listed price.
 */
export const freshStartUsd = (
  db: Pick<DbShape, "startRequests">,
  start: { harness: HarnessKind; model: string; type: string },
  now: number
): number | null => {
  const prices = db.startRequests
    .of(start.type, start.harness)
    .flatMap((row) => {
      const prompt =
        row.inputTokens + row.cacheReadTokens + row.cacheWriteTokens;
      const rates = promptRates(start.model, row.cacheTtl, prompt, now);
      return rates
        ? [
            row.inputTokens * rates.input +
              row.cacheReadTokens * rates.read +
              row.cacheWriteTokens * rates.write,
          ]
        : [];
    })
    .sort((a, b) => a - b);
  if (prices.length === 0) {
    return null;
  }
  const middle = Math.floor(prices.length / 2);
  return prices.length % 2 === 1
    ? (prices[middle] ?? null)
    : ((prices[middle - 1] ?? 0) + (prices[middle] ?? 0)) / 2;
};
