import type { Attachment } from "svelte/attachments";

/**
 * A press answers a card only where the finger went down on it as it stood
 * drawn, asking what it asks now. One whose finger went down before the
 * frame that drew it so was aimed at what stood there before (the last
 * card, or the page as the card rose or moved under it) and answers
 * nothing. One that went down after counts, however soon: a run of asks is
 * answered as fast as the person taps, the next tap landing on the next
 * card's button. A key's own click has no `detail` and is always meant:
 * 1, 2, Enter.
 *
 * `drawn`: what it shows where it stands, while it is up with its controls
 * taking presses, said anew each time that changes (the ask, its question,
 * its place in a list); null while it is not up. Attach it to the card's
 * root: made again with each change, so the finger must go down after it.
 */
export const pressesAsDrawn =
  (drawn: string | null): Attachment<HTMLElement> =>
  (node) => {
    /** The start of the frame that drew it so, on the events' clock; none until that frame. */
    let drawnAt = Number.POSITIVE_INFINITY;
    /** When the finger or the mouse went down in it last, until its click. */
    let downAt: number | null = null;
    const frame =
      drawn === null
        ? 0
        : requestAnimationFrame((at) => {
            drawnAt = at;
          });
    const down = (event: PointerEvent) => {
      downAt = event.timeStamp;
    };
    const click = (event: MouseEvent) => {
      const at = downAt;
      downAt = null;
      // Walking the run answers nothing, and is pressed as fast as he reads.
      const walks =
        event.target instanceof Element && event.target.closest("[data-walks]");
      if (!walks && event.detail > 0 && (at === null || at < drawnAt)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    node.addEventListener("pointerdown", down, true);
    node.addEventListener("click", click, true);
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener("pointerdown", down, true);
      node.removeEventListener("click", click, true);
    };
  };
