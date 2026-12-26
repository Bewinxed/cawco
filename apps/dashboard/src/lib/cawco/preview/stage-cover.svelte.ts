/**
 * What stands over the page while its stage starts, compiles or fails: the cover's waiting and the never-drawn time limit.
 */
import { detach } from "@cawco/core/detach";
import {
  STAGE_CLONE_MS,
  STAGE_READY_MS,
  stageErrorReason,
} from "@cawco/core/stage";
import { sheetWords } from "@cawco/core/words/sheet";
import { track } from "#lib/platform/track.js";
import { removeArtifact } from "../artifact-api";
import { Asker, type AskHereRequest } from "../ask-here.svelte";
import type { CoverWaiting } from "./CoverState.svelte";
import { LATE_MS } from "./late";
import type { PaneDoc } from "./pane-doc.svelte";
import type { PaneGraph } from "./pane-graph.svelte";
import type { PaneSubject } from "./pane-subject.svelte";
import type { PreviewFrame } from "./preview-frame.svelte";
import type { PreviewReach } from "./preview-reach.svelte";
import { stillFailed, type WellState, wellState } from "./well-state";

/**
 * What the cover waits on: a stage's first start, a sleeping one's, or the
 * design's code compiling and drawing; what the `hub` gives by itself (the
 * panel's word on what was pressed, a page, a design's build); or a page its
 * machine's own `server` answers.
 */
type Awaited = "drawing" | "hub" | "server" | "starting" | "waking";

/**
 * How long each usually takes, as its words say (core words `usualStart`,
 * `usualDraw`). Measured: a stage cut again, installed and serving in 10 to
 * 43 s (build-box, 2026-12-25); a design of 1,500 modules drawn 7 to 15 s
 * from its page's load on a machine at work.
 */
const USUAL_MS: Record<Awaited, number> = {
  drawing: 20_000,
  hub: LATE_MS,
  server: 20_000,
  starting: 60_000,
  waking: 60_000,
};

/**
 * How long a page that spoke has to draw a design's build, whose files the
 * hub alone gives: past it one of them was never answered. The page
 * loads again by itself once, then the pane says it didn't. Our call.
 */
const BUILD_DRAWN_MS = 15_000;

export interface StageCoverDeps {
  /** Something of the design graph on show is drawn on its live page (StageLink `drawn`). */
  readonly drawn: () => boolean;
  readonly instanceId: () => string;
  readonly paneDoc: PaneDoc;
  readonly paneGraph: PaneGraph;
  readonly paneId: () => string;
  readonly paneSubject: PaneSubject;
  readonly previewFrame: PreviewFrame;
  readonly previewReach: PreviewReach;
}
export class StageCover {
  readonly #deps: StageCoverDeps;

