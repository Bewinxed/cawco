/**
 * What stays open on a pass past the request that opened it, a socket or a
 * stream of events, for as long as that pass lives and no longer: its end
 * comes by the clock, or as the hub says the passes moved (wire.ts `passes`:
 * a session ended, a device unpaired, a pass replaced or taken back). Every
 * other request meets the lock itself.
 */
import { Effect, FiberMap } from "effect";
import type { LivePass } from "../db/preview-passes";

/**
 * How long a pass is taken at its word before its row is read again: a
 * machine that slept wakes with its timers late, and a hub that is away says
 * nothing. Our call; one read by key for each pass something stands on.
 */
const READ_AGAIN_MS = 60_000;

export const makeStanding = Effect.fnUntraced(function* (
  /** When pass `id` ends, as its row says now; undefined once it is gone. */
  endOf: (id: string) => Date | undefined
) {
  /** What stands on each pass, by its id: how each is closed. */
  const held = new Map<string, Set<() => void>>();
  const run = yield* FiberMap.makeRuntime<never, string>();

  /** Follows pass `id` to its end, then closes what stands on it. */
  const follow = (id: string): Effect.Effect<void> =>
    Effect.suspend(() => {
      const left = (endOf(id)?.getTime() ?? 0) - Date.now();
      if (left > 0) {
        return Effect.andThen(
          Effect.sleep(Math.min(left, READ_AGAIN_MS)),
          follow(id)
        );
      }
      const ended = held.get(id) ?? [];
      held.delete(id);
      for (const close of ended) {
        close();
      }
      return Effect.void;
    });

  return {
    /** `close` is called as `pass` ends, unless the release this answers came first. */
    on: (pass: Pick<LivePass, "id">, close: () => void): (() => void) => {
      const on = held.get(pass.id) ?? new Set();
      on.add(close);
      held.set(pass.id, on);
      run(pass.id, follow(pass.id));
      return () => {
        on.delete(close);
        if (on.size === 0 && held.get(pass.id) === on) {
          held.delete(pass.id);
          run(pass.id, Effect.void);
        }
      };
    },
    /** The passes moved: each one something stands on is read again now. */
    moved: (): void => {
      for (const id of held.keys()) {
        run(id, follow(id));
      }
    },
  };
});

export type Standing = Effect.Success<ReturnType<typeof makeStanding>>;
