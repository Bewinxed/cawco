/**
 * Drag to dismiss: a surface that came in from an edge goes back out through
 * it under the finger. The one helper every side sheet uses (ui/sheet), and
 * the one the workspace's and the new-session dialog's sheets adopt. Its
 * opening counterpart, `drawIn`, draws one that is away in from that edge,
 * under a finger that is not on it yet.
 *
 *   {@attach dragToDismiss({ edge: "left", dismiss: () => (open = false), fade: () => scrim })}
 *
 * The surface tracks the finger 1:1 along its axis. Dragged the other way,
 * past where it rests, a sheet from the top or bottom gives a little and no
 * more (the deck's rubber band); a side sheet holds still, since it stands
 * against the screen's side and a give opened a gap between them that the
 * page showed through. Let go past 30% of its size, or flicked toward its
 * edge, it leaves (motion/spring `goesOn`: a flick back keeps it, however
 * far it had come); one drawn in, or caught on its way and brought back, is
 * read by the way it was going, and stays past 30% in or flicked in. The
 * spring every hand-driven surface settles on
 * (motion/spring.ts) carries it the rest of the way at the speed
 * the finger left it, and `dismiss` is called once it is off the screen.
 * Otherwise the same spring puts it back. A finger that lands on it while it
 * moves, in, back or out, stops it where it is drawn, whatever of it the
 * finger lands on; lifted without a drag, it goes on. So a surface on its
 * way out can be brought back, and no close has to be: a close asked for is
 * its owner's, and most cannot take one back. What `fade`
 * returns (a scrim) follows the share of the surface still on screen.
 *
 * `closes: "leaving"` calls `dismiss` as the surface sets out instead, for
 * one that does not leave the screen but folds away as it closes (the @
 * menu, into its pill).
 *
 * A surface cut to a shape of its own (a card grown out of the composer)
 * names what `rides` with it: drawn at the surface's place under the finger,
 * and on its spring after. It folds into what it grew from, so it leaves
 * over the rider's `reach`, to a rest there, where a sheet runs off the
 * screen, and is dismissed as it lands.
 *
 * With a `handle`, a drag starts only on the part of the surface it names
 * (a card's head), and the rest keeps its own touches whole; while the
 * surface is on its way anywhere, a finger catches it by any part. Each
 * part says its own `touch-action`, the axis the surface leaves by kept
 * from the browser on the handle, and on all of it under `data-in-hand`.
 *
 * Ownership is decided on the first real movement: along the axis it is the
 * surface's; across it, the content's own scroll keeps it. `touch-action`
 * leaves the cross axis to the browser, so a list inside still scrolls, and
 * a finger that lands on a link and drags is a drag, not a tap. The helper
 * sets it on the surface; the surface's stylesheet sets it on everything
 * inside (`pan-y` for a side sheet, `pan-x` for a top or bottom one), since
 * the browser reads it only from the finger's element up to the nearest
 * scroller, and a scroller inside with `auto` takes the drag for itself
 * (ui/sheet/sheet-content.svelte does this). With `scrolls` a scroller
 * inside that stands at its end gives the surface the pull it has no room
 * for, and keeps every other: its own `touch-action` stays the browser's,
 * and the pull is held from the browser as the finger makes it. A mouse is
 * left alone: it has the close button and Escape, and dragging a link is the
 * browser's. A touch
 * that lands on something with a drag of its own along the same axis (a row
 * a finger swipes away, home/swipe-archive) is that thing's: it says so as
 * vaul's drawers read it, `data-vaul-no-drag`, and the surface never takes
 * the touch, so the two never both move under one finger. While a side sheet
 * is on its way anywhere it is the other way round: the sheet is caught by
 * any part, and the landing is spoken for, which a sideways drag inside it
 * heeds (motion/side-drag `spokenFor`).
 *
 * CSS owns rest, this owns motion: while the finger holds the surface the
 * handler writes a translate straight onto it, and the settle is handed to
 * the compositor as keyframes. A spring back ends with the inline styles
 * cleared, on the frame its last keyframe already painted. One dismissed
 * stays where its spring left it, unseen, while its owner closes it, and
 * opened again before it is gone from the page it is handed back to its
 * stylesheet. Closed some other way while it springs back (a press on its
 * Close, Escape), it goes by its stylesheet's exit from where it is drawn.
 * From the finger's first hold until the surface rests again or is
 * gone it says `data-in-hand`, for a surface that carries its exit while it
 * stands (the kit sheet, `data-stood`): an animation outranks the transform
 * the finger writes, so it is put down while the finger has the surface and
 * carried anew once it rests; its entrance, put down the same way, is over.
 *
 * The frame a surface closes in is a dear one. Dismissed once it has left,
 * it spends none of the motion; one that closes as it sets out waits where
 * the finger left it until that frame is drawn (motion-wait `onceDrawn`),
 * since WebKit starts an animation's clock ahead of that work: started in
 * it, the spring was over before it was seen.
 */
