/**
 * The cards' styles. `cawco:card-sheet` is the house's sheet made for a
 * shadow root (hub page-css.ts `shadowSheet`: `:root` on the cards' own
 * root, rem through `--cawco-dials-rem`, Tailwind's registered properties as
 * declarations), parsed once into one constructed sheet that every card's
 * shadow root adopts. `cawco:page-sheet` is what must stand in the page's own
 * document: the house faces (a shadow root's `@font-face` loads nothing) and
 * the containment of what a card's shadow tree passes down to a slotted
 * component by inheritance (README, "Inheritance through a slot").
 *
 * A library that styles what it draws from a `<style>` it puts in the
 * document's head reaches no shadow root: torph 0.1.4, the kit's MorphText
 * (`style[data-torph]`, its `wn()`), drew the card foot's Send and count
 * twice. Its sheet is mirrored into every card's shadow root while it stands
 * in the head.
 */
import cardCss from "cawco:card-sheet";
import pageCss from "cawco:page-sheet";
import { DIALS_REM } from "../../../packages/core/src/dials-root";

let card;
/** torph's sheet, as it stands in the document's head now (empty while it stands nowhere). */
const morph = new CSSStyleSheet();
const MORPH = "style[data-torph]";
const mirrorMorph = () => {
  morph.replaceSync(document.head.querySelector(MORPH)?.textContent ?? "");
};
let watching = false;
/** The page's own part, once: put in its head as the first card connects. */
let paged = false;
const pageSheet = () => {
  if (paged) {
    return;
  }
  paged = true;
  const style = document.createElement("style");
  style.dataset.cawco = "page";
  style.textContent = pageCss;
  document.head.append(style);
};
/**
 * `root`'s sheets: the one card sheet, and the rem its lengths are written
 * in, the browser's own font size as the dials read it (decisions/host
 * dials.ts), never the project's root font size.
 */
export function adoptCardSheet(root) {
  pageSheet();
  if (!card) {
    card = new CSSStyleSheet();
    card.replaceSync(cardCss);
  }
  if (!watching) {
    watching = true;
    mirrorMorph();
    new MutationObserver(mirrorMorph).observe(document.head, {
      childList: true,
    });
  }
  root.adoptedStyleSheets = [card, morph];
  const probe = document.createElement("span");
  probe.style.cssText = "all: initial";
  root.append(probe);
  root.host.style.setProperty(DIALS_REM, getComputedStyle(probe).fontSize);
  probe.remove();
}
