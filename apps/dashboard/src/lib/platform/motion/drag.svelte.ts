/**
 * The one engine of every surface that comes in from an edge and goes back
 * out through it: the kit's sheets, side and bottom (ui/sheet, ui/drawer,
 * the dialog under the phone line), and the cards a finger puts away (the
 * session card, the ask's and the @ menu's).
 *
 *   {@attach dragToDismiss({ edge: "left", dismiss: () => (open = false), fade: () => scrim })}
 *
 * Where the surface is drawn is one number, px from its rest toward its
 * edge, and everything that moves it starts from that number: a finger, the
 * spring after a finger, and, for a surface that `slides`, its opening and
 * its closing. So any of them takes over from any other where it stands.
 *
 * Under a finger the surface tracks 1:1 along its axis. Dragged past where it
 * may go, a sheet from the top or bottom gives a little and no more (the
 * deck's rubber band); a side sheet holds still, since it stands against the
 * screen's side and a give opened a gap the page showed through. Let go, the
 * way the hand was going says where it goes (motion/spring `goesOn`): past
 * 30% of the way to the next place it may stand, or flicked that way, it goes
 * on there; short of it, or flicked back, it returns. Those places are its
 * rest, or each of its `stops`, and off its edge where it may be put away
 * (`dismiss`), which is called once it is off the screen. The spring every
 * hand-driven surface settles on carries it there at the hand's speed. A
 * touch the browser takes away leaves it going where it was going before. A
 * finger that lands on it while it moves, whatever of it the finger lands
 * on, stops it where it is drawn; lifted without a drag, it goes on. What
 * `fade` returns (a scrim) follows the share of the surface on screen.
 *
 * A surface that `slides` is opened and closed by its owner (`data-state`)
 * and moved by this, from where it is drawn: in over --duration-slow on the
 * drawer's curve, and out over --duration-base on CSS's accelerating curve,
 * which gathers speed to the edge, so the whole of its time is seen (curves
 * `easeIn`); or on the spring at the speed it had when it is turned round on
 * its way.
 *
 * Every way it goes once no finger holds it (after a finger, opened, closed,
 * turned round) is one run on the compositor: its `translate` and its scrim's
 * `opacity` as keyframes of the spring's or the curve's path, `linear`
 * between them (WebKit 27.3 runs `linear()` easing on the main thread alone),
 * on one clock. So a page that stalls on its way stalls none of it. A run a
 * finger lets go of sets out in the frame on screen, at the finger's speed. A
 * run a press starts is held at its start through the frame that lays it out
 * and set going once that frame is sent: that first frame styles, lays out
 * and paints what it opened, and Safari on an iPhone starts a clock set
 * before it some 60ms ahead of the first frame it shows, a sheet's 200ms exit
 * first seen six sevenths of the way out (27.2 Simulator, 2026-12-17). Its
 * way off the screen and on from it is a share of its own size (`100%`), so
 * nothing is read off the page to set it going: read before that first
 * layout, a dialog's size was short of its header (30px), and read in the
 * press, a close styled what the same press had put in the page (ui/top-layer
 * `data-to-show`) before its own show styled it again, 771 elements where 461
 * do (New Session opened from the phone's sidebar, Chromium). What follows
 * the surface by script (`drawn`) reads the run's clock each frame. Two
 * surfaces are drawn by script each frame, from where they stand, as far in
 * a step as two 60Hz frames take, so a long task holds them and they go on
 * after it: one with a rider, so the shape it is cut to never parts from it,
 * and one a kit layer stands on something inside as the run sets out
 * (core `anchorsIn`), since WebKit plays that one on its main thread, where
 * a stall skipped it to its end. A finger that lands on a run stops it where
 * the next frame has it.
 *
 * Leaving, it and its scrim hold an animation that draws nothing, since
 * bits-ui takes them off the page when they have none. Off the screen, it is
 * taken off the page once no other surface is on its way in (`onceStill`):
 * that restyles the page round it, and a sheet opened from the phone's
 * sidebar stopped for 144ms in the middle of its rise as the sidebar went
 * (27.3 Simulator, 2026-12-26). With
 * less motion, or from a key, it stands at once, and its stylesheet fades it
 * where it is.
 *
 * A surface cut to a shape of its own (a card grown out of the composer)
 * names what `rides` with it, drawn at the surface's place in every frame.
 * It folds into what it grew from, so it leaves over the rider's `reach`, to
 * a rest there, where a sheet runs off the screen, and is dismissed as it
 * lands.
 *
 * A surface that `sizes` is taller or shorter under a hand on the parts that
 * size it (a card's handle, its title row), a mouse's too: its height takes
 * the travel 1:1 between its least and its most. Past its least the same
 * hand takes it on toward its edge, as from any other part; past its most it
 * gives a little. Let go between the two, it keeps the height it has.
 *
 * With a `handle`, a drag starts only on the part of the surface it names
 * (a card's head, a sheet's grabber), and the rest keeps its own touches
 * whole; while the surface is on its way anywhere, a finger catches it by
 * any part. A part marked `data-sheet-grip` (a sheet's bar over its list)
 * moves it whatever the list under it has scrolled to. Each part says its
 * own `touch-action`, the axis the surface leaves by kept from the browser.
 *
 * Ownership is decided on the first real movement: along the axis it is the
 * surface's; across it, the content's own scroll keeps it. `touch-action`
 * leaves the cross axis to the browser, so a finger that lands on a link and
 * drags is a drag, not a tap. The helper sets it on the surface; the browser
 * reads it only from the finger's element up to the nearest scroller. A side
 * sheet's stylesheet says it on everything inside (app.css). With `scrolls`
 * a scroller inside that stands at its end gives the surface the pull it has
 * no room for, and keeps every other: its own `touch-action` stays the
 * browser's, and the pull is held from the browser as the finger makes it.
 * A surface with a handle holds none: no scroller lies under the handle.
 *
 * A mouse is left alone: it has the close button and Escape, and dragging a
 * link is the browser's. A sheet with stops moves by its handle under a
 * mouse too, and a surface that `sizes` by the parts that size it: a mouse
 * has no other way to give it a height.
 *
 * A touch that lands on something with a drag of its own along the same axis
 * (a row a finger swipes away, a dial) is that thing's: it says so
 * (`data-own-drag`), and so is one in a sheet's field. While
 * a side sheet is on its way anywhere it is the other way round: the sheet is
 * caught by any part, and the landing is spoken for, which a sideways drag
 * inside it heeds (motion/side-drag `spokenFor`).
 *
 * From a finger's hold until it rests again or is gone the surface says
 * `data-in-hand`: a layer anchored in it stands unseen meanwhile, since
 * Safari stands it where its anchor is laid out (design.css).
 */

