/**
 * A finger from the screen's left edge draws the sidebar out with it
 * (Shell): one that lands within the edge's 16px and sets out inward has the
 * sheet under it from there, and lets it go open or shut as any finger does
 * that holds it (motion/drag `drawIn`). On its way in or out, the sheet is
 * taken from where it is drawn. A mouse is no finger, and goes by.
 * The sheet readies what it holds as the finger lands (`warm`), so the pull
 * draws it under the finger from its first frame.
 *
 * The pull is heard on a strip of its own, the edge's width, standing at the
 * leading edge of each box the page's left edge lies in: a page's scroller
 * (`sticky`, so it stands there however far the scroller has gone), the
 * Shell's page for a page that scrolls there, a pane with no transcript. A
 * box holding another such box leaves the edge to it. Only the strip is
 * heard: a listener that may hold a scroll
 * makes the browser ask the page before any scroll under it begins, and a
 * finger is heard only by what it lands on and that thing's ancestors. The
 * strip lies inside what it stands in, so a finger that goes up or down on it
 * scrolls that scroller as anywhere else, and it says `pan-y`, so the strip
 * of conversations never takes its sideways drag. It stands over the
 * box's padding (the page's inset is its width): a tap on it presses what
 * stands under it, a row or a button that reaches the edge. It stands only
 * under the drawer's line where a finger may touch the screen.
 *
 * A touch on the composer's dock, or beside the composer in the few pixels
 * between it and the edge, is the composer's: its send, its chips row and its
 * field stand within the edge's reach.
 */
import type { Attachment } from "svelte/attachments";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { drawIn } from "#lib/platform/motion/drag.svelte.js";
import { sideDrag } from "#lib/platform/motion/side-drag.js";

/** What the edge pulls out: the drawer's sheet, while the Shell draws one. */
interface Pulled {
  open: () => void;
  sheet: () => HTMLElement | null;
  /** A finger landed where it may pull the sheet, or was not pulling it (motion/drag `drawIn`). */
  warm?: (on: boolean) => void;
}

let pulled: Pulled | null = null;

/** The Shell's drawer sheet is what every strip pulls, until the returned call. */
export function pullsOut(sheet: Pulled): () => void {
  pulled = sheet;
  return () => {
    if (pulled === sheet) {
      pulled = null;
    }
  };
}

/** The strip: the edge's 16px (`w-4`), under the drawer's line (`max-desk`) where a finger may touch the screen. */
const STRIP =
  "hidden max-desk:[@media(any-pointer:coarse)]:block top-0 start-0 w-4 shrink-0 touch-pan-y select-none";

/** Whether a touch is on a composer's dock, or level with a composer on screen. */
const onComposer = (touch: Touch): boolean =>
  (touch.target instanceof Element &&
    touch.target.closest("[data-composer-dock]") !== null) ||
  [...document.querySelectorAll('[data-slot="composer"]')].some((composer) => {
    const { top, bottom, height } = composer.getBoundingClientRect();
    return (
      height > 0 && bottom > 0 && top < innerHeight && touch.clientY >= top
    );
  });

/** What a tap presses. */
const PRESSED =
  "a[href], button, summary, label, [role=button], [role=link], [role=tab], input, textarea, select, [contenteditable=true]";

/** What a tap puts the caret in. */
const TYPED = "input, textarea, select, [contenteditable=true]";

/**
 * A tap on the strip is a tap on what stands under it: a row or a button
 * that reaches the screen's edge is pressed there as anywhere along it.
 */
const pressUnder = (strip: HTMLElement, event: MouseEvent): void => {
  strip.style.pointerEvents = "none";
  const under = document.elementFromPoint(event.clientX, event.clientY);
  strip.style.pointerEvents = "";
  const pressed = under?.closest<HTMLElement>(PRESSED);
  if (!pressed) {
    return;
  }
  if (pressed.matches(TYPED)) {
    pressed.focus();
  } else {
    pressed.click();
  }
};

