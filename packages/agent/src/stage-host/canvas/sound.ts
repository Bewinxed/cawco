/**
 * What a story's play sets off makes no sound until the person presses in
 * the story: a play that presses Play leaves the player playing, muted, and
 * a reply scrolled into view stays silent.
 *
 * Muted where the component can't see it: a media element answers `muted` as
 * its story set it, so its player draws the sound it has, and the person's
 * press gives it back. A browser that refuses even a muted play (Chromium
 * and WebKit, a sound with no picture before any press) refuses it as it
 * refuses the app, and the story stands as its component draws that.
 */
import { isA, type viewOf, whenGone } from "@cawco/core/realm";

type Win = ReturnType<typeof viewOf>;

/** What is hushed now in one window: the drawings in `bodies`, or all of it. */
interface Hushed {
  /** The drawing a play runs on now, of a page that draws other things beside it. */
  acting: HTMLElement | null;
  all: boolean;
  bodies: Set<HTMLElement>;
}

/** Each window's hush, once a play has run in it. */
const hushes = new WeakMap<Window, Hushed>();

/** Window `win`'s sound held from now on, or that of the drawing in `body` alone, until the person presses there; answers what is called as the play ends. */
export function hush(win: Win, body: HTMLElement | null): () => void {
  const on = hushes.get(win) ?? patched(win);
  if (body) {
    on.bodies.add(body);
    on.acting = body;
  } else {
    on.all = true;
  }
  return () => {
    on.acting = null;
  };
}

/** Window `win`'s ways to sound passed through its hush. Once per window. */
function patched(win: Win): Hushed {
  const on: Hushed = { acting: null, all: false, bodies: new Set() };
  hushes.set(win, on);
  // A frame's window outlives its document's load anew, whose players and voices are others.
  whenGone(win, () => hushes.delete(win));
  const media = win.HTMLMediaElement.prototype;
  const muted = Object.getOwnPropertyDescriptor(media, "muted");
  /** Each element muted by us, with whether its story has it muted. */
  const held = new Map<HTMLMediaElement, boolean>();
  /** The gain each context's sound passes through, shut until the drawing it was made by (none: the window) is let go. */
  const gains = new Map<
    BaseAudioContext,
    { by: HTMLElement | null; gain: GainNode }
  >();
  /** Whether a sound that stands in no drawing is held: the whole window's, or what a play sets off. */
  const holdsLoose = () => on.all || on.acting !== null;
  const holds = (el: HTMLMediaElement): boolean =>
    on.all ||
    [...on.bodies].some((body) => body.contains(el)) ||
    (!el.isConnected && holdsLoose());
  const hold = (el: HTMLMediaElement) => {
    if (muted?.get && muted.set && !held.has(el) && holds(el)) {
      held.set(el, muted.get.call(el));
      muted.set.call(el, true);
    }
  };
  if (muted) {
    Object.defineProperty(media, "muted", {
      ...muted,
      get(this: HTMLMediaElement) {
        return held.get(this) ?? muted.get?.call(this);
      },
      set(this: HTMLMediaElement, value: boolean) {
        const was = held.get(this);
        if (was === undefined) {
          muted.set?.call(this, value);
        } else if (was !== !!value) {
          held.set(this, !!value);
          // As the browser says it: in a task of its own.
          setTimeout(() => this.dispatchEvent(new win.Event("volumechange")));
        }
      },
    });
  }
  const { play } = media;
  media.play = function (this: HTMLMediaElement) {
    hold(this);
    return play.call(this);
  };
  // One that starts by itself (`autoplay`) asks nothing.
  win.addEventListener(
    "play",
    ({ target }) => {
      if (isA(target, "HTMLMediaElement")) {
        hold(target);
      }
    },
    true
  );
  const node = win.AudioNode.prototype;
  const { connect } = node;
  Object.defineProperty(node, "connect", {
    configurable: true,
    enumerable: true,
    writable: true,
    value(this: AudioNode, to: AudioNode | AudioParam, ...rest: number[]) {
      const { context } = this;
      const speaks =
        holdsLoose() &&
        isA(to, "AudioDestinationNode") &&
        isA(context, "AudioContext");
      if (!speaks) {
        return Reflect.apply(connect, this, [to, ...rest]);
      }
      let shut = gains.get(context);
      if (!shut) {
        shut = { by: on.all ? null : on.acting, gain: context.createGain() };
        shut.gain.gain.value = 0;
        Reflect.apply(connect, shut.gain, [to]);
        gains.set(context, shut);
      }
      Reflect.apply(connect, this, [shut.gain, ...rest]);
      return to;
    },
  });
  const voice = win.SpeechSynthesis?.prototype;
  const speak = voice?.speak;
  if (speak) {
    voice.speak = function (
      this: SpeechSynthesis,
      said: SpeechSynthesisUtterance
    ) {
      if (holdsLoose()) {
        said.volume = 0;
      }
      speak.call(this, said);
    };
  }
  /** What is hushed no more sounds as its story has it. */
  const release = () => {
    for (const [el, own] of held) {
      if (!holds(el)) {
        held.delete(el);
        muted?.set?.call(el, own);
      }
    }
    for (const [context, { by, gain }] of gains) {
      if (by ? !on.bodies.has(by) : !on.all) {
        gain.gain.value = 1;
        gains.delete(context);
      }
    }
  };
  // Ahead of the component's own handler: a press on Pause sounds nothing.
  for (const press of ["click", "keydown"] as const) {
    win.addEventListener(
      press,
      (event) => {
        if (!event.isTrusted) {
          return;
        }
        on.all = false;
        for (const body of on.bodies) {
          if (!body.isConnected || event.composedPath().includes(body)) {
            on.bodies.delete(body);
          }
        }
        release();
      },
      true
    );
  }
  return on;
}
