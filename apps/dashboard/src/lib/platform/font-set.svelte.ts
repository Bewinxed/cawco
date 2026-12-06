/**
 * The font set the person picks (core house-faces.ts `FONT_SETS`), kept as
 * the theme is: their own choice, nothing measured. localStorage is the
 * page's copy and its source; the server's copy is the `cawco-font-set`
 * pref (prefs.ts), so its first paint is in the picked faces: it names the
 * set on `<html data-face>` and links that set's sheet (hooks.server.ts,
 * app.html). A switch applies at once: the new set's sheet is linked after
 * the old one, so its faces, served under the same families (core
 * font-sets.ts `SET_FAMILY`), are the ones every role draws in as they
 * load, and the old sheet goes.
 */
import { type FontSet, HOUSE_SET, isFontSet } from "@cawco/core/font-sets";
import { browser } from "$app/env";
import { FACE_FAMILIES, FACE_SHEETS } from "./face-sheets";
import { FONT_SET_PREF, keepPrefs } from "./prefs";
import { store, stored } from "./storage";

/** The sheet app.html links for the set in use. */
const FACE_SHEET_ID = "cawco-face-sheet";

/** The set the page stands in: what the server drew, which app.html set from the kept copy where they differ. */
const drawn = (): FontSet => {
  const named = browser ? document.documentElement.dataset.face : undefined;
  return isFontSet(named) ? named : HOUSE_SET;
};

class FontSetState {
  current = $state<FontSet>(drawn());

  constructor() {
    if (browser) {
      const kept = stored("local", FONT_SET_PREF);
      // The server's copy follows the page's: where the server drew another
      // set (its cookie cleared, or kept before it existed), the page's is
      // sent again.
      if (
        isFontSet(kept) &&
        kept !== document.documentElement.dataset.faceServed
      ) {
        keepPrefs({ [FONT_SET_PREF]: kept });
      }
    }
  }

  /** Picks `set`: kept at once, and the page turned to it as its faces arrive. */
  set(set: FontSet): void {
    if (set === this.current) {
      return;
    }
    this.current = set;
    store("local", FONT_SET_PREF, set);
    keepPrefs({ [FONT_SET_PREF]: set });
    this.#turn(set).catch(() => {
      // Nothing in the turn refuses: a sheet or face that fails to load
      // leaves its fallback drawn, and the set stands named.
    });
  }

  /** Turns the page to `set`: its sheet in after the old one, its faces loaded, the old sheet out. */
  async #turn(set: FontSet): Promise<void> {
    const old = document.getElementById(FACE_SHEET_ID);
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = FACE_SHEETS[set];
    const linked = new Promise<void>((done) => {
      sheet.addEventListener("load", () => done(), { once: true });
      sheet.addEventListener("error", () => done(), { once: true });
    });
    (old ?? document.head.lastChild)?.after(sheet);
    await linked;
    await Promise.all(
      FACE_FAMILIES.map((family) =>
        document.fonts.load(`1em "${family}"`).catch(() => [])
      )
    );
    // A later pick took over while this one loaded: it applies its own.
    if (this.current !== set) {
      sheet.remove();
      return;
    }
    document.documentElement.dataset.face = set;
    old?.remove();
    sheet.id = FACE_SHEET_ID;
  }
}

export const fontSet = new FontSetState();

/**
 * Links the sheet of the set in use where the server linked none: the
 * stage's page, app.html with its placeholders left empty
 * (.storybook/preview.ts). In the app the server's link stands, and this
 * does nothing.
 */
export function linkFaceSheet(): void {
  if (!browser) {
    return;
  }
  const linked = document.getElementById(FACE_SHEET_ID);
  if (linked?.getAttribute("href")) {
    return;
  }
  const sheet = linked ?? document.createElement("link");
  sheet.id = FACE_SHEET_ID;
  sheet.setAttribute("rel", "stylesheet");
  sheet.setAttribute("href", FACE_SHEETS[fontSet.current]);
  if (!linked) {
    document.head.append(sheet);
  }
}
