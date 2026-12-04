/**
 * How every diff is laid out, unified or split, as the person last chose it
 * in any diff's head (DiffLayoutSwitch): one choice for the inline diff and
 * the full view alike, kept in this browser's storage, unified until they
 * choose.
 */
import { store, stored } from "#lib/platform/storage.js";

export type DiffStyle = "unified" | "split";

const KEY = "cawco:diff-layout";

/** Unified as the server draws it, until a mounted diff reads the kept choice (`load`). */
let style = $state<DiffStyle>("unified");
let loaded = false;

export const diffLayout = {
  get style(): DiffStyle {
    return style;
  },
  set style(next: DiffStyle) {
    style = next;
    store("local", KEY, next);
  },
  /**
   * Reads the kept choice once, from an effect of a mounted diff: after
   * hydration, so the server's page and the first client render agree.
   */
  load(): void {
    if (loaded) {
      return;
    }
    loaded = true;
    if (stored("local", KEY) === "split") {
      style = "split";
    }
  },
};
