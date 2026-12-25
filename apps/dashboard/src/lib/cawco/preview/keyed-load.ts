/**
 * A page that takes answers, drawn by a load that brought no key of its own
 * (core page-writes.ts): its mark was spent by an ask the browser made twice,
 * or lapsed while the frame waited to load. It takes typing as any other, and
 * keeps none of it, so its frame loads it again at an address of its own
 * before the person has it. Once: a browser no key is given to (an agent's)
 * shows the page as it came.
 */
import { loadOf } from "@cawco/core/page-writes";

/** Reads a frame's `cawco:ready`s. */
export class KeyedLoad {
  /** How often it was loaded again since a page last had its key. */
  #tries = 0;

  /**
   * Whether the page that says `ready`, loaded at `place` (a path on its
   * origin), is to be loaded again for its key. One that went on to another
   * place by itself is left there.
   */
  lacks(ready: Record<string, unknown>, place: string): boolean {
    if (ready.keyed === true) {
      this.#tries = 0;
    }
    if (
      ready.keyed !== false ||
      this.#tries > 0 ||
      typeof ready.url !== "string"
    ) {
      return false;
    }
    const at = URL.parse(ready.url);
    if (
      !at ||
      (loadOf(at.pathname)?.place ?? at.pathname) !==
        new URL(place, at).pathname
    ) {
      return false;
    }
    this.#tries += 1;
    return true;
  }
}
