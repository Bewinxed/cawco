/**
 * The design graph's line to its stage page (core stage-graph.ts), the
 * page that holds the component on its stage's origin inside the panel's
 * frame: what the graph posts it (a reach, Compare, a reveal, the view, the
 * alignment guides, the move's play, pause, scrub and timing, a row's ring, the dials), and what
 * it last said (its sheets, how its drawing is laid out, the reach that
 * landed, a fault, what differs, the move's clock, the dials as written, a
 * press), held as state the graph reads. One per component artifact's pane (PreviewPane), which hears the
 * page and hands each word here.
 */

import type { CanvasDial } from "@cawco/core/canvas-dial";
import type { MadeView } from "@cawco/core/comments/made-view";
import { LET_GO } from "@cawco/core/let-go";
import type { FrameSays, ViewScreen } from "@cawco/core/page-wire";
import type { SheetOnPage } from "@cawco/core/stage";
import {
  type ComparedStill,
  type DialSets,
  STAGE_COMPARE,
  STAGE_DIALS,
  STAGE_GUIDES,
  STAGE_LET_GO,
  STAGE_LOAD,
  STAGE_PAUSE,
  STAGE_PLAY,
  STAGE_REACH,
  STAGE_RETIME,
  STAGE_REVEAL,
  STAGE_RING,
  STAGE_ROOM,
  STAGE_SEEK,
  type StageCompare,
  type StageDifferences,
  type StageFault,
  type StageLaid,
  type StagePlay,
  type StageReached,
  type StageReveal,
  type StageTime,
  type StateRef,
  type StoryDials,
  storyOf,
  type Tuning,
} from "@cawco/core/stage-graph";
import { untrack } from "svelte";
import type { SheetInspector } from "#lib/cawco/preview/sheet-inspector.svelte.js";

/** The stage's view, as the view card picks it: its scheme, the width he picked (none: its own) and the screen it stands for (a device's, or the panel's own under Adapt), reduced motion, and whether a width wider than the stage is scaled to fit it (`fit`) or drawn 1:1. */
export interface StageView {
  fit: boolean;
  motion: "on" | "reduce";
  scheme: "light" | "dark";
  screen: ViewScreen;
  width: number | null;
}

/**
 * The hub's picture of state `against` and its parts at the live drawing's
 * width and scheme (dashboard artifact-api.ts `comparedStill`); null when
 * it can't be drawn. Let go once `signal` aborts.
 */
export type StillOf = (
  against: StateRef,
  at: { scheme: "light" | "dark"; width: number },
  signal: AbortSignal
) => Promise<ComparedStill | null>;

