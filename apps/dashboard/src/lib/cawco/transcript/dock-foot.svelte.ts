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

/**
 * What a composer stands over the transcript's foot, in px: `stack`, the
 * panel with the tray row and what stands on it, or the grown ask when it
 * reaches higher, and the recap of the person's return over either; `parked`,
 * what stands higher than the panel and its tray row (0 with nothing);
 * `rows`, the panel as drawn (a minimized question's bar, a longer draft,
 * its attachments) with the offers standing over the tray row, the rows a
 * transcript's last line rests above; `rises`, what reaches past those rows
 * and the tray row (the grown ask, the recap, find's places), which stands
 * over the transcript's foot and moves no row. The transcript keeps the tray
 * row clear only while something stands in it (SessionPane `trayStands`), so
 * it is among those rows only then.
 * What floats out of the composer (the tray's shelf and panel, the `/`
 * and `@` menu, the recall wheel, the suggestion chips while a word is
 * typed) is in none of them: a layer over the transcript's foot, never a
 * size the transcript is told.
 */
export interface ComposerFoot {
  parked: number;
  rises: number;
  rows: number;
  stack: number;
}

export interface DockFootParts {
  /** How high the grown ask stands over the composer's foot; 0 with none up. */
  askRise: () => number;
  /** The find line's drawn height on the pill and the places' over it. */
  findHeight: () => number;
  /** Find stands open on the pill. */
  finding: () => boolean;
  /** What it stands over the transcript's foot, told to the pane it is lent to. */
  onfoot: () => ((foot: ComposerFoot) => void) | undefined;
  paneVisible: () => boolean;
  /** The recap's height, standing over the prompt stack or the grown ask; 0 with none. */
  recap: () => number;
  /** The prompt stack's height, standing on the tray row. */
  stack: () => number;
  /** Something stands in the tray row, so the transcript keeps it clear. */
  trayStands: () => boolean;
}

export class DockFoot {
  panel = $state(0);
  lift = $state(0);
  /** The plan's ring's width: the delegate tray's row keeps clear of it. */
  ringWidth = $state(0);
  readonly measurePanel = frameSize(
    (node: HTMLElement) => node.clientHeight,
    (value) => {
      this.panel = value;
    }
  );
  readonly measureLift = frameSize(
    (node: HTMLElement) => node.clientHeight,
    (value) => {
      this.lift = value;
    }
  );
  readonly measureRing = frameSize(
    (node: HTMLElement) => node.clientWidth,
    (value) => {
      this.ringWidth = value;
    }
  );
  readonly #parts: DockFootParts;
  /**
   * How far over the tray row the recap stands: on the offer, clear of the
   * grown ask, which covers the row, or down on the panel while the row is
   * empty (less than none).
   */
  readonly recapRise = $derived.by(() => {
    const ask = this.#parts.askRise();
    const stack = this.#parts.stack();
    if (ask > 0) {
      return Math.max(0, ask - this.panel - this.lift);
    }
    return stack > 0 || this.#parts.trayStands() ? stack : -this.lift;
  });
  /**
   * That rise as its style says it: before the row is measured (the server's
   * paint), the row's own token, so the card stands in the first paint where
   * it stands once the page is live.
   */
  readonly recapRiseStyle = $derived.by(() =>
    this.lift === 0 && this.recapRise === 0 && !this.#parts.trayStands()
      ? "calc(-1 * var(--tray-row))"
      : `${this.recapRise}px`
  );
  /** {@link recapRiseStyle} for a conversation not written to now: on its own offer (`stack` tall), or down on the panel while nothing stands in its tray row. Where its card stands as a swipe brings it in. */
  readonly restRise = (stack: number, trayStands: boolean): string =>
    stack > 0 || trayStands ? `${stack}px` : `${-this.lift}px`;
  /** How high each thing standing over the panel reaches: the offer, the grown ask, the recap; 0 with none. */
  readonly #top = $derived.by(() => {
    const row = this.panel + this.lift;
    const stack = this.#parts.stack();
    const recap = this.#parts.recap();
    return Math.max(
      stack > 0 ? row + stack : 0,
      this.#parts.askRise(),
      recap > 0 ? row + this.recapRise + recap : 0
    );
  });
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
        stack: this.standing,
        parked: this.standing - this.panel - this.lift + find,
        rows,
        rises: Math.max(0, this.#top - kept) + find,
      });
    });
  }
}
