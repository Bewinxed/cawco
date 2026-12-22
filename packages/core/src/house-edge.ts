/**
 * Where CawCo's own part of a page ends. A decision page draws the
 * project's components beside its cards in one document (house-root.ts),
 * and an event that starts in the cards' shadow root goes on to that
 * document's body, its document and its window, where a project's shortcut
 * handler that cancels a digit kept it out of the note being typed. So what
 * the person types in CawCo's part goes no further than the element that
 * holds it ({@link keepIn}): the cards' host, an HTML page's dials' and the
 * overlay's own. What of CawCo's has to hear it stands inside that element,
 * on it, or on the window in capture.
 *
 * The window and the document hear an event in capture before the cards do,
 * so a listener of the project's there that cancels what is typed can't be
 * kept out this way. A build's read finds such a story by typing beside it
 * (stage-build.ts `BuiltSize.typable`), and it stands in a frame.
 */

/**
 * What a field takes in and what tells of it: keys, words, the clipboard,
 * an input method and the focus; and what scrolls the cards, selects their
 * words or opens their menu, which a component that locks its own page
 * cancels for the whole document. A press is not of them: a menu a
 * component opened closes on one anywhere.
 */
const KEPT = [
  "keydown",
  "keypress",
  "keyup",
  "beforeinput",
  "input",
  "paste",
  "copy",
  "cut",
  "compositionstart",
  "compositionupdate",
  "compositionend",
  "focusin",
  "focusout",
  "wheel",
  "touchmove",
  "selectstart",
  "contextmenu",
] as const;

/** The element of the page's own document `event` began on, or that holds the shadow tree it began in; null where it began on none. */
export function pageElementOf(event: Event): Element | null {
  for (const node of event.composedPath()) {
    if (node instanceof Element && node.getRootNode() === document) {
      return node;
    }
  }
  return null;
}

/**
 * What the person types in `edge` ({@link KEPT}) goes no further than it,
 * each listener inside it and on it having heard it; what began in the
 * page's own elements slotted into it goes on. Escape goes on too: it types
 * nothing, and closes what stands open anywhere, a menu of the kit's in the
 * cards (bits-ui hears it on the document) as a component's.
 */
export function keepIn(edge: Element): void {
  for (const type of KEPT) {
    edge.addEventListener(
      type,
      (event) => {
        if (
          pageElementOf(event) === edge &&
          !(event instanceof KeyboardEvent && event.key === "Escape")
        ) {
          event.stopPropagation();
        }
      },
      { passive: true }
    );
  }
}
