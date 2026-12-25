/**
 * What a design graph's panel shows until its live page has drawn, and in
 * its place where it can't be: the design's last build (core
 * stage-build.ts), which the hub keeps and serves itself, so it stands
 * whatever the design's stage, its workspace or its machine is doing. The
 * state it draws is the one the graph opens on: the direction, state and
 * width the person last kept under this ask, else the first its agent named.
 */
import { nameWords } from "@cawco/core/name-words";
import { directionKey, distinctDirections, FORMS } from "@cawco/core/stage";
import { type DesignDrawn, followDrawing } from "../graph/design-drawing";
import { namedIn } from "../graph/front";
import { keptUnder } from "../graph/kept";
import { groupOf } from "../graph/model";
import { stateDrawn, stateForms } from "../graph/state-drawn";
import type { GraphSubject } from "./pane-sheet.svelte";

/** The state the build draws, as DirectionDrawing takes it. */
export interface LastDrawn {
  args: Record<string, unknown> | undefined;
  artifact: string;
  file: string;
  name: string;
  /** The design's canvas address, whose spec its frame keeps. */
  path: string;
  story: string;
  /** The width it is laid out at, px; null under Adapt, the panel's own. */
  width: number | null;
}

/** How long it stays once the live page has drawn, under which that one takes its place: its move there, then its fade (`--duration-fast` each). Ours. */
const PASSING_MS = 300;

/**
 * How long the live page waits on the last build, which draws first: each
 * runs a whole screen's code, and loaded together each took twice as long
 * (a build 2.4 s alone, 5 to 7 s beside its live page, build-box
 * 2026-12-25). Past it the live page loads beside it. Ours.
 */
const AHEAD_MS = 4000;

export interface LastDrawingDeps {
  /** The panel's own width, px; 0 until it is measured. */
  readonly across: () => number;
  /** The address of the design's canvas on its origin. */
  readonly at: () => string;
  readonly graph: () => GraphSubject | null;
  readonly instanceId: () => string;
  /** The live page hasn't drawn, and the pane is on screen: the last build is wanted. */
  readonly wanted: () => boolean;
}

/** Where a design's kept direction and states are held in the browser. */
export const graphMemory = (artifactId: string): string =>
  `cawco-graph-kept:${artifactId}`;

export class LastDrawing {
  readonly #deps: LastDrawingDeps;

  /** The design as the hub answers its build; null until it has, and for one with none. */
  #heard = $state.raw<{ artifact: string; drawn: DesignDrawn } | null>(null);

  /** The design whose build stands drawn; null while none does. */
  #stood = $state<string | null>(null);

  /** The design whose live page has waited its {@link AHEAD_MS} out. */
  #waited = $state<string | null>(null);

  /** The design whose live page hasn't drawn; null once it has, and for one with no build: a design folder's pages are its stage's alone. */
  readonly #wanted = $derived.by(() => {
    const graph = this.#deps.graph();
    return this.#deps.wanted() && graph && !graph.page
      ? graph.artifactId
      : null;
  });

  constructor(deps: LastDrawingDeps) {
    this.#deps = deps;
    $effect(() => {
      const artifact = this.#wanted;
      if (artifact === null) {
        return;
      }
      const over = setTimeout(() => {
        this.#waited = artifact;
      }, AHEAD_MS);
      return () => {
        clearTimeout(over);
        this.#waited = null;
      };
    });
    let followed = $state<string | null>(null);
    $effect(() => {
      const artifact = this.#wanted;
      if (artifact !== null) {
        followed = artifact;
        return;
      }
      // Counted from the frame its going starts in: on a busy page that comes late, and it was taken away unfaded.
      let gone: ReturnType<typeof setTimeout> | undefined;
      const starts = requestAnimationFrame(() => {
        gone = setTimeout(() => {
          followed = null;
        }, PASSING_MS);
      });
      return () => {
        cancelAnimationFrame(starts);
        clearTimeout(gone);
      };
    });
    $effect(() => {
      const artifact = followed;
      if (artifact === null) {
        this.#heard = null;
        this.#stood = null;
        return;
      }
      return followDrawing(this.#deps.instanceId(), artifact, (drawn) => {
        this.#heard = { artifact, drawn };
      });
    });
  }

  /** The state its build draws; null while it has none, or doesn't hold that state. */
  readonly shown = $derived.by((): LastDrawn | null => {
    const graph = this.#deps.graph();
    const heard = this.#heard;
    const across = this.#deps.across();
    if (!(graph && heard?.artifact === graph.artifactId && across > 0)) {
      return null;
    }
    const build = "media" in heard.drawn ? heard.drawn.media.build : undefined;
    if (build?.state !== "built") {
      return null;
    }
    const kept = keptUnder(graphMemory(graph.artifactId), graph.ask);
    const directions = distinctDirections(graph.spec.directions ?? []).filter(
      (one) => graph.files.includes(one.file)
    );
    const front =
      directions.find((one) => directionKey(one) === kept?.front) ??
      namedIn(graph.ask, directions) ??
      directions[0];
    const file =
      front?.file ??
      graph.files.find((one) => one === kept?.front) ??
      graph.files[0];
    const stories = file === undefined ? undefined : build.stories[file];
    if (file === undefined || !stories) {
      return null;
    }
    const named = graph.spec.named?.[file] ?? [];
    const story = [
      kept?.kept[file]?.state,
      namedIn(
        graph.ask,
        [...named, ...Object.keys(stories)].flatMap((one) => [
          { name: nameWords(one), one },
          { name: one, one },
        ])
      )?.one,
      ...named,
      ...Object.keys(stories),
    ].find((one) => one !== undefined && one in stories);
    if (story === undefined) {
      return null;
    }
    const written = Object.fromEntries(
      Object.entries(build.widths?.[file] ?? {}).map(([one, width]) => [
        one,
        // The desk's is a story's that names no window.
        width === FORMS.desk ? null : width,
      ])
    );
    const drawn = stateDrawn(
      stateForms(
        story,
        Object.keys(stories),
        written,
        groupOf(file, graph.spec)
      ),
      across
    );
    return {
      args: front?.args,
      artifact: graph.artifactId,
      file,
      name: graph.spec.name ?? "",
      path: this.#deps.at(),
      story: drawn.story,
      width: drawn.width,
    };
  });

  /** It stands drawn: what is in the live page's place. */
  readonly stands = $derived(
    this.shown !== null && this.#stood === this.shown.artifact
  );

  /** It draws first: the live page waits, while there is a build to draw, or the hub hasn't said. */
  readonly ahead = $derived(
    this.#wanted !== null &&
      this.#waited !== this.#wanted &&
      !this.stands &&
      (this.#heard?.artifact !== this.#wanted || this.shown !== null)
  );

  /** Its frame said whether it stands drawn. */
  readonly stood = (artifact: string, drawn: boolean): void => {
    if (drawn) {
      this.#stood = artifact;
    } else if (this.#stood === artifact) {
      this.#stood = null;
    }
  };
}