import { flushSync } from "svelte";
import { banded, unbanded } from "./carried";
import { motionOk } from "./curves.svelte";
import { onceDrawn } from "./motion-wait.svelte";
import { roomToward, scrollersUnder } from "./scrollers";
import { speakFor } from "./side-drag";
import { goesOn, integrate, Release, type Sample, spring } from "./spring";

/** The edge a surface came in from, and leaves through. */
type Edge = "left" | "right" | "top" | "bottom";

/** What is drawn with a surface the hand moves: the shape a card is cut to. */
export interface Rider {
  /** Goes with the surface along `path`, the spring to `target`: its animations, on the surface's clock. */
  play: (path: Sample[], target: number) => Animation[];
  /** How far toward its edge the surface has gone once it is folded away, px. */
  reach: number;
  /** The surface rests again, or is its owner's: it draws itself. */
  rest: () => void;
  /** Stands with the surface drawn `at` px toward its edge. */
  stand: (at: number) => void;
}

export interface DragToDismiss {
  /** When it is dismissed: once it has gone, a finger able to bring it back until then, or as it sets out. */
  closes?: "gone" | "leaving";
  /** Close the surface. Called once for each time it goes. */
  dismiss: () => void;
  edge: Edge;
  /** What fades out as the surface leaves (a scrim), read when a drag starts. */
  fade?: () => HTMLElement | null;
  /** The part of it a drag starts on, a selector; the whole of it without one. */
  handle?: string;
  /** A finger has taken hold of the surface, or let go of it. */
  hold?: (on: boolean) => void;
  /** What is drawn with it and says how far it folds, read when a drag starts. */
  rides?: () => Rider | null;
  /** A scroller inside at its end gives the surface the pull toward the edge. */
  scrolls?: boolean;
}

/** Travel before a touch is anything at all. */
const SLOP = 10;
/**
 * Travel before a pull off a scroller is held from the browser. WebKit drops
 * the tap of a touch whose move was held, and a tap moves a pixel or two; it
 * starts its scroll at 10.
 */
const PULL = 3;
/** Beyond this much cross-axis travel it is a scroll, whatever the axis travel is. */
const SLOPE = 0.7;
/** Where the finger takes a surface: no further than its rest, toward the edge freely. */
const REACH = [0, Number.POSITIVE_INFINITY] as const;
/**
 * How far off a surface is aimed that goes before it is dismissed, in its
 * way to the screen's edge: past it, so it is still moving as it crosses it
 * and never slows to a stop with a sliver in view (home/swipe-archive's).
 */
const AIM = 1.25;
/** A surface that folds into what it grew from has landed this close to it, px: the rest of its spring, close to a third of its time, moves it no further. */
const LANDED = 2;
/** What holds its own drag, so a surface leaves a touch on it alone (vaul's mark). */
const OWN_DRAG = "[data-vaul-no-drag]";

/** On a surface while a drag moves it. */
const IN_HAND = "data-in-hand";

/**
 * Stops `animation` at `at` on its own clock. Paused alone, WebKit stood a
 * settle caught on its way back where it had started (-225px along, then
 * -38 as the finger landed).
 */
const hold = (animation: Animation, at: Animation["currentTime"]) => {
  animation.pause();
  animation.currentTime = at;
};

/** The scrims kept clear (`keepClear`), each with what waits for it to open. */
const clears = new WeakMap<HTMLElement, MutationObserver>();

/**
 * A scrim that faded with its surface stays clear while it plays out its own
 * exit, and is its stylesheet's again if it opens once more, but not under a
 * finger, which says how clear it is.
 */
const keepClear = (scrim: HTMLElement) => {
  const opened = new MutationObserver(() => {
    if (scrim.dataset.state === "open") {
      opened.disconnect();
      scrim.style.opacity = "";
    }
  });
  opened.observe(scrim, { attributeFilter: ["data-state"] });
  clears.set(scrim, opened);
};

type Phase = "idle" | "armed" | "dragging" | "gone";

