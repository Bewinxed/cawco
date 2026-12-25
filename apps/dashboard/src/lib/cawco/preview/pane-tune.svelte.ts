/**
 * Tune on or off over the page a pane shows, whichever way it was turned:
 * its segment, a menu, its key. Over a design graph drawn from its build it
 * goes to the design's live stage first (PaneGraph): Tune reads and writes
 * the design's code there. The design stands in view and in use while that
 * starts, Tune's card says so, and the page takes a pick once it stands.
 */
import { untrack } from "svelte";
import type { TuneSession } from "../graph/tune/tune-session.svelte";
import type { PaneGraph } from "./pane-graph.svelte";

export interface PaneTuneDeps {
  /** The page can be tuned: a design graph's, or a preview the workspace serves. */
  readonly can: () => boolean;
  /** The page is a design graph's. */
  readonly inGraph: () => boolean;
  readonly paneGraph: PaneGraph;
  readonly session: TuneSession;
}

export class PaneTune {
  readonly #deps: PaneTuneDeps;

  /** Tune is on, or on its way. */
  on = $state(false);

  /** What it waits on: the design's stage on its way, or not come; null once a pick is taken. */
  readonly starting = $derived.by((): "failed" | "starting" | null => {
    if (!this.#deps.inGraph() || this.#deps.paneGraph.live === "live") {
      return null;
    }
    return this.#deps.paneGraph.live === "failed" ? "failed" : "starting";
  });

  constructor(deps: PaneTuneDeps) {
    this.#deps = deps;
    $effect(() => {
      // A page Tune can't reach turns it off.
      if (!deps.can() && this.on) {
        untrack(() => this.setOn(false));
      }
    });
    $effect(() => {
      // Turned on, or its page loaded again on the design's build while it is.
      if (this.on && deps.inGraph() && deps.paneGraph.live === "built") {
        untrack(deps.paneGraph.goLive);
      }
    });
    $effect(() => {
      const armed = this.on && this.starting === null;
      untrack(() => deps.session.setOn(armed));
    });
  }

  setOn = (on: boolean): void => {
    this.on = on;
    if (on && this.#deps.paneGraph.live === "failed") {
      this.#deps.paneGraph.goLive();
    }
  };

  can = (): boolean => this.#deps.can();

  toggle = (): void => this.setOn(!this.on);
}
