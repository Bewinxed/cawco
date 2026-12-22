/**
 * Starts the one-time move of unsent words (unsent-words.ts, core
 * unsent-words.ts) once this page has settled, and nothing at all once
 * every origin has been read: this move's alone, and deleted with it.
 */
import { whenIdle } from "#lib/platform/idle-build.svelte.js";
import { store, stored } from "#lib/platform/storage.js";

/** Set once every origin has been read. */
const MOVED_FLAG = "cawco-unsent-moved";

/** How long after the page starts the move does, ms: past its first seconds, which are its load's (idle-build `START_MS`). Our call. */
const START_MS = 5000;

/** Starts it; answers the stop. */
export function startUnsentMove(): () => void {
  if (stored("local", MOVED_FLAG)) {
    return () => undefined;
  }
  let cancel: (() => void) | undefined;
  const wait = setTimeout(() => {
    cancel = whenIdle(() => {
      import("./unsent-words")
        .then((move) => move.moveUnsent())
        .then((whole) => {
          if (whole) {
            store("local", MOVED_FLAG, "1");
          }
        })
        .catch((error: unknown) => {
          // Asked for again as the dashboard next starts.
          console.warn("[unsent] not moved:", error);
        });
    });
  }, START_MS);
  return () => {
    clearTimeout(wait);
    cancel?.();
  };
}

/** What a page's own tab brings of artifact `id`'s ({@link UNSENT_ASKED}), taken. */
export function startHandedOver(id: string): void {
  import("./unsent-words")
    .then((move) => move.takeHanded(id))
    .catch((error: unknown) => {
      // They stand where they were: the page's tab hands them over again.
      console.warn("[unsent] not taken:", error);
    });
}
