/**
 * The phone's sidebar sheet (Shell), and the toggles that open it: the top
 * bar's own, and the one floating over a phone's group of tabs at its
 * leading corner (RailFloat), which stands there in the bar's place so the
 * tabs have the bar's start.
 */
import type { Attachment } from "svelte/attachments";
import { pressTiming } from "#lib/platform/press-timing.js";
import { afterPaint } from "./workspace/warm.svelte";

/** The box each toggle stands in. */
const boxes = new Set<HTMLElement>();

export const phoneRail = new (class {
  /** The sheet stands open. */
  open = $state(false);

  /**
   * A finger on what opens the sheet (a toggle, the screen's edge) may be
   * about to: the sheet, still shut and off the screen, is put in the top
   * layer, styled and laid out (sheet-content `warm`), so the press that
   * opens it only sets its slide going. Shut and never shown meanwhile: no
   * focus, no touch and no screen reader reach it, and the page behind it
   * stays as it was. Let go unopened, it rests again as it did.
   */
  warm = $state(false);

  /** The sheet's own element (Shell). */
  sheet: HTMLElement | null = null;

  /** A toggle pressed: the sheet opens, and how it answered is timed (press-timing.ts). */
  show(click: Event): void {
    pressTiming.sidebar(click, this.sheet);
    this.open = true;
  }

  /**
   * Said of the box a toggle stands in. A finger landing on it readies the
   * sheet once the frame that draws its press tint has painted (`warm`):
   * its click then only slides it in, and a tap shorter than that readies it
   * in the click, as an open does. The finger's lift, on the toggle or off
   * it, or the browser taking the touch, lets the readiness go; a click
   * that opened the sheet holds it open by then.
   */
  readonly toggle: Attachment<HTMLElement> = (node) => {
    boxes.add(node);
    const landed = () => {
      const unpainted = afterPaint(() => {
        this.warm = true;
      });
      const ended = () => {
        unpainted();
        removeEventListener("pointerup", ended, true);
        removeEventListener("pointercancel", ended, true);
        // After the click the lift brings, which opens it.
        setTimeout(() => {
          this.warm = false;
        });
      };
      addEventListener("pointerup", ended, true);
      addEventListener("pointercancel", ended, true);
    };
    node.addEventListener("pointerdown", landed, { passive: true });
    return () => {
      boxes.delete(node);
      node.removeEventListener("pointerdown", landed);
    };
  };

  /** The toggle on screen: what a card opened from the sheet gives the focus back to. */
  get invoker(): HTMLElement | null {
    const shown = [...boxes].find((box) => box.checkVisibility());
    return shown?.querySelector("button") ?? null;
  }
})();
