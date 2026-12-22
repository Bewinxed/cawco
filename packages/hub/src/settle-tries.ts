/**
 * When something the retire sweep could not let go of is tried again
 * (workspace-retire.ts): a workspace (workspaces.ts `settleFailed`) or a
 * session's own folder (own-folder-settle.ts), from the sweep's minute,
 * doubling to an hour, for as long as it stays. One that keeps failing is a
 * machine's cleanup (its outputs unread, its folder not removed) that a
 * machine back, or a fix shipped to it, lets go through on the next try with
 * nobody asking; one that holds work goes once that work is elsewhere.
 */
import { type BackoffPolicy, backoffStep } from "@cawco/core/backoff";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";

const SETTLE_RETRIES: BackoffPolicy = {
  firstMs: MINUTE_MS,
  mostMs: HOUR_MS,
  giveUp: {
    never:
      "a stuck workspace's notice says CawCo tries again up to once an hour, and nothing else retires it once its machine is fixed",
  },
};

export interface SettleTries {
  /** `key` stayed once more: how many times in a row, and how long until it is tried again. */
  readonly stayed: (key: string) => { count: number; waitMs: number };
  /** Whether `key`'s wait is not over: a timed look passes over it. */
  readonly waits: (key: string) => boolean;
  /** `key` went: the next time it stays, its first wait again. */
  readonly went: (key: string) => void;
}

export const createSettleTries = (): SettleTries => {
  const kept = new Map<string, { count: number; retryAt: number }>();
  return {
    stayed: (key) => {
      const count = (kept.get(key)?.count ?? 0) + 1;
      const step = backoffStep(SETTLE_RETRIES, count, 0);
      const waitMs = step.kind === "wait" ? step.ms : HOUR_MS;
      kept.set(key, { count, retryAt: Date.now() + waitMs });
      return { count, waitMs };
    },
    waits: (key) => (kept.get(key)?.retryAt ?? 0) > Date.now(),
    went: (key) => {
      kept.delete(key);
    },
  };
};
