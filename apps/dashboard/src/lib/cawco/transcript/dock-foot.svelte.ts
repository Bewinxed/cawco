/**
 * What the composer stands over the transcript's foot, told to the pane it
 * is lent to (its fade and its "Jump to latest" rest on it), and the sizes
 * that make it up: the panel's own height, the tray row standing on it,
 * and the composer's stack grown out of the pill, the tray row riding on
 * its top (what the desk's toasts rise above). Each of these sizes is read
 * as its box mounts, and a change in the next frame (frameSize).
 */
import { frameSize } from "#lib/platform/frame-observer.js";
import type { StackMove } from "./composer-stack.svelte";
import type { FirstFoot } from "./first-measured";
import { footOf, panelOf } from "./stack-geometry";

/**
 * What a composer stands over the transcript's foot, in px: `stack`, the
 * panel with the tray row, or the composer's stack (the ask, the away
 * note, the project offer) with the tray row riding on it when it reaches
 * higher; `rows`, the panel as drawn (a minimized question's bar, a
 * longer draft, its attachments), the rows a transcript's last line rests
 * above; `rises`, what reaches past those rows and the tray row (the
 * composer's stack, find's places, the room of a bar that steps aside for the
 * plan or the list), which stands over the transcript's foot and moves no
 * row; `over`, what is drawn past them that the tray row
 * is not carried over, which "Jump to latest", carried with it, stands over
 * by itself; `move`, the stack's move now, whose clock the rows coming down
 * into a card's room ride (SendSlides `slideFoot`). The transcript keeps the
 * tray row clear only while something stands in it (SessionPane
 * `trayStands`), so it is among those rows only then.
 * What the person opens over the composer (the plan, the list of what
 * waits, the `/` and `@` menu, the recall wheel, the suggestion chips while
 * a word is typed) changes none the transcript keeps room by: it stands
 * over the transcript's foot, and what waits in the pill under it is counted
 * as it stood (ComposerStack `rise`).
 */
export interface ComposerFoot {
  /** The person is tapping through a run of asks: the room holds as it stood (`StackPile.waits`) and the transcript holds still under the cards, until they stop (Transcript `footHolds`). */
  holds: boolean;
  move: () => StackMove | null;
  over: number;
  rises: number;
  rows: number;
  stack: number;
}

export interface DockFootParts {
  /** How tall the pill's row of bars is while it steps aside for what the person opened (Composer `askTold`); 0 with none aside. */
  aside: () => number;
  /** How high the composer's stack is drawn over the composer's foot, where it lands, the plan or the list of what waits in front of it or not; 0 with none up (ComposerStack `drawnRise`). */
  drawnRise: () => number;
  /** Find's places' height over the pill; 0 with none standing. Its line is a row of the pill's own, in {@link DockFoot.panel}. */
  findHeight: () => number;
  /** The composer's stack stands where the page's HTML drew it, unmeasured (ComposerStack `flowing`): what it stands over the foot is the page's own until it is measured, and nothing is told. */
  flowing: () => boolean;
  /** The person is tapping through a run of asks on the composer's stack (ComposerStack `holds`). */
  holds: () => boolean;
  /** The composer's stack's move now (ComposerStack `move`). */
  move: () => StackMove | null;
  /** What it stands over the transcript's foot, told to the pane it is lent to. */
  onfoot: () => ((foot: ComposerFoot) => void) | undefined;
  /** How high what waits stands over the composer's foot, where it lands, whatever the person opened in front of it; 0 with none (ComposerStack `rise`). */
  rise: () => number;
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
      aside: this.#parts.aside(),
      drawnRise: this.#parts.drawnRise(),
      find: this.#parts.findHeight(),
      lift: this.lift,
      panel: this.panel,
      rise: this.#parts.rise(),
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
  /** What the desk's toasts rise above of these: all it draws, the tray row's place kept with nothing in it. */
  readonly clears = $derived(Math.max(this.drawn, this.panel + this.lift));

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

    // What stands over the transcript's foot, told to the pane it is lent to
    // (its fade and its "Jump to latest" rest on it). A pane the composer is
    // no longer lent to is told last that no run of asks holds it: it is
    // told nothing after, and held, it would never follow its end again.
    let told: {
      foot: ComposerFoot;
      to: (foot: ComposerFoot) => void;
    } | null = null;
    $effect(() => {
      // Told once measured: the transcript keeps the clearance the page's
      // HTML drew it with until then.
      if (parts.flowing()) {
        return;
      }
      // Find's places stand over the foot too, so the transcript's end
      // reads above them (`footOf`).
      const foot = this.#foot;
      const to = parts.onfoot();
      const next: ComposerFoot = {
        holds: parts.holds(),
        move: () => {
          // The transcript's rows ride the stack's rise out of the pill and
          // its fold into it. A change of its height while it stands (the
          // next ask of a run taking the answered one's place) they take at
          // once, under the card's outline as it goes: ridden, the list was
          // scrolled and laid out on every frame of it, 25-30ms a frame at
          // 4x CPU (Chromium, 1440), under the person's next tap.
          const move = parts.move();
          return move && (move.from < 0.5 || move.to < 0.5) ? move : null;
        },
        stack: foot.standing,
        rows: foot.rows,
        rises: foot.rises,
        over: foot.over,
      };
      if (told && told.to !== to && told.foot.holds) {
        told.to({ ...told.foot, holds: false });
      }
      to?.(next);
      told = to ? { foot: next, to } : null;
    });
  }
}