import { anchorsIn } from "@cawco/core/anchor-names";
import { flushSync } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { banded, unbanded } from "./carried";
import { dur, easeIn, motionOk } from "./curves.svelte";
import { keyed } from "./keyed.svelte";
import { roomToward, scrollersUnder } from "./scrollers";
import { speakFor } from "./side-drag";
import {
  eased,
  goesOn,
  integrate,
  Release,
  type Sample,
  sampleAt,
  spring,
} from "./spring";

/** The edge a surface came in from, and leaves through. */
export type Edge = "left" | "right" | "top" | "bottom";

/** What is drawn with a surface the hand moves: the shape a card is cut to. */
export interface Rider {
  /** How far toward its edge the surface has gone once it is folded away, px. */
  reach: number;
  /** The surface rests again, or is its owner's: it draws itself. */
  rest: () => void;
  /** Stands with the surface drawn `at` px toward its edge. */
  stand: (at: number) => void;
}

/** The heights a sheet may rest at. */
export interface Stops {
  /** The one it rests at, by its place in `heights`. */
  at: () => number;
  /** A hand let it go to another. */
  choose: (stop: number) => void;
  /** How much of it shows at each, px, lowest first. */
  heights: () => readonly number[];
  /** Its whole height, px, as its owner sizes it: read off its box, it laid the page out in the middle of whatever moved the sheet. */
  room: () => number;
}

/** A surface a hand gives a height, by some of its parts. */
export interface Sizes {
  /** The parts that size it, a selector. */
  by: string;
  /** How far it gives past its most, px: the room over it. */
  give: () => number;
  /** How tall it stands, px. */
  height: () => number;
  /** Its least height and its most, px. */
  range: () => readonly [number, number];
  /** It stands `px` tall, laid out so as this returns; `kept` as the hand lets it go there. */
  size: (px: number, kept: boolean) => void;
}

/** A surface opened and closed by this. */
interface Slides {
  /** Drawn `at` px toward its edge, in every frame it moves. */
  drawn?: (at: number) => void;
  /** Whether this opening stands it at its rest at once: something else brings it in. */
  stands?: () => boolean;
  /** It rests where it is open: slid in, or let go there. */
  stood?: () => void;
  stops?: Stops;
}

export interface DragToDismiss {
  /** Close the surface: called once for each time a hand puts it away, as it is gone. Without it no hand can. */
  dismiss?: () => void;
  edge: Edge;
  /** What fades out as the surface leaves (a scrim). */
  fade?: () => HTMLElement | null;
  /** The part of it a drag starts on, a selector; the whole of it without one. */
  handle?: string;
  /** A finger has taken hold of the surface, or let go of it. */
  hold?: (on: boolean) => void;
  /** What is drawn with it and says how far it folds, read when a drag starts. */
  rides?: () => Rider | null;
  /** A scroller inside at its end gives the surface the pull toward the edge. */
  scrolls?: boolean;
  sizes?: Sizes;
  slides?: Slides;
}

/** A 60Hz frame, ms: how often the page makes one. */
const FRAME = 1000 / 60;
/** How many of a run's first steps drawn by script go as far as one frame at most. */
const SETS_OUT = 2;
/** Travel before a touch is anything at all. */
const SLOP = 10;
/** The same for a mouse on a part that sizes the surface, whose button says it holds it. */
const MOUSE_SLOP = 2;
/**
 * Travel before a pull off a scroller is held from the browser. WebKit drops
 * the tap of a touch whose move was held, and a tap moves a pixel or two; it
 * starts its scroll at 10.
 */
const PULL = 3;
/** Beyond this much cross-axis travel it is a scroll, whatever the axis travel is. */
const SLOPE = 0.7;
/**
 * How far off a surface is aimed that a hand puts away, in its way to the
 * screen's edge: past it, so it is still moving as it crosses it and never
 * slows to a stop with a sliver in view (home/swipe-archive's).
 */
const AIM = 1.25;
/** A surface that folds into what it grew from has landed this close to it, px: the rest of its spring, close to a third of its time, moves it no further. */
const LANDED = 2;
/** What holds its own drag, so a surface leaves a touch on it alone. */
const OWN_DRAG = "[data-own-drag]";
/** The same in a sheet, a field with it: a press held in one is the browser's, to select and paste. */
const OWN_DRAG_IN_SHEET = `${OWN_DRAG}, input, textarea, select, [contenteditable]:not([contenteditable=false])`;
/** What takes a mouse's press for itself on a part that sizes the surface. */
const PRESSED = "a, button, input, textarea, select, [contenteditable]";
/** A part that moves the surface whatever the scroller under it has room for. */
const GRIP = "[data-sheet-grip]";

/** On a surface while a drag moves it. */
const IN_HAND = "data-in-hand";
/**
 * On the surface and its scrim while it is taken off the screen: bits-ui
 * takes a closed layer off the page once nothing animates on it, so the
 * stylesheet holds a paused animation of nothing there (design.css).
 */
const OUTGOING = "data-outgoing";

/**
 * Stops `animation` at `at` on its own clock. Paused alone, WebKit stood a
 * settle caught on its way back where it had started (-225px along, then
 * -38 as the finger landed).
 */
