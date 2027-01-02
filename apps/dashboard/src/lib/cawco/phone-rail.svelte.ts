/**
 * The phone's sidebar sheet (Shell), and the toggles that open it: the top
 * bar's own, and the one floating over a phone's group of tabs at its
 * leading corner (RailFloat), which stands there in the bar's place so the
 * tabs have the bar's start.
 */
import type { Attachment } from "svelte/attachments";
import { pressTiming } from "#lib/platform/press-timing.js";

/** The box each toggle stands in. */
const boxes = new Set<HTMLElement>();

export const phoneRail = new (class {
  /** The sheet stands open. */
  open = $state(false);

  /** The sheet's own element (Shell). */
  sheet: HTMLElement | null = null;

  /** A toggle pressed: the sheet opens, and how it answered is timed (press-timing.ts). */
  show(click: Event): void {
    pressTiming.sidebar(click, this.sheet);
    this.open = true;
  }

  /** Said of the box a toggle stands in. */
  readonly toggle: Attachment<HTMLElement> = (node) => {
    boxes.add(node);
    return () => {
      boxes.delete(node);
    };
  };

  /** The toggle on screen: what a card opened from the sheet gives the focus back to. */
  get invoker(): HTMLElement | null {
    const shown = [...boxes].find((box) => box.checkVisibility());
    return shown?.querySelector("button") ?? null;
  }
})();
