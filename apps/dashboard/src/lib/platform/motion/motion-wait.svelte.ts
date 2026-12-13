/**
 * A float's open or close motion held at its start until the next frame:
 * the kit's sheet (SheetFrame) and drawer (DrawerFrame) say it on their own
 * box as `data-motion-waits`, which pauses their entrance or exit
 * (`animation-play-state: paused`) where it starts, off the screen's edge
 * coming in, at rest going out.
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
 * The motion is let run in the next frame's callbacks, before that frame's
 * style: its clock starts in the frame that first draws it, whatever the
 * press's task spent. It is never held past that frame. Holding it until
 * frames came in time again (two 60Hz frames or less, up to a second) held
 * every open and close of the phone's sidebar two frames or more past the
 * first one drawn (85 to 160ms at 4x CPU in Chromium), and, while the
 * page's frames stayed long (a conversation streaming, the hub's board
 * arriving), for as long as they did. A float mounted shut has no motion to
 * wait for; one mounted open waits with its entrance.
 */
import { untrack } from "svelte";

/**
 * Whether the motion into the state `open` reads (its entrance, or its exit)
 * still waits for the next frame. Call it while a component is set up.
 */
export function motionWait(open: () => boolean): { readonly waits: boolean } {
  /** The state whose motion has been let run: none yet for one mounted open. */
  let ran = $state<boolean | null>(untrack(open) ? null : false);
  const waits = $derived(open() !== ran);
  /** The frame asked for, and the state it lets run. */
  let frame = 0;
  let into: boolean | null = null;
  // Asked once per state: the effect runs again with the state unchanged
  // (the phone's sidebar's, twice in its open's task and again in its first
  // frame's callbacks), and a frame cancelled there and asked again let the
  // motion run a frame after the one that first drew it.
  $effect(() => {
    if (!waits) {
      return;
    }
    const now = open();
    if (frame !== 0 && into === now) {
      return;
    }
    cancelAnimationFrame(frame);
    into = now;
    frame = requestAnimationFrame(() => {
      frame = 0;
      ran = now;
    });
  });
  $effect(() => () => cancelAnimationFrame(frame));
  return {
    get waits() {
      return waits;
    },
  };
}
