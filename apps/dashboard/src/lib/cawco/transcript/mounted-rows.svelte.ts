/**
 * The scrolling transcript: the folded rows, virtualized. The live tail rides
 * as rows of its own (see `buildRowsFrom`), so streaming text, an open reasoning
 * block and the tool in flight all scroll with the conversation. Announces
 * genuine arrivals — and blocked-on-you — through a dedicated live region
 * beside the log, never through the virtualized container itself.
 */
import { LET_GO } from "@cawco/core/let-go";
import { onDestroy, untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import type { VirtualizerHandle } from "virtua/svelte";
import type { SessionState } from "../stores/sessions.svelte";
import { afterPaint, warm } from "../workspace/warm.svelte";
import { drawnAt } from "./list-whole.svelte";
import type { Row } from "./rows";
import { rowsBox } from "./rows-box";

/**
 * `run` in a task of its own, queued behind what the page has waiting (a
 * frame, an input): the platform scheduler's background priority, else a
 * timer. Answers its cancel.
 */
function nextTask(run: () => void): () => void {
  if (typeof scheduler !== "undefined") {
    const cancel = new AbortController();
    scheduler
      .postTask(run, { priority: "background", signal: cancel.signal })
      .catch(() => undefined);
    return () => cancel.abort(LET_GO);
  }
  const timer = setTimeout(run);
  return () => clearTimeout(timer);
}

/** What every list item carries: the name its drawn rule finds it by (the style's `[data-item]`). */
const ITEM_ATTRS = { "data-item": "" };

/**
 * THE TAIL STAYS MOUNTED.
 *
 * The tail is where everything moves: rows arriving, the live row changing
 * phase, a reasoning block folding shut, a row leaving. virtua mounts only
 * what its range covers, and while those rows change size its range can
 * drop the newest of them for a frame and pick it up again — from inside
 * its own ResizeObserver callback, where observing a new element is exactly
 * the "ResizeObserver loop completed with undelivered notifications" the
 * page kept raising, and where a row that was mid-arrival lost it. The last
 * few rows are kept mounted instead, whatever the range says.
 */
const TAIL_MOUNTED = 8;

/**
 * How far either side of the view virtua mounts rows (its `bufferSize`):
 * none at once for a far landing (`narrow`), and otherwise stepped up an
 * eighth of a screen (`viewHeight`) a task, each step once a frame has
 * painted, to `BUFFER_SCREENS` of one. In one task, the screens either
 * side of a pane just shown mounted together, 1,189 elements and 23ms of
 * style in one 46ms task 73ms after the switch; a quarter a step, the
 * frame after each step still styled 626 of them (a 36ms frame,
 * two-pane-perf's one pane point switch). None while the pane is away
 * (`unseen`), whose rows are kept by `away`; shown again, as much as they
 * span, at once (`keptBuffer`). A page handed over in front leaves it as
 * it stands (RowBuild `handOver`).
 */
const BUFFER_STEPS = 8;

/**
 * How many screens either side virtua mounts when the pane is seen: half
 * of one, on both sides whatever way the reader scrolls (our virtua patch,
 * as inokawa/virtua#925). virtua's own word for it: "A smaller value gives
 * better performance, and a larger value avoids showing blank items in
 * fast scrolling" (its `bufferSize`). A row comes into the buffer, is
 * mounted and measured in that frame, and comes into the view a frame or
 * more later, so half a screen covers a reader moving up to half a screen
 * a frame: a wheel of 240px a frame (6,000px/s, scroll-lab at 1440x900) brought
 * no row into the view unmeasured in 6 runs, Chromium and WebKit; at 480px
 * a frame, 17 frames in a run showed one. A whole screen took that to 4,
 * at 33 frames over 33ms in the run against 12.
 */
export const BUFFER_SCREENS = 0.5;

const NO_SKIPS: ReadonlyMap<string, number> = new Map();

/**
 * A FAR LANDING'S ROWS ARE BUILT BEFORE IT, A FEW A TASK.
 *
 * The tail a far landing goes to is rows the view has never drawn: a pane
 * shown again after minutes away holds the view it left and its last few
 * rows, nothing between. Landed at once, every row of the new view was
 * built, styled and laid out in the one task its scroll set off (19 rows,
 * 853 elements, 34ms, tab-return's 3 min). So the rows from the end are
 * kept mounted (`staged`, in `keepMounted`) `STAGE_ROWS` a task, each step
 * once a frame has painted and measured the last, under the view the
 * reader still sees, until they fill a view by virtua's sizes; the pin
 * lands then, among rows already measured (web.dev, "Optimize long tasks":
 * break a long task up and yield between the parts). A reader who scrolls
 * meanwhile keeps the view, and the staged rows go with the landing's.
 *
 * THE SCREEN ABOVE THE LANDING IS MEASURED WITH IT. Once the pane is shown
 * its `buffer` mounts a screen above the view, an eighth a task, and the
 * rows there are the ones its session sent while it was away: never drawn,
 * at `ROW_ESTIMATE`. Each step measured them taller, and virtua held the
 * tail's rows where they stood by scrolling (its `scrollTo` behind the
 * flush, a style and a layout forced), whose scroll event in the next frame
 * cut its range again: 5 corrections from 89ms to 180ms after the press,
 * tasks of 16-29ms (tab-return 1b). So the staging measures that screen
 * too, out of sight, and the rows above the view are let go again with the
 * view the landing left (`catchUpRest`), before the press shows the pane:
 * virtua keeps the sizes of rows it unmounts, and the buffer mounts
 * measured rows that move nothing.
 */
// @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
const STAGE_ROWS = 6;

/** How many views of rows from the end a far landing stages: its view, and the screen above it the buffer mounts. */
const ABOVE_LANDING = 2;
export interface MountedRowsHost {
  /** Made on the server's markup (Transcript `fromServer`): its first screen may stand over the list. */
  readonly fromServer: boolean;
  readonly landed: boolean;
  readonly pin: {
    readonly atBottom: boolean;
    readonly landingAway: ReturnType<typeof setTimeout> | undefined;
    readonly list: VirtualizerHandle | undefined;
    readonly listStart: number;
    readonly listing: HTMLElement | undefined;
    readonly pinBottom: () => void;
    readonly viewHeight: number;
  };
  readonly rowDraw: {
    readonly presentation: {
      readonly leaving: ReadonlySet<string>;
      readonly settled: Row[];
    };
    readonly renderedRows: Row[];
  };
  readonly session: SessionState;
  readonly shown: boolean;
  /** The server's first screen stands over the list, its rows static: the list builds under it a row a task. */
  readonly standsIn: boolean;
  readonly visible: boolean;
}

export class MountedRows {
  readonly #host: MountedRowsHost;

  /**
   * A row a warming pane holds is skipped while it stages (`skipping`, set
   * by `parkRows`), and a row the view did not show as the pane was put away
   * until it is styled again (`aside`): its content is not styled, and its
   * box keeps the size virtua already has for it, so virtua's observer reads
   * that same size and nothing moves.
   */
  readonly itemAttrs = ({ item }: { item: Row }) => {
    const px = this.skipped.get(item.key) ?? this.aside.get(item.key);
    return px === undefined
      ? ITEM_ATTRS
      : {
          "data-item": "",
          style: {
            "content-visibility": "hidden",
            "contain-intrinsic-block-size": `${px}px`,
          },
        };
  };

  /** A far landing: virtua mounts what is on screen alone (`landFar`). */
  narrow = $state(false);

  /**
   * PUT AWAY, NOTHING MOUNTED IS LET GO; WHAT THE VIEW DOES NOT SHOW IS SKIPPED.
   *
   * A pane put away is skipped (PaneLeaf `.pane-hidden`, `content-visibility:
   * hidden`): the engine lays none of it out, and a row the list took down
   * there stayed held by the list's last layout, its boxes and its text, until
   * the pane was shown again. Stepping virtua's buffer down to the view as the
   * pane was put away took the rows around it down so: the busy list went
   * from 35 mounted rows to 17, and Chromium held every one (31 rows, 350 text
   * nodes, after 30 switches: tab-return's detached leg). So while a pane is
   * away (`unseen`) every row mounted as it was put away stays mounted
   * (`away`, in `keepMounted`), until it is shown or a far landing lets them
   * go a step a task (`landFar`). Its range is the view alone meanwhile
   * (`buffer`) and its tail takes no new rows, so a row its session sends
   * waits unmounted, as before; shown again, the rows it kept are its buffer
   * again in the flush that stops keeping them, and none is mounted or let go.
   *
   * The switch that shows a warm pane restyles every element it holds, the
   * inherited `visibility` coming back on each (2,366 elements, 26.7ms, for a
   * view and a screen above and below it). So the rows the view does not
   * show are skipped as the pane is put away (`aside`, in `itemAttrs`: their
   * content unstyled, their boxes at virtua's size for them), and the switch
   * styles the view's rows alone. Once the shown pane's first frame has
   * painted they are styled `STAGE_ROWS` a task, nearest the view first
   * (web.dev, "Optimize long tasks"), where virtua's buffer stepping back up
   * mounted each of them again; a scroll before then styles the ones it
   * brings into the view at once (`onListScroll`). What is on screen never
   * moves: a skipped row's box keeps the size virtua has for it.
   */
  unseen: boolean;

  /** The rows mounted as the pane was put away, by key: kept mounted while it is away (`keepMounted`). */
  away = $state.raw<ReadonlySet<string>>(new Set());

  /** virtua's buffer as the pane was put away: what the rows it kept span (`away`). */
  keptBuffer = 0;

  /** The rows skipped since the pane was put away, each at virtua's size for it, px, nearest the view first (`itemAttrs`). */
  aside = $state.raw<ReadonlyMap<string, number>>(new Map());

  /**
   * How long each mounted row's text was as the pane was put away, by key:
   * what virtua last measured (`parkRows`). Read off the page's text, never
   * its layout.
   */
  putAway = new Map<string, number>();

  /** Whether the pane was seen at the last look: one put away keeps what it has mounted (`away`). */
  wasSeen: boolean;

  buffer = $state(0);

  /**
   * The index of the row virtua draws at scroll offset `top` (`drawnAt`):
   * what the view shows, where virtua's iOS hold draws rows above their
   * laid-out place until the scroll rests.
   */
  #drawnAt(top: number): number {
    const { list, listStart } = this.#host.pin;
    return list
      ? drawnAt(list, top - listStart, this.#host.rowDraw.renderedRows.length)
      : 0;
  }

  /**
   * The mounted rows the view does not show, each at virtua's size for it,
   * nearest the view first: skipped while the pane is away (`aside`). A row
   * virtua never measured (its `hide`) is left to be measured as the pane
   * is laid out. Attributes and virtua's sizes alone: nothing here reads the
   * page's layout.
   */
  rowsAside(): ReadonlyMap<string, number> {
    const container = rowsBox(this.#host.pin.listing);
    if (!(container && this.#host.pin.list)) {
      return new Map();
    }
    const top = this.#host.pin.list.getScrollOffset();
    const first = this.#drawnAt(top);
    const last = this.#drawnAt(top + this.#host.pin.list.getViewportSize());
    const at = new Map(
      this.#host.rowDraw.renderedRows.map((row, index) => [row.key, index])
    );
    const out: { far: number; key: string; px: number }[] = [];
    for (const item of container.children) {
      const key = item.querySelector<HTMLElement>(":scope > [data-row]")
        ?.dataset.row;
      const index = key === undefined ? undefined : at.get(key);
      if (
        key === undefined ||
        index === undefined ||
        (index >= first && index <= last) ||
        (item instanceof HTMLElement && item.style.visibility === "hidden")
      ) {
        continue;
      }
      out.push({
        key,
        px: this.#host.pin.list.getItemSize(index),
        far: index < first ? first - index : index - last,
      });
    }
    out.sort((a, b) => a.far - b.far);
    return new Map(out.map(({ key, px }) => [key, px]));
  }

  /** The rows skipped aside that the view from `top` shows are styled from here on (a scroll's, `onListScroll`). */
  liftInView(top: number): void {
    if (!this.#host.pin.list) {
      return;
    }
    const last = this.#drawnAt(top + this.#host.pin.list.getViewportSize());
    const inView: string[] = [];
    for (let index = this.#drawnAt(top); index <= last; index += 1) {
      const key = this.#host.rowDraw.renderedRows[index]?.key;
      if (key !== undefined && this.aside.has(key)) {
        inView.push(key);
      }
    }
    if (inView.length > 0) {
      this.aside = new Map(
        [...this.aside].filter(([key]) => !inView.includes(key))
      );
    }
  }

  /** The rows of the view a far landing left, held mounted while it lands. */
  lingering = $state<number[]>([]);

  /**
   * A PANE LAID OUT AGAIN IS STYLED A FEW ROWS A TASK.
   *
   * A pane put away is skipped (PaneLeaf `.pane-hidden`), and virtua hears
   * nothing of it: no size, no scroll. The frame that lays it out again as
   * the reader reaches for its tab (warm.svelte.ts) styled every element it
   * holds, 772 of them and 17.5ms on its own (tab-return 1a), and delivered
   * virtua's observer every size it missed: the range it cut there took
   * down the rows the view held when it was put away, 4.6-9.6ms of their
   * removal in a 21-28ms task (1b). So as the pane warms, in that flush, the
   * rows it holds are kept mounted (`heldRows`, by key, in `keepMounted`) and
   * skipped, each at the size virtua has for it (`skipping`, in
   * `itemAttrs`): the frame lays out the pane and those rows' boxes alone.
   * Once it has painted, `STAGE_ROWS` of them a task are styled, or let go
   * unstyled where virtua's range no longer holds them (web.dev, "Optimize
   * long tasks"). While a far landing is on its way they wait: it lets go
   * of the view it leaves itself (`landFar`), and those rows go still
   * skipped; once it has landed, what is held is let go and what is left
   * mounted is styled, a step a task. A row virtua never measured (mounted while the pane was
   * skipped: virtua's `hide`, `visibility: hidden` on its item) is skipped
   * at virtua's estimate and goes first: its first measurement lands in the
   * first step, not in the frame that lays the pane out (six such rows, 300
   * of the 454 elements that frame styled: tab-return 1a). A row rewritten
   * since the pane was put away is not skipped at all: virtua's size for it
   * is stale, and it is measured in that frame, as before. Shown before
   * that ends, the pane lifts every skip in the flush that shows it
   * (`skipped`).
   */
  heldRows = $state<string[]>([]);

  /** The rows still skipped while they stage, each at virtua's size for it, px. */
  skipping = $state.raw<ReadonlyMap<string, number>>(new Map());

  /** What `itemAttrs` skips: nothing once the pane is shown. */
  readonly skipped = $derived.by(() =>
    this.#host.visible ? NO_SKIPS : this.skipping
  );

  /** Each hold's number: whose rows a step in hand is staging. */
  parkings = 0;

  parkRows = (): void => {
    const container = rowsBox(this.#host.pin.listing);
    if (!(container && this.#host.pin.list)) {
      return;
    }
    // Attributes alone: nothing here reads the page's layout. A row skipped
    // aside stays so until the pane is shown (`aside`): not held here.
    const holding: string[] = [];
    const unmeasured = new Set<string>();
    for (const item of container.children) {
      const key = item.querySelector<HTMLElement>(":scope > [data-row]")
        ?.dataset.row;
      if (key && !this.aside.has(key)) {
        holding.push(key);
        if (item instanceof HTMLElement && item.style.visibility === "hidden") {
          unmeasured.add(key);
        }
      }
    }
    if (holding.length === 0) {
      return;
    }
    const at = new Map(
      this.#host.rowDraw.renderedRows.map((row, index) => [row.key, index])
    );
    // A row rewritten since the pane was put away (its text changed: the
    // live row a turn streamed into) has outgrown the size virtua has for
    // it: it is not skipped, and is measured in the frame that lays the
    // pane out. Skipped and let go by a far landing, it kept that size above
    // the view (tab-return 1b: the list 15.5px short of main's).
    const now = this.textOfRows();
    const rewritten = (key: string) =>
      this.putAway.has(key) && this.putAway.get(key) !== now.get(key);
    const skips = new Map<string, number>();
    for (const key of holding) {
      const index = at.get(key);
      if (index !== undefined && !rewritten(key)) {
        skips.set(key, this.#host.pin.list.getItemSize(index));
      }
    }
    // The rows virtua never measured stage first: their first measurement
    // lands in the first step, behind the frame that laid the pane out.
    this.heldRows = [
      ...holding.filter((key) => unmeasured.has(key)),
      ...holding.filter((key) => !unmeasured.has(key)),
    ];
    this.skipping = skips;
    this.parkings += 1;
    const own = this.parkings;
    // The task after the frame that lays the pane out, then a step a task.
    const step = () =>
      requestAnimationFrame(() =>
        setTimeout(() => {
          if (own === this.parkings && this.stageStep()) {
            step();
          }
        })
      );
    step();
  };

  /** How long each mounted row's text is, by key. */
  textOfRows(): Map<string, number> {
    const lengths = new Map<string, number>();
    for (const item of rowsBox(this.#host.pin.listing)?.children ?? []) {
      const row = item.querySelector<HTMLElement>(":scope > [data-row]");
      if (row?.dataset.row) {
        lengths.set(row.dataset.row, row.textContent?.length ?? 0);
      }
    }
    return lengths;
  }

  /** One step of the staging (`parkRows`); answers whether another is due. */
  stageStep(): boolean {
    // A far landing on its way lets the view it leaves go itself, a step a
    // task (`landFar`, `catchUpRest`): the held rows wait, still skipped,
    // and go unstyled; let go here as well, their removal landed in the
    // frame of the landing's own step (tab-return 1b: 14.2ms).
    if (
      this.staging ||
      this.narrow ||
      this.#host.pin.landingAway !== undefined
    ) {
      return true;
    }
    // Nor in the frame the away landing's scroll comes in: its `onscroll`
    // reads the list's place, and the rows styled here were styled there
    // (tab-return 1a: 277 elements, a 13.3ms scroll event). Two steps at
    // most, should no scroll come.
    if (this.awayScroll > 0) {
      this.awayScroll -= 1;
      return true;
    }
    if (this.heldRows.length > 0) {
      const done = this.heldRows.slice(0, STAGE_ROWS);
      this.heldRows = this.heldRows.slice(STAGE_ROWS);
      this.liftSkips(done.filter((key) => this.onList().has(key)));
    } else {
      this.liftSkips(this.stillMounted().slice(0, STAGE_ROWS));
    }
    return this.heldRows.length > 0 || this.skipping.size > 0;
  }

  /** The keys of the rows virtua has mounted, read off their attributes. */
  onList = (): Set<string> => {
    const keys = new Set<string>();
    for (const item of rowsBox(this.#host.pin.listing)?.children ?? []) {
      const key = item.querySelector<HTMLElement>(":scope > [data-row]")
        ?.dataset.row;
      if (key) {
        keys.add(key);
      }
    }
    return keys;
  };

  /** The rows still skipped that virtua has mounted; the skips of those it let go are dropped. */
  stillMounted(): string[] {
    const mountedKeys = this.onList();
    const kept = [...this.skipping.keys()].filter((key) =>
      mountedKeys.has(key)
    );
    if (kept.length < this.skipping.size) {
      this.skipping = new Map(
        [...this.skipping].filter(([key]) => mountedKeys.has(key))
      );
    }
    return kept;
  }

  /** `keys` are styled from here on: their skips are lifted. */
  liftSkips(keys: string[]): void {
    if (!keys.some((key) => this.skipping.has(key))) {
      return;
    }
    const unlifted = new Map(this.skipping);
    for (const key of keys) {
      unlifted.delete(key);
    }
    this.skipping = unlifted;
  }

  /** Whether this pane was warm at the last look: it stages as it warms, once. */
  wasWarm: boolean;

  /**
   * The indexes virtua keeps mounted whatever its range: the last
   * `TAIL_MOUNTED` rows, and every row folding shut wherever it stands —
   * virtua dropping one mid-fold cancelled the fold, it never said it had
   * gone, and it stayed in the list at full height to fold again whenever it
   * was next drawn. These are indexes into the rows of this flush; virtua
   * mounts one only once its store holds that many rows.
   */
  readonly keepMounted = $derived.by(() => {
    const count = this.#host.rowDraw.renderedRows.length;
    const { leaving: folding, settled } = this.#host.rowDraw.presentation;
    // Not seen, the tail has no motion to keep: every row its session sends
    // would wait mounted for the reach to style it, with the view it was put
    // away at (tab-return 1b: 8 rows, 550 elements, in the warm frame). A
    // far landing builds its own (`staged`).
    const tail = this.unseen ? 0 : TAIL_MOUNTED;
    const kept = Array.from(
      { length: Math.min(Math.max(tail, this.staged), count) },
      (_, i) => count - 1 - i
    );
    // A row folding shut stands after the settled rows (`withLeaving`).
    for (
      let index = settled.length;
      folding.size > 0 && index < count;
      index += 1
    ) {
      if (folding.has(this.#host.rowDraw.renderedRows[index].key)) {
        kept.push(index);
      }
    }
    // The view a far landing leaves, held while it lands (`landFar`).
    for (const index of this.lingering) {
      if (index < count) {
        kept.push(index);
      }
    }
    // The rows a pane held as it was laid out again, held while they stage (`heldRows`).
    if (this.heldRows.length > 0) {
      const warmKeys = new Set(this.heldRows);
      this.#host.rowDraw.renderedRows.forEach((row, index) => {
        if (warmKeys.has(row.key)) {
          kept.push(index);
        }
      });
    }
    // Put away, every row mounted as it was (`away`): one let go there stays held.
    if (this.away.size > 0) {
      this.#host.rowDraw.renderedRows.forEach((row, index) => {
        if (this.away.has(row.key)) {
          kept.push(index);
        }
      });
    }
    return kept;
  });

  /**
   * A LANDING FAR DOWN DRAWS WHAT IS ON SCREEN FIRST.
   *
   * A pane whose session went on without it — laid out unseen as the reader
   * reaches for its tab (`awayAtTail`), or shown again with no reach first, a
   * catch-up, `active` rising — is put on its new tail by the pin, a screen
   * or more below where it stood (`pinBottom`). virtua re-cut its range
   * there in one go: every row on screen at the tail and a screen more above
   * it mounted, and every row of the view it left taken down, in one scroll
   * event of 53ms. While it lands, it mounts only what the view shows (no
   * `bufferSize`) and keeps the rows of the view it left (`lingering`, in
   * `keepMounted`), out of sight above.
   * Once that frame has painted, the screen above is mounted in a task of its
   * own, and the rows left behind are let go in the next (web.dev, "Optimize
   * long tasks": break a long task up and yield between the parts). What is
   * on screen is drawn in the first and never moves after: the rows mounted
   * later are above it, and virtua keeps the view where it stands as they
   * are measured.
   */
  unwinding: boolean;

  /** Each far landing's number: whose rows a let-go in hand is letting go (`catchUpRest`). */
  landings = 0;

  landFar(was: number): void {
    // Before the reveal nothing is painted: the first landing has no screen to keep.
    if (!(
      this.#host.pin.list &&
      this.#host.shown &&
      this.#host.rowDraw.renderedRows.length > 0
    )) {
      return;
    }
    // virtua's own range as it stands, read off its sizes where it draws
    // them (`#drawnAt`, as its `$getRange` reads its held jump): the view
    // and its buffer either side, what is mounted now, and the rows a pane
    // put away kept (`away`), let go with them. Read wider, the rows virtua
    // never mounted were mounted here, three screens of them in the
    // landing's frame (65ms, tab-return's 3 min).
    const from = this.#drawnAt(Math.max(0, was - this.buffer));
    const to = this.#drawnAt(was + this.#host.pin.viewHeight + this.buffer);
    const behind = new Set(
      Array.from({ length: to - from + 1 }, (_, i) => from + i)
    );
    if (this.away.size > 0) {
      this.#host.rowDraw.renderedRows.forEach((row, index) => {
        if (this.away.has(row.key)) {
          behind.add(index);
        }
      });
      this.away = new Set();
    }
    this.lingering = [...behind].sort((a, b) => a - b);
    this.narrow = true;
    this.unwinding = false;
    this.landings += 1;
    // The landing's scroll comes in the next frame (`onscroll`); past it,
    // the rest follows even if nothing scrolled.
    requestAnimationFrame(() =>
      setTimeout(() =>
        requestAnimationFrame(() => setTimeout(this.catchUpRest))
      )
    );
  }

  /**
   * After the landing's frame has painted: the screen above, then the rows
   * left behind, `STAGE_ROWS` a task (a view's worth let go in one, a far
   * landing's last step took 34ms, 27ms of it the rows' removal: tab-return's
   * 3 min), then the far landing's built rows past what virtua's range
   * holds, the same few a task.
   */
  catchUpRest = (): void => {
    if (!this.narrow || this.unwinding) {
      return;
    }
    this.unwinding = true;
    // A far landing made meanwhile (`landFar`) holds rows of its own: this
    // one lets go of nothing more.
    const own = this.landings;
    const release = () =>
      requestAnimationFrame(() =>
        setTimeout(() => {
          if (own !== this.landings) {
            return;
          }
          this.lingering = this.lingering.slice(STAGE_ROWS);
          if (this.lingering.length > 0) {
            release();
            return;
          }
          // The staged screen above the view, the topmost rows first, as
          // the view left behind was (`ABOVE_LANDING`).
          this.staged = Math.max(0, this.staged - STAGE_ROWS);
          if (this.staged > 0) {
            release();
            return;
          }
          this.unwinding = false;
        })
      );
    requestAnimationFrame(() =>
      setTimeout(() => {
        this.narrow = false;
        release();
      })
    );
  };

  /** How many rows from the end a far landing still being built keeps mounted; 0 when none is. */
  staged = $state(0);

  /** The far landing's rows fill a view: the pin's next far write lands. */
  stagedReady: boolean;

  staging: boolean;

  stageFar(): void {
    if (this.staging) {
      return;
    }
    this.staging = true;
    const step = () =>
      requestAnimationFrame(() =>
        setTimeout(() => {
          if (!(
            this.staging &&
            this.#host.pin.list &&
            this.#host.pin.atBottom
          )) {
            this.staging = false;
            this.staged = 0;
            return;
          }
          // The rows from the end that fill the view and the screen above it
          // (`ABOVE_LANDING`), by virtua's sizes: each step's rows measured by
          // now, the rest at `ROW_ESTIMATE`.
          const count = this.#host.rowDraw.renderedRows.length;
          const fill = this.#host.pin.viewHeight * ABOVE_LANDING;
          let need = 0;
          for (let height = 0; need < count && height < fill; need += 1) {
            height += this.#host.pin.list.getItemSize(count - 1 - need);
          }
          if (this.staged >= need) {
            this.staging = false;
            this.stagedReady = true;
            this.#host.pin.pinBottom();
            this.stagedReady = false;
            return;
          }
          this.staged = Math.min(need, this.staged + STAGE_ROWS);
          step();
        })
      );
    step();
  }

  /** Steps a warming pane's staging waits for the away landing's scroll (`stageStep`); 0 once it has come. */
  awayScroll = 0;

  /**
   * A PANE BUILT HIDDEN MOUNTS ITS ROWS ONE A TASK.
   *
   * A pane nobody can see builds its transcript on its turn at the
   * scheduler's slow tier (SessionPane `turned`), laid out unseen so it is
   * drawn before its tab is chosen (dock.svelte.ts `settling`). virtua cut
   * its first range at `ROW_ESTIMATE` a row, 21px, so the view at the tail
   * held 25-27 rows, and every one of them was built, styled and laid out in
   * that task; measured a frame later, 16-18 of them were let go (sidebar-lab
   * items, 29 tabs: 25-27 mounted, 5-6 kept, a pane a second for the first
   * half minute). At 4x CPU each build was a 121-151ms task and a 71-74ms one
   * behind it.
   *
   * So a pane built hidden stands a row nobody has looked at as an empty box
   * at that estimate (`admits`, in the list's snippet), which virtua measures
   * at the size it already has for it, and builds the rows the view holds
   * one a task, each once the frame has measured the last (web.dev,
   * "Optimize long tasks"; `afterPaint`), from the newest up: each row built
   * pushes the boxes above it out of the view, and virtua lets them go. Once
   * the view holds built rows alone, every row is built as it comes
   * (`admitAll`), and the list is drawn (ListLanding's reveal waits for it).
   * Shown before then, the pane builds what its view holds at once.
   *
   * A pane hydrated on the server's markup builds its list so too, under the
   * server's first screen, which it keeps static until the list stands
   * where its rows do (`standsIn`): the page's load carries no list build.
   */
  admitAll: boolean;

  /** The rows a pane built hidden has built so far, by key (`admitAll`). */
  readonly admitted = new SvelteSet<string>();

  /** Whether the list builds `key`'s row, or stands an empty box in its place (`admitAll`). */
  readonly admits = (key: string): boolean =>
    (this.admitAll || this.admitted.has(key)) && !this.later.has(key);

  /**
   * A SCROLL BUILDS ONLY WHAT IT SHOWS.
   *
   * virtua mounts the rows a scroll brings into its range, the view and a
   * buffer either side of it, and each was built in the scroll's own flush:
   * a fast scroll through a long transcript built a dozen rows in one task
   * (281ms and 180ms on a real desk, nearly all of it the rows' DOM going
   * in). So a row the scroll mounts outside the view stands as its box, at
   * the size virtua has for it (`later`), and the rows are built a row a
   * task, task after task, between the frames and the input (`buildLater`),
   * nearest the view first, so most are built before the view reaches them;
   * a row the view reaches is built in the scroll that brings it (`showRows`),
   * so no row stands empty in view. Read off virtua's sizes and the rows'
   * own keys: nothing here reads the page's layout.
   */
  later = $state.raw<ReadonlyMap<string, number>>(new Map());

  /** The keys of the rows virtua has mounted now, built or not. */
  #mountedKeys(): Set<string> {
    const keys = new Set<string>();
    for (const item of rowsBox(this.#host.pin.listing)?.children ?? []) {
      const row = item.firstElementChild;
      const key =
        row instanceof HTMLElement
          ? (row.dataset.row ?? row.dataset.unbuilt)
          : undefined;
      if (key !== undefined) {
        keys.add(key);
      }
    }
    return keys;
  }

  /**
   * A scroll to `top`, heard before virtua draws its new range: the rows it
   * brings into the view are built now, those it brings into the buffer only
   * later (`later`). Only once the list has built its first range
   * (`admitAll`): before then a pane builds a row a task already.
   */
  showRows(top: number): void {
    const { list } = this.#host.pin;
    if (!(list && this.admitAll && this.#host.landed)) {
      return;
    }
    const rows = this.#host.rowDraw.renderedRows;
    const view = list.getViewportSize();
    const first = this.#drawnAt(top);
    const last = this.#drawnAt(top + view);
    const from = this.#drawnAt(Math.max(0, top - this.buffer));
    const to = this.#drawnAt(top + view + this.buffer);
    const next = new Map(this.later);
    let changed = false;
    for (let index = first; index <= last; index += 1) {
      const key = rows[index]?.key;
      if (key !== undefined && next.delete(key)) {
        changed = true;
      }
    }
    const mounted = this.#mountedKeys();
    for (let index = from; index <= to; index += 1) {
      const key = rows[index]?.key;
      if (
        key === undefined ||
        (index >= first && index <= last) ||
        mounted.has(key) ||
        next.has(key)
      ) {
        continue;
      }
      next.set(key, list.getItemSize(index));
      changed = true;
    }
    if (changed) {
      this.later = next;
      this.#buildLater();
    }
  }

  /** The building of the rows held `later`, a row a task, while any is held: its next task's cancel; null while none is held. */
  #building: (() => void) | null = null;

  #buildLater(): void {
    if (this.#building) {
      return;
    }
    const step = () => {
      this.#building = nextTask(() => {
        const rows = this.#host.rowDraw.renderedRows;
        const mounted = this.#mountedKeys();
        const { list } = this.#host.pin;
        const at = list ? this.#drawnAt(list.getScrollOffset()) : 0;
        // A held row virtua let go of meanwhile is no longer held: it is
        // held again if a scroll mounts it again.
        let nearest: string | null = null;
        let distance = Number.POSITIVE_INFINITY;
        const next = new Map(this.later);
        rows.forEach((row, index) => {
          if (!next.has(row.key)) {
            return;
          }
          if (!mounted.has(row.key)) {
            next.delete(row.key);
            return;
          }
          if (Math.abs(index - at) < distance) {
            distance = Math.abs(index - at);
            nearest = row.key;
          }
        });
        if (nearest !== null) {
          next.delete(nearest);
        }
        this.later = next;
        if (next.size > 0) {
          step();
        } else {
          this.#building = null;
        }
      });
    };
    step();
  }

  /** One step of a hidden build: the newest row in view not built yet, built; answers whether another is due. */
  admitStep(): boolean {
    const { list } = this.#host.pin;
    const rows = this.#host.rowDraw.renderedRows;
    if (!list || rows.length === 0) {
      this.admitAll = true;
      return false;
    }
    const top = list.getScrollOffset();
    const first = this.#drawnAt(top);
    const last = this.#drawnAt(top + list.getViewportSize());
    for (let index = last; index >= first; index -= 1) {
      const key = rows[index]?.key;
      if (key !== undefined && !this.admitted.has(key)) {
        this.admitted.add(key);
        return true;
      }
    }
    // Under the server's first screen, the rows virtua holds beyond the
    // view are built too, newest first, before the list is drawn: built
    // after it, each one virtua measured at its real size moved what was
    // drawn (on iOS WebKit, where virtua holds its scroll until the scroll
    // rests, every row in view stood that much off, 0.35 of a phone's
    // load at 4x CPU).
    const unbuilt = this.#host.standsIn
      ? [
          ...(this.#host.pin.listing?.querySelectorAll<HTMLElement>(
            "[data-unbuilt]"
          ) ?? []),
        ].at(-1)?.dataset.unbuilt
      : undefined;
    if (unbuilt !== undefined) {
      this.admitted.add(unbuilt);
      return true;
    }
    this.admitAll = true;
    return false;
  }

  constructor(host: MountedRowsHost) {
    this.#host = host;
    onDestroy(() => this.#building?.());
    this.unseen = $state(untrack(() => !this.#host.visible));
    this.wasSeen = untrack(() => this.#host.visible);
    this.wasWarm = false;
    this.unwinding = false;
    this.stagedReady = false;
    this.staging = false;
    // Made on the server's markup, whether its first screen stands over the
    // list is known once the transcript is made: the effect below answers.
    this.admitAll = $state(
      untrack(() => this.#host.visible && !this.#host.fromServer)
    );

    // A pane built hidden, or under the server's first screen, once it has
    // landed: a row a task (`admitAll`). Shown with nothing over it, at once.
    $effect(() => {
      if (this.admitAll) {
        return;
      }
      if (this.#host.visible && !this.#host.standsIn) {
        this.admitAll = true;
        return;
      }
      if (!(this.#host.landed && this.#host.pin.list)) {
        return;
      }
      let cancel = (): void => undefined;
      const step = () => {
        cancel = afterPaint(() => {
          if (untrack(() => this.admitStep())) {
            step();
          }
        });
      };
      step();
      return () => cancel();
    });

    $effect(() => {
      const now = this.#host.visible;
      const goneAway = this.wasSeen && !now;
      this.wasSeen = now;
      let task: ReturnType<typeof setTimeout> | undefined;
      const frame = requestAnimationFrame(() => {
        task = setTimeout(() => {
          this.unseen = !now;
          if (now) {
            return;
          }
          this.putAway = this.textOfRows();
          // Laid out again meanwhile (`wasWarm`), it lets go freely until it is skipped again.
          if (goneAway && !this.wasWarm) {
            this.away = this.onList();
            this.aside = this.rowsAside();
            this.keptBuffer = this.buffer;
          }
        });
      });
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(task);
      };
    });

    $effect(() => {
      const full = this.#host.pin.viewHeight * BUFFER_SCREENS;
      if (this.narrow || this.unseen) {
        this.buffer = 0;
        return;
      }
      // Shown again, the rows it kept are its buffer again, in the flush that
      // stops keeping them.
      if (untrack(() => this.away.size) > 0) {
        this.away = new Set();
        this.buffer = Math.min(full, this.keptBuffer);
      }
      if (untrack(() => this.buffer) >= full) {
        this.buffer = full;
        return;
      }
      const by = Math.max(1, full / BUFFER_STEPS);
      let frame = 0;
      let task: ReturnType<typeof setTimeout> | undefined;
      const grow = () => {
        frame = requestAnimationFrame(() => {
          task = setTimeout(() => {
            this.buffer = Math.min(full, this.buffer + by);
            if (this.buffer < full) {
              grow();
            }
          });
        });
      };
      grow();
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(task);
      };
    });

    // Shown, the rows skipped aside are styled `STAGE_ROWS` a task, each step
    // once a frame has painted; not while a far landing is on its way, which
    // lets go of the view it leaves itself, still skipped (`landFar`).
    $effect(() => {
      if (this.unseen || untrack(() => this.aside.size) === 0) {
        return;
      }
      let frame = 0;
      let task: ReturnType<typeof setTimeout> | undefined;
      const step = () => {
        frame = requestAnimationFrame(() => {
          task = setTimeout(() => {
            if (!(
              this.staging ||
              this.narrow ||
              this.#host.pin.landingAway !== undefined
            )) {
              const mounted = this.onList();
              this.aside = new Map(
                [...this.aside]
                  .filter(([key]) => mounted.has(key))
                  .slice(STAGE_ROWS)
              );
            }
            if (this.aside.size > 0) {
              step();
            }
          });
        });
      };
      step();
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(task);
      };
    });

    $effect(() => {
      // Both read every time, so a pane warming or `visible` wakes this. A
      // session's pane goes by the session's id, read off the slot it is
      // docked in, which can be none yet as this first runs (PaneHost moves it
      // there after it mounts).
      const warmed = warm.panes();
      const hidden = !this.#host.visible;
      // PaneLeaf's slot: a side split's own panes (paneforge) carry an empty `data-pane`.
      const pane = this.#host.pin.listing?.closest<HTMLElement>(
        '[data-slot="pane"][data-pane]'
      )?.dataset.pane;
      const now =
        hidden &&
        (warmed.includes(this.#host.session.instanceId) ||
          (!!pane && warmed.includes(pane)));
      // Gone cold, the pane is skipped again: it keeps what it has mounted,
      // whatever a far landing while it was warm let go (`away`).
      if (now && !this.wasWarm) {
        untrack(this.parkRows);
      } else if (hidden && this.wasWarm && !now) {
        this.away = untrack(this.onList);
      }
      this.wasWarm = now;
    });

    // Shown, nothing stays skipped: `skipped` lifts every skip in this flush,
    // and the skips are dropped with it, so none comes back if it is put away.
    $effect.pre(() => {
      if (this.#host.visible) {
        untrack(() => {
          if (this.skipping.size > 0) {
            this.skipping = NO_SKIPS;
          }
        });
      }
    });
  }
}
