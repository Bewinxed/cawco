/**
 * The settle every hand-driven surface lands on: the tab swipe, the phone's
 * group deck, and anything else a finger lets go of. One spring, so a tab and
 * a group and a sheet all arrive the same way.
 *
 * In Apple's terms it is a perceptual duration and a bounce. No bounce: a
 * dashboard is crisp, and something that wobbles into place keeps moving
 * after the reader has stopped. A flick can still carry it a hair past and
 * back, which is the finger's doing, not the spring's.
 *
 * The motion is integrated once, at release, and handed to the compositor as
 * keyframes (`spring`), so it plays at the display's rate whatever the main
 * thread is doing. The path is kept, so whoever stops it part-way can read
 * where it had got to off the animation's clock (`sampleAt`).
 */
import { dur, easeDrawer } from "./curves.svelte";

const BOUNCE = 0;

const MASS = 1;
/**
 * The settle is integrated at this step, in seconds, for at most this long,
 * and thinned to keyframes about this far apart, in ms. At 120Hz a step is
 * already a frame on the fastest phone, so the thinning mostly keeps all.
 */
const STEP = 1 / 120;
/** The longest a settle runs before it is taken to rest, in seconds. */
const MAX_SETTLE = 1.5;
const KEYFRAME_MS = 8;

/** One point of the settle: seconds since release, px from rest, px/s. */
export interface Sample {
  t: number;
  v: number;
  x: number;
}

/**
 * The settle from `x0` px away from rest, moving at `v0` px/s, to rest at 0,
 * over --duration-slow unless a surface names its own perceptual
 * duration (`ms`). Always at least two points, the last exactly at rest.
 */
export function integrate(
  x0: number,
  v0: number,
  ms: number = dur("--duration-slow")
): Sample[] {
  /** The perceptual duration, in seconds. */
  const settle = ms / 1000;
  const stiffness = ((2 * Math.PI) / settle) ** 2;
  const damping = (4 * Math.PI * (1 - BOUNCE)) / settle;
  const out: Sample[] = [{ t: 0, x: x0, v: v0 }];
  let x = x0;
  let v = v0;
  let t = 0;
  for (;;) {
    const a = (-stiffness * x - damping * v) / MASS;
    v += a * STEP;
    x += v * STEP;
    t += STEP;
    const done = (Math.abs(x) < 0.5 && Math.abs(v) < 20) || t >= MAX_SETTLE;
    out.push(done ? { t, x: 0, v: 0 } : { t, x, v });
    if (done) {
      return out;
    }
  }
}

/**
 * The way from `x0` px away from rest, standing still, to rest over `ms` on
 * `curve` (the drawer's unless named): what a press moves, as `integrate` is
 * what a hand does.
 */
export function eased(
  x0: number,
  ms: number,
  curve: (t: number) => number = easeDrawer
): Sample[] {
  const steps = Math.max(1, Math.ceil(ms / 1000 / STEP));
  const at = (i: number) => x0 * (1 - curve(i / steps));
  const t = (i: number) => (i / steps) * (ms / 1000);
  return Array.from({ length: steps + 1 }, (_, i) => ({
    t: t(i),
    x: i === steps ? 0 : at(i),
    v: i === steps ? 0 : (at(i + 1) - at(i)) / (t(i + 1) - t(i)),
  }));
}

/**
 * Plays a path from `integrate` on the compositor, one animation per
 * element: linear between points, so the curve is the spring's own. `frame`
 * says what the element looks like at a given distance from rest — its own
 * parking place plus `x`. Its last look is written on the element under the
 * run, and stands until the caller writes another or hands the element back;
 * the runs are the caller's to cancel.
 *
 * Its clock starts at the frame now on screen, the one the hand let go in:
 * left pending, an animation starts a frame or more on, the element
 * standing still for it however fast the hand was going. `waits`, for a
 * settle no hand threw (a tab chosen by a tap): it starts once the browser
 * has drawn what the same change put on the page, and none of it is spent
 * unseen.
 */
