/**
 * Drag to dismiss: a surface that came in from an edge goes back out through
 * it under the finger. The one helper every side sheet uses (ui/sheet), and
 * the one the workspace's and the new-session dialog's sheets adopt.
 *
 *   {@attach dragToDismiss({ edge: "left", dismiss: () => (open = false), fade: () => scrim })}
 *
 * The surface tracks the finger 1:1 along its axis. Dragged the other way,
 * past where it rests, a sheet from the top or bottom gives a little and no
 * more (the deck's rubber band); a side sheet holds still, since it stands
 * against the screen's side and a give opened a gap between them that the
 * page showed through. Let go past 30% of its size, or flicked toward its edge faster than
 * 0.3 px/ms, it leaves: the spring every hand-driven surface settles on
 * (motion/spring.ts) carries it the rest of the way at the speed
 * the finger left it, and `dismiss` is called at once, so the surface closes
 * as it sets out. Otherwise the same spring puts it back. What `fade`
 * returns (a scrim) follows the share of the surface still on screen.
 *
 * Ownership is decided on the first real movement: along the axis it is the
 * surface's; across it, the content's own scroll keeps it. `touch-action`
 * leaves the cross axis to the browser, so a list inside still scrolls, and
 * a finger that lands on a link and drags is a drag, not a tap. The helper
 * sets it on the surface; the surface's stylesheet sets it on everything
 * inside (`pan-y` for a side sheet, `pan-x` for a top or bottom one), since
 * the browser reads it only from the finger's element up to the nearest
 * scroller, and a scroller inside with `auto` takes the drag for itself
 * (ui/sheet/sheet-content.svelte does this). A mouse is left alone: it has
 * the close button and Escape, and dragging a link is the browser's. A touch
 * that lands on something with a drag of its own along the same axis (a row
 * a finger swipes away, home/swipe-archive) is that thing's: it says so as
 * vaul's drawers read it, `data-vaul-no-drag`, and the surface never takes
 * the touch, so the two never both move under one finger.
 *
 * CSS owns rest, this owns motion: while the finger holds the surface the
 * handler writes a translate straight onto it, and the settle is handed to
 * the compositor as keyframes. A spring back ends with the inline styles
 * cleared, on the frame its last keyframe already painted. A dismissal keeps
 * its last keyframe (`fill: forwards`), and the close its `dismiss` starts
 * waits out the spring (bits-ui unmounts once every animation on the node has
 * finished), drawn over the surface's own exit, which a script's animation
 * outranks. From the finger's first hold until the surface rests again or is
 * gone it says `data-in-hand`, for a surface that carries its exit while it
 * stands (the kit sheet, `data-stood`): an animation outranks the transform
 * the finger writes, so it is put down while the finger has the surface and
 * carried anew once it rests.
 *
 * The frame a dismissal closes in is a dear one, and WebKit starts an
 * animation's clock ahead of that work, so the spring waits where the finger
 * left the surface until that frame is drawn (motion-wait `onceDrawn`):
 * started in it, the spring was over before it was seen.
 */
import { motionOk } from "./curves.svelte";
import { onceDrawn } from "./motion-wait.svelte";
import { integrate, Release, spring } from "./spring";

/** The edge a surface came in from, and leaves through. */
type Edge = "left" | "right" | "top" | "bottom";

export interface DragToDismiss {
  /** Close the surface. Called once, as the spring that carries it off starts. */
  dismiss: () => void;
  edge: Edge;
  /** What fades out as the surface leaves (a scrim), read when a drag starts. */
  fade?: () => HTMLElement | null;
}

/** Travel before a touch is anything at all. */
const SLOP = 10;
/** Beyond this much cross-axis travel it is a scroll, whatever the axis travel is. */
const SLOPE = 0.7;
/** How far out counts as "meant it", as a fraction of the surface's size. */
const COMMIT = 0.3;
/** A flick: short but fast still counts, in px/ms. */
const FLICK = 0.3;
/** Past rest, a third of the finger's travel shows, and never more than a quarter of the surface. */
const RESIST = 0.35;
const RESIST_MAX = 0.25;
/** What holds its own drag, so a surface leaves a touch on it alone (vaul's mark). */
const OWN_DRAG = "[data-vaul-no-drag]";