export class StageLink {
  /** Each states file's sheet as the page said it (`cawco:sheet`), by its file. */
  sheets = $state<Record<string, SheetOnPage>>({});
  /** The states files whose sheet the page standing now has said: another's sheet is its states as they were. */
  #said = $state<Record<string, true>>({});
  /** How the drawing is laid out (`cawco:stage-laid`, {@link heardLaid}); null until it is. */
  laid = $state<StageLaid | null>(null);
  /** The reach the page answered last (`cawco:stage-reached`). */
  reached = $state<StageReached | null>(null);
  /** The component threw as it mounted (`cawco:stage-fault`); null again with the next reach. */
  fault = $state<StageFault | null>(null);
  /** A states file's load failed on this page, which says so where the drawing would stand. */
  #failed = $state(false);
  /**
   * The page shows something of the design: its drawing laid out, or what
   * went wrong where it would stand. Its ready is not that: the page says
   * ready with none of the design's code asked for yet, and a component's
   * modules take seconds to come, or never do.
   */
  readonly drawn = $derived(
    (this.laid !== null && this.laid.tall > 0) ||
      (this.reached !== null &&
        !this.reached.superseded &&
        !this.reached.failed) ||
      this.fault !== null ||
      this.#failed
  );
  /** Each page that said it is ready: a new one holds no drawing, so the graph reaches its state again. */
  loads = $state(0);
  /** The drawing's page last scrolled down by the person's hand (`cawco:stage-scrolled`): the tools over its foot step aside; a scroll up, a tap or a new page brings them back. */
  scrolledDown = $state(false);
  /** The state the graph keeps, as the page names it: the Dials card's props follow its story. Null until the graph has a state. */
  kept = $state<StateRef | null>(null);
  /**
   * A story asked for from outside the graph, by its states file: one the
   * person added on the Dials card (Save as new state), or the state a
   * comment was made in, with the view it was made at (its width and
   * scheme: a pin's card, `showMade`). The graph keeps its state and sets
   * its view through its own controls, then lets it go.
   */
  wanted = $state<{
    /** The direction it was made in, by its key, on a design whose directions are args over one states file. */
    direction?: string;
    file: string;
    story: string;
    view?: MadeView;
  } | null>(null);
  /** The Compare the graph last asked for; null while it doesn't compare. */
  comparing = $state<StageCompare | null>(null);
  /** What differs, as the page last read it for that Compare (`cawco:stage-differences`); null until it has. */
  differences = $state<StageDifferences | null>(null);
  /**
   * Each of the agent's dials' value as written, read off the drawing by
   * the page (`cawco:stage-dials-written`), by name; null until the page
   * has read them. The Dials face stands once it has.
   */
  dialsWritten = $state<DialSets | null>(null);
  /** The move's clock as the page last said it (`cawco:stage-time`), and when it came on this page's clock; null while no play has been said. */
  time = $state<(StageTime & { heard: number }) | null>(null);
  readonly #post: (message: FrameSays) => void;
  readonly #stillOf: StillOf | null;
  #ask = 0;
  /** The scheme the stage draws in, as the view card last set it. */
  #scheme: "light" | "dark" = "light";
  /** The hub's picture of the state compared with, and the width, scheme and state it was drawn for; null while none stands. */
  #still: {
    against: string;
    scheme: "light" | "dark";
    still: ComparedStill;
    width: number;
  } | null = null;
  /** The draw of the picture under way, let go when another is asked for or Compare ends. */
  #drawing: AbortController | null = null;

  /**
   * `post`: to the page, on its own origin, once it said it is ready
   * (PreviewPane `post`); `stillOf`: the hub's picture of a state Compare
   * stands beside the live drawing (none on a bench, which compares nothing).
   */
  constructor(
    post: (message: FrameSays) => void,
    stillOf: StillOf | null = null
  ) {
    this.#post = post;
    this.#stillOf = stillOf;
  }

  /**
   * The stage brought to `to`, from `from` (null: mounted afresh at it);
   * `play`: the move into `to` its states file plays, from `from`. Answers
   * the ask its answer echoes.
   */
  reach(
    to: StateRef,
    from: StateRef | null,
    { play, still }: { play: boolean; still: boolean }
  ): number {
    this.#ask += 1;
    this.fault = null;
    this.#post({
      type: STAGE_REACH,
      ask: this.#ask,
      to,
      from,
      alone: false,
      play,
      still,
    });
    return this.#ask;
  }

  /**
   * Compare: `against` stood beside the kept state as the hub draws it at
   * the drawing's width and scheme, what differs read and ringed (`show`:
   * the compared state in the kept one's place); null ends it. The same
   * Compare again posts nothing. The page hears it at once, and again with
   * the hub's picture once it comes ({@link #drawStill}).
   */
  compare(against: StateRef | null, show: StageCompare["show"]): void {
    const now = this.comparing;
    const same =
      JSON.stringify(now?.against ?? null) === JSON.stringify(against);
    if (same && (against === null || now?.show === show)) {
      return;
    }
    if (!same) {
      // Another state, or none: what differed from the last one is gone.
      this.differences = null;
    }
    this.#tell(against, show);
    this.#drawStill();
  }

  /** The Compare as it stands told the page: the hub's picture with it where one is drawn for it as the drawing stands. */
  #tell(against: StateRef | null, show: StageCompare["show"]): void {
    this.#ask += 1;
    const asking: StageCompare = {
      ask: this.#ask,
      against,
      show,
      still: against ? this.#stillFor(against) : null,
    };
    this.comparing = against ? asking : null;
    this.#post({ type: STAGE_COMPARE, ...asking });
  }

  /** The hub's picture of `against` as the drawing stands now (its width, its scheme); null when none is drawn for it. */
  #stillFor(against: StateRef): ComparedStill | null {
    const held = this.#still;
    return held &&
      held.against === JSON.stringify(against) &&
      held.width === this.laid?.width &&
      held.scheme === this.#scheme
      ? held.still
      : null;
  }

  /**
   * The hub's picture of the state compared with drawn for the drawing as
   * it stands, unless one stands for it already: the last draw let go, and
   * the page told again once this one comes. None while the drawing has
   * not laid out, which asks again as it does ({@link heardLaid}).
   */
  #drawStill(): void {
    const asking = this.comparing;
    const against = asking?.against;
    const width = this.laid?.width;
    if (!(against && this.#stillOf && width) || this.#stillFor(against)) {
      if (!against) {
        this.#drawing?.abort(LET_GO);
        this.#drawing = null;
      }
      return;
    }
    this.#drawing?.abort(LET_GO);
    const drawing = new AbortController();
    this.#drawing = drawing;
    const scheme = this.#scheme;
    const key = JSON.stringify(against);
    this.#stillOf(against, { scheme, width }, drawing.signal)
      .then((still) => {
        if (drawing.signal.aborted || this.#drawing !== drawing) {
          return;
        }
        this.#drawing = null;
        if (still) {
          this.#still = { against: key, scheme, still, width };
        }
        const now = this.comparing;
        if (now?.against && JSON.stringify(now.against) === key) {
          this.#tell(now.against, now.show);
        }
      })
      .catch(() => {
        if (this.#drawing === drawing) {
          this.#drawing = null;
        }
      });
  }

  /** How the page laid its drawing out: a Compare at a width its picture wasn't drawn at is drawn again. */
  heardLaid(said: StageLaid): void {
    this.laid = said;
    this.#drawStill();
  }

  /** What differs, heard: kept only for the Compare the graph asked for last. */
  heardDifferences(said: StageDifferences): void {
    if (this.comparing && said.ask === this.comparing.ask) {
      this.differences = said;
    }
  }

  /** States file `file` brought in on the page before any of its states is reached: its sheet comes, naming them (the direction in front). */
  load(file: string): void {
    this.#post({ type: STAGE_LOAD, file });
  }

  /** The alignment guides laid over the drawing, or taken off (core layout-guides.ts): what is wrong, or with `all` every edge besides. */
  guides(on: boolean, all: boolean): void {
    this.#post({ type: STAGE_GUIDES, on, all });
  }

  /** The room the stage's floating head takes over the page's top, px. */
  room(px: number): void {
    this.#post({ type: STAGE_ROOM, px });
  }

  /** The dials the graph shows (its revision's spec, which the page may not have loaded with) and the person's values of them, the whole set by story. */
  turn(dials: CanvasDial[], stories: StoryDials): void {
    this.#post({ type: STAGE_DIALS, dials, stories });
  }

  /** The move the page last read, played from `from` ms as `tuning` times it (`written`: as the agent wrote it); round again from `loopFrom` on `repeat`. */
  play(asking: Omit<StagePlay, "ask">): void {
    this.#ask += 1;
    this.#post({ type: STAGE_PLAY, ask: this.#ask, ...asking });
  }

  /** Every replay paused where it stands. */
  pause(): void {
    this.#ask += 1;
    this.#post({ type: STAGE_PAUSE, ask: this.#ask });
  }

  /** The move stood at `t` ms and held there, as `tuning` times it: a scrub's frame. */
  seek(t: number, tuning: Tuning[]): void {
    this.#ask += 1;
    this.#post({ type: STAGE_SEEK, ask: this.#ask, t, tuning });
  }

  /** A scrub let go at `t`: on the move's end the drawing is let go, the kept state as it stands. */
  letGo(t: number): void {
    this.#ask += 1;
    this.#post({ type: STAGE_LET_GO, ask: this.#ask, t });
  }

  /** The move's timing changed: a hold drawn again on it, or (`replayFrom`) played from there once. */
  retime(tuning: Tuning[], replayFrom: number | null): void {
    this.#ask += 1;
    this.#post({ type: STAGE_RETIME, ask: this.#ask, tuning, replayFrom });
  }

  /** The thing a rested row names ringed on the stage (null: none), at `at` ms into the move. */
  ring(thing: string | null, at: number): void {
    this.#post({ type: STAGE_RING, thing, at });
  }

  /** The move's clock said: held with the moment it came, so the readout runs from it. */
  heardTime(said: StageTime): void {
    this.time = { ...said, heard: performance.now() };
  }

  /** A region of the drawing brought into the stage's view: what the last reach changed, or a difference's ring. */
  reveal(what: StageReveal["what"]): void {
    this.#post({ type: STAGE_REVEAL, what });
  }

  /** The stage's view: its scheme, the width he picked and its screen, motion. */
  view(view: StageView): void {
    if (view.scheme !== this.#scheme) {
      this.#scheme = view.scheme;
      this.#drawStill();
    }
    this.#post({
      type: "cawco:canvas-view",
      view: {
        scheme: view.scheme,
        screen: view.screen,
        widths: view.width === null ? null : [view.width],
        motion: view.motion,
        fit: view.fit,
      },
    });
  }

  /** The person added story `story` of `file` on the Dials card: the graph keeps its state. */
  want(file: string, story: string): void {
    this.wanted = { file, story };
  }

  /** The graph shown as a comment was made: story `story` of `file`, at the width and scheme of `view` (core comments made-view.ts `madeViewOf`). */
  showMade(
    {
      direction,
      file,
      story,
    }: Pick<StateRef, "file" | "story"> & {
      direction?: string;
    },
    view: MadeView
  ): void {
    this.wanted = { ...(direction ? { direction } : {}), file, story, view };
  }

  /** A new page said it is ready: what the last one said of its drawing is gone with it. */
  loaded(): void {
    this.laid = null;
    this.reached = null;
    this.fault = null;
    this.#failed = false;
    this.#said = {};
    // The new page compares with nothing until the graph asks it again.
    this.comparing = null;
    this.#drawing?.abort(LET_GO);
    this.#drawing = null;
    this.differences = null;
    this.time = null;
    this.scrolledDown = false;
    this.loads += 1;
  }

  /** Whether the page standing now has said states file `file`'s sheet. */
  saidHere(file: string): boolean {
    return file in this.#said;
  }

  heardSheet(sheet: SheetOnPage): void {
    this.#said = { ...this.#said, [sheet.file]: true };
    const was = this.sheets[sheet.file];
    this.sheets = { ...this.sheets, [sheet.file]: sheet };
    this.#failed ||= !!sheet.failed;
    // The states file compared from said again after it first was: an edit, so its picture is drawn again.
    if (
      was &&
      JSON.stringify(was) !== JSON.stringify(sheet) &&
      this.#still &&
      this.comparing?.against?.file === sheet.file
    ) {
      this.#still = null;
      this.#drawStill();
    }
  }
}

/**
 * The Dials card's props are for the story the stage stands at: the
 * graph's kept state, in its states file's sheet as the page says it,
 * whichever way the state came to be kept. Called as a component sets up
 * (PreviewPane), so the effect lives as long as it does.
 */
export function inspectKept(
  link: () => StageLink | null,
  inspector: () => SheetInspector | null
): void {
  $effect(() => {
    const held = inspector();
    const at = link();
    const kept = at?.kept;
    const said = kept ? at?.sheets[kept.file] : undefined;
    if (held && kept && said) {
      untrack(() => held.follow(said, storyOf(kept)));
    }
  });
}
