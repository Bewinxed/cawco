/**
 * What the composer stands over the transcript's foot, told to the pane it
 * is lent to (its fade and its "Jump to latest" rest on it), and the sizes
 * that make it up: the panel's own height, the tray row standing on it,
 * and the composer's stack grown out of the pill, the tray row riding on
 * its top (what the desk's toasts rise above). Each of these sizes is read
 * as its box mounts, and a change in the next frame (frameSize).
 */
import type { Attachment } from "svelte/attachments";
import { frameObserver, frameSize } from "#lib/platform/frame-observer.js";
import { stand } from "./composer-presence.svelte";
import type { StackMove } from "./composer-stack.svelte";
import type { FirstFoot } from "./first-measured";
import { footOf, panelOf } from "./stack-geometry";

/**
 * What a composer stands over the transcript's foot, in px: `stack`, the
 * panel with the tray row, or the composer's stack (the ask, the away
 * note, the project offer) with the tray row riding on it when it reaches
 * higher; `parked`, what stands higher than the panel and its tray row (0
 * with nothing); `rows`, the panel as drawn (a minimized question's bar, a
 * longer draft, its attachments), the rows a transcript's last line rests
 * above; `rises`, what reaches past those rows and the tray row (the
 * composer's stack, find's places), which stands over the transcript's
 * foot and moves no row; `over`, what of that the tray row does not carry,
 * which "Jump to latest", carried with it, stands over by itself; `move`, the stack's move
 * now, whose clock the rows coming down into a card's room ride
 * (SendSlides `slideFoot`). The transcript keeps the tray
 * row clear only while something stands in it (SessionPane `trayStands`), so
 * it is among those rows only then.
 * What the person opens over the composer (the plan, the list of what
 * waits, the `/` and `@` menu, the recall wheel, the suggestion chips while
 * a word is typed) is in none of them: it stands over the transcript's
 * foot, never a size the transcript is told.
 */
export interface ComposerFoot {
  move: () => StackMove | null;
  over: number;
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
  /** The composer's stack stands where the page's HTML drew it, unmeasured (ComposerStack `flowing`): what it stands over the foot is the page's own until it is measured, and nothing is told. */
  flowing: () => boolean;
  /** How high the plan or the list of what waits stands over the composer's foot, where it lands; 0 with neither. It stands over the transcript's foot without moving it, so only what stands on the composer reads it. */
  layerRise: () => number;
  /** The composer's stack's move now (ComposerStack `move`). */
  move: () => StackMove | null;
  /** What it stands over the transcript's foot, told to the pane it is lent to. */
  onfoot: () => ((foot: ComposerFoot) => void) | undefined;
  paneVisible: () => boolean;
  /** The tray row rides on the composer's stack's top while a card stands (`rideTray`). */
  trayRides: () => boolean;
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
  /** The panel's right edge, from the window's left. */
  #end = $state(0);
  /**
   * Reads {@link DockFoot.#end}. A panel at its widest keeps its size while
   * its pane or the window grows round it, so the edge is read again as
   * either of those changes size too.
   */
  readonly measureEnd: Attachment<HTMLElement> = (node) => {
    let end = 0;
    const sized = frameObserver(
      () => {
        this.#end = end;
      },
      {
        read: () => {
          end = node.getBoundingClientRect().right;
        },
      }
    );
    sized.observe(node);
    sized.observe(document.documentElement);
    if (node.parentElement) {
      sized.observe(node.parentElement);
    }
    return () => sized.disconnect();
  };
  readonly measurePanel = frameSize(panelOf, (value) => {
    this.panel = value.panel;
    this.track = value.track;
  });
  readonly measureLift = frameSize(
    (node: HTMLElement) => node.clientHeight,
    (value) => {
      this.lift = value;
    }
  );
  /** The pill takes a row or gives one back in the press that asks it to, `by` px: the panel is told now, and read as that once it is laid out (ComposerStack `turnRow`). */
  turnRow(by: number): void {
    this.panel += by;
    this.track += by;
  }

  readonly #parts: DockFootParts;
  /** Its sizes, all told (stack-geometry.ts `footOf`). */
  readonly #foot = $derived.by(() =>
    footOf({
      find: this.#parts.finding() ? this.#parts.findHeight() : 0,
      layerRise: this.#parts.layerRise(),
      lift: this.lift,
      panel: this.panel,
      rise: this.#parts.askRise(),
      track: this.track,
      trayRides: this.#parts.trayRides(),
      trayStands: this.#parts.trayStands(),
    })
  );
  /**
   * How high the highest thing the composer draws stands over its foot,
   * where it lands: the panel, the tray row while something stands in it,
   * and the stack with the tray row riding on it, the plan or the list of
   * what waits counted. What a preview sheet
   * stands on (ComposerStack `reach`).
   */
  readonly drawn = $derived(this.#foot.drawn);
  /** What the composer stands over the transcript's foot, all told. */
  readonly standing = $derived(this.#foot.standing);

  /**
   * `first`: the panel, its track and the tray row as the first paint
   * measured them before the page was drawn (first-measure.ts), where the
   * page hydrates its composer: it starts there, so what it tells the pane
   * first is what the first paint drew.
   */
  constructor(parts: DockFootParts, first?: FirstFoot) {
    this.#parts = parts;
    if (first) {
      this.panel = first.panel;
      this.track = first.track;
      this.lift = first.lift;
    }

    // On screen, this composer is what the desk's toasts rise above where
    // it reaches under them.
    const presence = {};
    $effect(() => {
      if (parts.paneVisible()) {
        return stand(presence, { end: this.#end, height: this.standing });
      }
    });
    // What stands over the transcript's foot, told to the pane it is lent to
    // (its fade and its "Jump to latest" rest on it).
    $effect(() => {
      // Told once measured: the transcript keeps the clearance the page's
      // HTML drew it with until then.
      if (parts.flowing()) {
        return;
      }
      // What find grows out of the composer stands over the foot too: its
      // line on the pill and its places over it, so the transcript's end
      // reads above them (`footOf`).
      const foot = this.#foot;
      parts.onfoot()?.({
        move: parts.move,
        stack: foot.standing,
        parked: foot.parked,
        rows: foot.rows,
        rises: foot.rises,
        over: foot.over,
      });
    });
  }
}