/** Whether a surface at `edge` moves sideways, and the screen direction of "toward the edge". */
const axisOf = (edge: Edge) => ({
  horizontal: edge === "left" || edge === "right",
  sign: edge === "left" || edge === "top" ? -1 : 1,
});

/** Where `node` is drawn now (an entrance, a settle or its stylesheet's rest may hold it), px toward `edge`. */
const drawnAt = (node: HTMLElement, edge: Edge): number => {
  const { horizontal, sign } = axisOf(edge);
  const matrix = new DOMMatrixReadOnly(getComputedStyle(node).transform);
  return sign * (horizontal ? matrix.m41 : matrix.m42);
};

/** Calls `then` each time the hand is done with `node`: it rests again, or is its stylesheet's. */
export function onLetGo(node: HTMLElement, then: () => void): () => void {
  const watched = new MutationObserver(() => {
    if (!inHand(node)) {
      then();
    }
  });
  watched.observe(node, { attributeFilter: [IN_HAND] });
  return () => watched.disconnect();
}

/** Whether a finger holds `node`, or its settle is still under way. */
export const inHand = (node: HTMLElement): boolean =>
  node.hasAttribute(IN_HAND);

/** A surface's drag, as a finger that is not on it works it (`drawIn`). Places are px toward its edge. */
interface Grip {
  draw: (at: number) => void;
  /** Let go at `v` px/ms toward the edge; not `allowed`, its touch was taken away. */
  release: (allowed: boolean, v: number) => void;
  /** The finger has it from now on, drawn at `from`. */
  take: (from: number) => void;
}

/** The drag each surface on the page has (`dragToDismiss`). */
const grips = new WeakMap<HTMLElement, Grip>();

/**
 * Draws a surface in from the edge it dismisses through, under a finger that
 * landed elsewhere (the screen's edge, cawco/edge-pull): `dragToDismiss`
 * backward, and the same drag from its first pixel. The surface is opened as
 * the finger takes it, its entrance put down before it is seen, and stands
 * where it was drawn, off the screen or part-way out, until the finger
 * moves it. Let go short of where it stays, it leaves and is dismissed as
 * any drag's is.
 */
export function drawIn({
  edge,
  open,
  surface,
}: {
  edge: Edge;
  /** Opens the surface, which has its `dragToDismiss` once that is flushed. */
  open: () => void;
  surface: () => HTMLElement | null;
}) {
  let grip: Grip | undefined;
  let from = 0;
  return {
    /** It is closed, or on its way: there is something to draw in. */
    away(): boolean {
      const node = surface();
      return (
        node !== null &&
        (node.dataset.state === "closed" || drawnAt(node, edge) > 0)
      );
    },
    /** The finger is `inward` px from where it landed. */
    move: (inward: number) => grip?.draw(from - inward),
    /** Let go at `speed` px/ms, inward above 0. */
    release(lifted: boolean, speed: number) {
      grip?.release(lifted, -speed);
      grip = undefined;
    },
    take() {
      const node = surface();
      if (!node) {
        return;
      }
      // Read before it opens, which puts down the exit it may be playing.
      from = drawnAt(node, edge);
      // Said before it opens, so its entrance is never begun.
      node.setAttribute(IN_HAND, "");
      open();
      flushSync();
      grip = grips.get(node);
      if (!grip) {
        // It would not open: nothing has it.
        node.removeAttribute(IN_HAND);
        return;
      }
      grip.take(from);
    },
  };
}

