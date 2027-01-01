/**
 * The software keyboard, read once for everything that stands over the
 * conversation and rides it: the composer and the card grown out of it, a
 * preview's comment sheet, its tool pill, the transcript over them.
 *
 * What it covers. How much of the window's foot the keyboard covers (its
 * form accessory bar, the glass row with ↑ ↓ ✓, included) past the room the
 * platform made, read off the visual viewport. WebKit takes the visual
 * viewport's foot from the keyboard's end frame as the keyboard starts to
 * rise (WKWebViewIOS `_keyboardChangedWithInfo`), so the figure is the whole
 * motion's, known in its first frame. Its fall is known by the keys: with no
 * field holding them no keyboard stands, whatever the visual viewport still
 * says. In Safari on iOS 27.3 that says so only 440 to 480ms after the field
 * was left, the keyboard long gone, and what stood on it hung in the middle of
 * the screen until then (27.3 Simulator, 2026-12-25). Where the platform makes
 * the room itself (`interactive-widget=resizes-content`, app.html: Chrome and
 * Firefox for Android) the window shrinks, the shell's foot comes up with it,
 * and the figure is 0.
 *
 * What it is measured against. The shell, as tall as the layout viewport
 * (`100dvh`), and never `innerHeight`. On an iPhone that is the part of the
 * page the window shows, cut at the page's end (WKWebViewIOS
 * `_createVisibleContentRectUpdate`): a page panned 396px over the keyboard
 * read 416 of 812 with the layout as tall as ever, which passed for the
 * platform having made the room. Its height alone is read: the visual
 * viewport's `offsetTop` is counted from the layout viewport's top, where the
 * shell's own top is, while `getBoundingClientRect` in WebKit is counted from
 * the visual viewport's (LocalFrameView `documentToClientOffset`; bug 306779
 * has it counted from the layout's for one site alone). Taken off the shell's
 * drawn foot, a pan counted twice: with the page panned 146px over a keyboard
 * 328px up, the composer stood 36px up, behind the keys (27.3 Simulator,
 * 2026-12-26).
 *
 * Where it goes. On the boxes on the screen's foot that hold the field being
 * typed in, and on the boxes beside them that stand clear of what stands on
 * that foot (`data-keyboard-clear`: the transcript), as `--keyboard-overlap`,
 * with `data-on-keyboard` on the boxes that hold the field: design.css pads
 * such a box by that figure (its `--safe-bottom`).
 *
 * When it sets out. The keyboard is drawn in another process, on its own
 * clock, and the page hears of it only as it handles the visual viewport's
 * resize: in the keyboard's first frame on a bare page, frames into the rise
 * on a busy one (27.2 Simulator, a 119-turn conversation: the event handled
 * 217ms after the focus; the owner's iPhone, a reply streaming, 2027-01-01:
 * the composer behind the keys for 11 of the rise's frames, 190ms). The keys
 * set out from the focus, which WebKit sends to its keyboard in the frame
 * after the page hears it (WebPage `updateRendering`), so the motion's clock
 * starts there: a figure read later is drawn where the keys stand by then,
 * and what rides them catches up in that frame. Before a keyboard is read the
 * figure is the last one this window's size showed (`lastKept`), where a
 * person's press took the focus and motion is drawn: what stands on the keys
 * sets out with them. A height this size never showed is read as today.
 * The real figure takes over as it is read: another keyboard (a language with
 * a row of suggestions), or the bar alone where a hardware keyboard is joined.
 * A keyboard that never comes (no soft keys, a focus with no press behind it)
 * leaves the figure expected at the end of the keys' motion, and what rose
 * for it goes back down (`expectedGone`); the window forgets the figure, as
 * it does for keys typed with no soft keyboard up (`typed`: a hardware
 * keyboard), and a keyboard read again keeps it again. Their fall sets out
 * as the field is left (above). Until a keyboard is read or expected the
 * figure is the screen's own inset, where the platform makes the room itself
 * 0, the keyboard standing over the home indicator.
 *
 * How it gets there. On the keyboard's own curve (`--ease-keyboard`, a
 * `cubic-bezier()`: WebKit 27.3 runs `linear()` on the main thread alone,
 * "Threaded Animations in Safari 27.3"). A box that stands on the keys whole
 * (`data-keyboard-lifts`: the group's composer), and a box that stands clear
 * of them whose log is read at its end (the transcript following its tail),
 * is drawn there by a `translate` the compositor plays on the keys' clock
 * (`ride`), and its layout moves once, where that leaves no gap over what it
 * shows: held as the keys rise, taken at once as they fall. Its foot eased by
 * its padding, each frame of the fall laid out the composer and the
 * transcript again on the main thread, and a reply streaming into it left
 * three of the fall's frames drawn (the owner's iPhone, 2027-01-01). Any
 * other box eases its padding (design.css), in one step as the figure grows
 * (`data-keyboard-rise`): eased from a figure heard late, it trailed the keys
 * and stood behind their accessory bar.
 *
 * Safari's pan. On an iPhone Safari scrolls the page to the field taking the
 * focus, even one in full view (WKWebViewIOS `_zoomToFocusRect`, forced
 * where a form accessory bar stands), on a scroll of its own that trails the
 * keyboard: the composer rode that scroll behind the keys, and the top bar
 * and a card's head went off the top. A box that stands on the keyboard by
 * itself says so (`data-keyboard-rides`), and a field in it takes the focus
 * with no scroll: focused again with `preventScroll` before WebKit sends the
 * focus on to its keyboard, which takes the options said last (WebPage
 * `elementDidRefocus` replaces the update not yet sent).
 *
 * Last is after the caret. A press focuses the field and then places the
 * caret in it, and placing a caret focuses its field again, with the options
 * a focus has by default (FrameSelection `setFocusedElementIfNeeded`, then
 * FocusController `setFocusedElement`): a `preventScroll` said in the focus's
 * own event was undone by the press it came from, and Safari panned every
 * time. So it is said where nothing places a caret after it and the focus is
 * still to be sent (WebKit sends it in the next frame, WebPage
 * `updateRendering`): at the window, in the event the press ends with (its
 * click, pointerup or touchend: the caret was placed in its mousedown); and,
 * for a focus a script makes, in the microtask after that script, its
 * `focus()` having placed the caret before it returned. It is never said in
 * a frame of its own: the focus would no longer count as the person's, and
 * no keyboard would come.
 *
 * With a keyboard up already, first is what counts: WebKit takes no second
 * focus of a field while its input view shows (WebPage
 * `shouldDispatchUpdateAfterFocusingElement`), so a `preventScroll` said
 * after the focus is dropped and Safari pans. The page gives such a field the
 * focus itself, ahead of WebKit: a pressed one at the press's `mousedown`,
 * and its caret with it ({@link caretAt}), since WebKit on an iPhone places
 * none in a field it finds focused there: it stood before the first word
 * wherever the finger tapped (27.3 Simulator, 2026-12-27, 5 of 5); any other (the keyboard's
 * ↑ ↓, a label, a script's move to the next field) as the field before it
 * lets go, `focusout`, which WebKit reads as the page's own choice and leaves
 * alone. A press is not left to the second: a focus moved from under a
 * `mousedown` ends that press, and no caret is placed.
 *
 * At the window's capture, the first to hear the event, so nothing on its
 * way stops it short. Heard as it bubbled back, a click the page stopped
 * on its way never came: on the preview's comment sheet the tap's click
 * never reached the window, no `preventScroll` was said at it, and Safari
 * panned the page 396px with the keyboard's rise, the pane's head and Close
 * off the top, whenever the field already held the focus (27.2 Simulator,
 * 2026-12-18: on that tap no focus event and no focus call, the pan in the
 * same event as the visual viewport's resize).
 *
 * With no scroll of the platform's, the page keeps the field in view itself
 * (`inView`): a box that stands on the keyboard gives up its room to it, and
 * a field low in what scrolls there was left under the box's foot, its first
 * words typed unseen until iOS scrolled to the caret (a question's Other,
 * 27.3 Simulator, 2026-12-25). It is brought in as it takes the keys and each
 * time a box round it changes size meanwhile, whoever sizes that box and in
 * however many frames.
 *
 * Elsewhere a field keeps the platform's scroll, which makes the keyboard's
 * room itself, and the figure is what that scroll leaves.
 *
 * The VirtualKeyboard API (Chromium's) reports the keyboard only where the
 * page gives up the platform's room (`overlaysContent`), which Chrome for
 * Android makes whole already, so it is not read.
 */
