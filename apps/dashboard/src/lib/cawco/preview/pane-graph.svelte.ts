/**
 * What a design graph's panel draws its design from. A show opens on the
 * build the hub holds of the design (core frames.ts `PreviewFrame.graph`),
 * which draws at once whatever its stage, its workspace or its machine is
 * doing. The page takes a newer build as one lands, and goes to the design's
 * live stage where only that will do, staying there until the next show:
 * for Tune, which reads and writes the source, and for an edit made while
 * the panel stands open, which the stage draws as it is saved. Either way
 * the drawing that stands is seen and used until the next one takes its
 * place (core stage-graph.ts `STAGE_SOURCE`). A design with no such build
 * is built as it is opened, and its page waits for that; one no build comes
 * of has its stage alone, and is live from the first.
 */
import {
  STAGE_SOURCE,
  type StageSource,
  type StageSourced,
} from "@cawco/core/stage-graph";
import { untrack } from "svelte";
import type { PaneSubject } from "./pane-subject.svelte";

export interface PaneGraphDeps {
  /** The page on show said it is ready. */
  readonly connected: () => boolean;
  /** The build its graph is drawn from as the artifact's doc says it now, and when an edit last moved it (core doc-meta.ts `graph`); null before the doc is read. */
  readonly graph: () => { build: string; editedAt?: number } | null;
  readonly paneSubject: PaneSubject;
  readonly post: (message: { type: typeof STAGE_SOURCE } & StageSource) => void;
}

/** Where the page on show stands with the design's live stage: on a build; on its way there; there; or it didn't come. */
type Live = "built" | "failed" | "live" | "starting";

export class PaneGraph {
  readonly #deps: PaneGraphDeps;

  /** Where the page loaded now stands with its live stage; a page loaded again starts on its build. */
  #live = $state<Live>("built");

  /** The build the show on screen opened on, held for as long as it stands: one made once its page stands finds it on the live stage, and leaves it there. */
  #opened: { build: string | null; show: string } | null = null;

  /** {@link #opened}, of the show on screen; null for one with none. */
  readonly #build = $derived.by((): string | null => {
    const { preview } = this.#deps.paneSubject;
    if (!preview || preview.opening) {
      return null;
    }
    // One with no build is held for its first (hub serve.ts `graphFrom`), and its page stands on that.
    if (
      this.#opened?.show !== preview.show ||
      (this.#opened.build === null && !this.#deps.connected())
    ) {
      this.#opened = { build: preview.graph ?? null, show: preview.show };
    }
    return this.#opened.build;
  });

  /** The page opened on the design's build: nothing of its stage is waited on, nor said. */
  readonly drawsBuild = $derived(this.#build !== null);

  /** The live stage draws the page, or, on its way (`starting`) or not come (`failed`), doesn't yet. */
  readonly live = $derived<Live>(this.drawsBuild ? this.#live : "live");

  constructor(deps: PaneGraphDeps) {
    this.#deps = deps;
    /** The show whose doc was read, and what it said then: anything said since is this show's. */
    let read: { build: string; editedAt: number; show: string } | null = null;
    $effect(() => {
      const graph = this.#deps.graph();
      const show = this.#deps.paneSubject.preview?.show;
      if (!graph || show === undefined || !this.drawsBuild) {
        return;
      }
      const now = { build: graph.build, editedAt: graph.editedAt ?? 0, show };
      const was = read;
      read = now;
      if (was?.show !== show) {
        return;
      }
      if (now.editedAt > was.editedAt) {
        untrack(this.goLive);
      } else if (
        now.build !== was.build &&
        untrack(() => this.#live) !== "live"
      ) {
        this.#deps.post({ type: STAGE_SOURCE, from: "build" });
      }
    });
  }

  /** The page goes to the design's live stage, which starts where it sleeps. */
  goLive = (): void => {
    if (this.live === "built" || this.live === "failed") {
      this.#live = "starting";
      this.#deps.post({ type: STAGE_SOURCE, from: "live" });
    }
  };

  /** The page stands on what it was asked for, or doesn't. */
  heard({ failed, from }: StageSourced): void {
    if (from === "live") {
      this.#live = failed ? "failed" : "live";
    }
  }

  /** The page loaded again: it stands on its build. */
  loaded(): void {
    this.#live = "built";
  }
}
