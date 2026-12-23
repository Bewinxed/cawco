/**
 * What a person comes to that opens an artifact: the pointer at rest on it,
 * the keyboard's focus, a press. An opener names what it opens,
 * `data-opens-artifact`, or is a link to it in its session (core
 * `artifactStopHref`); one watch of a document reads them all, the
 * dashboard's (wake-ahead.ts) and a decision page's own (decisions/host
 * Host.svelte).
 */

import { LET_GO } from "@cawco/core/let-go";

/** How long the pointer rests before it is on its way to a press, short of which it only crossed: SvelteKit's own for `data-sveltekit-preload-data="hover"` (its client's `setTimeout(…, 20)` after the last move). */
const REST_MS = 20;

const OPENERS = '[data-opens-artifact], a[href*="artifact="]';

/** The artifact that what stands under `target` opens; null for none. */
function openedBy(target: EventTarget | null): string | null {
  const opener = target instanceof Element ? target.closest(OPENERS) : null;
  if (!opener) {
    return null;
  }
  return (
    opener.getAttribute("data-opens-artifact") ||
    (opener instanceof HTMLAnchorElement
      ? new URL(opener.href).searchParams.get("artifact")
      : null)
  );
}

/** `near` told each artifact the person comes to an opener of in `doc`, once as they come to it; the call that stops. */
export function watchOpeners(
  doc: Document,
  near: (artifact: string) => void
): () => void {
  let rest: ReturnType<typeof setTimeout> | undefined;
  let on: string | null = null;
  const come = (target: EventTarget | null) => {
    clearTimeout(rest);
    const id = openedBy(target);
    if (id === on) {
      return;
    }
    on = id;
    if (id) {
      near(id);
    }
  };
  const moved = ({ target }: Event) => {
    clearTimeout(rest);
    rest = setTimeout(() => come(target), REST_MS);
  };
  const reached = ({ target }: Event) => come(target);
  const stop = new AbortController();
  const { signal } = stop;
  doc.addEventListener("pointermove", moved, { passive: true, signal });
  // A Preview's frame takes the moves over it: coming onto it is all this document hears.
  doc.addEventListener("pointerover", moved, { passive: true, signal });
  doc.addEventListener("focusin", reached, { signal });
  doc.addEventListener("pointerdown", reached, { capture: true, signal });
  return () => {
    clearTimeout(rest);
    stop.abort(LET_GO);
  };
}