const pause = (animation: Animation, at: Animation["currentTime"]) => {
  animation.pause();
  animation.currentTime = at;
};

type Phase = "idle" | "armed" | "dragging" | "gone";
/** Where a surface rests or is going. */
type Place = "home" | "away";

/** Whether a surface at `edge` moves sideways, and the screen direction of "toward the edge". */
const axisOf = (edge: Edge) => ({
  horizontal: edge === "left" || edge === "right",
  sign: edge === "left" || edge === "top" ? -1 : 1,
});

/** Whether a finger holds `node`, or has and it has not come to rest. */
export const inHand = (node: HTMLElement): boolean =>
  node.hasAttribute(IN_HAND);

/** A surface's motion, as what is not a finger on it works it. Places are px toward its edge. */
interface Grip {
  /** It is closed, or not at its rest. */
  away: () => boolean;
  draw: (at: number) => void;
  /** Let go at `v` px/ms toward the edge; not `allowed`, its touch was taken away. */
  release: (allowed: boolean, v: number) => void;
  /** Its stops changed, or the one it rests at: it goes there, `cut` at once. */
  restand: (cut: boolean) => void;
  /** A finger has it from now on; answers where it is drawn. */
  take: () => number;
}

/** The surfaces on their way in: opened, and neither at rest, nor caught, nor closed since. */
const comingIn = new Set<HTMLElement>();
/** What waits until none is. */
const waiting = new Set<() => void>();

/** `node` is on its way in no longer: it stands, a hand has it, it was closed, or it left the page. */
const cameIn = (node: HTMLElement): void => {
  if (comingIn.delete(node) && comingIn.size === 0) {
    const due = [...waiting];
    waiting.clear();
    for (const run of due) {
      run();
    }
  }
};

/**
 * The surfaces closed by their owner whose way off the screen is still to
 * reach the compositor: from the close until the task after the frame that
 * starts their run, or, drawn by script (`stepped`), until they land; or
 * until they are turned back or leave the page.
 */
const goingOut = new SvelteSet<HTMLElement>();

/**
 * Whether a surface's way out is still to reach the compositor. Read in an
 * effect, it is heard as the last one gets there: the work a press sets
 * going behind a sheet it closes (a conversation's pane built, PaneHost)
 * waits for it, so the sheet slides off over what the press drew instead of
 * standing over it for as long as that work runs. Begun in the frame that
 * starts the run, that work held the run at its start.
 */
export const surfaceLeaving = (): boolean => goingOut.size > 0;

/**
 * A place along a surface's axis toward its edge: `px`, and `share` of its
 * own size, which the compositor reads off its box as it plays a run, so a
 * way to or from off the screen is set going with nothing read off the page.
 */
interface Along {
  px: number;
  share: number;
}
/** Off its edge, whatever its size. */
const OFF: Along = { px: 0, share: 1 };
const inPx = (px: number): Along => ({ px, share: 0 });
/** `to` as a CSS length, `sign` the way toward its edge. */
const lengthOf = ({ px, share }: Along, sign: number): string => {
  if (share === 0) {
    return `${sign * px}px`;
  }
  if (px === 0) {
    return `${sign * share * 100}%`;
  }
  return `calc(${sign * share * 100}% + ${sign * px}px)`;
};

/**
 * A surface's way anywhere no finger holds it: at `x` along `path` it stands
 * at `to` and `x` times `span`, on `clock`; `runs` draw it and its scrim on
 * the compositor. `follow` is the frame that draws it, or what follows it,
 * by script.
 */
interface Run {
  /** Stops what is still to come of it: its setting out, or its landing told. */
  cancel: () => void;
  clock: Animation;
  follow: number;
  path: Sample[];
  runs: Animation[];
  span: Along;
  /** Drawn by script each frame, as far along as it has played: where its surface holds an anchor, or a rider is drawn with it. */
  stepped: { last: number; played: number; steps: number } | null;
  to: Along;
}

/** Runs `then` once no surface is on its way in: now, where none is. */
const onceStill = (then: () => void): void => {
  if (comingIn.size === 0) {
    then();
  } else {
    waiting.add(then);
  }
};

/** The motion each surface on the page has (`dragToDismiss`). */
const grips = new WeakMap<HTMLElement, Grip>();

/** `node`'s stops changed, or the one it rests at (`Stops`): it goes there as an open does, or at once (`cut`). */
export const restand = (
  node: HTMLElement,
  { cut = false }: { cut?: boolean } = {}
): void => grips.get(node)?.restand(cut);

/**
 * Draws a surface in from the edge it dismisses through, under a finger that
 * landed elsewhere (the screen's edge, cawco/edge-pull): the same drag, from
 * its first pixel. The surface is the finger's before it opens, so its
 * opening never moves it, and stands where it was drawn, off the screen or
 * part-way out, until the finger moves it. Let go short of where it stays,
 * it leaves and is dismissed as any drag's is.
 */
export function drawIn({
  open,
  surface,
  warm,
}: {
  /** Opens the surface. */
  open: () => void;
  surface: () => HTMLElement | null;
  /** A finger may be about to draw it, or no longer: it readies what it holds, or lets it rest. */
  warm?: (on: boolean) => void;
}) {
  let grip: Grip | undefined;
  let from = 0;
  const gripOf = () => {
    const node = surface();
    return node ? grips.get(node) : undefined;
  };
  return {
    /** It is closed, or on its way: there is something to draw in. */
    away: (): boolean => gripOf()?.away() ?? false,
    /** A finger landed where it may draw the surface: it readies itself. */
    land: () => warm?.(true),
    /** The finger was not drawing it. */
    leave: () => warm?.(false),
    /** The finger is `inward` px from where it landed. */
    move: (inward: number) => grip?.draw(from - inward),
    /** Let go at `speed` px/ms, inward above 0. */
    release(lifted: boolean, speed: number) {
      grip?.release(lifted, -speed);
      grip = undefined;
      warm?.(false);
    },
    take() {
      grip = gripOf();
      from = grip?.take() ?? 0;
      open();
      flushSync();
    },
  };
}

