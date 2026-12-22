/**
 * A component artifact's sheet: the props of its state (the inspector), what its design graph hands the head, and the graph's line to its stage page.
 */

import { madeViewOf, type Unplaced } from "@cawco/core/comments/made-view";
import type { Pin } from "@cawco/core/comments/model";
import { type CanvasSpec, canvasOf, directionKey } from "@cawco/core/stage";
import {
  shownName,
  stageDialsOf,
  stageLeftOut,
  storyOf,
} from "@cawco/core/stage-graph";
import { graphWords } from "@cawco/core/words/graph";
import { untrack } from "svelte";
import { comparedStill, writeSheet } from "../artifact-api";
import type { GraphHead } from "../graph/graph-head";
import { inspectKept, StageLink } from "../graph/stage-link.svelte";
import type { PaneDoc } from "./pane-doc.svelte";
import type { PaneNotice } from "./pane-notice.svelte";
import type { PaneSubject } from "./pane-subject.svelte";
import type { PreviewFrame } from "./preview-frame.svelte";
import type { PreviewReach } from "./preview-reach.svelte";
import { SheetInspector } from "./sheet-inspector.svelte";

/** The design graph's room face the address names (`?face=move`, `map` or `dials`), opened on: the states when it names none. */
const GRAPH_FACES = ["map", "move", "dials"] as const;
export interface PaneSheetDeps {
  readonly instanceId: () => string;
  readonly paneDoc: PaneDoc;
  readonly paneNotice: PaneNotice;
  readonly paneSubject: PaneSubject;
  readonly previewFrame: PreviewFrame;
  readonly previewReach: PreviewReach;
}
/**
 * The design graph shown as pin `pin` was made, for a pin this view can't
 * draw because it shows another state, or the pin's state at another width
 * or scheme (`away`, pane-doc `awayOf`): its state, width and scheme set
 * through the graph's own controls (StageLink `showMade`). Null off a
 * design graph (no `link`: a page preview has no such controls), and for a
 * pin that stands nowhere for another reason.
 */
export const showMadeAction = (
  link: StageLink | null,
  pin: Pin,
  away: Unplaced | undefined
): (() => void) | null => {
  const anchor = "selector" in pin.anchor ? pin.anchor : null;
  if (
    !(link && anchor) ||
    (away?.why !== "story" && away?.why !== "elsewhere")
  ) {
    return null;
  }
  // One made before its direction was kept: the one the page found it on.
  const made = anchor.sheet ?? (away.why === "story" ? away : null);
  const view = madeViewOf(anchor) ?? { scheme: "page", width: null };
  return made ? () => link.showMade(made, view) : null;
};

/** What a design graph is drawn with, from its artifact and its address. */
export interface GraphSubject {
  readonly artifactId: string;
  readonly ask: string;
  readonly files: readonly string[];
  /** Its line to its stage page. */
  readonly link: StageLink;
  /** A design folder, each page one state. */
  readonly page: boolean;
  readonly spec: CanvasSpec;
}

/** Whether two readings are of one design as it stood: the graph is told of nothing then. */
const sameSubject = (was: GraphSubject, now: GraphSubject): boolean =>
  was.artifactId === now.artifactId &&
  was.ask === now.ask &&
  was.files === now.files &&
  was.link === now.link &&
  was.page === now.page &&
  was.spec === now.spec;

export class PaneSheet {
  readonly #deps: PaneSheetDeps;

  /** His dial values as the artifact's doc keeps them (`dials`), by name: the design graph stands them again on open. */
  readonly keptDials = $derived.by(() => {
    const kept = this.#deps.paneDoc.view?.choices.dials?.value;
    if (kept === undefined) {
      return {};
    }
    const dials = stageDialsOf({ values: kept });
    if (!dials) {
      throw new Error(
        `The artifact's doc keeps its dials as ${JSON.stringify(kept)}, not a map of dial names to numbers, words or switches`
      );
    }
    return dials.values;
  });

  /** The direction he picked, by its key (core `directionKey`), as the artifact's doc keeps it (`picked`); null while none is. */
  readonly keptPick = $derived.by(() => {
    const kept = this.#deps.paneDoc.view?.choices.picked?.value;
    return typeof kept === "string" ? kept : null;
  });