import { bringIntoView } from "@cawco/core/bring-into-view";
import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { MediaQuery } from "svelte/reactivity";
import { z } from "zod";
import { caretAt } from "./caret-at";
import { frameObserver } from "./frame-observer";
import { frameIn } from "./lone-frame.svelte";
import { dur, ease, motionOk } from "./motion/curves.svelte";
import { raisesKeyboard } from "./raises-keyboard";
import { readJson, writeJson } from "./storage";

const VAR = "--keyboard-overlap";
const ON = "data-on-keyboard";
/** On the boxes that carry the figure while it last grew and ease their padding: they take it at once (design.css). */
const RISE = "data-keyboard-rise";
/** A box that stands on the keys whole: the keys' motion is drawn on it by a `translate` (`ride`). */
const LIFTS = "data-keyboard-lifts";
/** On a box whose foot a ride draws: its padding moves in one step (design.css). */
const LIFTED = "data-keyboard-lifted";
/** What a box that stands clear of the keys shows, its newest at its foot: read at its end, the box rides the keys with it. */
const LOG = '[role="log"]';
/** The screen's inset, the figure with no keyboard: read in px off the shell (`--keyboard-rest`, design.css). */
const UNREAD = "env(safe-area-inset-bottom)";

/** A soft keyboard can rise: a touch screen among the pointers. */
export const softKeysRise = new MediaQuery("(any-pointer: coarse)");

