/**
 * Where each composer on screen stands, for what floats in the window's
 * corner.
 *
 * A composer is the page's anchor at the foot of a conversation, and
 * anything else that floats at the bottom of the window (the desk's toasts)
 * has to clear it rather than land on its Send button. Each composer reports
 * its own place while it is on screen, whatever page draws it: a tab, a
 * project's panel, a decision page's note, Caw's panel. So does a framed
 * page's own foot bar, whose Send is as much in the way. An overlay rises
 * above those it would overlap ({@link composersUnder}), and stands in its
 * corner beside one that ends short of it (a composer centred in a wide
 * window, or beside the side panel) or under one that stands higher than it
 * reaches (New project's, a view's ask).
 */
import type { Attachment } from "svelte/attachments";
import { SvelteMap } from "svelte/reactivity";
import { frameObserver } from "#lib/platform/frame-observer.js";

/** A composer as it stands on screen, px. */
interface Standing {
  /** Its right edge, from the window's left. */
  end: number;
  /** Its dock's foot, over the window's. */
  foot: number;
  /** How high all it draws stands over that foot. */
  height: number;
}

const standing = new SvelteMap<object, Standing>();

/**
 * On a composer: reports it while `shown` says it is on screen, as high as
 * `height` says all it draws stands over its dock's foot (its own height,
 * with none). Its place is read as it, its dock or the window changes size,
 * and as a box it stands in ends a move, which resizes nothing (a project's
 * panel sliding in with its track, a float opening).
 */
export const composerStands =
  (shown: () => boolean, height?: () => number): Attachment<HTMLElement> =>
  (node) => {
    const composer = {};
    const dock = node.closest<HTMLElement>('[data-slot="dock"]') ?? node;
    let place = $state.raw<Standing | null>(null);
    let read: Standing | null = null;
    const places = frameObserver(
      () => {
        place = read;
      },
      {
        read: () => {
          read = {
            end: node.getBoundingClientRect().right,
            foot: window.innerHeight - dock.getBoundingClientRect().bottom,
            height: node.offsetHeight,
          };
        },
      }
    );
    for (const box of new Set([node, dock, document.documentElement])) {
      places.observe(box);
    }
    const moved = ({ target }: Event): void => {
      if (target instanceof Element && target.contains(dock)) {
        places.readNext();
      }
    };
    document.addEventListener("transitionend", moved);
    document.addEventListener("animationend", moved);
    $effect(() => {
      if (!(place && shown())) {
        return;
      }
      standing.set(composer, {
        ...place,
        height: height?.() ?? place.height,
      });
      return () => {
        standing.delete(composer);
      };
    });
    return () => {
      places.disconnect();
      document.removeEventListener("transitionend", moved);
      document.removeEventListener("animationend", moved);
    };
  };

/** The corner of the window an overlay stands in, px. */
interface Corner {
  /** Its left edge, from the window's left. */
  from: number;
  /** What it keeps under it at rest. */
  rest: number;
  /** How tall it stands. */
  tall: number;
}

/**
 * How high over the window's foot the composers in an overlay's way reach; 0
 * with none in it. One is in its way where the two would overlap: the lowest
 * is cleared first, and from there the next one the overlay then meets.
 */
export function composersUnder({ from, rest, tall }: Corner): number {
  let clear = 0;
  for (const { end, foot, height } of [...standing.values()].toSorted(
    (a, b) => a.foot - b.foot
  )) {
    const top = foot + height;
    if (end > from && top > clear && foot < clear + rest + tall) {
      clear = top;
    }
  }
  return clear;
}