/** What makes a box a scroller, whose strip stands in its flow. */
const SCROLLS = /auto|scroll|hidden/u;

/** Marks a box that stands a strip. */
const BOX = "data-edge-box";

/**
 * A box that holds a box standing its own strip leaves the edge to it: the
 * inner box is what a finger scrolls there.
 */
const yieldsIn = (box: Element): void => {
  const strip = [...box.children].find(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.dataset.slot === "edge-pull"
  );
  if (strip) {
    strip.style.display = box.querySelector(`[${BOX}]`) ? "none" : "";
  }
};

/** The boxes round `box` that stand strips, nearest first. */
const boxesRound = (box: Element): Element[] => {
  const round: Element[] = [];
  for (
    let at = box.parentElement?.closest(`[${BOX}]`);
    at;
    at = at.parentElement?.closest(`[${BOX}]`)
  ) {
    round.push(at);
  }
  return round;
};

/**
 * Stands the strip last in `box`, over everything it holds, at its leading
 * edge over its whole visible height, taking no room in it.
 */
function stand(box: HTMLElement, strip: HTMLElement): () => void {
  box.append(strip);
  box.setAttribute(BOX, "");
  const round = boxesRound(box);
  yieldsIn(box);
  for (const outer of round) {
    yieldsIn(outer);
  }
  const fit = () => {
    const style = getComputedStyle(box);
    if (!SCROLLS.test(style.overflowY)) {
      strip.style.position = "absolute";
      strip.style.insetBlock = "0";
      return;
    }
    // In the scroller's flow, last, as tall as the scroller and taking back
    // the room it stands in, so nothing beside it moves and it draws nothing
    // past the scroller's end; `sticky` holds it in view, from the
    // scroller's top to its foot. A sticky box is held inside the
    // scroller's padding, and its margins inside the scroller's content
    // box, so both reach out over the padding.
    const top = Number.parseFloat(style.paddingTop);
    const foot = Number.parseFloat(style.paddingBottom);
    const lead = Number.parseFloat(style.paddingInlineStart);
    const tall = box.clientHeight;
    strip.style.position = "sticky";
    strip.style.height = `${tall}px`;
    strip.style.marginBlock = `${foot - tall}px ${-foot}px`;
    strip.style.marginInlineStart = `${-lead}px`;
    strip.style.insetBlock = `${-top}px ${-foot}px`;
    strip.style.insetInlineStart = `${-lead}px`;
  };
  // Sized in the frame after the box's first report: until then it is an
  // empty block, as tall as nothing.
  const sizes = frameObserver(fit);
  sizes.observe(box);
  return () => {
    sizes.disconnect();
    strip.remove();
    box.removeAttribute(BOX);
    for (const outer of round) {
      yieldsIn(outer);
    }
  };
}

/**
 * The edge's strip, standing last in the box it is attached to (a page's
 * scroller, the Shell's page, a pane), heard for the pull.
 */
export const edgePull: Attachment<HTMLElement> = (box) => {
  const strip = document.createElement("div");
  strip.className = STRIP;
  strip.dataset.slot = "edge-pull";
  strip.ariaHidden = "true";
  const unstand = stand(box, strip);
  const press = (event: MouseEvent) => pressUnder(strip, event);
  strip.addEventListener("click", press);
  let drawn: ReturnType<typeof drawIn> | null = null;
  const unread = sideDrag(
    strip,
    {
      land(touch) {
        drawn = pulled
          ? drawIn({
              open: pulled.open,
              surface: pulled.sheet,
              warm: pulled.warm,
            })
          : null;
        if (!drawn?.away() || onComposer(touch)) {
          return false;
        }
        drawn.land();
        return true;
      },
      leave: () => drawn?.leave(),
      takes: (inward) => inward > 0,
      take: () => drawn?.take(),
      move: (inward) => drawn?.move(inward),
      release: (lifted, speed) => drawn?.release(lifted, speed),
    },
    { first: true }
  );
  return () => {
    unread();
    strip.removeEventListener("click", press);
    unstand();
  };
};
