/**
 * When a workspace that could not be cut yet is cut again (workspaces.ts
 * `cutStop`): what waits for it is a message or a brief the hub keeps, so it is
 * tried for as long as that waits. A cut its machine refuses for a folder that
 * is away costs it a look at that folder, asked before anything else, and is
 * asked again as any place waited for is (places-back.ts); any other may have
 * run to its end, and is asked less and less often.
 */
import { type BackoffPolicy, backoffWait } from "@cawco/core/backoff";
import { MINUTE_MS } from "@cawco/core/time";
import { LOOK_MS } from "./folder-stands";
import type { HubLifetimeShape, HubTimer } from "./lifetime";

const CUT_RETRIES: BackoffPolicy = {
  firstMs: LOOK_MS,
  mostMs: 10 * MINUTE_MS,
  giveUp: {
    never:
      "a message or a brief waits on it, and its session's row, or its delegate's chip, says why until it goes",
  },
};

export interface CutTries {
  /** `key` was cut, or never will be: nothing asks for it again. */
  readonly done: (key: string) => void;
  /** `key` was not cut: `ask` asks for it again, in place of any ask still to come. `away`: for a folder that is away. */
  readonly notYet: (key: string, away: boolean, ask: () => void) => void;
}

export const createCutTries = (
  lifetime: Pick<HubLifetimeShape, "after" | "cancel">
): CutTries => {
  const kept = new Map<string, { timer: HubTimer; tries: number }>();
  return {
    done: (key) => {
      lifetime.cancel(kept.get(key)?.timer);
      kept.delete(key);
    },
    notYet: (key, away, ask) => {
      const before = kept.get(key);
      lifetime.cancel(before?.timer);
      const tries = (before?.tries ?? 0) + 1;
      kept.set(key, {
        tries,
        timer: lifetime.after(
          "a workspace cut again",
          away ? LOOK_MS : backoffWait(CUT_RETRIES, tries),
          ask
        ),
      });
    },
  };
};
