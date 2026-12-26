/**
 * What a design graph's panel draws its design from. A show opens on the
 * build the hub holds of the design (core frames.ts `PreviewFrame.graph`),
 * which draws at once whatever its stage, its workspace or its machine is
 * doing. The page takes a newer build as one lands, and goes to the design's
 * live stage where only that will do, staying there until the next show:
 * for Tune, which reads and writes the source, and for an edit made while
 * the panel stands open, which the stage draws as it is saved. Either way
 * the drawing that stands is seen and used until the next one takes its
 * place (core stage-graph.ts `STAGE_SOURCE`).
 *
 * It alone knows what the page draws ({@link PaneGraph} `#drawn`) against how
 * the design's files stand (core doc-meta.ts `graph.files`), which the hub
 * looks at while a design is open. A live page is asked to come level each
 * time they stand otherwise, whether or not its stage's own word of the edit
 * reached it, and one that is still behind after {@link LATE_MS} is said to
 * be an older version ({@link PaneGraph.older}). One whose stage is only away
 * claims nothing until that has had its time to start. A design with no such build
 * is built as it is opened, and its page waits for that; one no build comes
 * of has its stage alone, and is live from the first.
 */
import type { DocMeta } from "@cawco/core/doc-meta";
import { STAGE_READY_MS, UNRECORDED } from "@cawco/core/stage";
import {
  STAGE_SOURCE,
  type StageSource,
  type StageSourced,
} from "@cawco/core/stage-graph";
import { untrack } from "svelte";
import { track } from "#lib/platform/track.js";
import { LATE_MS } from "./late";
import type { PaneSubject } from "./pane-subject.svelte";

export interface PaneGraphDeps {
  /** The page on show said it is ready. */
  readonly connected: () => boolean;
  /** The build its graph is drawn from as the artifact's doc says it now, how its files stand, and when an edit last moved them (core doc-meta.ts `graph`); null before the doc is read. */
  readonly graph: () => DocMeta["graph"] | null;
  readonly paneSubject: PaneSubject;
  readonly post: (message: { type: typeof STAGE_SOURCE } & StageSource) => void;
}

/** Where the page on show stands with the design's live stage: on a build; on its way there; there; or it didn't come. */
type Live = "built" | "failed" | "live" | "starting";

export class PaneGraph {
  readonly #deps: PaneGraphDeps;

  /** Where the page loaded now stands with its live stage; a page loaded again starts on its build. */
  #live = $state<Live>("built");

  /** How the files stood that the page draws, as the doc says it (`files`): a build's key, or the word they were last asked to be drawn by of the live stage. */
  #drawn = $state<string | null>(null);

  /** What the page was last asked to draw, until it answers. */
  #asked: { files: string; from: StageSource["from"] } | null = null;

  /** How the design's files stand now; null where nothing says it, on a hub that never looked at them. */
  readonly #files = $derived.by(() => {
    const graph = this.#deps.graph();
    return graph ? (graph.files ?? graph.build) : null;
  });

  /** The page draws the files as they stood before, whatever keeps the newer ones from it. */
  readonly #behind = $derived.by(
    () => this.drawsBuild && this.#files !== null && this.#files !== this.#drawn
  );

  /** The live page said that it is behind (core `StageSourced`), and hasn't come level since. */
  #said = $state(false);

  /** That is known, and not only that a page couldn't ask: a page on a build is behind by the hub's own word, a live one by its stage's. */
  readonly known = $derived.by(
    () => this.#files !== UNRECORDED && (this.live !== "live" || this.#said)
  );

  /** It has for longer than a newer one takes to come; where only its stage is away, so nobody can tell, for longer than one takes to start. */
  older = $state(false);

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
        this.#drawn = now.build;
        return;
      }
      if (now.editedAt > was.editedAt) {
        untrack(this.goLive);
      } else if (
        now.build !== was.build &&
        untrack(() => this.#live) !== "live"
      ) {
        this.#ask("build", now.build);
      }
    });
    // Live, it follows its files by its stage's updates: asked all the same, as one of those may never have reached it.
    $effect(() => {
      const files = this.#files;
      if (this.live === "live" && this.#behind && files !== null) {
        untrack(() => this.#ask("live", files));
      }
    });
    $effect(() => {
      if (!this.#behind) {
        this.older = false;
        return;
      }
      // One that keeps coming level, behind an agent that saves again and again, is late from its last step.
      track(this.#drawn);
      const late = setTimeout(
        () => {
          this.older = true;
        },
        this.known ? LATE_MS : STAGE_READY_MS
      );
      return () => clearTimeout(late);
    });
  }

  /** The page asked to draw the files as `files` says they stand, `from` there; once for each way they stand. */
  #ask(from: StageSource["from"], files: string): void {
    if (this.#asked?.files !== files || this.#asked.from !== from) {
      this.#asked = { files, from };
      this.#deps.post({ type: STAGE_SOURCE, files, from });
    }
  }

  /** The page goes to the design's live stage, which starts where it sleeps. */
  goLive = (): void => {
    if (this.live === "built" || this.live === "failed") {
      this.#live = "starting";
      this.#ask("live", this.#files ?? "");
    }
  };

  /** The page stands on what it was asked for, or doesn't. */
  heard({ behind, failed, files, from }: StageSourced): void {
    const asked = this.#asked;
    if (behind) {
      this.#said = true;
      return;
    }
    if (from === "live") {
      this.#said = failed === true;
    }
    if (asked?.from === from && asked.files === files) {
      this.#asked = null;
      if (!failed) {
        this.#drawn = asked.files;
      }
    }
    // A page live already that couldn't come level draws its stage still.
    if (from === "live" && !(failed && this.#live === "live")) {
      this.#live = failed ? "failed" : "live";
    }
  }

  /** The page loaded again: it stands on its build. */
  loaded(): void {
    this.#live = "built";
    this.#asked = null;
    this.#said = false;
    this.#drawn = this.#deps.graph()?.build ?? null;
  }
}
