/**
 * The house's motion (motion/spring) for what is drawn from a number: a
 * scale every bar on it is placed by, an edge on a lane, the part shown of
 * something larger, a sheet on its way in or out (motion/drag). `spring`
 * hands an element to the compositor; here `draw` is told each frame how far
 * from rest to draw, in px, and 0 at rest.
 *
 * Its clock is the frames it is drawn in. It never goes further between two
 * of them than two 60Hz frames take, nor, as it sets out, than one: a page
 * that stalls holds it where it stands and it goes on from there, where an
 * animation's clock runs on through the stall. Safari on an iPhone starts
 * that clock some 60ms ahead of the first frame it shows, and a sheet's
 * 200ms exit was first seen six sevenths of the way out (27.2 Simulator,
 * 2026-12-17).
 *
 * Where it lands is drawn in a frame of its own before `landed` is told: in
 * the task after the frame that draws its last step. What a landing sets
 * going (a sheet off the screen taken off the page, the page's edges and
 * scrim restyled) ran inside that frame, so the frame was shown only once it
 * was done, and the one before it stayed on screen meanwhile: a closing
 * sheet's last sliver, about 9pt of it, held 70ms where every other step
 * held 16 (27.2 Simulator, 2026-12-18).
 *
 * A hand that lands on it stops it where it is drawn (`hold`) and, when it
 * lifts without moving it, lets it go on at the speed it had (`resume`).
 * With reduced motion it stands at rest at once.
 */
import { motionOk } from "./curves.svelte";
import { integrate, type Sample, sampleAt } from "./spring";

/** A 60Hz frame, ms. */
const FRAME = 1000 / 60;
/** How many of its first steps are one frame's at most. */
const SETS_OUT = 2;

export class Settle {
  readonly #draw: (x: number) => void;
  #frame: number | null = null;
  /** The task that tells `landed`, after the frame that drew its last step. */
  #telling: ReturnType<typeof setTimeout> | null = null;
  /** Where it was stopped, and its speed there; null while it runs or rests. */
  #held: Sample | null = null;
  #landed: (() => void) | undefined;
  #ms: number | undefined;
  #path: Sample[] = [];
  /** How much of the path has been drawn, ms, in how many steps, the last at `#last` on the document's clock. */
  #played = 0;
  #steps = 0;
  #last = 0;

  constructor(draw: (x: number) => void) {
    this.#draw = draw;
  }

  /** From `x` px away from rest to rest, leaving at `speed` px/ms, over `ms` (--duration-slow unless named). */
  go(x: number, speed = 0, ms?: number): void {
    if (!motionOk.current) {
      this.drop();
      this.#draw(0);
      return;
    }
    this.play(integrate(x, speed * 1000, ms), { ms });
  }

  /**
   * Along `path`, then `landed`. Held and let go on, it springs to the path's
   * rest over `ms`. Called in a frame's callbacks with its start on screen
   * already, drawn in the frame at `since` on the document's clock, it draws
   * its first step in this one.
   */
  play(
    path: Sample[],
    {
      landed,
      ms,
      since,
    }: { landed?: () => void; ms?: number; since?: number } = {}
  ): void {
    this.drop();
    this.#landed = landed;
    this.#ms = ms;
    this.#path = path;
    this.#played = 0;
    this.#steps = 0;
    const now = Number(document.timeline.currentTime ?? performance.now());
    if (since !== undefined) {
      this.#last = since;
      this.#step(now);
      return;
    }
    // The frame now on screen is its start: the next one moves it.
    this.#last = now;
    this.#draw(path[0].x);
    this.#frame = requestAnimationFrame(this.#step);
  }

  /** It is on its way. */
  get running(): boolean {
    return this.#frame !== null;
  }

  /** Stopped where it is drawn. */
  hold(): void {
    if (this.#frame === null) {
      return;
    }
    const at = this.#now();
    cancelAnimationFrame(this.#frame);
    this.#frame = null;
    this.#held = at;
  }

  /** On from where it was held, at the speed it had. */
  resume(): void {
    const held = this.#held;
    if (held) {
      this.play(integrate(held.x, held.v, this.#ms), {
        landed: this.#landed,
        ms: this.#ms,
      });
    }
  }

  /** Forgotten where it stands: something else draws it from here. */
  drop(): void {
    if (this.#frame !== null) {
      cancelAnimationFrame(this.#frame);
      this.#frame = null;
    }
    if (this.#telling !== null) {
      clearTimeout(this.#telling);
      this.#telling = null;
    }
    this.#held = null;
  }

  /** Its speed now, px/ms: what another settle taking over leaves at. */
  speed(): number {
    const at = this.#frame === null ? this.#held : this.#now();
    return (at?.v ?? 0) / 1000;
  }

  #now(): Sample {
    return sampleAt(this.#path, this.#played / 1000);
  }

  readonly #step = (time: number) => {
    const most = this.#steps < SETS_OUT ? FRAME : 2 * FRAME;
    this.#played += Math.min(most, Math.max(0, time - this.#last));
    this.#steps += 1;
    this.#last = time;
    const { x } = this.#now();
    // biome-ignore lint/style/useAtIndex: a path is never empty; .at(-1) would widen it to undefined
    const done = this.#played >= this.#path[this.#path.length - 1].t * 1000;
    this.#frame = done ? null : requestAnimationFrame(this.#step);
    this.#draw(x);
    const landed = this.#landed;
    if (done && landed) {
      // A task queued in a frame's callbacks runs once that frame has been
      // drawn and sent: the landing's own work is in the frames after it.
      this.#telling = setTimeout(() => {
        this.#telling = null;
        landed();
      }, 0);
    }
  };
}
