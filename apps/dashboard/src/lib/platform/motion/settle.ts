/**
 * The house spring (motion/spring `integrate`) for what is drawn from a
 * number: a scale every bar on it is placed by, an edge on a lane, the part
 * shown of something larger. `spring` hands an element to the compositor;
 * here `draw` is told each frame how far from rest to draw, in px, and 0 at
 * rest.
 *
 * A hand that lands on it stops it where it is drawn (`hold`) and, when it
 * lifts without moving it, lets it go on at the speed it had (`resume`).
 * With reduced motion it stands at rest at once.
 */
import { motionOk } from "./curves.svelte";
import { integrate, type Sample, sampleAt } from "./spring";

export class Settle {
  readonly #draw: (x: number) => void;
  #frame: number | null = null;
  #from = 0;
  /** Where it was stopped, and its speed there; null while it runs or rests. */
  #held: Sample | null = null;
  #ms: number | undefined;
  #path: Sample[] = [];

  constructor(draw: (x: number) => void) {
    this.#draw = draw;
  }

  /** From `x` px away from rest to rest, leaving at `speed` px/ms, over `ms` (--duration-slow unless named). */
  go(x: number, speed = 0, ms?: number): void {
    this.drop();
    if (!motionOk.current) {
      this.#draw(0);
      return;
    }
    this.#ms = ms;
    this.#path = integrate(x, speed * 1000, ms);
    this.#from = performance.now();
    this.#draw(x);
    this.#frame = requestAnimationFrame(this.#step);
  }

  /** Stopped where it is drawn. */
  hold(): void {
    if (this.#frame === null) {
      return;
    }
    const at = this.#now(performance.now());
    this.drop();
    this.#held = at;
    this.#draw(at.x);
  }

  /** On from where it was held, at the speed it had. */
  resume(): void {
    const held = this.#held;
    if (held) {
      this.go(held.x, held.v / 1000, this.#ms);
    }
  }

  /** Forgotten where it stands: something else draws it from here. */
  drop(): void {
    if (this.#frame !== null) {
      cancelAnimationFrame(this.#frame);
      this.#frame = null;
    }
    this.#held = null;
  }

  /** Its speed now, px/ms: what another settle taking over leaves at. */
  speed(): number {
    const at = this.#frame === null ? this.#held : this.#now(performance.now());
    return (at?.v ?? 0) / 1000;
  }

  #now(time: number): Sample {
    return sampleAt(this.#path, Math.max(0, time - this.#from) / 1000);
  }

  readonly #step = (time: number) => {
    const { x, v } = this.#now(time);
    const done = x === 0 && v === 0;
    this.#frame = done ? null : requestAnimationFrame(this.#step);
    this.#draw(x);
  };
}