  /** His tuning of every move as the artifact's doc keeps it (its `tuned` map): the design graph puts it back on each move's first read. */
  readonly keptTuned = $derived.by(() => this.#deps.paneDoc.view?.tuned ?? []);

  readonly startFace =
    typeof location === "undefined"
      ? undefined
      : GRAPH_FACES.find(
          (one) => one === new URL(location.href).searchParams.get("face")
        );

  /*
   * The props of the state on a component canvas's stage (live components
   * spec §5), from the sheet its page says (`cawco:sheet`): the design
   * graph's Dials card lists them under the agent's dials. One per sheet:
   * another sheet starts with nothing unsaved.
   */
  readonly inspector = $derived.by(() => {
    const id = this.#deps.paneSubject.artifactId;
    const session = this.#deps.instanceId();
    // A design folder's pages have no props to inspect, nor a states file to save them into.
    return id &&
      this.#deps.paneSubject.isSheet &&
      !this.#deps.paneSubject.design
      ? new SheetInspector(
          this.#deps.previewFrame.post,
          (change) => writeSheet(session, id, change),
          // A state saved as new: the design graph keeps it.
          (file, story) => this.link?.want(file, story),
          (why) => {
            this.#deps.paneNotice.say({ message: why, again: null });
          }
        )
      : null;
  });

  /** What a component artifact's design graph hands the head: its state's title, its steps, its view, its components (graph-head.ts). */
  graphHead = $state<GraphHead | null>(null);

  /**
   * A component artifact's design graph's line to its stage page: what the
   * page said (its sheets, its drawing, its answers), and what the graph
   * asks of it, through `post`. One per session and kind, as the view.
   */
  readonly link = $derived.by(() => {
    const session = this.#deps.instanceId();
    return this.#deps.paneSubject.isSheet && session
      ? untrack(
          () =>
            new StageLink(
              (message) => {
                // What the page's readers will drop from it for its length: said on the pane's line.
                const left = stageLeftOut(message.type, message);
                if (left) {
                  this.#deps.paneNotice.say({
                    again: null,
                    message: graphWords.leftOut(left),
                  });
                }
                this.#deps.previewFrame.post(message);
              },
              (against, at, signal) => {
                // The state compared with, drawn by the hub's own render: never a second instance here.
                const id = this.#deps.paneSubject.artifact?.id;
                return id
                  ? comparedStill(
                      session,
                      id,
                      {
                        ...at,
                        story: `${against.file}:${storyOf(against)}`,
                        ...(against.args
                          ? {
                              direction: directionKey({
                                file: against.file,
                                args: against.args,
                              }),
                            }
                          : {}),
                      },
                      signal
                    )
                  : Promise.resolve(null);
              }
            )
        )
      : null;
  });

  /** The name sheet `file`'s state `story` is shown by, as the design graph's States menu says it (core `shownName`); null where the stage page hasn't said that sheet. */
  readonly stateName = (file: string, story: string): string | null => {
    const sheet = this.link?.sheets[file];
    const one = sheet?.stories.find((each) => each.name === story);
    return sheet && one ? shownName(one, sheet.stories) : null;
  };

  /** The name of the design's direction `key` (core `directionKey`), as its switch says it; null where the design has none by it. */
  readonly directionName = (key: string): string | null =>
    this.sheetCanvas?.spec.directions?.find((one) => directionKey(one) === key)
      ?.name ?? null;

  /** The design graph shown as pin `pin` was made ({@link showMadeAction}), through this pane's line to its stage. */
  readonly showMadeOf = (pin: Pin, away: Unplaced | undefined) =>
    showMadeAction(this.link, pin, away);

  /** The component artifact's states files and the agent's spec, as its address carries them (core `canvasPath`); null until the hub says that address. */
  readonly sheetCanvas = $derived.by(() =>
    this.#deps.paneSubject.isSheet && !this.#deps.paneSubject.opening
      ? canvasOf(this.#deps.previewReach.startAt)
      : null
  );

  /** The design on show, as its graph is drawn with it; null while the panel shows anything else, or the hub hasn't said the design's address. */
  readonly #shown = $derived.by((): GraphSubject | null => {
    const { artifact, design } = this.#deps.paneSubject;
    const { link, sheetCanvas } = this;
    return artifact && link && sheetCanvas
      ? {
          ...sheetCanvas,
          artifactId: artifact.id,
          ask: artifact.ask ?? "",
          link,
          page: !!design,
        }
      : null;
  });

  /**
   * The frame stands in the design graph's stage, under the stage's own
   * head: the head's room is the graph page's, never the frame's.
   */
  readonly inGraph = $derived(this.#shown !== null);

  #drawn: GraphSubject | null = null;

  /**
   * What the design graph is drawn with: the design on show, and once the
   * panel has left it, that same design still. The graph hands its head to
   * the panel's (`graphHead`), which draws it outside the block the graph
   * stands in, so the panel's head reads the graph's props once more after
   * the panel has moved on and before the graph is gone. Every one of them
   * comes from here, never from the panel's subject, which is another
   * artifact's by then. Whether a graph stands is {@link inGraph}'s to say.
   */
  readonly graph = $derived.by((): GraphSubject | null => {
    const next = this.#shown;
    if (next && !(this.#drawn && sameSubject(this.#drawn, next))) {
      this.#drawn = next;
    }
    return this.#drawn;
  });
  constructor(deps: PaneSheetDeps) {
    this.#deps = deps;
    // The Dials card's props are for the story the stage stands at.
    inspectKept(
      () => this.link,
      () => this.inspector
    );
  }
}
