/**
 * A finger from the screen's left edge draws the sidebar out with it
 * (Shell): one that lands within the edge's 16px and sets out inward has the
 * sheet under it from there, and lets it go open or shut as any finger does
 * that holds it (motion/drag `drawIn`). On its way in or out, the sheet is
 * taken from where it is drawn.
 * Read off the page itself, with nothing laid over it, so a tap or a scroll
 * that starts at the edge is the page's. A mouse is no finger, and goes by.
 * The sheet readies what it holds as the finger lands (`warm`), so the pull
 * draws it under the finger from its first frame.
 *
 * A touch on the composer's dock, or beside the composer in the few pixels
 * between it and the edge, is the composer's: its send, its chips row and its
 * field stand within the edge's reach. One on a float over the page (a
 * dialog, a drawer, their scrim) is the float's.
 */
import type { Attachment } from "svelte/attachments";
import { FLOAT } from "#lib/components/ui/top-layer.js";
import { drawIn } from "#lib/platform/motion/drag.svelte.js";
import { sideDrag } from "#lib/platform/motion/side-drag.js";

/** How far in from the edge a finger lands for its drag to be a pull. */
const REACH = 16;

/** Whether a touch is on a composer's dock, or level with the composer. */
const onComposer = (node: HTMLElement, touch: Touch): boolean =>
  (touch.target instanceof Element &&
    touch.target.closest("[data-composer-dock]") !== null) ||
  [...node.querySelectorAll('[data-slot="composer"]')].some((composer) => {
    const { top, height } = composer.getBoundingClientRect();
    return height > 0 && touch.clientY >= top;
  });

/** Whether a touch is on a float that is not `sheet`, nor the scrim `sheet` stands open over. */
const onFloat = (sheet: HTMLElement | null, touch: Touch): boolean => {
  const float =
    touch.target instanceof Element
      ? touch.target.closest(`${FLOAT}, [data-kit-scrim]`)
      : null;
  return (
    float !== null && float !== sheet && float !== sheet?.previousElementSibling
  );
};

export function edgePull({
  open,
  sheet,
  warm,
}: {
  open: () => void;
  sheet: () => HTMLElement | null;
  /** A finger landed where it may pull the sheet, or was not pulling it (motion/drag `drawIn`). */
  warm?: (on: boolean) => void;
}): Attachment<HTMLElement> {
  return (node) => {
    const drawn = drawIn({ open, surface: sheet, warm });
    return sideDrag(
      node,
      {
        land(touch) {
          const pulls =
            touch.clientX - node.getBoundingClientRect().left < REACH &&
            drawn.away() &&
            !onFloat(sheet(), touch) &&
            !onComposer(node, touch);
          if (pulls) {
            drawn.land();
          }
          return pulls;
        },
        leave: drawn.leave,
        takes: (inward) => inward > 0,
        take: drawn.take,
        move: drawn.move,
        release: drawn.release,
      },
      { first: true }
    );
  };
}
