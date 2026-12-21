/**
 * Which composers are on screen, how tall each stands and how far across
 * the window it reaches.
 *
 * A composer is the page's anchor at the foot of a conversation, and
 * anything else that floats at the bottom of the window (the desk's toasts)
 * has to clear it rather than land on its Send button. Each composer reports
 * itself while its conversation is showing; an overlay rises above the
 * tallest of those that reach under it, and stands in its corner over one
 * that ends short of it (a composer centred in a wide window, or beside the
 * side panel). No composer on screen (a config page, the fleet board) reads
 * as zero.
 */
import { SvelteMap } from "svelte/reactivity";

/** A composer as it stands on screen, px. */
interface Standing {
  /** Its right edge, from the window's left. */
  end: number;
  height: number;
}

const standing = new SvelteMap<object, Standing>();

/** Reports a composer on screen; the returned function takes it back. */
export function stand(composer: object, at: Standing): () => void {
  standing.set(composer, at);
  return () => {
    standing.delete(composer);
  };
}

/** The tallest composer reaching past `start` px from the window's left; 0 when none does. */
export function composerPast(start: number): number {
  let tallest = 0;
  for (const { end, height } of standing.values()) {
    if (end > start) {
      tallest = Math.max(tallest, height);
    }
  }
  return tallest;
}