export function dragToDismiss({
  edge,
  dismiss,
  fade,
  handle,
  hold: holds,
  rides,
  scrolls = false,
  sizes,
  slides,
}: DragToDismiss) {
  const { horizontal, sign } = axisOf(edge);
  const stops = slides?.stops;
  /** Its `translate` at `to`. */
  const shift = (to: Along): string => {
    const length = lengthOf(to, sign);
    return horizontal ? `${length} 0px` : `0px ${length}`;
  };
  /** A drag may start on a scroller inside it: it has one, and no handle, which never lies over one. */
  const onLists = scrolls && handle === undefined;

  return (node: HTMLElement) => {
    if (handle === undefined) {
      node.style.touchAction = horizontal ? "pan-y" : "pan-x";
    }

    let phase: Phase = "idle";
    let pointer = -1;
    let startAlong = 0;
    let startAcross = 0;
    let landedAt = 0;
    /** Where it is drawn, px from its rest (its highest stop) toward its edge. */
    let at = 0;
    /** It stands off its edge, unmeasured: `at` says nothing yet. */
    let off = false;
    /** Its translate, and its scrim's opacity, are written inline. */
    let written = slides !== undefined;
    /** Where it rests, or is going. */
    let heading: Place = "home";
    /** Where the hand had the surface as it took it. */
    let base = 0;
    /** The hand's place, before the rubber band. */
    let pulled = 0;
    let size = 0;
    /** `size` was read since it last came on the screen. */
    let measured = false;
    /** The whole way out, which the thresholds and the fade read: the surface's size, or its rider's reach. */
    let way = 0;
    let rider: Rider | null = null;
    /** The finger landed on a part that sizes it: its drag is its height's first. */
    let sizing = false;
    /** How tall it stood as the hand took it, px. */
    let tall = 0;
    /** The height the hand has given it since, px; none until it gives one. */
    let given: number | null = null;
    const hand = new Release();
    /** Its way anywhere no finger holds it. */
    let motion: Run | null = null;
    /** Where a finger stopped its run: the speed it had, px/ms, and where it was going, for when that finger lets it go on. */
    let stopped: { to: Along; v: number } | null = null;
    /** Its stylesheet's own motion a finger stopped as it landed, until it lifts or takes the surface. */
    let paused: Animation[] = [];
    /** The landing stopped it on its way. */
    let caught = false;
    /** The finger's drag may be the surface's: not one on a part with a drag of its own. */
    let takes = false;
    /** The finger landed on a scroller with room the other way: only a pull toward the edge is the surface's. */
    let pullOnly = false;
    /** Its stops changed while a finger rested on it. */
    let moved = false;
    /** A drag just ended: the click it would end in is not a tap. */
    let dragged = false;
    /** What is kept on the page while it leaves: it and its scrim (`OUTGOING`). */
    let outgoing: HTMLElement[] = [];

    const along = (event: PointerEvent) =>
      horizontal ? event.clientX : event.clientY;
    const across = (event: PointerEvent) =>
      horizontal ? event.clientY : event.clientX;
    /** Its owner has closed it, by whatever way. */
    const closed = () => node.dataset.state === "closed";
    /** It lands at once: less motion asked for, or a key's. */
    const still = () => !motionOk.current || keyed.current;

    const measure = () => {
      size =
        stops?.room() ?? (horizontal ? node.offsetWidth : node.offsetHeight);
      measured = true;
      way = rider?.reach ?? size;
      if (off) {
        off = false;
        at = size;
      }
    };
    /** `to` in px, its size read if it must be. */
    const pxOf = ({ px, share }: Along): number => {
      if (share !== 0 && !measured) {
        measure();
      }
      return px + share * size;
    };
    /** How much of its whole way out `to` is. */
    const goneAt = (to: Along): number => {
      if (to.px === 0) {
        return to.share;
      }
      if (!measured) {
        measure();
      }
      return to.share + to.px / way;
    };
    /** The places it may rest, nearest its highest first. */
    const rests = (): number[] =>
      stops
        ? stops
            .heights()
            .map((height) => Math.max(0, size - height))
            .sort((a, b) => a - b)
        : [0];
    /** Where it rests now. */
    const home = () =>
      stops ? Math.max(0, size - (stops.heights()[stops.at()] ?? size)) : 0;
    /** Where a hand takes it freely: between its highest rest and its edge, or its lowest rest where it cannot be put away. */
    const reach = (): readonly [number, number] => {
      const all = rests();
      return [all[0], dismiss ? Number.POSITIVE_INFINITY : (all.at(-1) ?? 0)];
    };

    const cover = (share: number) => {
      const scrim = fade?.();
      if (scrim) {
        scrim.style.opacity = String(Math.min(1, Math.max(0, share)));
      }
    };
    function stand(to: number) {
      // A side sheet let go of at speed is never carried past its rest, as
      // it is never drawn there.
      at = horizontal ? Math.max(0, to) : to;
      written = true;
      node.style.translate = shift(inPx(at));
      cover(1 - at / way);
      rider?.stand(at);
      slides?.drawn?.(at);
    }

    const inHandIs = (on: boolean) => node.toggleAttribute(IN_HAND, on);

    /** It is its stylesheet's again, at its rest. */
    const clear = () => {
      at = 0;
      written = slides !== undefined;
      inHandIs(false);
      node.style.translate = "";
      node.style.visibility = "";
      rider?.rest();
      const scrim = fade?.();
      if (scrim) {
        scrim.style.opacity = "";
      }
    };
    /** It has come to rest, open. */
    const rest = () => {
      phase = "idle";
      cameIn(node);
      if (at === 0) {
        clear();
      } else {
        inHandIs(false);
      }
      slides?.stood?.();
    };

    /** Its stylesheet's own motion of it: an entrance. One that slides has none. */
    const entrance = () =>
      slides
        ? []
        : [
            ...node
              .getAnimations()
              .filter(
                ({ effect }) =>
                  effect instanceof KeyframeEffect &&
                  effect.getKeyframes().some((frame) => "transform" in frame)
              ),
            ...(fade?.()?.getAnimations() ?? []),
          ];

    /** How far it goes to be off the screen, px, from its rest. */
    const edgeward = () => {
      if (slides) {
        return pxOf(OFF);
      }
      const box = node.getBoundingClientRect();
      const left = {
        left: box.right,
        right: window.innerWidth - box.left,
        top: box.bottom,
        bottom: window.innerHeight - box.top,
      };
      return left[edge] + at;
    };

    const alongAt = (run: Run, x: number): Along => ({
      px: run.to.px + x * run.span.px,
      share: run.to.share + x * run.span.share,
    });
    /** Where `run` is `ms` after it set out, and its speed there, px/ms. */
    const runAt = (run: Run, ms: number) => {
      const { x, v } = sampleAt(run.path, Math.max(0, ms) / 1000);
      return { to: alongAt(run, x), v: (v * pxOf(run.span)) / 1000 };
    };
    /**
     * Where `run` is in the page's next frame. What is written now reaches
     * the screen in that frame, and the compositor draws the run on until
     * then: stopped at its clock's time, the last frame the page made, a
     * sheet a finger caught stepped back under it by as far as it had gone
     * since, 17 to 75px on its way in (Chromium at 390).
     */
    const runNext = (run: Run) => {
      if (run.stepped) {
        return runAt(run, run.stepped.played);
      }
      const { startTime } = run.clock;
      if (startTime === null) {
        return runAt(run, Number(run.clock.currentTime ?? 0));
      }
      const next = Math.max(
        performance.now(),
        Number(document.timeline.currentTime ?? 0) + FRAME
      );
      return runAt(run, next - Number(startTime));
    };
    /** `run` is over: nothing of it runs on. */
    const end = (run: Run) => {
      run.cancel();
      cancelAnimationFrame(run.follow);
      run.clock.cancel();
      for (const one of run.runs) {
        one.cancel();
      }
      if (motion === run) {
        motion = null;
      }
    };
    /** Stops its run where the next frame has it, drawn there; answers the speed it had, px/ms. */
    const halt = (): number => {
      const run = motion;
      if (!run) {
        return 0;
      }
      const { to, v } = runNext(run);
      const px = pxOf(to);
      end(run);
      off = false;
      stand(px);
      return v;
    };
    /** A finger stopped it: it stands where it is drawn, and may go on. */
    const hold = () => {
      const run = motion;
      if (run) {
        stopped = { v: halt(), to: run.to };
      }
    };
    /** Something else moves it from where it is drawn; answers the speed it had there, px/ms. */
    const drop = (): number => {
      const v = motion ? halt() : (stopped?.v ?? 0);
      stopped = null;
      return v;
    };
    /** The speed it has now, px/ms, or had where a finger stopped it. */
    const speed = (): number =>
      motion ? runNext(motion).v : (stopped?.v ?? 0);

    /**
     * `run` drawn here, each frame: where a long task holds it, it goes on
     * from there, as far in a step as two 60Hz frames take, the first as far
     * as one, so a slow first frame spends none of its way. Then `land`.
     */
    const stepOn = (
      run: Run,
      stepped: NonNullable<Run["stepped"]>,
      land: () => void
    ) => {
      const ms = Number(run.clock.effect?.getTiming().duration ?? 0);
      const step = (time: number) => {
        const most = stepped.steps < SETS_OUT ? FRAME : 2 * FRAME;
        stepped.played = Math.min(
          ms,
          stepped.played + Math.min(most, Math.max(0, time - stepped.last))
        );
        stepped.steps += 1;
        stepped.last = time;
        stand(pxOf(runAt(run, stepped.played).to));
        if (stepped.played < ms) {
          run.follow = requestAnimationFrame(step);
          return;
        }
        // A task queued in a frame's callbacks runs once that frame has
        // been drawn and sent: what a landing sets going (a sheet taken off
        // the page, the page restyled) is in the frames after it.
        const told = setTimeout(land, 0);
        run.cancel = () => clearTimeout(told);
      };
      stand(pxOf(runAt(run, 0).to));
      run.follow = requestAnimationFrame(step);
    };

    /**
     * `run` handed to the compositor: it and its scrim, from the frame on
     * screen, or `held` at its start through the frame that lays it out.
     * That frame draws its start; a task queued in its callbacks runs once
     * it has been drawn and sent, and sets the run going there, for the next
     * frame to hand to the compositor. Set going in the next frame's own
     * callbacks, WebKit handed it over an update later still, and a long
     * task in that time played none of it: the sheet stood, then stood at
     * its end (Linux WebKit, a 400ms task 50ms in).
     */
    const composite = (run: Run, held: boolean) => {
      const { clock } = run;
      const scrim = fade?.();
      const shows = (x: number) => ({
        opacity: String(Math.min(1, Math.max(0, 1 - goneAt(alongAt(run, x))))),
      });
      run.runs = spring(run.path, [
        { el: node, frame: (x) => ({ translate: shift(alongAt(run, x)) }) },
        ...(scrim ? [{ el: scrim, frame: shows }] : []),
      ]);
      written = true;
      clock.play();
      if (!held) {
        clock.startTime = document.timeline.currentTime;
        return;
      }
      for (const one of [clock, ...run.runs]) {
        pause(one, 0);
      }
      const laid = requestAnimationFrame(() => {
        const going = setTimeout(() => {
          const now = performance.now();
          for (const one of [clock, ...run.runs]) {
            one.startTime = now;
          }
          // Its way out is the compositor's once the frame that starts it
          // is sent: the work behind it may run from then.
          const starts = requestAnimationFrame(() => {
            const sent = setTimeout(() => goingOut.delete(node), 0);
            run.cancel = () => clearTimeout(sent);
          });
          run.cancel = () => cancelAnimationFrame(starts);
        }, 0);
        run.cancel = () => clearTimeout(going);
      });
      run.cancel = () => cancelAnimationFrame(laid);
    };

    /**
     * Along `path` to `to`, `x` times `span` from it at each point: from the
     * frame on screen (a finger let it go), or `held` at its start through
     * the frame that lays it out and set going once that frame is sent (a
     * press moved it). Then `landed`.
     */
    const play = (path: Sample[], to: Along, span: Along, held: boolean) => {
      if (motion) {
        end(motion);
      }
      stopped = null;
      // biome-ignore lint/style/useAtIndex: a path is never empty; .at(-1) would widen it to undefined
      const last = path[path.length - 1];
      const run: Run = {
        cancel: () => undefined,
        clock: new Animation(
          new KeyframeEffect(null, null, { duration: last.t * 1000 }),
          document.timeline
        ),
        follow: 0,
        path,
        runs: [],
        span,
        stepped:
          rider !== null || anchorsIn(node)
            ? {
                last: Number(document.timeline.currentTime ?? 0),
                played: 0,
                steps: 0,
              }
            : null,
        to,
      };
      motion = run;
      const there = alongAt(run, last.x);
      const land = () => {
        end(run);
        if (there.share === 0) {
          stand(there.px);
        }
        landed();
      };
      if (run.stepped) {
        stepOn(run, run.stepped, land);
        return;
      }
      composite(run, held);
      const drawn = slides?.drawn;
      if (drawn) {
        const draws = () => {
          if (motion === run) {
            drawn(pxOf(runAt(run, Number(run.clock.currentTime ?? 0)).to));
            run.follow = requestAnimationFrame(draws);
          }
        };
        draws();
      }
      run.clock.finished.then(
        () => {
          if (motion === run) {
            land();
          }
        },
        () => {
          // Cancelled: something else moves it from where it is drawn.
        }
      );
    };
    /** Along `path` to `place` px, which is where it `goes`; `held` as {@link play}'s. */
    const go = (goes: Place, place: number, path: Sample[], held = false) => {
      heading = goes;
      play(path, inPx(place), inPx(1), held);
    };
    /** To its rest, at `v` px/ms; `held` as {@link play}'s. */
    const goHome = (v: number, held = false) => {
      const to = home();
      go("home", to, integrate(at - to, v * 1000), held);
    };
    /** Off the screen, or folded to its rider's rest, at `v` px/ms: cut where it is there. `held` as {@link play}'s. */
    const goOut = (v: number, held = false) => {
      const gone = rider ? way - LANDED : edgeward();
      const aim = rider ? way : gone * AIM;
      const whole = integrate(at - aim, Math.max(v, 0) * 1000);
      const cut = whole.findIndex(({ x }) => x + aim >= gone);
      go(
        "away",
        aim,
        cut < 0 ? whole : whole.slice(0, Math.max(cut, 1) + 1),
        held
      );
    };
    /** Lets it go on from where a finger stopped it, at the speed it had. */
    const resume = () => {
      if (stopped === null) {
        return;
      }
      const { v, to } = stopped;
      const there = pxOf(to);
      play(integrate(at - there, v * 1000), inPx(there), inPx(1), false);
    };

    /** The run is over. */
    function landed() {
      goingOut.delete(node);
      if (heading === "home") {
        rest();
        return;
      }
      phase = "gone";
      if (closed()) {
        offScreen();
        onceStill(letGo);
        return;
      }
      // Its owner's fold takes the shape on from where it landed.
      if (rider) {
        rider.stand(way);
      }
      // Its own Close pressed for it is no tap the drag ended in.
      dragged = false;
      dismiss?.();
      if (!slides) {
        // Its stylesheet's exit has nothing left to show, nor its scrim's.
        node.style.visibility = "hidden";
        cover(0);
      }
    }

    const letGo = () => {
      goingOut.delete(node);
      waiting.delete(letGo);
      for (const el of outgoing) {
        el.removeAttribute(OUTGOING);
      }
      outgoing = [];
    };
    /** Closed, and drawn off the screen. */
    const offScreen = () => {
      phase = "gone";
      off = true;
      // Its size is read anew as it next comes in.
      measured = false;
      inHandIs(false);
      node.style.translate = shift(OFF);
      cover(0);
    };
    /** Closed and off the screen: nothing keeps it on the page. */
    const over = () => {
      offScreen();
      letGo();
    };
    /** Closed by its owner: it goes from where it is drawn. */
    const leave = () => {
      cameIn(node);
      paused = [];
      const v = drop();
      if (!(motionOk.current || off)) {
        // It fades where it stands, by its stylesheet.
        phase = "gone";
        off = true;
        inHandIs(false);
        return;
      }
      if (phase === "gone" || off) {
        over();
        return;
      }
      phase = "idle";
      if (still()) {
        over();
        return;
      }
      letGo();
      outgoing = [node, fade?.() ?? null].filter((el) => el !== null);
      for (const el of outgoing) {
        el.setAttribute(OUTGOING, "");
      }
      goingOut.add(node);
      if (v === 0) {
        heading = "away";
        play(
          eased(1, dur("--duration-base"), easeIn),
          OFF,
          { px: at, share: -1 },
          true
        );
      } else {
        goOut(v, true);
      }
    };
    /** Opened by its owner: it comes in from where it is drawn. */
    const come = () => {
      letGo();
      phase = "idle";
      heading = "home";
      if (still() || slides?.stands?.()) {
        off = false;
        drop();
        measure();
        stand(home());
        rest();
        return;
      }
      comingIn.add(node);
      if (!off) {
        const v = drop();
        measure();
        goHome(v, true);
        return;
      }
      if (stops) {
        // Its size is its owner's to say: nothing is read off the page.
        measure();
      }
      off = false;
      const to = home();
      play(
        eased(1, dur("--duration-slow")),
        inPx(to),
        { px: -to, share: 1 },
        true
      );
    };

    /**
     * Where the hand left it goes, by the way it was going: the place it
     * passed last, or the next on (`goesOn`), by its place among `stands`,
     * one past them off the screen.
     */
    const choose = (stands: number[], v: number): number => {
      const places = dismiss ? [...stands, way] : stands;
      const toward = Math.sign(pulled - base || v) || 1;
      const passed =
        toward > 0
          ? places.findLastIndex((one) => one <= pulled)
          : places.findIndex((one) => one >= pulled);
      const from = places[passed];
      const to = places[passed + toward];
      if (from === undefined) {
        // Past the end it was dragged from: it comes back there.
        return toward > 0 ? 0 : places.length - 1;
      }
      return to !== undefined &&
        goesOn((pulled - from) / (to - from), v * toward)
        ? passed + toward
        : passed;
    };
    /** Where the hand left it, by the way it was going. */
    function release(allowed: boolean, v: number) {
      const back = heading;
      if (closed()) {
        phase = "idle";
        letAway(v);
        return;
      }
      if (!allowed) {
        phase = "idle";
        if (back === "away") {
          letAway(0);
        } else {
          letHome(0);
        }
        return;
      }
      const stands = rests();
      const chosen = choose(stands, v);
      phase = "idle";
      if (chosen === stands.length) {
        letAway(v);
        return;
      }
      if (stops) {
        // `heights` is lowest first.
        stops.choose(stands.length - 1 - chosen);
      }
      letHome(v);
    }
    const letHome = (v: number) => {
      if (given !== null) {
        sizes?.size(given, true);
      }
      if (sizing && at === 0) {
        // Let go between its least and its most: it stands there.
        heading = "home";
        rest();
        return;
      }
      if (motionOk.current) {
        goHome(v);
        return;
      }
      heading = "home";
      stand(home());
      rest();
    };
    const letAway = (v: number) => {
      heading = "away";
      if (motionOk.current) {
        goOut(v);
        return;
      }
      // It fades where the finger left it, by its stylesheet.
      phase = "gone";
      inHandIs(false);
      if (!closed()) {
        dismiss?.();
      }
    };

    /** Whether a drag may start on what the finger landed on. */
    const startsOn = (on: EventTarget | null): boolean =>
      on instanceof Element &&
      (dismiss !== undefined || stops !== undefined || sizing) &&
      ((caught && horizontal) ||
        !node.contains(on.closest(slides ? OWN_DRAG_IN_SHEET : OWN_DRAG))) &&
      (handle === undefined || caught || node.contains(on.closest(handle)));

    /** Whether what the finger landed on sizes the surface. */
    const sizesOn = (on: EventTarget | null): boolean =>
      sizes !== undefined &&
      on instanceof Element &&
      node.contains(on.closest(sizes.by));

    /** The finger was not the surface's: what it stopped as it landed goes on. */
    const disarm = () => {
      phase = "idle";
      if (moved) {
        moved = false;
        placeHome(true);
        return;
      }
      for (const animation of paused) {
        animation.play();
      }
      paused = [];
      resume();
    };

    /** A finger on a list inside: only a pull the list has no room for is the surface's. */
    const scrollsUnder = (on: EventTarget | null) => {
      if (!(on instanceof Element) || node.contains(on.closest(GRIP))) {
        return;
      }
      const axis = horizontal ? "x" : "y";
      const under = scrollersUnder(on, node, axis);
      takes = !under.some((el) => roomToward(el, axis, sign));
      pullOnly = under.length > 0;
    };

    /** Whether what landed may take the surface: a finger, or a mouse on a part that gives it a height. */
    const mayTake = ({ button, isPrimary, pointerType }: PointerEvent) =>
      phase === "idle" &&
      !off &&
      isPrimary &&
      button === 0 &&
      (pointerType !== "mouse" || sizing || !!(handle && stops));

    /** A mouse sizing it selects none of the words it drags over. */
    const selectNone = (event: PointerEvent) => {
      if (
        sizing &&
        event.pointerType === "mouse" &&
        event.target instanceof Element &&
        !event.target.closest(PRESSED)
      ) {
        event.preventDefault();
      }
    };

    const onDown = (event: PointerEvent) => {
      dragged = false;
      if (phase === "idle") {
        sizing = sizesOn(event.target);
      }
      if (!mayTake(event)) {
        return;
      }
      selectNone(event);
      // What was moving stands still under the finger, as it does under one
      // that lands on a scroll.
      paused = entrance().filter(({ playState }) => playState === "running");
      caught = motion !== null || paused.length > 0;
      takes = startsOn(event.target);
      pullOnly = false;
      if (takes && onLists && !caught) {
        scrollsUnder(event.target);
      }
      if (!(takes || caught)) {
        return;
      }
      phase = "armed";
      follow();
      cameIn(node);
      hold();
      for (const animation of paused) {
        pause(animation, animation.currentTime);
      }
      pointer = event.pointerId;
      startAlong = along(event);
      startAcross = across(event);
      landedAt = event.timeStamp;
    };

    /**
     * Where the surface moves from: what the finger spent on saying which way
     * it went moves nothing, and counts for its speed alone. A mouse sizing it
     * has said so by its slop: the rest of its first step is the drag's.
     */
    const setsOffAt = (event: PointerEvent, slop: number): number => {
      const now = along(event);
      return sizing && event.pointerType === "mouse"
        ? startAlong + Math.sign(now - startAlong) * slop
        : now;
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
      // A mouse sizing it scrolls nothing across it.
      const sized = sizing && event.pointerType === "mouse";
      const cross = sized ? 0 : Math.abs(across(event) - startAcross);
      const slop = sized ? MOUSE_SLOP : SLOP;
      if (d < slop && cross < slop) {
        return;
      }
      const back = sign * (along(event) - startAlong) < 0;
      if (cross > d * SLOPE || (pullOnly && back)) {
        disarm();
        return;
      }
      take();
      node.setPointerCapture(pointer);
      const from = setsOffAt(event, slop);
      hand.clear();
      hand.push(base - sign * (from - startAlong), landedAt);
      startAlong = from;
    };

    /** The surface is the finger's, from where it is drawn. */
    const take = () => {
      phase = "dragging";
      holds?.(true);
      if (paused.length > 0) {
        const matrix = new DOMMatrixReadOnly(getComputedStyle(node).transform);
        at = sign * (horizontal ? matrix.m41 : matrix.m42);
        for (const animation of paused) {
          animation.cancel();
        }
        paused = [];
      }
      drop();
      rider = rides?.() ?? null;
      given = null;
      tall = sizing ? (sizes?.height() ?? 0) : 0;
      measure();
      base = horizontal ? at : unbanded(at, reach());
      pulled = base;
      inHandIs(true);
    };

    /** How far the hand has made it shorter than it took it, px. */
    const shorter = () => (given === null ? 0 : tall - given);

    /**
     * The hand is `to` px toward the edge from where the surface stood as
     * it took it: its height takes what it may of that, between its least
     * and its most, and what is left is answered, for where it is drawn.
     */
    const resized = (its: Sizes, to: number): number => {
      const [least, most] = its.range();
      const wants = tall - to;
      const px = Math.min(most, Math.max(least, wants));
      const next = Math.round(px);
      if (next !== (given ?? Math.round(tall))) {
        given = next;
        its.size(next, false);
      }
      way = (rider?.reach ?? size) - shorter();
      return px - wants;
    };

    /** Drawn where the hand has it: past where it may go, the rubber band; a side sheet gives none. */
    const draw = (to: number) => {
      pulled = sizing && sizes ? resized(sizes, to) : to;
      const drawn = horizontal ? pulled : banded(pulled, reach(), size);
      stand(sizing && sizes ? Math.max(-sizes.give(), drawn) : drawn);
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
      draw(base + sign * (along(event) - startAlong));
      hand.push(at + shorter(), event.timeStamp);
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
      // A capture the surface took from what the finger landed on (a
      // touch's own, taken implicitly) is let go of there, not here.
      if (
        event.pointerId !== pointer ||
        (event.type === "lostpointercapture" && event.target !== node)
      ) {
        return;
      }
      pointer = -1;
      unfollow();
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
     * A press is heard wherever it goes until it lifts. A mouse is captured
     * by nothing until the surface takes it, and a handle stands at the
     * surface's edge: heard on the surface alone, a quick first step off it
     * was lost, and its lift with it.
     */
    function follow() {
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onEnd);
      window.addEventListener("pointercancel", onEnd);
    }
    function unfollow() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    }

    /** A landing that caught the surface on its way is no sideways drag's inside it. */
    const onLand = (event: TouchEvent) => {
      if (phase === "armed" && takes && caught) {
        speakFor(event);
      }
    };

    /**
     * The surface's owner opened or closed it (`data-state`). In a finger's
     * hold, the release reads it. One with an exit of its own, closed while
     * it springs back, is taken by it from where it is drawn; opened while
     * it stands dismissed, it is its stylesheet's again.
     */
    const onState = () => {
      if (phase === "dragging") {
        return;
      }
      if (slides) {
        if (closed()) {
          leave();
        } else {
          come();
        }
        return;
      }
      if (!closed() && phase === "gone") {
        phase = "idle";
        off = false;
        clear();
      } else if (
        closed() &&
        phase !== "gone" &&
        heading === "home" &&
        speed() !== 0
      ) {
        phase = "gone";
        drop();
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

    function placeHome(cut: boolean) {
      moved = phase === "armed";
      if (phase !== "idle" || off || closed()) {
        return;
      }
      const v = drop();
      measure();
      if (cut || still()) {
        heading = "home";
        stand(home());
        rest();
        return;
      }
      const to = home();
      if (v === 0) {
        go("home", to, eased(at - to, dur("--duration-slow")), true);
      } else {
        goHome(v, true);
      }
    }

    const grip: Grip = {
      away: () => closed() || motion !== null || at > home(),
      draw(to) {
        // Taken off the page under the finger, it is nobody's.
        if (phase === "dragging") {
          draw(to);
        }
      },
      release(allowed, v) {
        if (phase === "dragging") {
          holds?.(false);
          release(allowed, v);
        }
      },
      restand: placeHome,
      take() {
        cameIn(node);
        letGo();
        // The finger may have landed on the surface too, on its way out.
        pointer = -1;
        unfollow();
        sizing = false;
        // What takes it away puts it back where it was going.
        heading = "away";
        take();
        stand(at);
        return base;
      },
    };
    grips.set(node, grip);

    if (slides) {
      off = true;
      if (closed()) {
        over();
      } else {
        come();
      }
    }

    node.addEventListener("pointerdown", onDown);
    node.addEventListener("lostpointercapture", onEnd);
    node.addEventListener("click", onClick, { capture: true });
    node.addEventListener("touchstart", onLand, {
      capture: true,
      passive: true,
    });
    if (onLists) {
      // WebKit honours a listener that holds a scroll only where it stood before the finger landed.
      node.addEventListener("touchmove", onTouch, { passive: false });
    }
    return () => {
      stated.disconnect();
      if (phase === "dragging") {
        holds?.(false);
      }
      phase = "gone";
      grips.delete(node);
      cameIn(node);
      if (motion) {
        end(motion);
      }
      letGo();
      node.removeEventListener("pointerdown", onDown);
      unfollow();
      node.removeEventListener("lostpointercapture", onEnd);
      node.removeEventListener("click", onClick, { capture: true });
      node.removeEventListener("touchstart", onLand, { capture: true });
      node.removeEventListener("touchmove", onTouch);
      if (written) {
        clear();
      }
    };
  };
}
