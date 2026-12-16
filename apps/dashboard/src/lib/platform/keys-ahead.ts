/** The stand-in's own marker (app.html). */
const STAND = "data-keys-ahead";

/** The page's one stand-in, app.html's. */
function standIn(): HTMLTextAreaElement {
  const stand = document.querySelector<HTMLTextAreaElement>(
    `textarea[${STAND}]`
  );
  if (!stand) {
    throw new Error(`keys-ahead: app.html holds no textarea[${STAND}]`);
  }
  return stand;
}

/**
 * The keys for a field in a surface still moving in, taken in the press
 * that opened it.
 *
 * iOS raises its keyboard only for a field focused inside a person's
 * gesture, and as the keyboard comes it pans the page to the caret where
 * WebKit last laid it out. A field focused in the press that opens a
 * bottom sheet is laid out below the screen, the sheet's entrance just
 * begun: the page panned with the keyboard, the sheet's head and prompt out
 * of view (New Session, iOS 27.2 Simulator, 2026-12-05; a transform on
 * the field for the focus, React
 * Aria's usePreventScroll, kept the focus from panning but not the
 * keyboard). So the press focuses a stand-in where the field will stand
 * once the surface rests (`at`, in the viewport), unseen, which WebKit
 * reveals as the field itself would be, and the field takes the focus from
 * it once the surface stands still (`settled`), with what was typed into it
 * meanwhile. With the keyboard up, iOS lets a script move the focus to
 * another field and keeps the keyboard. A stand-in at the screen's top
 * instead, WebKit panned the page by the keyboard's height as it rose, in 2
 * of 3 opens, and the sheet was out of view for 30-50ms.
 *
 * The stand-in is one element for the page's life (app.html
 * `data-keys-ahead`), placed and focused at each press and parked after,
 * never put in the page or taken out in a press: with the app under a
 * `display: contents` root, and once anything had held a selection, WebKit
 * restyled the whole page for a child of <body> put in, and again for a
 * once-focused field taken out (New Session's open, 200-310ms each at 3,684
 * elements in Linux WebKit 27.2; 0-2ms once it stays).
 *
 * `take` focuses the field and is handed what was typed. Returns the call
 * off, which parks the stand-in.
 */
export function keysAhead(
  at: { top: number; left: number },
  settled: Promise<unknown>,
  take: (typed: string) => void
): () => void {
  const stand = standIn();
  stand.value = "";
  // Where the field will stand once the surface rests.
  stand.style.top = `${at.top}px`;
  stand.style.left = `${at.left}px`;
  // The surface's own focus trap (bits-ui FocusScope, on the document's
  // capture) takes back a focus outside it, the stand-in's too, and the
  // keyboard never came: the window's capture hears it first, and keeps it
  // from the trap.
  const held = (event: FocusEvent) => {
    if (event.target === stand) {
      event.stopImmediatePropagation();
    }
  };
  addEventListener("focusin", held, true);
  stand.focus({ preventScroll: true });
  let live = true;
  const drop = () => {
    live = false;
    removeEventListener("focusin", held, true);
    if (document.activeElement === stand) {
      stand.blur();
    }
    stand.value = "";
  };
  settled.then(
    () => {
      if (!live) {
        return;
      }
      // Only while the stand-in still holds the focus: a press elsewhere
      // meanwhile took it on purpose.
      const typed = document.activeElement === stand ? stand.value : null;
      if (typed !== null) {
        take(typed);
      }
      drop();
    },
    () => drop()
  );
  return drop;
}
