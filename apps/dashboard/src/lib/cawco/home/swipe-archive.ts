/**
 * A finger drawing a row to the left takes it off the list: the row follows
 * the finger, uncovering "Archive" behind it. Let go past a third of its
 * width, or thrown left faster than 0.3 px/ms, it leaves over the left edge
 * at the speed the hand gave it, and is archived as it is gone; drawn back
 * to the right as it is let go, or let go short, it springs home. A touch
 * catches it on either way, from where it is drawn. Once the archive is
 * answered, a row still in the list (the hub refused it) springs home from
 * off the edge. Only a finger: a pointer has the Archive button and the menu.
 *
 * Whose the touch is, the row's or the list's scroll, is motion/side-drag's
 * to say. The host keeps `touch-action: pan-y`, so a sideways drag is never
 * the browser's own pan.
 *
 * What moves says so (`data-swipe`): the row itself, the well that follows
 * it in from the right edge, and the well's words, held in the middle of
 * what is uncovered. Each is written its own transform, so a move restyles
 * the three and lays nothing out. `onswiping` hears the swipe start and end,
 * so the host draws the well only while there is a swipe to uncover it.
 *
 * A sheet that leaves under a sideways drag leaves a touch on the row alone:
 * the row says so as vaul's drawers read it (`data-vaul-no-drag`, honoured by
 * motion/drag.svelte.ts too), so the two never take one drag between them.
 */
import { detach } from "@cawco/core/detach";
import { flushSync } from "svelte";
import type { Attachment } from "svelte/attachments";
import { motionOk } from "#lib/platform/motion/curves.svelte.js";
import { sideDrag } from "#lib/platform/motion/side-drag.js";
import {
  integrate,
  spring as play,
  type Sample,
} from "#lib/platform/motion/spring.js";
import { catchSettle } from "../workspace/parked";

/** How much of its width drawn out counts as "meant it". */
const COMMIT = 1 / 3;
/** A flick: short but fast still counts, in px/ms. */
const FLICK = 0.3;
/**
 * How far off a thrown row is aimed, in its own widths: past the edge, so it
 * is still moving as it crosses it, and never slows to a stop on the screen.
 */
const AIM = 1.25;

/** Each part's transform while the row is drawn `x` px from rest, 0 or less. */
const PARTS: Record<string, (x: number) => string> = {
  row: (x) => `translate3d(${x}px, 0, 0)`,
  well: (x) => `translate3d(calc(100% + ${x}px), 0, 0)`,
  words: (x) => `translate3d(calc(${-x / 2}px - 50%), 0, 0)`,
};

export function swipeToArchive(
  /** Asks for the archive; settles once it is answered, either way. */
  onarchive: () => Promise<unknown>,
  onswiping: (swiping: boolean) => void
): Attachment<HTMLElement> {
  return (node) => {
    /** What moves, the row first; none at rest. */
    let parts: { el: HTMLElement; at: (x: number) => string }[] = [];
    /** Where the row is drawn, px from rest: 0 or left of it. */
    let x = 0;
    /** Where it was drawn as the finger took it. */
    let base = 0;
    let width = 0;
    /** It was let go to leave: until it is home, or gone and asked for. */
    let leaving = false;
    /** The archive is asked for and not yet answered: no touch moves the row. */
    let asked = false;
    let path: Sample[] = [];
    let animations: Animation[] = [];

    const paint = (at: number) => {
      x = Math.max(-width, Math.min(0, at));
      for (const part of parts) {
        part.el.style.transform = part.at(x);
      }
    };
    const stop = () => {
      for (const animation of animations) {
        animation.cancel();
      }
      animations = [];
    };
    /** Home: the stylesheet has the row back, and the well goes. */
    const land = () => {
      stop();
      for (const { el } of parts) {
        el.style.transform = "";
      }
      parts = [];
      x = 0;
      onswiping(false);
    };

    /** The row is off the edge: the archive is asked for, and a row still here once it is answered comes home. */
    const ask = () => {
      leaving = false;
      asked = true;
      detach(
        onarchive().finally(() => {
          asked = false;
          if (node.isConnected) {
            spring(0);
          }
        }),
        "swipe to archive"
      );
    };
    const arrive = () => {
      if (leaving) {
        paint(-width);
        stop();
        ask();
      } else {
        land();
      }
    };

    /** The way out: the spring toward the aim, cut where the row has crossed the edge. */
    const out = (velocity: number): Sample[] => {
      const aim = -width * AIM;
      const whole = integrate(x - aim, Math.min(0, velocity)).map((sample) => ({
        ...sample,
        x: sample.x + aim,
      }));
      const gone = whole.findIndex((at) => at.x <= -width);
      return whole.slice(0, Math.max(gone, 1) + 1);
    };

    /** Where it was let go to, from where it is drawn, at `velocity` px/s. */
    function spring(velocity: number) {
      stop();
      if (!motionOk.current) {
        // Nothing is thrown: it leaves from where the finger left it.
        if (leaving) {
          ask();
        } else {
          land();
        }
        return;
      }
      path = leaving ? out(velocity) : integrate(x, velocity);
      animations = play(
        path,
        parts.map(({ el, at }) => ({
          el,
          // A return the hand sped up is never carried past rest: there is
          // nothing on the row's other side.
          frame: (to) => ({
            transform: at(Math.max(-width, Math.min(0, to))),
          }),
        }))
      );
      const mine = animations;
      mine[0].finished.then(
        () => {
          if (animations === mine) {
            arrive();
          }
        },
        () => {
          /* a finger caught it mid-settle; it has it now */
        }
      );
    }

    const caught = catchSettle({
      animations: () => animations,
      items: () => [{ el: node, delta: 0 }],
      land: arrive,
      path: () => path,
      spring,
      stand: paint,
      stop,
    });

    node.setAttribute("data-vaul-no-drag", "");
    const unread = sideDrag(node, {
      land() {
        if (asked) {
          return false;
        }
        caught.hold();
        return !asked;
      },
      leave: caught.resume,
      // Toward the archive; either way once it is drawn out and caught.
      takes: (travel) => travel < 0 || x < 0,
      take() {
        caught.drop();
        leaving = false;
        base = x;
        if (parts.length > 0) {
          return;
        }
        width = node.offsetWidth;
        // The well is in the page before the first move is drawn.
        onswiping(true);
        flushSync();
        parts = Object.entries(PARTS).flatMap(([name, at]) =>
          [...node.querySelectorAll<HTMLElement>(`[data-swipe="${name}"]`)].map(
            (el) => ({ el, at })
          )
        );
      },
      move: (travel) => paint(base + travel),
      release(lifted, velocity) {
        const far = -x > width * COMMIT && velocity < FLICK;
        leaving = lifted && x < 0 && (far || velocity < -FLICK);
        spring(velocity * 1000);
      },
    });
    return () => {
      node.removeAttribute("data-vaul-no-drag");
      unread();
      // Let go to leave, and taken away before it was gone: still archived.
      if (leaving) {
        stop();
        ask();
      } else if (!asked && parts.length > 0) {
        land();
      }
    };
  };
}
