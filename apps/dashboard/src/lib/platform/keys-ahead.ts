/**
 * The keys for a field in a surface still moving in, taken in the press
 * that opened it.
 *
 * iOS raises its keyboard only for a field focused inside a person's
 * gesture, and as the keyboard comes it pans the page to the caret where
 * WebKit last laid it out. A field focused in the press that opens a
 * bottom sheet is laid out below the screen, the sheet's entrance just
 * begun: the page panned with the keyboard, the sheet's head and prompt out
 * of view for 50ms until the shell followed it (New Session, iOS 27.2
 * Simulator, 2026-12-05; a transform on the field for the focus, React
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
 * `take` focuses the field and is handed what was typed. Returns the call
 * off, which drops the stand-in.
 */
export function keysAhead(
  at: { top: number; left: number },
  settled: Promise<unknown>,
  take: (typed: string) => void
): () => void {
  const stand = document.createElement("textarea");
  stand.setAttribute("aria-hidden", "true");
  stand.tabIndex = -1;
  stand.autocapitalize = "sentences";
  // 16px, so iOS does not zoom to it; unseen, where the field will stand.
  stand.style.cssText = `position: fixed; top: ${at.top}px; left: ${at.left}px; width: 1px; height: 1px; padding: 0; border: 0; opacity: 0; font-size: 16px; pointer-events: none; resize: none`;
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
  document.body.append(stand);
  stand.focus({ preventScroll: true });
  let live = true;
  const drop = () => {
    live = false;
    removeEventListener("focusin", held, true);
    stand.remove();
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