export function spring(
  path: Sample[],
  targets: ReadonlyArray<{
    el: HTMLElement;
    frame: (x: number) => Record<string, string>;
  }>,
  { waits = false }: { waits?: boolean } = {}
): Animation[] {
  // biome-ignore lint/style/useAtIndex: integrate() always returns at least one point; .at(-1) would widen this to undefined
  const duration = path[path.length - 1].t;

  const kept: Sample[] = [path[0]];
  for (let i = 1; i < path.length - 1; i += 1) {
    // biome-ignore lint/style/useAtIndex: kept is never empty (seeded above); .at(-1) would widen to undefined
    if ((path[i].t - kept[kept.length - 1].t) * 1000 >= KEYFRAME_MS) {
      kept.push(path[i]);
    }
  }
  // biome-ignore lint/style/useAtIndex: integrate() always returns at least one point; .at(-1) would widen to undefined, and push() needs a Sample
  kept.push(path[path.length - 1]);

  const now = document.timeline.currentTime;
  return targets.map(({ el, frame }) => {
    // biome-ignore lint/style/useAtIndex: integrate() always returns at least one point; .at(-1) would widen this to undefined
    const end = Object.entries(frame(path[path.length - 1].x));
    for (const [name, value] of end) {
      el.style.setProperty(name, value);
    }
    // CSS can't: it sets out at the hand's own speed, on a path worked out from it.
    const run = el.animate(
      kept.map((sample) => ({
        ...frame(sample.x),
        offset: sample.t / duration,
      })),
      { duration: duration * 1000, easing: "linear" }
    );
    if (!waits && now !== null) {
      run.startTime = now;
    }
    return run;
  });
}

/** Where a path is `seconds` after release, between its points. */
export function sampleAt(path: Sample[], seconds: number): Sample {
  const i = path.findIndex((sample) => sample.t >= seconds);
  if (i < 0) {
    // biome-ignore lint/style/useAtIndex: path is never empty (integrate() returns at least two points); .at(-1) would widen the return to Sample | undefined
    return path[path.length - 1];
  }
  if (i === 0) {
    return path[0];
  }
  const a = path[i - 1];
  const b = path[i];
  const f = (seconds - a.t) / (b.t - a.t);
  return { t: seconds, x: a.x + (b.x - a.x) * f, v: a.v + (b.v - a.v) * f };
}

/** How far counts as "meant it", as a share of the way there. */
const COMMIT = 0.3;
/** A flick: short but fast still counts, in px/ms. */
const FLICK = 0.3;

/**
 * Whether a thing let go of goes on to where the hand was taking it, or
 * back. A fast hand has said which by the way it was going, however far it
 * had come: toward it and it goes on, back and it returns. A slow one is
 * read by how far it had come. `travel` is that, as a share of the whole
 * way, and `speed` the hand's in px/ms, both above 0 toward it; nothing
 * that has not left its rest goes on.
 */
export function goesOn(
  travel: number,
  speed: number,
  { commit = COMMIT, flick = FLICK }: { commit?: number; flick?: number } = {}
): boolean {
  if (travel <= 0) {
    return false;
  }
  return Math.abs(speed) > flick ? speed > 0 : travel > commit;
}

/** Samples older than this say nothing about the release, in ms. */
const VELOCITY_WINDOW = 80;

/**
 * The hand's speed at release along one axis: where it was drawn at each
 * step, the last 80ms of them, read as px/ms. What `integrate` takes as the
 * settle's starting speed (×1000) for anything a hand lets go of.
 */
export class Release {
  #samples: Array<{ at: number; t: number }> = [];

  /** The hand drew it at `at` px, at `t` ms. */
  push(at: number, t: number) {
    this.#samples.push({ at, t });
    // @limit measured: a speed is read between two samples, so the 80 ms window's trim keeps the last two
    while (
      this.#samples.length > 2 &&
      t - this.#samples[0].t > VELOCITY_WINDOW
    ) {
      this.#samples.shift();
    }
  }

  /**
   * Speed at the last step, px/ms, read at `now`, the moment of the release
   * (ms, the samples' clock): a hand that has not moved for the window is
   * still, whatever it did before it stopped.
   */
  velocity(now: number): number {
    const last = this.#samples.at(-1);
    const first = this.#samples.find(
      (sample) => last && last.t - sample.t <= VELOCITY_WINDOW
    );
    if (
      !(first && last) ||
      last.t === first.t ||
      now - last.t > VELOCITY_WINDOW
    ) {
      return 0;
    }
    return (last.at - first.at) / (last.t - first.t);
  }

  clear() {
    this.#samples = [];
  }
}

/** How far something let go coasts: its speed held for this long, ms (the recall wheel's). */
const COAST = 216;

/**
 * Where something let go at `stands`, px, at `speed`, px/ms, comes to rest
 * (`to`): as far on as that speed carries it (`reach`), or at the end it
 * meets, `least` or `most`. `ms` is the spring's response at which it leaves at the hand's speed and
 * only slows from there, however near the end is.
 */
export function coastTo(
  stands: number,
  speed: number,
  [least, most]: readonly [number, number]
): { ms: number; reach: number; to: number } {
  const reach = stands + speed * COAST;
  const to = Math.max(least, Math.min(most, reach));
  const response = speed === 0 ? 0 : Math.PI * Math.abs((to - stands) / speed);
  return { ms: Math.max(dur("--duration-fast"), response), reach, to };
}
