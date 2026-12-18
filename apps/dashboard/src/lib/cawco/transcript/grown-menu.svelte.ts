/**
 * The composer's menus (the `/` menu, the @ menu) grown out of the pill as
 * the composer itself, the way a parked ask is (grown-ask.svelte.ts): one
 * shape with the pill, one fill at the pill's level, one outline, its
 * corners only where the grown shape turns (grown.ts, straight sides and a
 * solid top, `taper: false`, `fade: false`). The menu's box stands on the
 * pill's top edge, cut to the shape, so its rows come up out of the pill
 * with it and fold back into it; while it stands the pill draws no surface
 * of its own (`up`, the pill's `data-grown`).
 *
 * The box says when it stands (`hold`, an attachment: grown as it mounts,
 * following its height as its rows change, let go as it is destroyed) and
 * when it goes (`fold`, its outro: the shape folds into the pill over the
 * same clock the ask's fold runs on, --duration-slow). A finger puts a menu
 * away too, its rows and the shape going down together (`swipe`).
 */

import type { Attachment } from "svelte/attachments";
import type { TransitionConfig } from "svelte/transition";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { dur } from "#lib/platform/motion/curves.svelte.js";
import type { GrowChange } from "#lib/platform/motion/grow-cut.js";
import { GrownShape, measureShape } from "./grown";
import { swipeAway } from "./grown-swipe";

/** What the composer hands its menus to grow out of. */
export interface GrownMenuParts {
  field: () => HTMLElement | null | undefined;
  pill: () => HTMLElement | null | undefined;
  shell: () => HTMLElement | null | undefined;
}

export class GrownMenu {
  /** A menu stands grown out of the pill: the pill's own surface steps aside. */
  up = $state(false);
  readonly #parts: GrownMenuParts;
  #shape: GrownShape | null = null;
  /** The newest menu box; an older one folding leaves the shape to it. */
  #box: HTMLElement | null = null;
  /** The box's height, which the shape stands at or is on its way to. */
  #ext: number;
  /** It is going: a hand folded it down to the pill, or its fold runs. */
  #going: "folded" | "folding" | null;

  constructor(parts: GrownMenuParts) {
    this.#parts = parts;
    this.#ext = 0;
    this.#going = null;
  }

  /** The menu box stood up: the composer grows to hold it, and follows its height. */
  readonly hold: Attachment<HTMLElement> = (box) => {
    this.#box = box;
    this.#grow(box);
    const sizes = frameObserver(() => this.#fit(box));
    sizes.observe(box);
    return () => {
      sizes.disconnect();
      if (this.#box === box) {
        this.#letGo();
      }
    };
  };

  /** The menu's outro: the shape folds back into the pill as the box goes. */
  readonly fold = (box: Element): TransitionConfig => {
    const shape = this.#shape;
    if (this.#going === "folded" && this.#box === box) {
      // Down on the pill already, the shape is the pill's: it goes at once.
      this.#letGo();
      return { duration: 0 };
    }
    const ms = dur("--duration-slow");
    if (shape && this.#box === box) {
      this.#going = "folding";
      shape.morphTo(0, shape.ext, ms).then(() => {
        if (this.#box === box) {
          this.#letGo();
        }
      });
    }
    return { duration: ms };
  };

  /**
   * A swipe down on the menu's rows puts it away (grown-swipe.ts): on what
   * the box holds, which moves in it, cut at the pill's top. `dismiss`
   * closes it, once it is down.
   */
  readonly swipe = (dismiss: () => void): Attachment<HTMLElement> =>
    swipeAway({
      dismiss: () => {
        this.#going = "folded";
        dismiss();
      },
      standing: () => {
        const shape = this.#shape;
        const box = this.#box;
        return shape && box && !this.#going
          ? {
              height: () => box.offsetHeight,
              leaves: 0,
              sink: (at: number) => shape.sink(at),
              rest: () => {
                if (!shape.sunk) {
                  return;
                }
                shape.unsink();
                if (Math.abs(box.offsetHeight - shape.ext) >= 0.5) {
                  this.#fit(box);
                }
              },
              stands: () => this.#shape === shape && !this.#going,
            }
          : null;
      },
    });

  #grow(box: HTMLElement): void {
    const shell = this.#parts.shell();
    const pill = this.#parts.pill();
    const field = this.#parts.field();
    if (!(shell && pill && field)) {
      return;
    }
    // Every size first, before anything is written: one layout per growth.
    const { size } = measureShape(shell, pill, field);
    const ext = box.offsetHeight;
    this.#ext = ext;
    this.#going = null;
    this.#shape?.remove();
    const shape = new GrownShape(shell, size, ext, {
      taper: false,
      fade: false,
    });
    this.#shape = shape;
    this.up = true;
    // Its rows come up from inside the shape, never above its edge. The box
    // stands on the pill's top inside the pill, so the pill's cut carries
    // it as a line comes or goes, and it stands on the shape's foot.
    shape.clip(
      box,
      () => ({
        left: 0,
        bottom: shape.base,
        height: this.#ext,
      }),
      { carried: true }
    );
    shape.morphTo(1, ext, dur("--duration-slow"));
  }

  /**
   * The pill grew or shrank under the menu on its cut's run (a mention's
   * word wrapping to a new line): the shape's foot takes the change on the
   * same frames, as the box on it is carried.
   */
  followPill(change: GrowChange): void {
    this.#shape?.glideBase(change);
  }

  /** The pill laid out at a height no cut drew: the shape's foot takes it at once. */
  pillLaid(base: number): void {
    const shape = this.#shape;
    if (shape && Math.abs(base - shape.base) > 0.5) {
      shape.base = base;
    }
  }

  /** Its rows changed (a filter narrowed them, the hub answered): the shape takes the box's height. */
  #fit(box: HTMLElement): void {
    const shape = this.#shape;
    // In a hand, its new height is taken as the hand lets it go.
    if (!shape || this.#box !== box || this.#going || shape.sunk) {
      return;
    }
    const ext = box.offsetHeight;
    this.#ext = ext;
    if (Math.abs(ext - shape.ext) >= 0.5) {
      shape.morphTo(1, ext, dur("--duration-base"));
    }
  }

  #letGo(): void {
    this.#shape?.remove();
    this.#shape = null;
    this.#box = null;
    this.up = false;
  }
}
