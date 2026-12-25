/**
 * Which page a design graph's panel frames. A show opens on the build the
 * hub holds of the design (core frames.ts `PreviewFrame.graph`), which draws
 * at once whatever its stage, its workspace or its machine is doing, and
 * loads again as a newer build takes its place. It goes to the design's live
 * stage where only that will do, and stays there until the next show: Tune,
 * which reads and writes the source, and an edit made while the panel
 * stands open, which the stage draws as it is saved. A design with no such
 * build has its stage alone.
 */
import { LIVE_PARAM } from "@cawco/core/stage";
import { untrack } from "svelte";
import type { PaneSubject } from "./pane-subject.svelte";

export interface PaneGraphDeps {
  /** The build its graph is drawn from as the artifact's doc says it now, and when an edit last moved it (core doc-meta.ts `graph`); null before the doc is read. */
  readonly graph: () => { build: string; editedAt?: number } | null;
  readonly paneSubject: PaneSubject;
}

export class PaneGraph {
  readonly #deps: PaneGraphDeps;

  /** The show that went to the live stage. */
  #live = $state<string | null>(null);

  /** The build the show on screen opened on, held for as long as it stands: one made later finds its panel on the live stage, and leaves it there. */
  #opened: { build: string | null; show: string } | null = null;

  /** {@link #opened}, of the show on screen; null for one with none. */
  readonly #build = $derived.by((): string | null => {
    const { preview } = this.#deps.paneSubject;
    if (!preview || preview.opening) {
      return null;
    }
    if (this.#opened?.show !== preview.show) {
      this.#opened = { build: preview.graph ?? null, show: preview.show };
    }
    return this.#opened.build;
  });

  /** The panel stands on the design's live stage in place of the build it opened on. */
  readonly #went = $derived.by(
    () =>
      this.#live !== null &&
      this.#live === this.#deps.paneSubject.preview?.show
  );

  /** The page is drawn from the design's build: nothing of its stage is waited on, nor said. */
  readonly drawsBuild = $derived(this.#build !== null && !this.#went);

  /** What the page is drawn from, for the frame's load: another is another load. */
  readonly load = $derived.by((): string =>
    this.drawsBuild
      ? (this.#deps.graph()?.build ?? this.#build ?? "")
      : "stage"
  );

  constructor(deps: PaneGraphDeps) {
    this.#deps = deps;
    /** The show whose doc was read, and the last edit it said then: one made since is this show's. */
    let read: { editedAt: number; show: string } | null = null;
    $effect(() => {
      const graph = this.#deps.graph();
      const show = this.#deps.paneSubject.preview?.show;
      if (!graph || show === undefined || this.#build === null) {
        return;
      }
      const editedAt = graph.editedAt ?? 0;
      if (read?.show !== show) {
        read = { editedAt, show };
      } else if (editedAt > read.editedAt) {
        read = { editedAt, show };
        untrack(this.goLive);
      }
    });
  }

  /** The panel goes to the design's live stage, which starts where it sleeps. */
  goLive = (): void => {
    this.#live = this.#deps.paneSubject.preview?.show ?? null;
  };

  /** The design's canvas address `path` (core `canvasPath`), where the page this panel frames is served. */
  at = (path: string): string =>
    this.#went && this.#build !== null ? `${path}&${LIVE_PARAM}=1` : path;
}
