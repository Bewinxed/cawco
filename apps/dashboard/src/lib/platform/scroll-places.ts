/**
 * A part put away and shown again (`data-away`) keeps where its scrollers
 * stood, in a box that comes back at another size first (a pane's tab: Library shown again
 * while the pane is still as wide as Preview wants it, its grid half as
 * tall). The browser brings a hidden scroller back where it was, cut to what
 * it can scroll that moment, and the pane then narrows to the width it was
 * left at with the place lost: 994px came back as 137. So from the moment
 * it shows again, each scroller is taken to its place as its box comes to
 * hold it, until all stand there or the reader scrolls themself.
 *
 *   {@attach scrollPlaces}   on the part that is put away and shown
 */
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";
import { frameObserver } from "./frame-observer";

/** The reader's own hand on a scroller: their place from here. */
const HANDS = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

export const scrollPlaces: Attachment<HTMLElement> = (part) => {
  /** Where the reader last left each scroller in it. */
  const places = new Map<Element, number>();
  const awayNow = () => part.hasAttribute("data-away");
  let away = awayNow();
  /** Shown again, its scrollers not yet all back. */
  let returning = false;

  const bring = () => {
    if (!returning) {
      return;
    }
    let back = true;
    for (const [scroller, top] of places) {
      if (!scroller.isConnected) {
        places.delete(scroller);
      } else if (scroller.scrollTop < top) {
        scroller.scrollTop = top;
        back &&= scroller.scrollTop >= top - 1;
      }
    }
    returning = !back;
  };
  const sizes = frameObserver(bring);
  sizes.observe(part);

  const shows = new MutationObserver(() => {
    if (awayNow() === away) {
      return;
    }
    away = awayNow();
    returning = !away && places.size > 0;
  });
  shows.observe(part, { attributeFilter: ["data-away"] });

  const offs = [
    on(
      part,
      "scroll",
      ({ target }) => {
        // What the browser cut a place to on the way back is not the reader's.
        if (target instanceof Element && !(away || returning)) {
          places.set(target, target.scrollTop);
        }
      },
      { capture: true, passive: true }
    ),
    ...HANDS.map((hand) =>
      on(
        part,
        hand,
        () => {
          returning = false;
        },
        { capture: true, passive: true }
      )
    ),
  ];
  return () => {
    sizes.disconnect();
    shows.disconnect();
    for (const off of offs) {
      off();
    }
  };
};
