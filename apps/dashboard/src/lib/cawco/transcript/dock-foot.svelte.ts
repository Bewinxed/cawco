/**
 * What the composer stands over the transcript's foot, told to the pane it
 * is lent to (its fade and its "Jump to latest" rest on it), and the sizes
 * that make it up: the panel's own height, the delegate tray's standing on
 * it, and the prompt stack's standing on that (what the desk's toasts rise
 * above). Each of these sizes is read as its box mounts, and a change in
 * the next frame (frameSize).
 */
import { frameSize } from "#lib/platform/frame-observer.js";
import { stand } from "./composer-presence.svelte";
import type { StackMove } from "./composer-stack.svelte";

/**
 * What a composer stands over the transcript's foot, in px: `stack`, the
 * panel with the tray row and what stands on it, or the composer's stack
 * (the ask, the away note) when it reaches higher; `parked`,
 * what stands higher than the panel and its tray row (0 with nothing);
 * `rows`, the panel as drawn (a minimized question's bar, a longer draft,
 * its attachments) with the offers standing over the tray row, the rows a
 * transcript's last line rests above; `rises`, what reaches past those rows
 * and the tray row (the composer's stack, find's places), which stands
 * over the transcript's foot and moves no row; `move`, the stack's move
 * now, whose clock the rows coming down into a card's room ride
 * (SendSlides `slideFoot`). The transcript keeps the tray
 * row clear only while something stands in it (SessionPane `trayStands`), so
 * it is among those rows only then.
 * What floats out of the composer (the tray's shelf and panel, the `/`
 * and `@` menu, the recall wheel, the suggestion chips while a word is
 * typed) is in none of them: a layer over the transcript's foot, never a
 * size the transcript is told.
 */
export interface ComposerFoot {
  move: () => StackMove | null;
  parked: number;
  rises: number;
  rows: number;
  stack: number;
}

export interface DockFootParts {
  /** How high the composer's stack stands over the composer's foot, where it lands; 0 with none up. */
  askRise: () => number;
  /** The find line's drawn height on the pill and the places' over it. */
  findHeight: () => number;
  /** Find stands open on the pill. */
  finding: () => boolean;
  /** The composer's stack's move now (ComposerStack `move`). */
  move: () => StackMove | null;
  /** What it stands over the transcript's foot, told to the pane it is lent to. */
  onfoot: () => ((foot: ComposerFoot) => void) | undefined;
  paneVisible: () => boolean;
  /** The prompt stack's height, standing on the tray row. */
  stack: () => number;
  /** Something stands in the tray row, so the transcript keeps it clear. */
  trayStands: () => boolean;
}

export class DockFoot {
  panel = $state(0);
  /**
   * The panel's track: from the tray row's foot to the dock's, at least the
   * panel at rest (design.css `dock-tracks`, `--composer-panel`), which a
   * panel drawn shorter (an ask taking the pill's top padding) stands at
   * the foot of. What stands over the tray row is placed from it.
   */
  track = $state(0);
  lift = $state(0);
  readonly measurePanel = frameSize(
    (node: HTMLElement) => {
      const row = node.previousElementSibling;
      const track =
        row instanceof HTMLElement
          ? node.offsetTop +
            node.offsetHeight -
            (row.offsetTop + row.offsetHeight)
          : node.clientHeight;
      return { panel: node.clientHeight, track };
    },
    (value) => {
      this.panel = value.panel;
      this.track = Math.max(value.panel, value.track);
    }
  );
  readonly measureLift = frameSize(
    (node: HTMLElement) => node.clientHeight,
    (value) => {
      this.lift = value;
    }
  );
  readonly #parts: DockFootParts;
  /** How high each thing standing over the panel reaches: the offer, the composer's stack; 0 with none. */
  readonly #top = $derived.by(() => {
    const stack = this.#parts.stack();
    return Math.max(
      stack > 0 ? this.track + this.lift + stack : 0,
      this.#parts.askRise()
    );
  });
  /**
   * How high the highest thing the composer draws stands over its foot,
   * where it lands: the panel, the tray row while something stands in it,
   * and what stands over them (the offer, the stack). What a
   * preview sheet stands on (ComposerStack `reach`).
   */
  readonly drawn = $derived.by(() =>
    Math.max(this.track + (this.#parts.trayStands() ? this.lift : 0), this.#top)
  );
  /** What the composer stands over the transcript's foot, all told. */
  readonly standing = $derived.by(() =>
    Math.max(this.panel + this.lift, this.#top)
  );

  constructor(parts: DockFootParts) {
    this.#parts = parts;

    // On screen, this composer is what the desk's toasts rise above.
    const presence = {};
    $effect(() => {
      if (parts.paneVisible()) {
        return stand(presence, this.standing);
      }
    });
    // What stands over the transcript's foot, told to the pane it is lent to
    // (its fade and its "Jump to latest" rest on it).
    $effect(() => {
      // What find grows out of the composer stands over the foot too: its
      // line on the pill and its places over it, so the transcript's end
      // reads above them.
      const find = parts.finding() ? parts.findHeight() : 0;
      const rows = this.panel + parts.stack();
      const kept = rows + (parts.trayStands() ? this.lift : 0);
      parts.onfoot()?.({
        move: parts.move,
        stack: this.standing,
        parked: this.standing - this.panel - this.lift + find,
        rows,
        rises: Math.max(0, this.#top - kept) + find,
      });
    });
  }
}