  /**
   * An unrecorded port preview's server stopped (pane-subject.svelte.ts
   * `unrecorded`): its machine said nothing answers its port, or the frame
   * got no page at all. Nothing can start it, so its cover says so and asks
   * its session to make it again, in place of the down page's Try again or
   * the frame's "didn't load".
   */
  readonly unrecordedDown = $derived.by(
    () =>
      this.#deps.paneSubject.unrecorded &&
      (this.#deps.previewFrame.downShown?.down === "server" ||
        this.#deps.previewFrame.notLoaded)
  );

  /** The stage the page is served by; none for a design graph drawn from its build, whatever its stage is doing. */
  readonly staged = $derived.by(() =>
    (this.#deps.paneSubject.artifact?.kind === "component" &&
      !this.#deps.paneGraph.drawsBuild) ||
    this.#deps.paneSubject.served
      ? (this.#deps.paneDoc.view?.stage ?? null)
      : null
  );

  /**
   * The stage in error, once this load of its page has come back: the load is
   * what starts it again, and until it answers the doc still holds what the
   * last load found.
   */
  readonly #failed = $derived.by(() =>
    this.staged?.status === "error" &&
    (this.#deps.previewFrame.arrived || this.#deps.previewFrame.notLoaded)
      ? this.staged
      : null
  );

  /**
   * Something is on its way that the frame can still bring. Not once the
   * frame settled without it: the proxy's page or the hub named a hop that
   * is `down`, or the frame loaded and its page never said a word
   * (`notLoaded`); the pane says that at once, and the never-drawn time
   * stops. Nor while the hub opened no origin, or this tab can't reach the
   * page's origin: no frame stands, and the pane says that cause in the
   * frame's place; the time starts again once a frame is made.
   */
  readonly #coming = $derived.by(
    () =>
      this.#deps.previewFrame.down === null &&
      !(
        this.#deps.previewFrame.notLoaded ||
        this.#deps.previewReach.unopened ||
        this.#deps.previewReach.unreached
      )
  );

  /**
   * What the cover waits on; null when nothing is. A design graph's page
   * says ready (`connected`) with none of the design's code asked for yet:
   * the cover waits on until something of the design is drawn (StageLink
   * `drawn`), whatever the doc says of the stage, whose word is the agent's
   * last frame and can trail it, or hold a problem of another page's. A
   * page that answered is its stage serving. A page's own ready, and a
   * served preview's, is all that is waited for of it.
   */
  readonly awaited = $derived.by((): Awaited | null => {
    const { paneGraph, paneSubject, previewFrame } = this.#deps;
    if (paneSubject.isCanvas || paneSubject.isBrowser) {
      return null;
    }
    if (paneSubject.opening) {
      return "hub";
    }
    if (!this.#coming || previewFrame.unloaded || this.#failed) {
      return null;
    }
    // What draws the page once its stage serves: a design's build, its live page, the hub's own page, a machine's server.
    let answers: Awaited = "server";
    if (paneSubject.isSheet) {
      answers = paneGraph.drawsBuild ? "hub" : "drawing";
    } else if (paneSubject.artifact?.kind === "page") {
      answers = "hub";
    }
    if (previewFrame.connected) {
      return paneSubject.isSheet && !this.#deps.drawn() ? answers : null;
    }
    // A design with no build is held for its first, one wait whatever its stage does for it meanwhile (hub serve.ts `graphFrom`).
    if (paneSubject.isSheet && !paneGraph.drawsBuild) {
      return "starting";
    }
    switch (this.staged?.status) {
      case "starting":
      case "error":
        return "starting";
      case "waking":
      case "asleep":
        return "waking";
      case "live":
      case undefined:
        return answers;
    }
  });

  /** A down stage's own words stand unfolded (Show details). */
  stageDetails = $state(false);

  readonly stageDetailsId: string;

  /**
   * What the cover says while the page is on its way; null when nothing is,
   * or once it has stood past its time ({@link neverDrawn}). A design's
   * is one line whichever its stage is doing, which is the stage's own
   * business; only how long it takes differs. What comes within a second or
   * two is said only once it is late, and never over a page still drawn.
   */
  readonly stageWaiting = $derived.by((): CoverWaiting | null => {
    if (this.neverDrawn) {
      return null;
    }
    const { awaited, late } = this;
    if (awaited === null) {
      return null;
    }
    if (awaited === "hub" || awaited === "server") {
      // A design's page stands as it says ready, with nothing of the design drawn yet.
      const drawn =
        !this.#deps.paneSubject.isSheet &&
        this.#deps.previewFrame.standing !== null;
      return late && !drawn ? { late, line: sheetWords.late } : null;
    }
    if (this.#deps.paneSubject.isSheet) {
      return {
        late,
        line: sheetWords.liveLoading,
        usual:
          awaited === "drawing" ? sheetWords.usualDraw : sheetWords.usualStart,
      };
    }
    return {
      line:
        awaited === "starting" ? sheetWords.serverStarting : sheetWords.waking,
    };
  });

  readonly compileErrors = $derived(
    this.staged?.status === "live" ? this.staged.errors : []
  );

  /**
   * How long the cover may stand: the time the daemon gives a stage to serve
   * once started (core `STAGE_READY_MS`), and a place's stage its clone and
   * install first (`STAGE_CLONE_MS`), counted on this pane's clock from when
   * it began waiting; none once the page answered ({@link awaited}). A
   * design's build has its own ({@link BUILD_DRAWN_MS}) once its page spoke;
   * a page that says nothing is loaded again, and in the end said not to load, by its
   * frame (frame-again.svelte.ts). A page
   * still on its way past it was never drawn: the stage's word stopped
   * coming, or the page never compiled, and the pane says so with the ways
   * out, never an endless cover.
   */
  readonly waitingFor = $derived.by(() => {
    switch (this.awaited) {
      case "starting":
        return STAGE_CLONE_MS + STAGE_READY_MS;
      case "waking":
      case "drawing":
        return STAGE_READY_MS;
      case "hub":
        return this.#deps.paneGraph.drawsBuild &&
          this.#deps.previewFrame.arrived
          ? BUILD_DRAWN_MS
          : null;
      case "server":
      case null:
        return null;
    }
  });

  /** The wait has outlasted what it usually takes ({@link USUAL_MS}): the cover says so, with Try again. */
  late = $state(false);

  neverDrawn = $state(false);

  /** The design whose build's page was loaded again by itself since it last drew; null for none. */
  #loadedAgain: string | null = null;

  /** What occupies the well by what is known now. */
  readonly #now = $derived.by((): WellState =>
    wellState({
      framed: !(
        this.#deps.paneSubject.isCanvas || this.#deps.paneSubject.isBrowser
      ),
      opening:
        this.#deps.paneSubject.opening && !this.#deps.paneSubject.isCanvas,
      unrecordedDown: this.unrecordedDown,
      hubHeld: this.#deps.previewFrame.hubHeld,
      down: this.#deps.previewFrame.downShown,
      failed: this.#failed,
      neverDrawn: this.neverDrawn,
      unopened: this.#deps.previewReach.unopened,
      unreached: this.#deps.previewReach.unreached,
      notLoaded: this.#deps.previewFrame.notLoaded,
      waiting: this.stageWaiting,
      drawn: this.#deps.paneSubject.isSheet
        ? this.#deps.previewFrame.connected && this.#deps.drawn()
        : this.#deps.previewFrame.loaded ||
          this.#deps.previewFrame.standing !== null,
    })
  );

  /** The stage's failure as it is drawn; null while something else is. */
  #failure = $state.raw<WellState | null>(null);

  /** What occupies the well, one state at a time (well-state.ts): PreviewPane draws from it alone. */
  readonly well = $derived.by((): WellState =>
    this.#failure && this.#deps.previewFrame.byItself && stillFailed(this.#now)
      ? this.#failure
      : this.#now
  );

  /** What the stage last said of a page never drawn: its own message, else the first compile error's reason. */
  readonly stageSaid = $derived(
    this.staged?.message ??
      (this.compileErrors[0]
        ? stageErrorReason(this.compileErrors[0].message)
        : null)
  );

  /** The never-drawn canvas's Remove: destructive, so asked in place under it (AskHere, The Open Page Rule). */
  readonly removeAsks = new Asker<AskHereRequest>();

  removeShown = () => {
    const shown = this.#deps.paneSubject.artifact;
    if (!shown) {
      return;
    }
    detach(
      this.removeAsks.ask({
        at: "never-drawn-remove",
        title: sheetWords.removeTitle(shown.title),
        body: sheetWords.removeBody,
        confirmLabel: sheetWords.removeConfirm,
        pendingLabel: sheetWords.removing,
        destructive: true,
        run: () => removeArtifact(this.#deps.instanceId(), shown.id),
      }),
      "ask"
    );
  };
  constructor(deps: StageCoverDeps) {
    this.#deps = deps;
    this.stageDetailsId = `${this.#deps.paneId()}-stage-details`;
    $effect.pre(() => {
      this.#failure = this.well.kind === "stage-error" ? this.well : null;
    });
    // The cover is opaque while it waits: the page the frame held drawn
    // bridges nothing under it, so the frame is shown again only once the
    // page the cover waits on stands drawn.
    $effect.pre(() => {
      if (this.stageWaiting && this.#deps.previewFrame.standing !== null) {
        this.#deps.previewFrame.standing = null;
      }
    });
    $effect(() => {
      const { awaited } = this;
      // Another artifact starts the wait over, and a Try again a stage's, whose line then says it loads; what the hub gives stays late until it comes, however often its page loads again.
      track(this.#deps.paneSubject.artifactId);
      if (awaited !== "hub") {
        track(this.#deps.previewFrame.reload);
      }
      if (awaited === null) {
        return;
      }
      const slow = setTimeout(() => {
        this.late = true;
      }, USUAL_MS[awaited]);
      return () => {
        clearTimeout(slow);
        this.late = false;
      };
    });
    $effect(() => {
      if (this.#deps.drawn()) {
        this.#loadedAgain = null;
      }
    });
    $effect(() => {
      const budget = this.waitingFor;
      const id = this.#deps.paneSubject.artifactId;
      // A Try again starts the wait over.
      track(this.#deps.previewFrame.reload);
      if (budget === null || id === undefined) {
        return;
      }
      const timer = setTimeout(() => {
        if (this.#deps.paneGraph.drawsBuild && this.#loadedAgain !== id) {
          this.#loadedAgain = id;
          this.#deps.previewFrame.loadAgain();
          return;
        }
        this.neverDrawn = true;
        // A Try again still pending has its outcome: the page never drew.
        this.#deps.previewFrame.retrying = false;
      }, budget);
      return () => {
        clearTimeout(timer);
        this.neverDrawn = false;
      };
    });
  }
}