/** The events a person's press ends in, any of which can bring a field the focus. */
const ENDS = ["click", "pointerup", "touchend"] as const;

/**
 * The last keyboard read for each size of window it was read in (`wide×tall`,
 * the shell's before the keys were taken): what the next one at that size is
 * expected to cover, px. A phone turned, Safari's toolbar shown or put away,
 * and a Home Screen app each stand the shell at a size of its own.
 */
const KEPT = "cawco-keyboard";
const Kept = z.record(z.string(), z.number());
/** The sizes kept, the latest last: a phone's two ways up, each with the toolbar shown and put away. */
const KEPT_SIZES = 4;
/** A frame drawn at most this long after the one before: the page is free to hear what came meanwhile, ms. */
const CALM = 50;
/** Frames drawn calm, after the keys' motion, before a keyboard expected and not heard is taken as none. */
const CALM_FRAMES = 3;

/** The boxes on the screen's foot that hold `field`, innermost first. */
function footBoxes(field: Element | null): HTMLElement[] {
  const boxes: HTMLElement[] = [];
  for (
    let box = field?.closest<HTMLElement>("[data-safe-bottom]");
    box;
    box = box.parentElement?.closest<HTMLElement>("[data-safe-bottom]")
  ) {
    boxes.push(box);
  }
  return boxes;
}

/** What takes the focus of a press on it or in it. */
const FIELD =
  'input, textarea, [contenteditable]:not([contenteditable="false"])';

/** The field a focus landed in, if it rides the keyboard by itself. */
const riding = (node: EventTarget | null): HTMLElement | null =>
  node instanceof HTMLElement &&
  raisesKeyboard(node) &&
  node.closest("[data-keyboard-rides]")
    ? node
    : null;

/** A field here, or one in a page's frame, has the keys now: with none, a keyboard still on the screen is on its way off it. */
const keysHeld = (): boolean =>
  raisesKeyboard(document.activeElement) ||
  frameIn(document.activeElement) !== null;

/** The keys are taken: by a field, by a page's frame (a field in it), or held for a field a keyboard is still going with. */
const keysTaken = (): boolean => keysHeld() || softKeyboard.holder !== null;

/** What has the focus, the page itself left out. */
const focusedNow = (): Element | null =>
  document.activeElement === document.body ? null : document.activeElement;

/** A log whose newest line stands in view: its view at its end, to a pixel's rounding. */
const atEnd = (log: Element | null): boolean =>
  log !== null && log.scrollHeight - log.scrollTop - log.clientHeight <= 1;

/**
 * The keys' motion: the figure they set out from and the one they go to, and
 * the clock they go on, started as they set out. A figure here is where a box
 * on the keys stands over where it stands with none, px: 0 at rest, whatever
 * the screen's inset.
 */
interface Motion {
  clock: Animation | null;
  from: number;
  to: number;
}

/**
 * A box the keys' motion is drawn on, the boxes whose padding it stands for,
 * and the `translate` playing it: drawn where what it shows goes with the
 * keys (`draws`), held where it stays (a transcript read away from its tail,
 * whose rows stand still while its foot waits under the keys).
 */
interface Ride {
  draws: boolean;
  feet: HTMLElement[];
  played: string;
  run: Animation | null;
}

