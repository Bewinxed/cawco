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
 * How it gets there. Up at once, down on the keyboard's own curve
 * (`--ease-keyboard`). The keyboard is drawn in another process, on its own
 * clock, and the page learns of it only as it handles the visual viewport's
 * resize: in the keyboard's first frame on a bare page, a few frames into
 * the rise on a page whose main thread is busy, and a keyboard drawn late is
 * not drawn slower but further on. Eased on the keyboard's curve from that
 * event, the composer trailed the keys it was to stand on and was hidden
 * behind their accessory bar for about 120ms (27.2 Simulator, Home Screen
 * app, a 119-turn conversation: the event handled 217ms after the focus, the
 * box at rest 320ms after it, the keys mostly up within 40ms of their first
 * frame). Taken in one step, a box stands over the keys from the frame that
 * hears of them, and a bare page showed no frame with the field behind the
 * bar. So while the figure last grew (`rising`) the boxes carry
 * `data-keyboard-rise` and take it whole. A figure that shrinks eases, and
 * the box rides the falling keys down from the frame the field is left in.
 * Until a keyboard is read the figure is the screen's own inset, so a box
 * keeps its place in the frames between the focus and the keyboard's first (it
 * fell by the home indicator's room there, then rose); where the platform made
 * the room it is 0, the keyboard standing over the home indicator.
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
import { caretAt } from "./caret-at";
import { frameObserver } from "./frame-observer";
import { frameIn } from "./lone-frame.svelte";
import { raisesKeyboard } from "./raises-keyboard";

const VAR = "--keyboard-overlap";
const ON = "data-on-keyboard";
/** On the boxes that carry the figure while it last grew: they take it at once (design.css). */
const RISE = "data-keyboard-rise";
/** Until a keyboard is read: the screen's inset, where the box stood. */
const UNREAD = "env(safe-area-inset-bottom)";

/** A soft keyboard can rise: a touch screen is among the pointers. */
export const softKeysRise = new MediaQuery("(any-pointer: coarse)");

/** The events a person's press ends in, any of which can bring a field the focus. */
const ENDS = ["click", "pointerup", "touchend"] as const;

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
  /** The figure last given to the boxes grew: what stands on the keyboard takes it at once, where a fall eases. */
  rising = $state(false);

  /** A keyboard stands over the window's foot, or took its room. */
  get up(): boolean {
    return this.height > 0 || this.roomed;
  }

  /**
   * `--keyboard-overlap` as written: the figure read while a keyboard is up,
   * the screen's inset until one is.
   */
  get overlap(): string {
    return this.up ? `${this.inset}px` : UNREAD;
  }

  /** {@link overlap} in px, over the screen's inset as `rest` read it: where a box on the keyboard comes to stand. */
  overlapOver(rest: number): number {
    return this.up ? this.inset : rest;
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
  /** The boxes that hold the field the keys were last taken for. */
  let on: HTMLElement[] = [];
  /** Those and the boxes that stand clear of them: each carries the figure. */
  let holding: HTMLElement[] = [];
  /** The shell's height as the keys were taken, a keyboard not yet up: read with the first figures. */
  let rest = 0;
  /** The figure the boxes were last given, px: 0 with no keyboard up. */
  let given = 0;

  const write = () => {
    const field = document.activeElement;
    const typing = raisesKeyboard(field);
    // Let go in the frame the field is, as the keyboard sets out, so the
    // boxes fall with it. Where the platform made the room, once it has
    // taken it back, or the keys went elsewhere (a page's frame).
    if (typing) {
      on = footBoxes(field);
      softKeyboard.holder = field;
    } else if (!softKeyboard.up || focusedNow() !== null) {
      on = [];
      softKeyboard.holder = null;
    }
    const boxes =
      on.length > 0
        ? [
            ...on,
            ...document.querySelectorAll<HTMLElement>("[data-keyboard-clear]"),
          ]
        : [];
    for (const box of holding) {
      if (!boxes.includes(box)) {
        box.style.removeProperty(VAR);
        box.removeAttribute(ON);
        box.removeAttribute(RISE);
      }
    }
    const figure = softKeyboard.up ? softKeyboard.inset : 0;
    if (figure !== given) {
      softKeyboard.rising = figure > given;
      given = figure;
    }
    const value = softKeyboard.overlap;
    for (const box of boxes) {
      box.style.setProperty(VAR, value);
      box.toggleAttribute(ON, on.includes(box));
      box.toggleAttribute(RISE, softKeyboard.rising);
    }
    holding = boxes;
  };

  /** The keyboard's figures, read off the visual viewport and the shell. */
  const figures = () => {
    // A pinch zoom shrinks the visual viewport with no keyboard, and so does
    // a keyboard that is on its way off.
    const none = Math.abs(viewport.scale - 1) > 0.01 || !keysHeld();
    const { height: tall, top } = shell.getBoundingClientRect();
    // From the shell's top, which is the layout viewport's.
    const foot = viewport.offsetTop + viewport.height;
    return {
      foot: Math.round(top + foot),
      height: none ? 0 : Math.max(0, Math.round(tall - viewport.height)),
      inset: none ? 0 : Math.max(0, Math.round(tall - foot)),
      roomed: keysTaken() && Math.round(tall) < rest,
    };
  };

  /** Takes the figures read: true where the keyboard's changed. */
  const take = ({
    foot,
    height,
    inset,
    roomed,
  }: ReturnType<typeof figures>): boolean => {
    softKeyboard.foot = foot;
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
        rest = shell.offsetHeight;
      }
      const now = figures();
      return () => {
        take(now);
        write();
      };
    },
  });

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
    const rides = field?.closest("[data-keyboard-rides]");
    for (
      let box = field?.parentElement;
      box && rides?.contains(box);
      box = box.parentElement
    ) {
      inView.observe(box);
    }
  };

  /**
   * The focus moved: on the document, or into a page's frame, which is told
   * on the window alone. Never part of what Svelte is drawing or attaching
   * as it is heard: taking the focused element out sends `focusout` from
   * inside the render, where a tracked write throws
   * (`state_unsafe_mutation`) and the focus was left as it had been.
   */
  const taken = () =>
    untrack(() => {
      softKeyboard.focused = focusedNow();
      keepInView();
      if (!reading.readInFrame()) {
        reading.readNext();
      }
    });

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

  viewport.addEventListener("resize", measure);
  viewport.addEventListener("scroll", measure);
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
  taken();
  return () => {
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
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
    reading.disconnect();
    inView.disconnect();
    for (const box of holding) {
      box.style.removeProperty(VAR);
      box.removeAttribute(ON);
      box.removeAttribute(RISE);
    }
    untrack(() => {
      softKeyboard.rising = false;
      softKeyboard.holder = null;
      softKeyboard.height = 0;
      softKeyboard.inset = 0;
      softKeyboard.roomed = false;
    });
  };
};
