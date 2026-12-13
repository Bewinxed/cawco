/**
 * A float's open or close motion held at its start until frames come in
 * time again: the kit's sheet (SheetFrame) and drawer (DrawerFrame) say it
 * on their own box as `data-motion-waits`, which pauses their entrance or
 * exit (`animation-play-state: paused`) where it starts, off the screen's
 * edge coming in, at rest going out.
 *
 * WebKit starts an animation's clock as the style that runs it is resolved
 * (AnimationTimelinesController::cacheCurrentTime: every animation made in
 * a run of the event loop takes that run's cached time as its start, and
 * KeyframeEffect hands Core Animation the time since as its offset), and
 * the frame carries it to the screen only once its layout and paint are
 * done. A press that builds what it opens in its own task spends the
 * motion before its first frame: the phone's sidebar slid in whole with no
 * slide seen (iOS 27.2 Simulator, 2026-12-05); New Session's sheet, built in
 * the tap on the sidebar's Start session, showed up whole, and the sidebar
 * was gone in the same frame without its slide out (the owner's iPhone,
 * 2026-12-11; that tap's task took 501ms in Chromium at 4x CPU, and the
 * frames after it 100, 85 and 220ms). Chromium starts a composited
 * animation on the compositor's first frame, so there both slid regardless.
 *
 * The motion runs from the first frame after one drawn in two 60Hz frames
 * or less (`IN_TIME_MS`); where the frames after a press are short, it
 * begins a frame later. A page whose frames stay long does not hold it past
 * {@link MOTION_WAIT_MS}. A float mounted shut has no motion to wait for; one
 * mounted open waits with its entrance.
 */
import { untrack } from "svelte";

/** A frame drawn in time, ms: two frames at 60Hz. */
const IN_TIME_MS = 34;

/**
 * The longest a motion waits for frames in time, ms: past the longest run
 * of long frames measured after a press (about 650ms, the sidebar pressed
 * 0.5s after the page showed, in the iOS 27.2 Simulator).
 */
export const MOTION_WAIT_MS = 1000;

/**
 * Whether the motion into the state `open` reads (its entrance, or its exit)
 * still waits for frames in time. Call it while a component is set up.
 */
export function motionWait(open: () => boolean): { readonly waits: boolean } {
  /** The state whose motion has been let run: none yet for one mounted open. */
  let ran = $state<boolean | null>(untrack(open) ? null : false);
  const waits = $derived(open() !== ran);
  $effect(() => {
    if (!waits) {
      return;
    }
    const into = open();
    // A frame's callbacks run before its style and layout, so the time from
    // one frame's callbacks to the next is how long that frame took. The
    // first is the frame that lays the float out in its new state.
    let frame = 0;
    let first: number | null = null;
    let last = 0;
    const tick = (at: number) => {
      first ??= at;
      if (
        at > first &&
        (at - last <= IN_TIME_MS || at - first >= MOTION_WAIT_MS)
      ) {
        ran = into;
        return;
      }
      last = at;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  });
  return {
    get waits() {
      return waits;
    },
  };
}