class SoftKeyboard {
  /** The keyboard's height over the shell, px, wherever the page stands under it; 0 with none. */
  height = $state(0);
  /** How much of the shell's foot the keyboard covers, px; 0 with none, or where the platform made the room or panned the page over it. */
  inset = $state(0);
  /** The platform made the keyboard's room itself: the layout shrank while the keys were taken. */
  roomed = $state(false);
  /** What has the focus: a field, or the frame a page's own field is in. */
  focused = $state.raw<Element | null>(null);
  /** The field the keys were last taken for, held until the keyboard has gone with it. */
  holder = $state.raw<Element | null>(null);
  /** The visual viewport's foot, in the coordinates `getBoundingClientRect` answers in, px: where a keyboard's top stands. */
  foot = $state(0);
  /** The figure last given to the boxes that ease their padding grew: they take it at once, where a fall eases. */
  rising = $state(false);

  /** The keys' motion, one for the one keyboard whichever shell hears it. */
  motion: Motion = { clock: null, from: 0, to: 0 };
  /** The boxes the motion is drawn on, each with what it stands for. */
  rides = new Map<HTMLElement, Ride>();

  /** A keyboard stands over the window's foot, or took its room. */
  get up(): boolean {
    return this.height > 0 || this.roomed;
  }

  /** The keys are moving: their clock runs, and motion is drawn. */
  get moving(): boolean {
    const { clock } = this.motion;
    return (
      clock !== null &&
      clock.playState !== "finished" &&
      clock.playState !== "idle" &&
      motionOk.current
    );
  }

  /** The figure the keys stand at now, px: on their way, where their clock has them. */
  get drawn(): number {
    const { clock, from, to } = this.motion;
    if (!(clock && this.moving)) {
      return to;
    }
    return (
      from + (to - from) * (clock.effect?.getComputedTiming().progress ?? 1)
    );
  }

  /** The ride `el` is drawn by, while the keys move it. */
  #rideOf(el: Element): Ride | undefined {
    if (!this.moving) {
      return;
    }
    for (const [box, ride] of this.rides) {
      if (ride.run && box.contains(el)) {
        return ride;
      }
    }
  }

  /** The keys' clock, while they move what holds `el`: what rides with it goes on it. */
  clockOf(el: Element): Animation | undefined {
    return this.#rideOf(el) ? (this.motion.clock ?? undefined) : undefined;
  }

  /** How high `el` is drawn over where it stands with no keyboard, px: the keys' figure where it stands on them. */
  overRest(el: Element): number {
    return el.closest(`[${LIFTED}]`) ? this.drawn : 0;
  }

  /** How far `el` has still to go down where the keys take it, px (less than 0: up); 0 with no keys moving it. */
  leftOf(el: Element): number {
    return this.#rideOf(el) ? this.drawn - this.motion.to : 0;
  }
}

export const softKeyboard = new SoftKeyboard();

/**
 * On the shell, a fixed box as tall as the window: its foot is the foot
 * every box standing on the window's foot stands on, measured against the
 * visual viewport's foot, both from the layout viewport's top (above, "What it
 * is measured against").
 *
 * Only where a soft keyboard can rise: a touch screen among the pointers
 * (`any-pointer: coarse`). With none, nothing ever covers the window's foot,
 * and nothing is heard or read.
 */
