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
 * its way. It is stood off its edge in the change that opens it, before it
 * is painted, and its first frame, the one that styles, lays out and paints
 * all it holds, draws it there. The next reads its size and takes its first
 * step. Read before that first frame, its size was short of what only a
 * layout tells (a dialog's header, 30px), and so much of it stood on the
 * screen before it moved. It moves on the frames it is drawn in
 * (motion/settle), so a slow first frame spends none of its way.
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
import { flushSync } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { banded, unbanded } from "./carried";
import { dur, easeIn, motionOk } from "./curves.svelte";
import { keyed } from "./keyed.svelte";
import { roomToward, scrollersUnder } from "./scrollers";
import { Settle } from "./settle";
import { speakFor } from "./side-drag";
import { eased, goesOn, integrate, Release, type Sample } from "./spring";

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
 * The surfaces on their way out: closed by their owner and moving off the
 * screen, until they land there, are turned back or leave the page. Each of
 * their steps is drawn by a frame of the page's own (motion/settle), so a
 * long task meanwhile holds them where they stand.
 */
const goingOut = new SvelteSet<HTMLElement>();

/**
 * Whether a surface is on its way out now. Read in an effect, it is heard
 * as the last one lands: the work a press sets going behind a sheet it
 * closes (a conversation's pane built, PaneHost) waits for it, so the
 * sheet slides off over what the press drew instead of standing over it
 * for as long as that work runs.
 */
export const surfaceLeaving = (): boolean => goingOut.size > 0;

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
  /** Off its edge, whatever its size. */
  const away = horizontal
    ? `translate3d(${sign * 100}%, 0, 0)`
    : `translate3d(0, ${sign * 100}%, 0)`;
  const place = (at: number) =>
    horizontal
      ? `translate3d(${sign * at}px, 0, 0)`
      : `translate3d(0, ${sign * at}px, 0)`;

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
    /** Its transform, and its scrim's opacity, are written inline. */
    let written = slides !== undefined;
    /** Where it rests, or is going. */
    let heading: Place = "home";
    /** Where the hand had the surface as it took it. */
    let base = 0;
    /** The hand's place, before the rubber band. */
    let pulled = 0;
    let size = 0;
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
    /** Where the run ends. */
    let target = 0;
    const run = new Settle((x) => stand(target + x));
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
    /** The frame its way in or out starts in. */
    let setsOut = 0;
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
      way = rider?.reach ?? size;
      if (off) {
        off = false;
        at = size;
      }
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
      node.style.transform = place(at);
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
      node.style.transform = "";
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
        return size;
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

    /** `since`: when its start was drawn, where it has been (motion/settle `play`). */
    const go = (to: Place, end: number, path: Sample[], since?: number) => {
      heading = to;
      target = end;
      run.play(path, { landed, since });
    };
    /** To its rest, at `v` px/ms. */
    const goHome = (v: number) => {
      const to = home();
      go("home", to, integrate(at - to, v * 1000));
    };
    /** Off the screen, or folded to its rider's rest, at `v` px/ms: cut where it is there. `since` as {@link go}'s. */
    const goOut = (v: number, since?: number) => {
      const gone = rider ? way - LANDED : edgeward();
      const aim = rider ? way : gone * AIM;
      const whole = integrate(at - aim, Math.max(v, 0) * 1000);
      const cut = whole.findIndex(({ x }) => x + aim >= gone);
      go(
        "away",
        aim,
        cut < 0 ? whole : whole.slice(0, Math.max(cut, 1) + 1),
        since
      );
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
      inHandIs(false);
      node.style.transform = away;
      cover(0);
    };
    /** Closed and off the screen: nothing keeps it on the page. */
    const over = () => {
      offScreen();
      letGo();
    };
    /**
     * Closed by its owner: it goes from where it is drawn, its size read in
     * the frame that draws its first step. Read as it closed, it styled what
     * the same press had just put in the page and not yet shown (ui/top-layer
     * `data-to-show`), which its own show styled again: New Session opened
     * from the phone's sidebar restyled 771 elements in the press, not 461
     * (Chromium).
     */
    const leave = () => {
      cancelAnimationFrame(setsOut);
      cameIn(node);
      paused = [];
      const v = run.speed();
      run.drop();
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
      // The frame on screen is its start.
      const since = Number(document.timeline.currentTime ?? performance.now());
      setsOut = requestAnimationFrame(() => {
        measure();
        if (v === 0) {
          const to = edgeward();
          go("away", to, eased(at - to, dur("--duration-base"), easeIn), since);
        } else {
          goOut(v, since);
        }
      });
    };
    /** Opened by its owner: it comes in from where it is drawn. */
    const come = () => {
      cancelAnimationFrame(setsOut);
      letGo();
      phase = "idle";
      heading = "home";
      if (still() || slides?.stands?.()) {
        off = false;
        measure();
        run.drop();
        stand(home());
        rest();
        return;
      }
      comingIn.add(node);
      if (!off) {
        measure();
        goHome(run.speed());
        return;
      }
      node.style.transform = away;
      cover(0);
      // The frame that lays it out and paints it, off its edge.
      setsOut = requestAnimationFrame((drawn) => {
        setsOut = requestAnimationFrame(() => {
          measure();
          const to = home();
          go("home", to, eased(at - to, dur("--duration-slow")), drawn);
        });
      });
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
      run.resume();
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
      caught = run.running || paused.length > 0;
      takes = startsOn(event.target);
      pullOnly = false;
      if (takes && scrolls && !caught) {
        scrollsUnder(event.target);
      }
      if (!(takes || caught)) {
        return;
      }
      phase = "armed";
      follow();
      cameIn(node);
      run.hold();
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
      cancelAnimationFrame(setsOut);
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
      run.drop();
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
        run.speed() !== 0
      ) {
        phase = "gone";
        run.drop();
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
      measure();
      if (cut || still()) {
        run.drop();
        heading = "home";
        stand(home());
        rest();
        return;
      }
      const v = run.speed();
      const to = home();
      if (v === 0) {
        go("home", to, eased(at - to, dur("--duration-slow")));
      } else {
        goHome(v);
      }
    }

    const grip: Grip = {
      away: () => closed() || at > home(),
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
    if (scrolls) {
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
      cancelAnimationFrame(setsOut);
      cameIn(node);
      run.drop();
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
