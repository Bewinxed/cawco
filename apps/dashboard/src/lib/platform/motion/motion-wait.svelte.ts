/**
 * A float's open or close motion held at its start until a frame has drawn
 * it there: the kit's sheet (SheetFrame) and drawer (DrawerFrame) say it on
 * their own box, and on their scrim, as `data-motion-waits`, which holds
 * their entrance or exit where it starts, off the screen's edge coming in, at
 * rest going out. An animation is paused there (`animation-play-state`); a
 * drawer with stops moves by a transition, which nothing pauses, so it is
 * stood at its start with none (app.css, `data-vaul-snap-points`).
 *
 * WebKit starts an animation's clock as the style that runs it is resolved
 * (AnimationTimelinesController::cacheCurrentTime: every animation made in
 * a run of the event loop takes that run's cached time as its start, and
 * KeyframeEffect hands Core Animation the time since as its offset), and
 * the frame carries it to the screen only once its layout and paint are
 * done. A press whose task resolves the style (a field focused, a float
 * placed in the top layer) spends what is left of that task before the
 * motion's first frame: the phone's sidebar slid in whole with no slide
 * seen (iOS 27.2 Simulator, 2026-12-05). Chromium starts a composited
 * animation on the compositor's first frame, so there it slid regardless.
 *
 * The frame that first draws the float is the open's dearest: all it holds
 * is styled, laid out and painted there. Let run in that frame's callbacks,
 * the motion's clock started ahead of that work, and the frame it reached the
 * screen in stood most of the way along: 98ms into the sidebar's slide and
 * 126ms into the side sheet's (Linux WebKit at 390, 2026-12-17), so a sheet
 * appeared at rest on an iPhone. So the float is drawn once at its start,
 * and the motion is let run in the callbacks of the frame after, whose style
 * is its release alone. It is never held past that frame. Holding it until
 * frames came in time again (two 60Hz frames or less, up to a second) held
 * it, while the page's frames stayed long (a conversation streaming, the
 * hub's board arriving), for as long as they did. A float mounted shut has no
 * motion to wait for; one mounted open waits with its entrance.
 */
import { untrack } from "svelte";

/**
 * Runs `then` in the callbacks of the frame after the next one: what stands
 * now has been drawn once by then. Answers how to call it off.
 */
export function onceDrawn(then: () => void): () => void {
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(then);
  });
  return () => cancelAnimationFrame(frame);
}

/**
 * Whether the motion into the state `open` reads (its entrance, or its exit)
 * still waits to be drawn at its start. Its `scrim` holds with it, so the dim
 * and the sheet move on one clock: held alone, the sheet waited while its
 * scrim faded in, the phone's sidebar dimming the page for most of a second
 * before it came. Call it while a component is set up.
 */
export function motionWait(
  open: () => boolean,
  scrim: () => HTMLElement | null
): { readonly waits: boolean } {
  /** The state whose motion has been let run: none yet for one mounted open. */
  let ran = $state<boolean | null>(untrack(open) ? null : false);
  const waits = $derived(open() !== ran);
  /** The wait under way, how to call it off, and the state it lets run. */
  let callOff: (() => void) | null = null;
  let into: boolean | null = null;
  // Asked once per state: the effect runs again with the state unchanged
  // (the phone's sidebar's, twice in its open's task and again in its first
  // frame's callbacks), and a frame cancelled there and asked again held the
  // motion a frame longer each time.
  $effect(() => {
    if (!waits) {
      return;
    }
    const now = open();
    if (callOff && into === now) {
      return;
    }
    callOff?.();
    into = now;
    callOff = onceDrawn(() => {
      callOff = null;
      ran = now;
    });
  });
  $effect(() => {
    scrim()?.toggleAttribute("data-motion-waits", waits);
  });
  $effect(() => () => callOff?.());
  return {
    get waits() {
      return waits;
    },
  };
}
