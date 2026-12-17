/**
 * One element a hand moves along one line and lets go of: an account's row,
 * the segmented control's lens, the effort chip. It knows where it is drawn
 * and how fast it is going at any moment, so whoever takes it mid-settle
 * takes it from there, and a new target keeps its speed.
 *
 * Standing, it is an inline style (`draw`); settling, its inline style is
 * already its target and the house spring (motion/spring) plays the way
 * there on the compositor. With less motion it stands on the target at once.
 */
import { motionOk } from "./curves.svelte";
import { integrate, type Sample, sampleAt, spring } from "./spring";

/** Past an end, this share of the hand's travel shows, to this share of `size` at most. */
const RESIST = 0.35;
const RESIST_MAX = 0.25;

/** Where a thing `size` long is drawn when the hand has taken it to `at`: 1:1 from `min` to `max`, a band past them. */
export const banded = (
  at: number,
  [min, max]: readonly [number, number],
  size: number
): number => {
  const edge = Math.min(max, Math.max(min, at));
  const past = at - edge;
  return (
    edge +
    Math.sign(past) * Math.min(Math.abs(past) * RESIST, size * RESIST_MAX)
  );
};

/** Where the hand is for a thing drawn at `drawn`: {@link banded} read backwards, so a catch past an end starts where it is drawn. */
export const unbanded = (
  drawn: number,
  [min, max]: readonly [number, number]
): number => {
  const edge = Math.min(max, Math.max(min, drawn));
  return edge + (drawn - edge) / RESIST;
};

export interface Settle {
  /** Where it starts; where it is drawn unless its resting place moved under it. */
  from?: number;
  /** Speed it starts at, px/ms; the speed it has unless a hand gives it one. */
  v?: number;
  /** The line's ends, which a fast one stops at. */
  within?: readonly [number, number];
}

export class Carried {
  readonly #el: HTMLElement;
  readonly #draw: (x: number) => Record<string, string>;
  /** Where its inline style stands it: its target, while it settles. */
  #x = 0;
  #run: Animation | null = null;
  #path: Sample[] = [];
  #within: readonly [number, number] = [
    Number.NEGATIVE_INFINITY,
    Number.POSITIVE_INFINITY,
  ];

  constructor(el: HTMLElement, draw: (x: number) => Record<string, string>) {
    this.#el = el;
    this.#draw = draw;
  }

  get moving(): boolean {
    return this.#run !== null;
  }

  /** Where it is drawn, px, and its speed, px/ms. */
  at(): { v: number; x: number } {
    if (!this.#run) {
      return { x: this.#x, v: 0 };
    }
    const played = this.#run.currentTime;
    const { x, v } = sampleAt(
      this.#path,
      typeof played === "number" ? played / 1000 : 0
    );
    const at = this.#x + x;
    const held = this.#hold(at);
    return { x: held, v: held === at ? v / 1000 : 0 };
  }

  /** Stands it at `x`, taking it out of any settle: what a hand does at each move. */
  stand(x: number): void {
    this.#run?.cancel();
    this.#run = null;
    this.#x = x;
    for (const [name, value] of Object.entries(this.#draw(x))) {
      this.#el.style.setProperty(name, value);
    }
  }

  /** Springs it to `to`. Answers whether it landed there: false once a hand or another target took it. */
  async settle(to: number, start: Settle = {}): Promise<boolean> {
    const { x, v } = this.at();
    const from = start.from ?? x;
    const speed = start.v ?? v;
    this.stand(to);
    if (!motionOk.current || (from === to && speed === 0)) {
      return true;
    }
    this.#within = start.within ?? [
      Number.NEGATIVE_INFINITY,
      Number.POSITIVE_INFINITY,
    ];
    this.#path = integrate(from - to, speed * 1000);
    const [run] = spring(this.#path, [
      { el: this.#el, frame: (off) => this.#draw(this.#hold(to + off)) },
    ]);
    this.#run = run;
    try {
      await run.finished;
    } catch {
      // Cancelled: a hand or another target has it.
      return false;
    }
    if (this.#run !== run) {
      return false;
    }
    run.cancel();
    this.#run = null;
    return true;
  }

  #hold(x: number): number {
    const [min, max] = this.#within;
    return Math.min(max, Math.max(min, x));
  }
}
