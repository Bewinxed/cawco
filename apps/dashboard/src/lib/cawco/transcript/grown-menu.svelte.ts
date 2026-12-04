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
 * same clock the ask's fold runs on, --duration-slow).
 */

import type { Attachment } from "svelte/attachments";
import type { TransitionConfig } from "svelte/transition";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { dur } from "#lib/platform/motion/curves.svelte.js";
import { GrownShape, measureShape } from "./grown";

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
  /** The pill's height when it grew: the shape's foot, which the menu stands on. */
  #base = 0;
  /** The newest menu box; an older one folding leaves the shape to it. */
  #box: HTMLElement | null = null;

  constructor(parts: GrownMenuParts) {
    this.#parts = parts;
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
    const ms = dur("--duration-slow");
    if (shape && this.#box === box) {
      shape.morphTo(0, shape.ext, ms).then(() => {
        if (this.#box === box) {
          this.#letGo();
        }
      });
    }
    return { duration: ms };
  };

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
    this.#shape?.remove();
    const shape = new GrownShape(shell, size, ext, {
      taper: false,
      fade: false,
    });
    this.#shape = shape;
    this.#base = size.base;
    this.up = true;
    // Its rows come up from inside the shape, never above its edge.
    shape.clip(box, () => ({
      left: 0,
      bottom: this.#base,
      height: shape.ext,
    }));
    shape.morphTo(1, ext, dur("--duration-slow"));
  }

  /** Its rows changed (a filter narrowed them, the hub answered): the shape takes the box's height. */
  #fit(box: HTMLElement): void {
    const shape = this.#shape;
    if (!shape || this.#box !== box) {
      return;
    }
    const ext = box.offsetHeight;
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