export const keyboardRoom: Attachment<HTMLElement> = (shell) => {
  const viewport = window.visualViewport;
  if (!(viewport && softKeysRise.current)) {
    return;
  }
  const { motion, rides } = softKeyboard;
  shell.style.setProperty("--keyboard-rest", UNREAD);
  /** The boxes that hold the field the keys were last taken for. */
  let on: HTMLElement[] = [];
  /** Every box carrying the figure: those, the boxes that stand clear of them, and the ones a ride still draws. */
  let holding: HTMLElement[] = [];
  /** The shell's height as the keys were taken, a keyboard not yet up: read with the first figures. */
  let tall = 0;
  /** The screen's inset, px: the figure with no keyboard. */
  let rest = 0;
  /** The figure the boxes that ease their padding were last given, px: 0 with none. */
  let given = 0;
  /** The figure a keyboard on its way is expected to cover, px (`lastKept`), until one is read. */
  let expected: number | null = null;
  /** When a person's focus set the keys out, in the page's clock, until the figures are next written. */
  let setOut: number | null = null;
  /** When a focus that expected no figure set the keys out, until a figure is read or they are let go. */
  let waiting: number | null = null;
  /** The frame the check that an expected keyboard came looks in next. */
  let expecting = 0;

  /** The size the keys' figure is kept by: the shell's, before they were taken; a phone turned since keeps nothing. */
  let sized = "";
  const size = () => sized;

  /** The figure a keyboard of this window's size last covered, where a person's press took the focus and motion is drawn. */
  const lastKept = (): number | null => {
    const pressed = navigator.userActivation?.isActive ?? false;
    return pressed && motionOk.current
      ? (readJson(KEPT, Kept, {})[size()] ?? null)
      : null;
  };

  /** Keeps a keyboard read as the next one's at this size; none where the platform makes the room. */
  const keep = (inset: number) => {
    const kept = readJson(KEPT, Kept, {});
    const at = size();
    if (kept[at] === inset || !at.startsWith(`${shell.offsetWidth}×`)) {
      return;
    }
    delete kept[at];
    const sizes = Object.entries(kept).slice(1 - KEPT_SIZES);
    writeJson(KEPT, Object.fromEntries([...sizes, [at, inset]]));
  };

  /** Forgets the figure kept for this size: it stood for no keyboard that came. */
  const forget = () => {
    const kept = readJson(KEPT, Kept, {});
    if (size() in kept) {
      delete kept[size()];
      writeJson(KEPT, kept);
    }
  };

  /** The keys set out at `at` toward `to`: from wherever they stand now, on a clock of their own. */
  const begin = (at: number, to: number) => {
    const from = softKeyboard.drawn;
    motion.clock?.cancel();
    const clock = new Animation(
      new KeyframeEffect(null, null, {
        duration: dur("--duration-keyboard"),
        easing: ease("--ease-keyboard"),
      }),
      document.timeline
    );
    clock.play();
    clock.startTime = at;
    clock.finished.then(
      () => {
        if (motion.clock === clock) {
          settle();
        }
      },
      () => {
        // Cancelled: the keys set out anew.
      }
    );
    motion.clock = clock;
    motion.from = from;
    motion.to = to;
    // Who rides it is read as it sets out, while the keys still stand where
    // they were: a transcript at its tail goes with them.
    const next = new Map<HTMLElement, Ride>();
    for (const box of new Set([...holding, ...boxesNow()])) {
      const clear = box.hasAttribute("data-keyboard-clear");
      const lift = clear ? box : box.closest<HTMLElement>(`[${LIFTS}]`);
      if (lift) {
        const ride = next.get(lift) ??
          rides.get(lift) ?? {
            draws: false,
            feet: [],
            played: "",
            run: null,
          };
        ride.draws = !clear || atEnd(box.querySelector(LOG));
        ride.feet = [...(next.get(lift)?.feet ?? []), box];
        next.set(lift, ride);
      }
    }
    for (const [lift, ride] of rides) {
      if (!next.has(lift)) {
        ride.run?.cancel();
        lift.style.removeProperty("translate");
      }
    }
    rides.clear();
    for (const [lift, ride] of next) {
      rides.set(lift, ride);
    }
  };

  /** The boxes that carry the figure with the keys taken: those that hold the field, and those that stand clear of them. */
  const boxesNow = (): HTMLElement[] =>
    on.length > 0
      ? [
          ...on,
          ...document.querySelectorAll<HTMLElement>("[data-keyboard-clear]"),
        ]
      : [];

  /**
   * A box the figure leaves: as it stood with no keyboard. One a ride held
   * through the keys' fall stood there already; one let go of with the keys
   * still up (another field took them) eases down behind them, as a box
   * with no ride does.
   */
  const release = (box: HTMLElement) => {
    box.style.removeProperty(VAR);
    box.removeAttribute(ON);
    box.removeAttribute(RISE);
    box.removeAttribute(LIFTED);
  };

  /**
   * The keys' motion drawn on `lift`: its padding held where it leaves no
   * gap (`laid`), the rest of the way a `translate` on the keys' clock, which
   * the padding takes over as their clock ends (`settle`), in that frame.
   */
  const ride = (lift: HTMLElement, state: Ride, laid: number) => {
    const moving =
      state.draws && softKeyboard.moving && motion.from !== motion.to;
    const played = moving
      ? `${motion.from} ${motion.to} ${laid} ${motion.clock?.startTime}`
      : "";
    if (played === state.played) {
      return;
    }
    state.played = played;
    state.run?.cancel();
    state.run = null;
    if (!(moving && motion.clock)) {
      lift.style.removeProperty("translate");
      return;
    }
    // Where the run ends, written on the box: it stands there from the run's
    // end until the padding takes it over, however late the page hears.
    lift.style.translate = `0 ${laid - motion.to}px`;
    // A transition starts in the frame that writes it; the keys' clock
    // started at the focus, before the page heard of them.
    // CSS can't: it goes on the keys' clock, started before this frame.
    const run = lift.animate(
      { translate: [`0 ${laid - motion.from}px`, `0 ${laid - motion.to}px`] },
      { duration: dur("--duration-keyboard"), easing: ease("--ease-keyboard") }
    );
    run.startTime = motion.clock.startTime;
    state.run = run;
  };

  /** The keys came to rest: the padding takes the figure, and the rides are put away in the same frame. */
  const settle = () => {
    motion.clock?.cancel();
    motion.clock = null;
    write();
  };

  /**
   * The keys go to `to`: set out from a focus, on from where they are going,
   * or anew. A figure read after a focus that expected none goes on the
   * clock the focus started: drawn where the keys stand by then, and at once
   * where they stopped before the page heard of them.
   */
  const steer = (to: number) => {
    if (setOut !== null) {
      begin(setOut, to);
      waiting = to === motion.from ? setOut : null;
      setOut = null;
      return;
    }
    if (to === motion.to) {
      return;
    }
    if (waiting !== null) {
      begin(waiting, to);
      waiting = null;
      return;
    }
    // Where the keys, still on their way, turn out to stop elsewhere (a
    // figure read after one expected), they go on, on the clock they set out
    // on. Turned back, they set out anew, from the frame being drawn: a clock
    // set later than its time stands before its start in that frame, and the
    // padding it holds went unanswered by any `translate` for a frame.
    const going = Math.sign(motion.to - motion.from);
    if (softKeyboard.moving && going === Math.sign(to - motion.from)) {
      motion.to = to;
    } else {
      begin(Number(document.timeline.currentTime ?? performance.now()), to);
    }
  };

  /**
   * The rides' boxes, their padding held at the lower of the two figures
   * while the keys move, so what the rides draw leaves no gap over them (a
   * transcript's rows come down from over the screen's top as the keys fall,
   * never from under its head), and where the keys go once they stop: those
   * still carrying the figure.
   */
  const writeRides = (boxes: HTMLElement[]) => {
    const laid = softKeyboard.moving
      ? Math.min(motion.from, motion.to)
      : motion.to;
    const lifted = new Set<HTMLElement>();
    for (const [lift, state] of rides) {
      // A box let go of while the keys still draw it down stays theirs until
      // they stop.
      const feet = state.feet.filter(
        (box) => boxes.includes(box) || softKeyboard.moving
      );
      for (const box of feet) {
        box.style.setProperty(VAR, `${rest + laid}px`);
        box.toggleAttribute(ON, on.includes(box) || box.hasAttribute(ON));
        box.removeAttribute(RISE);
        box.setAttribute(LIFTED, "");
        lifted.add(box);
      }
      ride(lift, state, laid);
    }
    return lifted;
  };

  /** The field the keys are taken for, and the boxes on the foot that hold it. */
  const holdField = () => {
    const field = document.activeElement;
    // Let go in the frame the field is, as the keyboard sets out, so the
    // boxes fall with it. Where the platform made the room, once it has
    // taken it back, or the keys went elsewhere (a page's frame).
    if (raisesKeyboard(field)) {
      on = footBoxes(field);
      softKeyboard.holder = field;
    } else if (!softKeyboard.up || focusedNow() !== null) {
      on = [];
      softKeyboard.holder = null;
      expected = null;
      waiting = null;
    }
  };

  /** The boxes no ride holds, which ease their padding: `figure` px, or the screen's inset with none. */
  const writePadded = (boxes: HTMLElement[], figure: number | null) => {
    const value = figure === null ? UNREAD : `${figure}px`;
    for (const box of boxes) {
      box.style.setProperty(VAR, value);
      box.toggleAttribute(ON, on.includes(box));
      box.toggleAttribute(RISE, softKeyboard.rising);
      box.removeAttribute(LIFTED);
    }
  };

  const write = () => {
    holdField();
    const boxes = boxesNow();
    const figure = softKeyboard.up ? softKeyboard.inset : expected;
    const grown = figure ?? 0;
    steer(figure === null ? 0 : figure - rest);
    if (grown !== given) {
      softKeyboard.rising = grown > given;
      given = grown;
    }
    const lifted = writeRides(boxes);
    writePadded(
      boxes.filter((box) => !lifted.has(box)),
      figure
    );
    const now = [...new Set([...boxes, ...lifted])];
    for (const box of holding) {
      if (!now.includes(box)) {
        release(box);
      }
    }
    holding = now;
  };

  /** The keyboard's figures, read off the visual viewport and the shell. */
  const figures = () => {
    // A pinch zoom shrinks the visual viewport with no keyboard, and so does
    // a keyboard that is on its way off.
    const none = Math.abs(viewport.scale - 1) > 0.01 || !keysHeld();
    const { height: shown, top } = shell.getBoundingClientRect();
    // From the shell's top, which is the layout viewport's.
    const foot = viewport.offsetTop + viewport.height;
    return {
      foot: Math.round(top + foot),
      height: none ? 0 : Math.max(0, Math.round(shown - viewport.height)),
      inset: none ? 0 : Math.max(0, Math.round(shown - foot)),
      rest: Number.parseFloat(
        getComputedStyle(shell).getPropertyValue("--keyboard-rest")
      ),
      roomed: keysTaken() && Math.round(shown) < tall,
    };
  };

  /** Takes the figures read: true where the keyboard's changed. */
  const take = ({
    foot,
    height,
    inset,
    rest: inseted,
    roomed,
  }: ReturnType<typeof figures>): boolean => {
    softKeyboard.foot = foot;
    rest = Number.isFinite(inseted) ? inseted : 0;
    if (
      inset === softKeyboard.inset &&
      roomed === softKeyboard.roomed &&
      height === softKeyboard.height
    ) {
      return false;
    }
    softKeyboard.height = height;
    softKeyboard.inset = inset;
    softKeyboard.roomed = roomed;
    if (softKeyboard.up) {
      expected = null;
      if (roomed || inset <= 0) {
        forget();
      } else {
        keep(inset);
      }
    }
    return true;
  };

  const measure = () => {
    if (take(figures())) {
      write();
    }
  };

  /**
   * A focus's figures, read on the layout the frame has just done (the
   * shared size observer's delivery) and written there, before it paints.
   * Read in the focus's own event, every focus laid the page out under the
   * writes of the press that moved it (a tab of the side pane: 31ms).
   */
  const reading = frameObserver(null, {
    inside: () => {
      if (!softKeyboard.up) {
        tall = shell.offsetHeight;
        sized = `${shell.offsetWidth}×${tall}`;
      }
      const now = figures();
      const expects = setOut !== null && !softKeyboard.up ? lastKept() : null;
      return () => {
        take(now);
        if (expects !== null) {
          expected = expects;
          expectedGone();
        }
        write();
      };
    },
  });

  /**
   * The end of a rise the keys were expected for: with no keyboard read by
   * then, none came, what rose for it goes back, and the window forgets the
   * figure. Counted in frames drawn calm, never by the clock alone: a page
   * held busy (a reply streaming) hears of a keyboard that came long after
   * its motion ended, and taken as none there, the box fell under the rising
   * keys and jumped back up. Once the frames come calm the keyboard's news,
   * queued since its first frame, has been heard in them.
   */
  const expectedGone = () => {
    cancelAnimationFrame(expecting);
    let last = performance.now();
    let calm = 0;
    const look = (at: number) => {
      if (expected === null || softKeyboard.up) {
        return;
      }
      calm = at - last <= CALM ? calm + 1 : 0;
      last = at;
      const ended =
        motion.clock === null || motion.clock.playState === "finished";
      if (!(ended && calm >= CALM_FRAMES)) {
        expecting = requestAnimationFrame(look);
        return;
      }
      measure();
      if (!softKeyboard.up) {
        expected = null;
        forget();
        write();
      }
    };
    expecting = requestAnimationFrame(look);
  };

  /** The riding field whose boxes are watched, while it has the keys. */
  let kept: HTMLElement | null = null;
  /** Brings `kept` into view as a box round it is first laid out or resized. */
  const inView = frameObserver(null, {
    inside: () => () => {
      if (kept) {
        bringIntoView(kept);
      }
    },
  });
  /** Watches the boxes round the riding field that has the keys, out to the one that rides; none with none. */
  const keepInView = () => {
    const field = riding(document.activeElement);
    if (field === kept) {
      return;
    }
    inView.disconnect();
    kept = field;
    const rider = field?.closest("[data-keyboard-rides]");
    for (
      let box = field?.parentElement;
      box && rider?.contains(box);
      box = box.parentElement
    ) {
      inView.observe(box);
    }
  };

  /** The focus moved: on the document, or into a page's frame, which is told on the window alone. */
  const taken = () => {
    softKeyboard.focused = focusedNow();
    keepInView();
    if (!reading.readInFrame()) {
      reading.readNext();
    }
  };

  /** The riding field the focus last came to, until the frame after. */
  let fresh: HTMLElement | null = null;
  let freshFrame = 0;
  /** The field being given the focus, while its own `focus()` runs. */
  let refocusing: HTMLElement | null = null;
  /**
   * The field takes the focus, or takes it again, with the scroll left out
   * (see above), once: WebKit on iOS 27.3 sends a focused field's `focus()` its
   * focus events again (WebPage `elementDidRefocus`), so the `focusin` the
   * call raises lands back here, and saying it again from inside it ran until
   * the stack overflowed and the page stopped (the owner's iPhone, 18 Dec:
   * "Maximum call stack size exceeded" through `focus` and this handler).
   */
  const hold = (field: HTMLElement) => {
    refocusing = field;
    try {
      field.focus({ preventScroll: true });
    } finally {
      refocusing = null;
    }
  };

  const moved = (event: FocusEvent) => {
    if (event.type === "focusin") {
      // The keys set out from here, a frame before they are drawn.
      if (raisesKeyboard(event.target as Element) && !softKeyboard.up) {
        setOut = performance.now();
      }
      const field = riding(event.target);
      fresh = field;
      cancelAnimationFrame(freshFrame);
      freshFrame = requestAnimationFrame(() => {
        fresh = null;
      });
      // One this page gives is said with its options already.
      if (field && field !== refocusing) {
        // At once, for a focus no event of its own ends (a long press), and
        // once the script that made it, if one did, is done.
        hold(field);
        queueMicrotask(() => {
          if (field === fresh && field === document.activeElement) {
            hold(field);
          }
        });
      }
    }
    taken();
  };

  /** With a keyboard up, a field about to have the focus takes it from here, with no pan (see above): whether it did. */
  const ahead = (field: HTMLElement | null): field is HTMLElement => {
    if (
      !(field && softKeyboard.up) ||
      field === document.activeElement ||
      field === refocusing
    ) {
      return false;
    }
    hold(field);
    return true;
  };
  const pressed = (event: MouseEvent) => {
    const field =
      event.target instanceof Element
        ? riding(event.target.closest(FIELD))
        : null;
    if (ahead(field)) {
      caretAt(field, event.clientX, event.clientY);
    }
  };
  /** Heard at the window as it bubbles, once the page has heard it. */
  const passed = (event: FocusEvent) => ahead(riding(event.relatedTarget));

  /**
   * The end of an event that can bring the focus: one that came in it, or a
   * click in the field itself, which focuses a field that had the focus and
   * no keyboard with no focus event. Any other press leaves a held focus as
   * it is: said again there, it would bring the keyboard up.
   */
  const ended = (event: Event) => {
    const field = riding(document.activeElement);
    const inField =
      event.type === "click" &&
      event.target instanceof Node &&
      field?.contains(event.target);
    if (field && (field === fresh || inField)) {
      hold(field);
    }
  };

  /** Keys typed with no soft keyboard up: a hardware keyboard, which the kept figure does not stand for. */
  const typed = () => {
    if (
      !softKeyboard.up &&
      expected === null &&
      raisesKeyboard(document.activeElement)
    ) {
      forget();
    }
  };

  viewport.addEventListener("resize", measure);
  viewport.addEventListener("scroll", measure);
  window.addEventListener("keydown", typed, { passive: true });
  window.addEventListener("resize", measure);
  window.addEventListener("blur", taken);
  window.addEventListener("focus", taken);
  document.addEventListener("focusin", moved);
  document.addEventListener("focusout", moved);
  window.addEventListener("focusout", passed);
  window.addEventListener("mousedown", pressed, { capture: true });
  for (const type of ENDS) {
    window.addEventListener(type, ended, { capture: true });
  }
  // Written outside the attachment's own run, which would run again on
  // what it writes.
  untrack(taken);
  return () => {
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
    window.removeEventListener("keydown", typed);
    window.removeEventListener("resize", measure);
    window.removeEventListener("blur", taken);
    window.removeEventListener("focus", taken);
    document.removeEventListener("focusin", moved);
    document.removeEventListener("focusout", moved);
    window.removeEventListener("focusout", passed);
    window.removeEventListener("mousedown", pressed, { capture: true });
    for (const type of ENDS) {
      window.removeEventListener(type, ended, { capture: true });
    }
    cancelAnimationFrame(freshFrame);
    cancelAnimationFrame(expecting);
    reading.disconnect();
    inView.disconnect();
    for (const box of holding) {
      release(box);
    }
    for (const [lift, { run }] of rides) {
      run?.cancel();
      lift.style.removeProperty("translate");
    }
    rides.clear();
    motion.clock?.cancel();
    motion.clock = null;
    shell.style.removeProperty("--keyboard-rest");
    untrack(() => {
      softKeyboard.rising = false;
      softKeyboard.holder = null;
      softKeyboard.height = 0;
      softKeyboard.inset = 0;
      softKeyboard.roomed = false;
    });
  };
};