export function dragToDismiss({
  closes = "gone",
  edge,
  dismiss,
  fade,
  handle,
  hold: holds,
  rides,
  scrolls = false,
}: DragToDismiss) {
  const { horizontal, sign } = axisOf(edge);

  return (node: HTMLElement) => {
    if (handle === undefined) {
      node.style.touchAction = horizontal ? "pan-y" : "pan-x";
    }

    let phase: Phase = "idle";
    let pointer = -1;
    let startAlong = 0;
    let startAcross = 0;
    let landedAt = 0;
    /** Where the surface was when the finger took hold: mid-settle, not 0. */
    let base = 0;
    /** Distance toward the edge, px, before the rubber band. */
    let offset = 0;
    let size = 0;
    /** The whole way out, which the thresholds and the fade read: the surface's size, or its rider's reach. */
    let way = 0;
    let rider: Rider | null = null;
    let scrim: HTMLElement | null = null;
    const hand = new Release();
    let settling: Animation[] = [];
    /** The settle is the one back to rest. */
    let homing = false;
    /** What a finger stopped as it landed, until it lifts or takes the surface. */
    let held: Animation[] = [];
    /** The finger's drag may be the surface's: not one on a part with a drag of its own. */
    let takes = false;
    /** The finger is bringing the surface in, from its edge or from part-way out. */
    let opening = false;
    /** The finger landed on a scroller with room the other way: only a pull toward the edge is the surface's. */
    let pullOnly = false;
    /** A drag just ended: the click it would end in is not a tap. */
    let dragged = false;
    /** The surface's transform (and its scrim's opacity) is written inline. */
    let written = false;

    const along = (event: PointerEvent) =>
      horizontal ? event.clientX : event.clientY;
    const across = (event: PointerEvent) =>
      horizontal ? event.clientY : event.clientX;
    /** Drawn distance: past rest, the rubber band; a side sheet gives none. */
    const drawn = (at: number) =>
      horizontal ? Math.max(0, at) : banded(at, REACH, size);
    const place = (at: number) =>
      horizontal
        ? `translate3d(${sign * at}px, 0, 0)`
        : `translate3d(0, ${sign * at}px, 0)`;
    const cover = (at: number) =>
      String(1 - Math.min(1, Math.max(0, at / way)));

    const paint = (at: number) => {
      written = true;
      node.style.transform = place(drawn(at));
      rider?.stand(drawn(at));
      if (scrim) {
        scrim.style.opacity = cover(at);
      }
    };

    /** The drag moves the surface, or hands it back to its stylesheet. */
    const inHandIs = (on: boolean) => node.toggleAttribute(IN_HAND, on);

    const clear = () => {
      written = false;
      inHandIs(false);
      node.style.transform = "";
      node.style.visibility = "";
      rider?.rest();
      if (scrim) {
        scrim.style.opacity = "";
      }
    };

    /** Its owner has closed it, by whatever way. */
    const closed = () => node.dataset.state === "closed";

    /** The settle is over, or given up. */
    const stop = () => {
      for (const animation of settling) {
        animation.cancel();
      }
      settling = [];
    };

    const current = () => drawnAt(node, edge);

    /** What moves the surface, and its scrim and rider with it: an entrance, a settle. A fade or a resize of its own is neither. */
    const movers = () => [
      ...new Set([
        ...settling,
        ...node
          .getAnimations()
          .filter(
            ({ effect }) =>
              effect instanceof KeyframeEffect &&
              effect.getKeyframes().some((frame) => "transform" in frame)
          ),
        ...(scrim?.getAnimations() ?? []),
      ]),
    ];

    /** How far the surface goes to be off the screen, px, from where it rests. */
    const away = () => {
      const box = node.getBoundingClientRect();
      const left = {
        left: box.right,
        right: window.innerWidth - box.left,
        top: box.bottom,
        bottom: window.innerHeight - box.top,
      };
      return left[edge] + drawn(offset);
    };

    /** Spring from where the surface is drawn to `target`, at `v` px/ms; over as it reaches `until`, short of it. */
    function settle(target: number, v: number, until = target) {
      const whole = integrate(drawn(offset) - target, v * 1000);
      const cut =
        until < target ? whole.findIndex(({ x }) => x + target >= until) : -1;
      const path = cut < 0 ? whole : whole.slice(0, Math.max(cut, 1) + 1);
      const targets: Array<{ el: Element; frame: (x: number) => Keyframe }> = [
        // A side sheet the finger let go of at speed is never carried past
        // its rest either, as it is never drawn there.
        {
          el: node,
          frame: (x) => ({
            transform: place(horizontal ? Math.max(0, x + target) : x + target),
          }),
        },
      ];
      if (scrim) {
        targets.push({
          el: scrim,
          frame: (x) => ({ opacity: cover(x + target) }),
        });
      }
      settling = [
        ...spring(path, targets),
        ...(rider?.play(path, target) ?? []),
      ];
      homing = target === 0;
      if (phase === "gone") {
        return;
      }
      const [moving] = settling;
      const mine = settling;
      moving.finished.then(
        () => {
          if (settling !== mine) {
            return;
          }
          if (target !== 0) {
            phase = "gone";
            // Its owner's fold takes the shape on from where it landed.
            rider?.stand(until);
            // Closed on its way by something else, it is not closed twice.
            if (!closed()) {
              // Its own Close pressed for it is no tap the drag ended in.
              dragged = false;
              dismiss();
            }
            // Its stylesheet's exit has nothing left to show, nor its scrim's.
            node.style.visibility = "hidden";
            if (scrim) {
              scrim.style.opacity = cover(way);
            }
            return;
          }
          stop();
          clear();
        },
        () => {
          /* a finger took the surface again mid-settle; it owns it now */
        }
      );
    }

    /** It closes as it sets out, at `v` px/ms: the spring waits until the frame the close takes is drawn. */
    const closeLeaving = (v: number) => {
      settle(way, Math.max(v, 0));
      const leaving = settling;
      for (const animation of leaving) {
        hold(animation, 0);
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
    };

    /** Off the screen, or folded to its rider's rest, at `v` px/ms: dismissed once it is there. */
    const goOut = (v: number) => {
      if (rider) {
        settle(way, v, way - LANDED);
        return;
      }
      const edgeward = away();
      settle(edgeward * AIM, v, edgeward);
    };

    /** The finger let go at `v` px/ms toward the edge; not `allowed`, its touch was taken away, and the surface goes back. */
    function release(allowed: boolean, v: number) {
      const gone = offset / way;
      const on = allowed && (opening ? goesOn(1 - gone, -v) : goesOn(gone, v));
      const out = closed() || on !== opening;
      if (out && closes === "gone" && motionOk.current) {
        phase = "idle";
        goOut(Math.max(v, 0));
        return;
      }
      if (out) {
        phase = "gone";
        if (!motionOk.current) {
          // It fades where the finger left it, by its stylesheet.
          inHandIs(false);
          dismiss();
          return;
        }
        closeLeaving(v);
        return;
      }
      phase = "idle";
      if (motionOk.current) {
        settle(0, v);
      } else {
        clear();
      }
    }

    /** Whether a drag may start on what the finger landed on; `moving`, the landing stopped the surface on its way. */
    const startsOn = (target: EventTarget | null, moving: boolean): boolean =>
      target instanceof Element &&
      ((moving && horizontal) || !node.contains(target.closest(OWN_DRAG))) &&
      (handle === undefined ||
        settling.length > 0 ||
        node.contains(target.closest(handle)));

    /** The finger was not the surface's: what it stopped as it landed goes on. */
    const disarm = () => {
      phase = "idle";
      for (const animation of held) {
        animation.play();
      }
      held = [];
    };

    const onDown = (event: PointerEvent) => {
      dragged = false;
      if (
        phase !== "idle" ||
        event.pointerType === "mouse" ||
        !event.isPrimary
      ) {
        return;
      }
      // What was moving stands still under the finger, as it does under one
      // that lands on a scroll.
      scrim = fade?.() ?? null;
      held = movers().filter(({ playState }) => playState === "running");
      takes = startsOn(event.target, held.length > 0);
      pullOnly = false;
      if (
        takes &&
        scrolls &&
        settling.length === 0 &&
        event.target instanceof Element
      ) {
        const axis = horizontal ? "x" : "y";
        const under = scrollersUnder(event.target, node, axis);
        takes = !under.some((el) => roomToward(el, axis, sign));
        pullOnly = under.length > 0;
      }
      if (!takes && held.length === 0) {
        return;
      }
      phase = "armed";
      for (const animation of held) {
        hold(animation, animation.currentTime);
      }
      pointer = event.pointerId;
      startAlong = along(event);
      startAcross = across(event);
      landedAt = event.timeStamp;
    };

    /**
     * The first real movement decides whose touch it is: along the axis, the
     * surface takes hold where it is drawn; across it, the content scrolls.
     */
    const decide = (event: PointerEvent) => {
      if (!takes) {
        return;
      }
      const d = Math.abs(along(event) - startAlong);
      const cross = Math.abs(across(event) - startAcross);
      if (d < SLOP && cross < SLOP) {
        return;
      }
      const back = sign * (along(event) - startAlong) < 0;
      if (cross > d * SLOPE || (pullOnly && back)) {
        disarm();
        return;
      }
      const from = current();
      take(from, back && from > 0);
      node.setPointerCapture(pointer);
      // It moves from here: what the finger spent on saying which way it
      // went moves nothing, and counts for its speed alone.
      hand.clear();
      hand.push(base - sign * (along(event) - startAlong), landedAt);
      startAlong = along(event);
    };

    /** The surface is the finger's, drawn at `from`; `inward`, to be brought in. */
    const take = (from: number, inward: boolean) => {
      phase = "dragging";
      opening = inward;
      holds?.(true);
      size = horizontal ? node.offsetWidth : node.offsetHeight;
      rider = rides?.() ?? null;
      way = rider?.reach ?? size;
      base = horizontal ? from : unbanded(from, REACH);
      offset = base;
      inHandIs(true);
      for (const animation of movers()) {
        animation.cancel();
      }
      held = [];
      settling = [];
    };

    const grip: Grip = {
      draw(at) {
        // Closed and gone under the finger, it is its stylesheet's.
        if (phase === "dragging") {
          offset = at;
          paint(at);
        }
      },
      release(allowed, v) {
        if (phase === "dragging") {
          holds?.(false);
          release(allowed, v);
        }
      },
      take(from) {
        // The finger may have landed on the surface too, on its way out.
        pointer = -1;
        scrim = fade?.() ?? null;
        if (scrim) {
          clears.get(scrim)?.disconnect();
        }
        node.style.visibility = "";
        take(from, true);
        paint(from);
      },
    };
    grips.set(node, grip);

    /** A landing that caught the surface on its way is no sideways drag's inside it. */
    const onLand = (event: TouchEvent) => {
      if (phase === "armed" && takes && held.length > 0) {
        speakFor(event);
      }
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
      hand.push(drawn(offset), event.timeStamp);
    };

    /**
     * The browser's scroll is held off a pull that is the surface's, or on
     * its way to be: before it would scroll, since a browser that has begun to
     * scroll no longer asks, and takes the pointer.
     */
    const onTouch = (event: TouchEvent) => {
      if (!event.cancelable) {
        return;
      }
      const [touch] = event.touches;
      const x = touch.clientX - (horizontal ? startAlong : startAcross);
      const y = touch.clientY - (horizontal ? startAcross : startAlong);
      const pull = sign * (horizontal ? x : y);
      const pulls =
        phase === "armed" &&
        takes &&
        pull > PULL &&
        pull >= Math.abs(horizontal ? y : x);
      if (phase === "dragging" || pulls) {
        event.preventDefault();
      }
    };

    const onEnd = (event: PointerEvent) => {
      if (event.pointerId !== pointer) {
        return;
      }
      pointer = -1;
      if (phase === "dragging") {
        const lifted = event.type === "pointerup";
        holds?.(false);
        release(lifted, hand.velocity(event.timeStamp));
        // After the release: a dismissal that closes by a click of the
        // surface's own (the kit dialog's Close) is not the tap a drag ends
        // in, which this swallows.
        dragged = lifted;
      } else if (phase === "armed") {
        disarm();
      }
    };

    /**
     * The surface's owner opened or closed it (`data-state`). Closed while it
     * springs back, its own exit takes it from where it is drawn; opened
     * while it stands dismissed, it is its stylesheet's again.
     */
    const onState = () => {
      if (!closed() && phase === "gone") {
        phase = "idle";
        stop();
        clear();
      } else if (
        closed() &&
        (phase === "idle" || phase === "armed") &&
        homing &&
        settling.length > 0
      ) {
        phase = "gone";
        offset = current();
        stop();
        node.style.transform = place(offset);
        rider?.stand(offset);
        if (scrim) {
          scrim.style.opacity = cover(offset);
        }
        inHandIs(false);
      }
    };
    const stated = new MutationObserver(onState);
    stated.observe(node, { attributeFilter: ["data-state"] });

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
    node.addEventListener("touchstart", onLand, {
      capture: true,
      passive: true,
    });
    if (scrolls) {
      // WebKit honours a listener that holds a scroll only where it stood before the finger landed.
      node.addEventListener("touchmove", onTouch, { passive: false });
    }
    return () => {
      stated.disconnect();
      if (phase === "dragging") {
        holds?.(false);
        phase = "idle";
      }
      grips.delete(node);
      node.removeEventListener("pointerdown", onDown);
      node.removeEventListener("pointermove", onMove);
      node.removeEventListener("pointerup", onEnd);
      node.removeEventListener("pointercancel", onEnd);
      node.removeEventListener("click", onClick, { capture: true });
      node.removeEventListener("touchstart", onLand, { capture: true });
      node.removeEventListener("touchmove", onTouch);
      // Let go, it leaves nothing on the surface: a sheet kept between
      // opens (sheet-content `keep`) would otherwise open again under the
      // spring that took it out, held at its end, or where a finger left it.
      const faded = phase === "gone" && scrim?.style.opacity === cover(way);
      stop();
      if (faded && scrim) {
        keepClear(scrim);
        scrim = null;
      }
      if (written) {
        clear();
      }
    };
  };
}