/** On a surface while a drag moves it. */
const IN_HAND = "data-in-hand";

type Phase = "idle" | "armed" | "dragging" | "gone";

export function dragToDismiss({ edge, dismiss, fade }: DragToDismiss) {
  const horizontal = edge === "left" || edge === "right";
  /** Screen direction of "toward the edge". */
  const sign = edge === "left" || edge === "top" ? -1 : 1;
  /** How far past rest it gives, as a share of its size: none for a side sheet. */
  const give = horizontal ? 0 : RESIST_MAX;

  return (node: HTMLElement) => {
    node.style.touchAction = horizontal ? "pan-y" : "pan-x";

    let phase: Phase = "idle";
    let pointer = -1;
    let startAlong = 0;
    let startAcross = 0;
    /** Where the surface was when the finger took hold: mid-settle, not 0. */
    let base = 0;
    /** Distance toward the edge, px, before the rubber band. */
    let offset = 0;
    let size = 0;
    let scrim: HTMLElement | null = null;
    const hand = new Release();
    let settling: Animation[] = [];
    /** A drag just ended: the click it would end in is not a tap. */
    let dragged = false;
    /** The surface's transform (and its scrim's opacity) is written inline. */
    let written = false;

    const along = (event: PointerEvent) =>
      horizontal ? event.clientX : event.clientY;
    const across = (event: PointerEvent) =>
      horizontal ? event.clientY : event.clientX;
    /** Drawn distance: past rest, the rubber band, if it gives. */
    const drawn = (at: number) =>
      at < 0 ? -Math.min(-at * RESIST, size * give) : at;
    const place = (at: number) =>
      horizontal
        ? `translate3d(${sign * at}px, 0, 0)`
        : `translate3d(0, ${sign * at}px, 0)`;
    const cover = (at: number) =>
      String(1 - Math.min(1, Math.max(0, at / size)));

    const paint = (at: number) => {
      written = true;
      node.style.transform = place(drawn(at));
      if (scrim) {
        scrim.style.opacity = cover(at);
      }
    };

    /** The drag moves the surface, or hands it back to its stylesheet. */
    const inHand = (held: boolean) => node.toggleAttribute(IN_HAND, held);

    const clear = () => {
      written = false;
      inHand(false);
      node.style.transform = "";
      if (scrim) {
        scrim.style.opacity = "";
      }
    };

    /** Where the surface is drawn now (an entrance or a settle may hold it), toward the edge. */
    const current = () => {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(node).transform);
      return sign * (horizontal ? matrix.m41 : matrix.m42);
    };

    /** Everything moving the surface or its scrim stops where it is. */
    const stopAll = () => {
      for (const animation of [
        ...node.getAnimations(),
        ...(scrim?.getAnimations() ?? []),
      ]) {
        animation.cancel();
      }
      settling = [];
    };

    /** Release velocity toward the edge, px/ms. */
    const velocity = () => hand.velocity();

    /** Spring from where the surface is drawn to `target`, at `v` px/ms. */
    function settle(target: number, v: number) {
      const path = integrate(drawn(offset) - target, v * 1000);
      const targets: Array<{ el: Element; frame: (x: number) => Keyframe }> = [
        // A side sheet the finger let go of at speed is never carried past
        // its rest either, as it is never drawn there.
        {
          el: node,
          frame: (x) => ({
            transform: place(give > 0 ? x + target : Math.max(0, x + target)),
          }),
        },
      ];
      if (scrim) {
        targets.push({
          el: scrim,
          frame: (x) => ({ opacity: cover(x + target) }),
        });
      }
      settling = spring(path, targets);
      if (target !== 0) {
        return;
      }
      const [moving] = settling;
      const mine = settling;
      moving.finished.then(
        () => {
          if (settling === mine) {
            for (const animation of mine) {
              animation.cancel();
            }
            settling = [];
            clear();
          }
        },
        () => {
          /* a finger took the surface again mid-settle; it owns it now */
        }
      );
    }

    function release(allowed: boolean) {
      const v = velocity();
      const out = allowed && (offset / size > COMMIT || v > FLICK);
      if (out) {
        phase = "gone";
        if (!motionOk.current) {
          // It fades where the finger left it, by its stylesheet.
          inHand(false);
          dismiss();
          return;
        }
        settle(size, Math.max(v, 0));
        const leaving = settling;
        for (const animation of leaving) {
          animation.pause();
        }
        dismiss();
        onceDrawn(() => {
          // Taken away meanwhile, it has nothing left to play.
          if (settling === leaving) {
            for (const animation of leaving) {
              animation.play();
            }
          }
        });
        return;
      }
      phase = "idle";
      if (motionOk.current) {
        settle(0, v);
      } else {
        clear();
      }
    }

    const onDown = (event: PointerEvent) => {
      dragged = false;
      if (
        phase !== "idle" ||
        event.pointerType === "mouse" ||
        !event.isPrimary ||
        (event.target instanceof Element &&
          node.contains(event.target.closest(OWN_DRAG)))
      ) {
        return;
      }
      phase = "armed";
      pointer = event.pointerId;
      startAlong = along(event);
      startAcross = across(event);
    };

    /**
     * The first real movement decides whose touch it is: along the axis, the
     * surface takes hold where it is drawn; across it, the content scrolls.
     */
    const decide = (event: PointerEvent) => {
      const d = Math.abs(along(event) - startAlong);
      const cross = Math.abs(across(event) - startAcross);
      if (d < SLOP && cross < SLOP) {
        return;
      }
      if (cross > d * SLOPE) {
        phase = "idle";
        return;
      }
      phase = "dragging";
      node.setPointerCapture(pointer);
      size = horizontal ? node.offsetWidth : node.offsetHeight;
      scrim = fade?.() ?? null;
      base = current();
      inHand(true);
      stopAll();
      hand.clear();
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== pointer) {
        return;
      }
      if (phase === "armed") {
        decide(event);
      }
      if (phase !== "dragging") {
        return;
      }
      offset = base + sign * (along(event) - startAlong);
      paint(offset);
      hand.push(offset, event.timeStamp);
    };

    const onEnd = (event: PointerEvent) => {
      if (event.pointerId !== pointer) {
        return;
      }
      pointer = -1;
      if (phase === "dragging") {
        const lifted = event.type === "pointerup";
        release(lifted);
        // After the release: a dismissal that closes by a click of the
        // surface's own (the kit dialog's Close) is not the tap a drag ends
        // in, which this swallows.
        dragged = lifted;
      } else if (phase === "armed") {
        phase = "idle";
      }
    };

    const onClick = (event: MouseEvent) => {
      if (dragged) {
        dragged = false;
        event.preventDefault();
        event.stopPropagation();
      }
    };

    node.addEventListener("pointerdown", onDown);
    node.addEventListener("pointermove", onMove);
    node.addEventListener("pointerup", onEnd);
    node.addEventListener("pointercancel", onEnd);
    node.addEventListener("click", onClick, { capture: true });
    return () => {
      node.removeEventListener("pointerdown", onDown);
      node.removeEventListener("pointermove", onMove);
      node.removeEventListener("pointerup", onEnd);
      node.removeEventListener("pointercancel", onEnd);
      node.removeEventListener("click", onClick, { capture: true });
      // Let go, it leaves nothing on the surface: a sheet kept between
      // opens (sheet-content `keep`) would otherwise open again under the
      // spring that took it out, held at its end, or where a finger left it.
      for (const animation of settling) {
        animation.cancel();
      }
      settling = [];
      if (written) {
        clear();
      }
    };
  };
}
