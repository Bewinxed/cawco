import { join, relative } from "node:path";
import type { CanvasDial } from "@cawco/core/canvas-dial";
import { docMeta, getMeta, setMeta } from "@cawco/core/doc-meta";
import type { LayoutRead } from "@cawco/core/layout-guides";
import { machineLabel } from "@cawco/core/machine-names";
import type { PreviewSource } from "@cawco/core/preview/protocol";
import type { InstanceRow } from "@cawco/core/protocol";
import { shortId } from "@cawco/core/short-id";
import {
  type CanvasDirection,
  type CanvasShapes,
  type CanvasSpec,
  canvasPath,
  type DesignOpened,
  designContentOf,
  designOf,
  filesNamed,
  GRAPH_WIDTHS_SAID,
  type PartStood,
  type RenderReport,
  readerOwed,
  type SectionUndrawn,
  type SheetRead,
  type SheetWritten,
  type StageOpened,
  type StageRendered,
  type StageState,
  type StageUnreached,
  type StoryOp,
  type StripRead,
  screenHeight,
  statesEntryOf,
  storyRefOf,
  viewAskedKey,
} from "@cawco/core/stage";
import { type ComparedStill, keptDialsOf } from "@cawco/core/stage-graph";
import type { MeasureRead } from "@cawco/core/stage-measure";
import type {
  TuneAsk,
  TuneKeep,
  TuneTold,
  TuneUnread,
  TuneWrote,
} from "@cawco/core/stage-tune";
import { withoutUndefined } from "@cawco/core/without-undefined";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import {
  type FindingSaid,
  findingsSaid,
} from "@cawco/core/words/layout-guides";
import { measureWords } from "@cawco/core/words/stage-measure";
import { tuneWords } from "@cawco/core/words/tune";
import { designTreeId, workspaceIdKindOf } from "@cawco/core/workspace-id";
import { pageHash } from "@cawco/preview/proxy";
import { ElysiaStatus, problem } from "elysia";
import type { ArtifactRow } from "../../db/artifacts";
import type { Place } from "../../places";
import { openProblem } from "../../preview-stops";
import type { AnyProblem } from "../../refusal";
import {
  argDialsProblem,
  COMPONENT_EXAMPLE,
  canvasProblem,
  type DesignPartAsked,
  designHint,
  designPageAt,
  designPartsOf,
  designPlaces,
  directionOf,
  directionsStaged,
  drawnFor,
  drawsHeld,
  errorsSaid,
  movesSaid,
  namedAsked,
  namedProblem,
  namedReport,
  READ_HINT,
  renderSaid,
  type StateAsk,
  specOf,
  stageSaid,
  stateAmbiguity,
  stateDirected,
  stateSaid,
  storiesSaid,
  storyDirectionsOf,
  unseen,
  weightSaid,
} from "../component";
import {
  type DesignFile,
  designFilesProblem,
  designWhole,
} from "../design-folder";
import { stillThere } from "../facts";
import { folderAt } from "../place-reads";
import { servedOf, sheetOf } from "../served";
import type {
  ArtifactInput,
  ArtifactRead,
  ComponentRead,
  ComponentReadAsk,
  ComponentWritten,
  Created,
  Making,
  SheetChange,
  StageAt,
  StoryChange,
} from "../shapes";
import { routeOf } from "../sync";
import type { KindContext } from "./context";

/** The story a story op leaves standing, by its export name: the one it added, the duplicate it made, the one it moved; none for a removal. */
const storyOfOp = (op: StoryOp): string | null => {
  if ("add" in op) {
    return storyRefOf(op.add).story;
  }
  if ("duplicate" in op) {
    return op.as;
  }
  return "move" in op ? storyRefOf(op.move).story : null;
};

/** What ComponentKind reads of the artifact service ({@link KindContext}). */
export type ComponentKindContext = Pick<
  KindContext,
  | "askedOf"
  | "db"
  | "deps"
  | "discard"
  | "docs"
  | "handOver"
  | "heldId"
  | "holder"
  | "inPanel"
  | "marked"
  | "onceBuilt"
  | "openedOf"
  | "openNextFirst"
  | "read"
  | "relistOf"
  | "stampMeta"
  | "store"
>;

/** A design folder's source: its pages' canvas on design tree `tree`'s stage, as it opened. */
const designSource = (
  tree: string,
  opened: DesignOpened,
  files: readonly string[],
  spec: CanvasSpec
): PreviewSource => ({
  port: opened.port,
  path: canvasPath([...files], spec),
  workspace: tree,
  stage: { dir: opened.dir, file: files[0] ?? "" },
});

/** Where a design's `dir` parts are read: the place its create's `at` named, or its updater's own, for the session that asked. */
interface Reading {
  caller: InstanceRow;
  place: Place;
}

/** A design's create or update as its refusals and the hub's lines name it: its name, its tree, and whether it was being made or changed. */
interface DesignAsk {
  made: boolean;
  name: string;
  tree: string;
}

/** A design folder's directions as its canvas names them: each part's page, its name and line. */
const designDirections = (
  parts: readonly DesignPartAsked[],
  files: readonly string[]
) =>
  parts.map((part, at) => ({
    file: files[at] ?? "",
    name: part.name ?? "",
    line: part.line ?? "",
    ...(part.recommended ? { recommended: true } : {}),
  }));

/** The design's directions set by their args over its states files: the stage's render draws each story in each. */
const argDirections = (spec: CanvasSpec | undefined): CanvasDirection[] =>
  (spec?.directions ?? []).filter((one) => one.args !== undefined);

/** A render's ask of `spec`'s arg directions, where it has any. */
const directionsAsked = (spec: CanvasSpec | undefined) => {
  const directions = argDirections(spec);
  return directions.length > 0 ? { directions } : {};
};

/** The narrowest width a drawn frame stands at that is a screen's, not a component's, px: a desk's (core `GRAPH_WIDTHS`' tablet and up are a screen's own widths; under them a part of one). */
const SCREEN_WIDTH_FROM = 1024;

/** The first story of `report` drawn as a whole screen (a frame at {@link SCREEN_WIDTH_FROM} or wider, and, where its story names no width, so stands stretched to the desk's, as tall as a desk's screen), as `Story at 1440px`; null where none is. */
const screensDrawn = (report: RenderReport): string | null => {
  for (const section of report.sections) {
    const wide = section.frames.find(
      (frame) =>
        frame.interaction === "rest" &&
        frame.box.w >= SCREEN_WIDTH_FROM &&
        (frame.form !== "fit" || frame.box.h >= screenHeight(frame.width))
    );
    if (wide) {
      return `${wide.story} at ${Math.round(wide.box.w)}px`;
    }
  }
  return null;
};

/**
 * Where a create's pick is made, and its answer's hint: as asked, but in
 * the panel for a quick pick of `directions` that draw whole screens
 * ({@link screensDrawn}), which side by side in the composer would shrink
 * past reading; the hint says so.
 */
const pickPlaced = (
  directions: readonly CanvasDirection[] | undefined,
  pick: ArtifactRow["pick"],
  report: RenderReport
): { hint: string; pick: ArtifactRow["pick"] } => {
  const screen =
    directions && directions.length > 1 && pick === "quick"
      ? screensDrawn(report)
      : null;
  return screen
    ? {
        pick: "enlarged",
        hint: `${artifactToolWords.pickEnlarged(screen)} ${READ_HINT}`,
      }
    : { pick, hint: READ_HINT };
};

/** A direction as a read says it (each of the design's, and the one he picked): its name, its states file, and the answer that picks it or the args it sets there, where it has any. */
const directionSaid = (direction: CanvasDirection) => ({
  name: direction.name,
  file: direction.file,
  ...(direction.answer === undefined ? {} : { answer: direction.answer }),
  ...(direction.args ? { args: direction.args } : {}),
  ...(direction.recommended ? { recommended: true } : {}),
});

/** His answer in his own words, or his dismissal, of a design's pick between its directions, as a read says it, from its `picked` entry; nothing while it is neither. */
const picklessOf = (
  picked: ArtifactRead["state"][string] | undefined
): Pick<ComponentRead, "dismissed" | "words"> => {
  if (picked?.ownWords && picked.note) {
    return { words: { at: picked.at, words: picked.note } };
  }
  return picked?.dismissed
    ? { dismissed: { at: picked.at, note: picked.note || null } }
    : {};
};

/**
 * A design's directions as a read says them, and what came of the pick
 * between them, from its `picked` entry: the direction he picked, by its
 * key, null while none is or once he took it back, or his answer that is no
 * pick ({@link picklessOf}). Directions there to compare say so in its
 * place; nothing for a design with none.
 */
const directionsRead = (
  spec: CanvasSpec | undefined,
  picked: ArtifactRead["state"][string] | undefined
): Pick<
  ComponentRead,
  "directions" | "dismissed" | "pick" | "picked" | "words"
> => {
  if (!spec?.directions?.length) {
    return {};
  }
  const directions = spec.directions.map(directionSaid);
  if (spec.pick === "none") {
    return { directions, pick: spec.pick };
  }
  const direction = directionOf(
    spec,
    typeof picked?.value === "string" ? picked.value : undefined
  );
  return {
    directions,
    picked: direction ? directionSaid(direction) : null,
    ...picklessOf(picked),
  };
};

/** A design graph: a states file's stories drawn live on its machine's stage, the draws the hub keeps of them beside the doc and the sheet in it, and a read that waits for what a browser drew. */
export const createComponentKind = (ctx: ComponentKindContext) => {
  const {
    db,
    deps,
    discard,
    docs,
    handOver,
    inPanel,
    relistOf,
    stampMeta,
    store,
  } = ctx;

  /**
   * A component artifact's page hash: its canvas address's (core
   * `canvasPath`: its states files and its spec, dials and all), so the
   * person's values the panel writes into its doc (his dials, his tuned
   * timing) carry the page they were made on, as a decision page's picks
   * carry its program's, and a value made before the agent changed its
   * dials or files reads as an earlier revision's. None for any other kind.
   */
  const componentHash = (row: ArtifactRow): string | null => {
    if (!(
      row.kind === "component" &&
      "port" in row.source &&
      row.source.path
    )) {
      return null;
    }
    return pageHash(row.source.path);
  };
  /*
   * A sheet (live components, core stage.ts): a story file's stories,
   * mounted by its workspace's stage, shown through the workspace's port
   * preview of it. The stage's state is kept in the sheet's doc
   * (`meta.stage`), its compile errors those of the modules the sheet
   * imports, so the panel and the overlay read it as the person sees it;
   * the errors the session has not heard go with the person's marks
   * ({@link deliverMarks}), heard ones kept in `meta.errorsHeard`.
   */

  /** The stage's state as sheet `row` has it: only the errors in the modules it imports. */
  const sheetState = (row: ArtifactRow, state: StageState): StageState => {
    // A design folder's stage is its own: every error on it is the design's.
    if (designOf(row)) {
      return state;
    }
    const sheet = sheetOf(row);
    // Every section's states file, from the toolchain root as the host names them.
    const mine = new Set(
      sheet?.files.map((one) => relative(sheet.dir, one)) ?? []
    );
    return {
      ...state,
      errors: state.errors.filter((error) =>
        error.sheets.some((one) => mine.has(one))
      ),
    };
  };
  /**
   * Keeps the stage's state (and the sheet as it reads, when read) in the
   * artifact's doc, and the session's preview frame, when it shows the
   * artifact, published again with it at the same revision: a panel with no
   * doc of its own (the app's) hears each change there, as the dashboard's
   * pane hears it in the doc.
   */
  const writeStage = (
    row: ArtifactRow,
    state: StageState,
    sheet?: SheetRead
  ) => {
    stageWritten(row, state, sheet);
    if (inPanel(row)) {
      relistOf(row);
    }
  };
  const stageWritten = (
    row: ArtifactRow,
    state: StageState,
    sheet?: SheetRead
  ) =>
    docs.transact(row.id, "hub", (doc) => {
      const meta = docMeta(doc);
      const mine = sheetState(row, state);
      meta.set("stage", mine);
      if (sheet) {
        meta.set("sheet", sheet);
      }
      // Compiles again: an error that comes back later is news again.
      if (mine.errors.length === 0) {
        meta.delete("errorsHeard");
      }
    });
  /**
   * Each story's rest frame as a browser drew it (the stage's render
   * report), kept in the canvas's doc (`meta.drawnShapes`, core
   * `CanvasShapes.drawn`) for a decision page's Preview of it: its
   * skeleton stands at that shape before any embed of it has said its own.
   * A story the report has no drawn rest frame of keeps the size it had, and
   * so does one that names no width and fills the one it was read at: that
   * width is the read's, not its own.
   */
  const drawnWritten = (row: ArtifactRow, report: RenderReport) => {
    const doc = docs.doc(row.id);
    const had = getMeta(doc, "drawnShapes") ?? {};
    const now: CanvasShapes["drawn"] = { ...had };
    for (const frame of report.sections.flatMap((one) => one.frames)) {
      if (
        frame.interaction === "rest" &&
        frame.state === "drawn" &&
        frame.box.w > 0 &&
        frame.box.h > 0 &&
        !(frame.form === "fit" && frame.box.w >= frame.width)
      ) {
        now[frame.story] = { w: frame.box.w, h: frame.box.h };
      }
    }
    if (!Bun.deepEquals(now, had)) {
      docs.transact(row.id, "hub", (written) => {
        setMeta(written, "drawnShapes", now);
      });
    }
  };
  /**
   * The stage's report of design graph `row` with its last draws held
   * past the stage (component.ts `drawsHeld`): what a browser drew is kept
   * beside the canvas's doc (db artifact-draws.ts), so a stage that slept,
   * restarted or was made again never reads as nothing drawn. Only a new
   * draw changes it; a Send, the person's or the hub's, never touches it.
   * Every report the hub takes from a stage comes through here. One drawn
   * at a width or scheme a read named (`view`, core `viewAskedKey`) answers
   * that read alone and is not kept: the kept draw is the one a read that
   * names neither answers from.
   */
  const drawnHeld = (
    row: ArtifactRow,
    from: RenderReport,
    view = ""
  ): RenderReport => {
    const { kept, report } = drawsHeld(from, (file) =>
      db.draws.drawOf(row.id, file)
    );
    if (view === "") {
      db.draws.keep(row.id, kept);
      drawnWritten(row, report);
    }
    // The person's graph loads the stories its agent named and their moves alone (core `namedKept`).
    return namedReport(report, sheetOf(row)?.spec.named);
  };
  /** The shapes a decision page's media carries of design graph `row` (core `CanvasShapes`). */
  const shapesOf = (row: ArtifactRow): CanvasShapes => {
    const meta = docMeta(docs.doc(row.id));
    return {
      said: meta.get("viewShapes") ?? {},
      drawn: meta.get("drawnShapes") ?? {},
    };
  };
  /**
   * An author's read that couldn't reach its workspace's stage (core
   * `StageUnreached`): the hop that failed, by the hub's refusal (a
   * workspace gone or on no machine, a machine not connected or not
   * answering, else the way to the stage), and its words. Said to the
   * author alone: the person's panel loads the same stage, and its own
   * load says what it meets.
   */
  const unreachedOf = (error: unknown): StageUnreached => {
    const status = error instanceof ElysiaStatus ? error.status : null;
    let down: StageUnreached["down"] = "reach";
    if (status === 409) {
      down = "workspace";
    } else if (status === 503 || status === 504) {
      down = "machine";
    }
    let why = String(error);
    if (error instanceof ElysiaStatus) {
      why = error.response.detail;
    } else if (error instanceof Error) {
      why = error.message;
    }
    return { down, why };
  };
  /** Machine `machineId` by its name, as the hub's lines say it. */
  const machineNamed = (machineId: string | undefined): string => {
    const machine =
      machineId === undefined
        ? undefined
        : deps.machines().find((one) => one.machineId === machineId);
    return machine
      ? machineLabel(machine.hostname)
      : "a machine the hub doesn't know";
  };
  /**
   * Design `ask`'s create or update refused at hop `hop`, which reached
   * `at`: one line in the hub's journal naming the design, the hop, the
   * address and the error, and the refusal answered to the agent in the
   * same words. The refusal is each hop's own, made for this call alone
   * (artifact-events.ts `onStage`, design-files.ts, preview-stops.ts
   * `openProblem`): its words are written over in place, so its status,
   * code and every other member it carries (an away machine's id) stand as
   * its hop made them. Every hop of a design's create and update fails
   * through here ({@link designWritten}, {@link createDesign}).
   */
  const designMissed = <Refusal extends AnyProblem>(
    ask: DesignAsk,
    hop: keyof typeof artifactToolWords.designHops,
    at: string,
    refusal: Refusal
  ): Refusal => {
    const said = artifactToolWords.designHops[hop];
    const why = refusal.response.detail;
    console.warn(
      artifactToolWords.designMissedLine(ask.name, ask.tree, said, at, why)
    );
    Object.assign(refusal.response, {
      detail: artifactToolWords.designMissed(ask.made, said, at, why),
    });
    return refusal;
  };
  /**
   * The hop of a design's stage that refused `refusal` (artifact-events.ts
   * `onStage`), and the address it reached: its folder gone from the hub's
   * machine (409), that machine's daemon away or silent (503, 504), else
   * the stage itself, whose own words name its hop within (its boundary,
   * install, start, or the look at its pages, with the port and the way it
   * asked on: agent stage.ts `askStage`).
   */
  const stageHop = (
    tree: string,
    refusal: AnyProblem
  ): { hop: keyof typeof artifactToolWords.designHops; at: string } => {
    const machine = machineNamed(deps.hubMachine());
    if (refusal.status === 409) {
      return { hop: "folder", at: `${store.designFolder(tree)} on ${machine}` };
    }
    if (refusal.status === 503 || refusal.status === 504) {
      return { hop: "daemon", at: machine };
    }
    return {
      hop: "stage",
      at: `design ${shortId(tree)}'s stage on ${machine}`,
    };
  };
  /** One write as the session reads of it: where, and what. */
  const saveSection = (change: StoryChange, edit: SheetWritten): string => {
    const at = `${edit.file}:${edit.lines.from}${edit.lines.to === edit.lines.from ? "" : `-${edit.lines.to}`}`;
    if ("args" in change) {
      const set = Object.entries(change.args.values).map(
        ([key, value]) => `${key}: ${JSON.stringify(value)}`
      );
      const unset = (change.args.unset ?? []).map((key) => `${key} dropped`);
      return `## Saved at ${at}\n- ${change.args.story}'s args: ${[...set, ...unset].join(", ")}`;
    }
    const op = change.story;
    let did: string;
    if ("add" in op) {
      did = `story ${op.add} added`;
    } else if ("duplicate" in op) {
      did = `${op.duplicate} duplicated as ${op.as}`;
    } else if ("remove" in op) {
      did = `story ${op.remove} removed`;
    } else {
      did = `${op.move} moved ${op.before === null ? "to the end" : `before ${op.before}`}`;
    }
    return `## Saved at ${at}\n- ${did}`;
  };
  /**
   * Where Tune traces and writes for artifact `row`: the workspace and the
   * folder, from its clone's root, of a sheet's stage (its toolchain root)
   * or a served preview's server (its folder); null for any other artifact.
   */
  const tuneTarget = (
    row: ArtifactRow
  ): { dir: string; workspace: string } | null => {
    const sheet = sheetOf(row);
    if (sheet) {
      return { dir: sheet.dir, workspace: sheet.workspace };
    }
    const served = servedOf(row);
    const { source } = row;
    return served && "port" in source && source.serve
      ? { dir: source.serve.cwd || ".", workspace: served.workspace }
      : null;
  };

  /** One kept change as the session reads of it: where, the property and its sides, from → to, and at which scope. */
  const tuneSection = (wrote: TuneWrote): string => {
    const at = `${wrote.file}:${wrote.lines.from}${wrote.lines.to === wrote.lines.from ? "" : `-${wrote.lines.to}`}`;
    const scope = wrote.scope === "line" ? "this line" : "every use";
    return `## Saved at ${at}\n- ${tuneWords.wrote(wrote)}, ${scope}`;
  };

  /**
   * The person's Tune keep (core stage-tune.ts `TuneKeep`) on a sheet's
   * stage or a served preview, written on Save's path: by the stage of the
   * workspace the artifact is served from, into the source lines that set
   * each value. Each change written is owed to the artifact's session as a
   * save, as a Save's is; one refused is answered with why, unwritten.
   */
  const keepTune = async (
    row: ArtifactRow,
    keep: TuneKeep,
    by: InstanceRow | "person",
    ownersRead: boolean
  ) => {
    const target = tuneTarget(row);
    if (!target) {
      return problem(409, {
        code: "artifact-sheet-not-sheet",
        detail: `${row.name} is a ${row.kind}: Tune keeps values on a design graph's stage or a served preview.`,
      });
    }
    const written = await deps.stageWrite(target.workspace, {
      dir: target.dir,
      tune: keep,
    });
    if (written instanceof ElysiaStatus) {
      return written;
    }
    if (!("tuned" in written)) {
      return problem(500, {
        code: "artifact-tune-answer",
        detail: "The stage answered a keep with a story file's write.",
      });
    }
    for (const file of new Set(written.tuned.map((one) => one.file))) {
      deps.writtenFor(target.workspace, file, by, ctx.holder(row));
    }
    if (sheetOf(row) && written.tuned.length > 0) {
      deps.ensureBuild(row.id, "a value was kept with Tune");
    }
    if (by === "person" && written.tuned.length > 0) {
      docs.transact(row.id, "hub", (doc) => {
        const meta = docMeta(doc);
        const owed = meta.get("saves") ?? [];
        meta.set("saves", [...owed, ...written.tuned.map(tuneSection)]);
      });
      ctx.marked(row.id);
    }
    const read: ArtifactRead = {
      ...ctx.read(stillThere(db.get(row.id), row.id), undefined, ownersRead),
      kept: written,
    };
    return read;
  };

  /** Why a check read none of a kept change's elements, as the session is told it (core stage-tune.ts `TuneUnread`). */
  const UNCHECKED: Record<TuneUnread, string> = {
    left: "the elements it changes left the page before the check read them",
    width:
      "the page stands at a width the change doesn't cover, or one a wider class overrides it at",
    state: "the elements it changes aren't in the state its rule applies in",
    undecided:
      "the page can't tell whether the container query it is written under applies there",
    anew: "the page was loaded anew before the check read it",
    late: "the page didn't have the write yet when the check had to answer",
    later: "a later keep wrote over it before the check read it",
  };

  /** One word on Tune the session is owed (core stage-tune.ts `TuneTold`): a kept change that didn't take, one whose read failed, one the page had no element or no write of to read, or the person's Ask the agent. */
  const toldSection = (told: TuneTold): string => {
    if (told.kind === "ask") {
      return `## Tune: asked of you\n- ${told.pin}`;
    }
    const { wrote } = told;
    const at = `${wrote.file}:${wrote.lines.from}${wrote.lines.to === wrote.lines.from ? "" : `-${wrote.lines.to}`}`;
    const what = tuneWords.wrote(wrote);
    if (told.kind === "missed" && told.moved && told.moved.length > 0) {
      return `## Tune check at ${at}\n- ${what} was written, and it also changed ${told.moved.join(", ")} on the page, which the change wasn't for. Put those back as they were.`;
    }
    switch (told.kind) {
      case "missed":
        return `## Tune check at ${at}\n- ${what} was written, and ${told.missed} of the elements it should move still don't show it. Find what overrides it.`;
      case "unchecked":
        return `## Tune check at ${at}\n- ${what} was written, and ${UNCHECKED[told.why]}, so nothing confirms it drew.`;
      case "unseen":
        return `## Tune check at ${at}\n- ${what} was written, and the page's read of it failed, so nothing confirms it drew.`;
    }
  };

  /**
   * What the panel tells the session on Tune beyond a keep's own record
   * (core stage-tune.ts `TuneTold`), owed to it as saves are, on a sheet's
   * stage or a served preview alone.
   */
  const tellTune = (row: ArtifactRow, told: TuneTold[]) => {
    if (!tuneTarget(row)) {
      return problem(409, {
        code: "artifact-tune-not-served",
        detail: `${row.name} is a ${row.kind}: Tune works on a design graph's stage or a served preview.`,
      });
    }
    docs.transact(row.id, "hub", (doc) => {
      const meta = docMeta(doc);
      const owed = meta.get("saves") ?? [];
      meta.set("saves", [...owed, ...told.map(toldSection)]);
    });
    ctx.marked(row.id);
    return { told: told.length };
  };

  /**
   * One clicked element traced for Tune (core stage-tune.ts `TuneAsk`) by
   * the stage of the workspace artifact `row` is served from: where each of
   * its values is set, its steps, and what each scope writes and moves. The
   * page asks it on its own origin.
   */
  const traceTune = async (row: ArtifactRow, ask: TuneAsk) => {
    const target = tuneTarget(row);
    if (!target) {
      return problem(409, {
        code: "artifact-tune-not-served",
        detail: `${row.name} is a ${row.kind}: Tune reads values on a design graph's stage or a served preview.`,
      });
    }
    return await deps.stageTune(target.workspace, target.dir, ask);
  };

  /**
   * A write to sheet `row`'s story file by the stage of the workspace it was
   * made in: one story's args, or a story added, duplicated, removed or
   * moved, the person's and the agent's alike. The person's panel shows
   * that stage live, so every write reaches it through Vite's HMR. The sheet's doc keeps the sheet
   * as it reads after; the person's write is owed to the sheet's owner on
   * the marks' channel, since it changed a file in that workspace; any
   * write for someone other than the session working there is told to that
   * session with its next message (work-items.ts `writtenFor`). A write is
   * its owner's read when `ownersRead`.
   */
  const writeSheet = async (
    row: ArtifactRow,
    change: SheetChange,
    by: InstanceRow | "person",
    ownersRead = true
  ) => {
    if ("tune" in change) {
      return await keepTune(row, change.tune, by, ownersRead);
    }
    const sheet = sheetOf(row);
    if (!sheet || designOf(row)) {
      return problem(409, {
        code: "artifact-sheet-not-sheet",
        detail: designOf(row)
          ? `${row.name} is a design folder: its pages have no stories or args. artifact_update with html, dir or directions changes it.`
          : `${row.name} is a ${row.kind}: args and story are for a sheet.`,
      });
    }
    // Made in the states file that holds the story it names, whichever direction it is (core `SheetWrite`).
    const { files } = sheet;
    const edit = await deps.stageWrite(
      sheet.workspace,
      "args" in change
        ? { files, args: change.args }
        : { files, story: change.story }
    );
    if (edit instanceof ElysiaStatus) {
      return edit;
    }
    if (!("file" in edit)) {
      return problem(500, {
        code: "artifact-sheet-answer",
        detail: "The stage answered a story file's write with a keep's.",
      });
    }
    deps.ensureBuild(row.id, "its states file was written");
    // A write for anyone but the session working there is told to it with its next message.
    deps.writtenFor(sheet.workspace, edit.file, by, ctx.holder(row));
    docs.transact(row.id, "hub", (doc) => {
      const meta = docMeta(doc);
      // The doc keeps its first states file's sheet, as the stage's reads set it: a write to another direction's file leaves it.
      if (edit.file === files[0]) {
        meta.set("sheet", edit.sheet);
      }
      if (by === "person") {
        const owed = meta.get("saves") ?? [];
        meta.set("saves", [...owed, saveSection(change, edit)]);
      }
    });
    if (by === "person") {
      ctx.marked(row.id);
    }
    const read: ArtifactRead = {
      ...ctx.read(stillThere(db.get(row.id), row.id), undefined, ownersRead),
      sheet: edit.sheet,
      edit: { file: edit.file, lines: edit.lines, formatted: edit.formatted },
    };
    return read;
  };
  /**
   * The agent's write as `artifact_update` answers it (design graph
   * §4): the file, the lines written, the formatter that shaped them, the
   * story with its args after, and its frames as the daemon's reader drew
   * them once it read the write ({@link readerReport}); `unseen` where it
   * could not within its limit.
   */
  const componentWritten = async (
    row: ArtifactRow,
    change: StoryChange,
    written: ArtifactRead
  ) => {
    const name =
      "args" in change
        ? storyRefOf(change.args.story).story
        : storyOfOp(change.story);
    const story = written.sheet?.stories.find((one) => one.name === name);
    const sheet = sheetOf(row);
    let frames: ComponentWritten["render"] = "unseen";
    if (sheet && name && !("story" in change && "remove" in change.story)) {
      const at: StageAt = sheet.workspace;
      const staged = await deps.stage(at, sheet.files[0], sheet.files);
      if (staged instanceof ElysiaStatus) {
        return staged;
      }
      // A write's own render, whose call has no signal here: the hub holds it.
      const drawn = await readerReport(
        row,
        at,
        sheet.files,
        staged.opened,
        deps.lifetime.signal
      );
      if (drawn instanceof ElysiaStatus) {
        return drawn;
      }
      const { report } = drawn;
      if (!unseen(report, name)) {
        frames = renderSaid(
          report,
          [],
          undefined,
          undefined,
          sheet.spec
        ).frames.filter((one) => one.story === name);
      }
    }
    const said: ComponentWritten = {
      file: written.edit?.file ?? "",
      lines: written.edit?.lines ?? { from: 0, to: 0 },
      formatted: written.edit?.formatted ?? null,
      story: story ? { name: story.name, args: story.args } : null,
      render: frames,
    };
    return said;
  };
  /**
   * Design graph `row`'s report as the daemon's reader drew it: its stage's
   * (`opened`), its last draws held ({@link drawnHeld}); where that holds
   * content no reader drew (core `readerOwed`: a file changed since the reader
   * last read it, or never read), the reader asked, which answers once it
   * has read the files as they stand, within its limit. The one rule every
   * read of a canvas's report goes by: a plain read, a create, an update.
   */
  const readerReport = async (
    row: ArtifactRow,
    at: StageAt,
    files: string[],
    opened: StageOpened,
    /** Its asker's: the render is let go once it aborts. */
    signal: AbortSignal
  ) => {
    // Every create, update and read of it comes here: its build for the views that only show it is made current too (stage-builds.ts).
    deps.ensureBuild(row.id, "its design graph was made, changed or read");
    const held = drawnHeld(row, opened.report);
    const directions = argDirections(sheetOf(row)?.spec);
    if (readerOwed(held, directions).length === 0) {
      const read: Pick<StageRendered, "report" | "undrawn" | "plansUnread"> &
        Pick<StageState, "errors"> = {
        errors: opened.state.errors,
        report: held,
        undrawn: [],
      };
      return read;
    }
    const read = await deps.stageRender(
      at,
      { files, ...(directions.length > 0 ? { directions } : {}) },
      signal
    );
    if (read instanceof ElysiaStatus) {
      return read;
    }
    return {
      errors: read.errors ?? opened.state.errors,
      report: drawnHeld(row, read.report),
      undrawn: read.undrawn,
      ...(read.plansUnread ? { plansUnread: read.plansUnread } : {}),
    };
  };
  /** What a design graph's create names: its states files, and what the person does there; refused when it names no file or a canvas that does not hold. */
  const sheetAsked = (input: ArtifactInput) => {
    const directions = storyDirectionsOf(input.directions, input.file);
    if (typeof directions === "string") {
      return problem(400, {
        code: "artifact-sheet-unfit",
        detail: directions,
      });
    }
    // Directions that are states files of their own name them: file may be left out.
    const asked =
      input.file === undefined
        ? [...new Set((directions ?? []).map((one) => one.file))]
        : [input.file].flat();
    if (asked.length === 0) {
      return problem(400, {
        code: "artifact-sheet-file-none",
        detail: `A design graph takes file: on the person's graph each story they judge, path:Story in a .stories.ts (a list, in the order they step through them); on your reading (reading: true), whole states files. Example: ${COMPONENT_EXAMPLE}.`,
      });
    }
    const misfit = canvasProblem(
      {
        ...input,
        directions: directions?.map((one) => ({
          ...one,
          file: statesEntryOf(one.file).file,
        })),
      },
      asked.map((one) => statesEntryOf(one).file)
    );
    if (misfit) {
      return problem(400, { code: "artifact-sheet-unfit", detail: misfit });
    }
    // The person's graph names each story it loads, path:Story; a reading loads whole files.
    const entries = namedAsked(asked, input.reading === true);
    if (typeof entries === "string") {
      return problem(400, { code: "artifact-sheet-unfit", detail: entries });
    }
    if (designContentOf(input.content)) {
      return problem(400, {
        code: "artifact-sheet-unfit",
        detail: `A live story is a component or a screen, which the graph draws at its widths: content marks a design folder (html or dir) as a ${input.content}.`,
      });
    }
    const said = ctx.askedOf(input);
    return said instanceof ElysiaStatus
      ? said
      : {
          asked: entries.files,
          named: entries.named,
          directions: directions?.map((one) => ({
            ...one,
            file: statesEntryOf(one.file).file,
          })),
          said,
        };
  };
  /**
   * Why a design graph's states files, as the stage read them (`report`),
   * can't open: a story the person's graph names (`named`) that its file
   * doesn't export, or stories that differ only by their width among those
   * it loads.
   */
  const reportUnfit = (
    report: RenderReport,
    named: Readonly<Record<string, readonly string[]>>
  ) => {
    const missing = namedProblem(report, named);
    if (missing) {
      return problem(400, { code: "artifact-sheet-unfit", detail: missing });
    }
    // One state is one story: the graph draws it at each width (show skill).
    const widthOnly = namedReport(report, named).widthOnly ?? [];
    if (widthOnly.length === 0) {
      return null;
    }
    return problem(400, {
      code: "artifact-sheet-unfit",
      detail: widthOnly
        .map(
          (stories) =>
            `${stories.join(" and ")} differ only by their width: keep one story. The design graph draws it at each width (${GRAPH_WIDTHS_SAID}).`
        )
        .join(" "),
    });
  };
  /**
   * Why a create's opened canvas (`staged`, its states files `files` from
   * the toolchain root) can't be the graph asked: its named stories
   * ({@link reportUnfit}), else an `arg` dial no story's component takes
   * ({@link argDialsUnfit}); undefined when it can.
   */
  const stagedUnfit = async (
    staged: { files: string[]; opened: StageOpened; workspace: string },
    named: Record<string, string[]>,
    dials: readonly CanvasDial[] | undefined
  ) =>
    reportUnfit(staged.opened.report, named) ??
    (await argDialsUnfit(
      "artifact-sheet-unfit",
      {
        workspace: staged.workspace,
        dir: staged.opened.dir,
        files: staged.files.map((one) => join(staged.opened.dir, one)),
      },
      staged.opened,
      dials,
      named
    ));
  /**
   * A design graph's row placed in its owner's panel on its workspace's
   * stage (`at`): the one of that name made again where it stands, or a
   * new one.
   */
  const placeSheet = (
    { owner, maker }: Making,
    name: string,
    said: Pick<ArtifactRow, "ask" | "does" | "pick" | "title">,
    at: { machineId: string | null; source: PreviewSource },
    /** A new one's id, where its folder was made before it (a design's). */
    id: string = crypto.randomUUID()
  ) => {
    const now = new Date();
    const before = db.byName(owner.id, "component", name);
    if (before) {
      db.resource(before.id, at);
    }
    const placed = before
      ? stillThere(
          db.update(before.id, {
            madeBy: maker.id,
            ...said,
            revision: before.revision + 1,
            updatedAt: now,
          }),
          before.id
        )
      : db.create({
          id,
          instanceId: owner.id,
          madeBy: maker.id,
          heldFor: null,
          projectId: owner.projectId ?? null,
          kind: "component",
          name,
          ...said,
          ...at,
          revision: 1,
          seq: 0,
          deliveredSeq: 0,
          readSeq: 0,
          openedRevision: null,
          createdAt: now,
          updatedAt: now,
          shownAt: null,
        });
    return { before, row: placed };
  };
  /** What a design graph's create answers of `row` itself, shown as `shown` says. */
  const createdOf = (
    row: ArtifactRow,
    shown: Parameters<typeof ctx.openedOf>[0]
  ) => {
    const named = ctx.heldId(row);
    return {
      ...named,
      kind: row.kind,
      name: row.name,
      title: row.title,
      route: routeOf(named.id),
      ...ctx.openedOf(shown),
    };
  };
  /**
   * The stage a design graph's create draws on: the place `at` names (its
   * maker's own when absent, places.ts), which the maker reaches to see; a
   * workspace's or a session's folder's, never a machine's or a design
   * folder's, which draw no states files.
   */
  const sheetPlace = (maker: InstanceRow, at: string | undefined) => {
    const place = deps.places.reachedPlace(maker, at, "see");
    if (place instanceof ElysiaStatus) {
      return place;
    }
    if (place.kind === "machine" || workspaceIdKindOf(place.id) === "design") {
      return problem(400, {
        code: "artifact-sheet-unplaced",
        detail: `${place.said} has no stage for states files: they are drawn on a workspace's or a session's. Name one in at, or leave it out for yours.`,
      });
    }
    const tree: StageAt = place.id;
    return tree;
  };
  /**
   * Makes a design graph in `owner`'s panel (or opens the one of that
   * name) on the stage of its maker's workspace, shows it once its build is
   * held (unbuilt.ts), and answers what a browser drew of it: the panel's
   * draw, else the daemon's.
   */
  const createSheet = async (making: Making, input: ArtifactInput) => {
    const { maker } = making;
    const sheetAsk = sheetAsked(input);
    if (sheetAsk instanceof ElysiaStatus) {
      return sheetAsk;
    }
    const { asked, directions, said } = sheetAsk;
    const at = sheetPlace(maker, input.at);
    if (at instanceof ElysiaStatus) {
      return at;
    }
    // A canvas opened on nothing is refused: "Write it, then call again."
    const staged = await deps.stage(at, asked[0], asked, true);
    if (staged instanceof ElysiaStatus) {
      return staged;
    }
    const { machineId, workspace } = staged;
    const files = staged.opened.report.sections.map((one) => one.file);
    // Each file's named stories by its file as the stage names it: the report's sections stand in the order the files were asked.
    const named = Object.fromEntries(
      asked.flatMap((file, index) => {
        const stories = sheetAsk.named[file];
        const as = files[index];
        return stories === undefined || as === undefined ? [] : [[as, stories]];
      })
    );
    const unfit = await stagedUnfit(
      { workspace, opened: staged.opened, files },
      named,
      input.dials
    );
    if (unfit) {
      return unfit;
    }
    const opened: StageOpened = {
      ...staged.opened,
      report: namedReport(staged.opened.report, named),
    };
    const { hint, pick } = pickPlaced(directions, said.pick, opened.report);

    // Each direction names its file as the stage does, from the toolchain root.
    const spec: CanvasSpec = {
      ...specOf(input.name, {
        ...input,
        directions: directions && directionsStaged(directions, asked, files),
      }),
      ...(Object.keys(named).length > 0 ? { named } : {}),
    };
    const source: PreviewSource = {
      port: opened.port,
      path: canvasPath(files, spec),
      workspace,
      stage: { dir: opened.dir, file: opened.file },
    };
    // An owner's own create of one its maker's next version is held for opens that first (versions.ts `openNextFirst`).
    const unopened = await ctx.openNextFirst(making, "component", input.name);
    if (unopened) {
      return unopened;
    }
    // Served from the workspace's own stage, live (served.ts `sheetOf`).
    const { before, row } = placeSheet(
      making,
      input.name,
      { ...said, pick },
      { machineId, source }
    );
    stampMeta(row, null);
    writeStage(row, opened.state, opened.sheet);
    const owned = sheetOf(row);
    // A create's own render, whose call has no signal here: the hub holds it.
    let drawing: ReturnType<typeof readerReport> | undefined;
    const draw = () => {
      drawing ??= readerReport(
        row,
        workspace,
        owned?.files ?? asked,
        staged.opened,
        deps.lifetime.signal
      );
      return drawing;
    };
    // Its maker's own reading is nobody else's to be handed; any other is handed over once it is built, beside the draw that warms its stage.
    const hand = () => handOver(making, before, row);
    const [shown, drawn] = await Promise.all([
      making.reading
        ? hand()
        : ctx.onceBuilt(row, hand, {
            inline: making.inline === true,
            ready: draw,
          }),
      draw(),
    ]);
    if (!(shown.started || before)) {
      discard(row);
      return openProblem(shown.stop, "artifact-sheet-unshown", shown.why);
    }
    if (drawn instanceof ElysiaStatus) {
      return drawn;
    }
    const { errors, report, undrawn, plansUnread } = drawn;
    const state = sheetState(row, { ...opened.state, errors });
    const made: Created = {
      ...createdOf(row, shown),
      stage: stageSaid(state),
      render: {
        ...renderSaid(report, undrawn, undefined, plansUnread, spec),
        weight: weightSaid(opened.weight),
      },
      moves: movesSaid(report, spec),
      errors: errorsSaid(state.errors),
      hint,
    };
    return made;
  };
  /**
   * Part `from`'s own files: its `html` as its index.html, or its `dir`
   * read at `reading.place` as it is (place-reads.ts `folderAt`,
   * `deps.folderFiles`).
   */
  const partFiles = async (from: DesignPartAsked["from"], reading: Reading) => {
    if ("html" in from) {
      return [
        { path: "index.html", bytes: new TextEncoder().encode(from.html) },
      ];
    }
    const folder = await folderAt(
      deps,
      reading.caller,
      reading.place,
      from.dir
    );
    return folder instanceof ElysiaStatus
      ? folder
      : await deps.folderFiles(folder.reader, folder.dir);
  };
  /**
   * The files of design parts `parts`, each at its place in the design's
   * folder ({@link designPlaces}): a part's `html` its index.html, its `dir`
   * read at the place `reading` names ({@link partFiles}); then made whole,
   * a package.json and Vite config where it gave none (design-folder.ts).
   * Refused in words when a part can't be read or the design can't run.
   */
  const designGathered = async (
    ask: DesignAsk,
    reading: Reading,
    parts: readonly DesignPartAsked[],
    places: readonly string[]
  ) => {
    const files: DesignFile[] = [];
    for (const [at, part] of parts.entries()) {
      const place = places[at] ?? "";
      const { from } = part;
      const own = await partFiles(from, reading);
      if (own instanceof ElysiaStatus) {
        return designMissed(
          ask,
          "files",
          `${"dir" in from ? from.dir : "its html"} in ${reading.place.said}`,
          own
        );
      }
      files.push(
        ...own.map((one) => ({
          ...one,
          path: place ? `${place}/${one.path}` : one.path,
        }))
      );
    }
    const pages = places.map(designPageAt);
    const misfit = designFilesProblem(files, pages);
    const whole = misfit ?? designWhole(files);
    if (typeof whole === "string") {
      return problem(400, { code: "artifact-design-unfit", detail: whole });
    }
    return whole;
  };
  /**
   * Design folder `ask.tree` written from `parts` (its files in place, so
   * its stage's HMR carries them to the open panel) and its stage opened on
   * them: the canvas's pages and its opened stage, or why not, a hop that
   * failed said by {@link designMissed}.
   */
  const designWritten = async (
    ask: DesignAsk,
    reading: Reading,
    parts: readonly DesignPartAsked[]
  ) => {
    const { tree } = ask;
    const places = designPlaces(parts);
    const whole = await designGathered(ask, reading, parts, places);
    if (whole instanceof ElysiaStatus) {
      return whole;
    }
    const moved = store.writeDesign(tree, whole);
    const files = places.map(designPageAt);
    const opened = await deps.design(tree, files, moved);
    if (opened instanceof ElysiaStatus) {
      const { hop, at } = stageHop(tree, opened);
      return designMissed(ask, hop, at, opened);
    }
    return { files, ...opened };
  };
  /**
   * Where a design of `name` in `owner`'s panel keeps its files: made again
   * under its name, the folder its source names (`before`'s), else a new
   * artifact's own, its id made now.
   */
  const designHome = ({ owner }: Making, name: string) => {
    const before = db.byName(owner.id, "component", name);
    const id = before?.id ?? crypto.randomUUID();
    const tree = (before && designOf(before)?.tree) ?? designTreeId(id);
    return { before, id, tree };
  };
  /**
   * Makes a design folder in `owner`'s panel (or makes the one of that
   * name again in place, picks kept): its `html` or `dir`, or each
   * direction's, kept under the artifact's folder (core `DESIGN_FOLDER`)
   * and served by the hub machine's stage over it, live (core stage.ts
   * `designOf`, agent stage-design.ts). A design with directions is a
   * folder each, a page each.
   */
  const createDesign = async (making: Making, input: ArtifactInput) => {
    const parts = designPartsOf(input);
    if (typeof parts === "string") {
      return problem(400, { code: "artifact-sheet-unfit", detail: parts });
    }
    const said = ctx.askedOf(input);
    if (said instanceof ElysiaStatus) {
      return said;
    }
    const files = designPlaces(parts).map(designPageAt);
    const directions = input.directions && designDirections(parts, files);
    const misfit = canvasProblem({ ...input, directions }, files);
    if (misfit) {
      return problem(400, { code: "artifact-sheet-unfit", detail: misfit });
    }
    // An owner's own create of one its maker's next version is held for opens that first (versions.ts `openNextFirst`).
    const unopened = await ctx.openNextFirst(making, "component", input.name);
    if (unopened) {
      return unopened;
    }
    const place = deps.places.reachedPlace(making.maker, input.at, "see");
    if (place instanceof ElysiaStatus) {
      return place;
    }
    const { before, id, tree } = designHome(making, input.name);
    const ask: DesignAsk = { name: input.name, tree, made: true };
    const written = await designWritten(
      ask,
      { caller: making.maker, place },
      parts
    );
    if (written instanceof ElysiaStatus) {
      // A folder made for this create alone goes with its refusal.
      if (!before) {
        deps.dropDesign(tree);
        store.remove(id);
      }
      return written;
    }
    const spec = {
      ...specOf(input.name, { ...input, directions }),
      ...withoutUndefined({ content: designContentOf(input.content) }),
      title: said.title,
    };
    const source = designSource(tree, written.opened, files, spec);
    const { row } = placeSheet(
      making,
      input.name,
      said,
      { machineId: written.machineId, source },
      id
    );
    stampMeta(row, null);
    writeStage(row, written.opened.state);
    deps.ensureBuild(row.id, "its folder was written");
    const shown = await handOver(making, before, row);
    if (!(shown.started || before)) {
      discard(row);
      return designMissed(
        ask,
        "show",
        `session ${shortId(making.owner.id)}'s panel`,
        openProblem(shown.stop, "artifact-sheet-unshown", shown.why)
      );
    }
    const made: Created = {
      ...createdOf(row, shown),
      stage: stageSaid(written.opened.state),
      errors: errorsSaid(written.opened.state.errors),
      hint: designHint(spec.content),
    };
    return made;
  };
  /**
   * Design folder `row` changed in place by its session (`artifact_update`
   * with html, dir or directions, and the canvas's own edges, groups or
   * dials beside them): its files written where its stage serves them, so
   * the person's open panel takes them by the stage's HMR, picks and pins
   * kept; its canvas's address moved only when its pages or spec did.
   * Answers its stage's state after its pages compiled.
   */
  const updateDesign = async (
    maker: Making["maker"],
    row: ArtifactRow,
    input: Pick<
      ArtifactInput,
      | "content"
      | "dials"
      | "dir"
      | "directions"
      | "edges"
      | "group"
      | "html"
      | "pick"
    >
  ) => {
    const design = designOf(row);
    if (!design) {
      return problem(409, {
        code: "artifact-design-not-design",
        detail: `${row.name} is a ${sheetOf(row) ? "live story's design graph" : row.kind}: html, dir and directions change a design folder.`,
      });
    }
    const parts = designPartsOf({ ...input, file: undefined });
    if (typeof parts === "string") {
      return problem(400, { code: "artifact-design-unfit", detail: parts });
    }
    const files = designPlaces(parts).map(designPageAt);
    const directions = input.directions && designDirections(parts, files);
    const spec = {
      ...specOf(row.name, {
        edges: input.edges ?? design.spec.edges,
        group: input.group ?? design.spec.group,
        dials: input.dials ?? design.spec.dials,
        directions,
        pick: input.pick ?? design.spec.pick,
      }),
      // A mark stands until one is sent again: "screen" takes it off.
      ...withoutUndefined({
        content:
          input.content === undefined
            ? design.spec.content
            : designContentOf(input.content),
      }),
      title: row.title,
    };
    const misfit = canvasProblem({ ...spec, directions }, files);
    if (misfit) {
      return problem(400, { code: "artifact-design-unfit", detail: misfit });
    }
    // A design's update reads its folders where its caller works.
    const place = deps.places.reachedPlace(maker, undefined, "see");
    if (place instanceof ElysiaStatus) {
      return place;
    }
    const written = await designWritten(
      { name: row.name, tree: design.tree, made: false },
      { caller: maker, place },
      parts
    );
    if (written instanceof ElysiaStatus) {
      return written;
    }
    deps.ensureBuild(row.id, "its folder was written");
    const source = designSource(design.tree, written.opened, files, spec);
    writeStage(row, written.opened.state);
    return {
      moved: !Bun.deepEquals(source, row.source),
      source,
      machineId: written.machineId,
      spec,
      state: written.opened.state,
    };
  };
  /**
   * `dials` refused with `code` where an `arg` dial can't draw on the
   * canvas of states files `sheet.files` (hub component.ts
   * `argDialsProblem`, against each file's sheet as its stage reads it,
   * docgen's props and all); a stage that can't read a file answers its
   * own refusal. Undefined when each draws or none is an `arg` dial.
   */
  const argDialsUnfit = async <Code extends string>(
    code: Code,
    sheet: Parameters<typeof sheetsRead>[0],
    opened: StageOpened,
    dials: readonly CanvasDial[] | undefined,
    named?: Record<string, string[]>
  ) => {
    if (!dials?.some((one) => "arg" in one.target)) {
      return;
    }
    const sheets = await sheetsRead(sheet, opened);
    if (sheets instanceof ElysiaStatus) {
      return sheets;
    }
    const unfit = argDialsProblem(dials, sheets, named);
    return unfit ? problem(400, { code, detail: unfit }) : undefined;
  };
  /**
   * `artifact_update`'s new dials on design graph `row` refused where an
   * `arg` dial names a prop a story's component doesn't take, or one of a
   * kind its type can't hold (core `argDialsProblem`); undefined when each
   * draws.
   */
  const argDialsRefused = async (
    row: ArtifactRow,
    dials: readonly CanvasDial[] | undefined
  ) => {
    const sheet = sheetOf(row);
    if (!(sheet && dials?.some((one) => "arg" in one.target))) {
      return;
    }
    const read = await stageRead(sheet);
    return "unreached" in read
      ? undefined
      : argDialsUnfit(
          "artifact-canvas-spec-unfit",
          sheet,
          read.opened,
          dials,
          sheet.spec.named
        );
  };
  /**
   * Sheet `row`'s stage opened on the workspace it was made in: the author's
   * working copy as it is now, the stage the person's panel shows; why it
   * can't be reached when it can't.
   */
  const stageRead = async (
    sheet: NonNullable<ReturnType<typeof sheetOf>>
  ): Promise<{ opened: StageOpened } | { unreached: StageUnreached }> => {
    try {
      const staged = await deps.stage(
        sheet.workspace,
        sheet.files[0],
        sheet.files
      );
      return staged instanceof ElysiaStatus
        ? { unreached: unreachedOf(staged) }
        : { opened: staged.opened };
    } catch (error) {
      return { unreached: unreachedOf(error) };
    }
  };
  /**
   * Each states file of design graph `sheet` with its sheet as its stage
   * reads it, in the canvas's order, `file` from the toolchain root: every
   * direction and section, the first file's already read (`opened`).
   */
  const sheetsRead = async (
    sheet: Pick<
      NonNullable<ReturnType<typeof sheetOf>>,
      "dir" | "files" | "workspace"
    >,
    opened: StageOpened
  ) => {
    const read: { file: string; sheet: SheetRead }[] = [];
    for (const file of sheet.files) {
      if (file === sheet.files[0]) {
        read.push({ file: relative(sheet.dir, file), sheet: opened.sheet });
        continue;
      }
      // Its stories alone: the first read answered every file's report.
      const staged = await deps.stage(sheet.workspace, file);
      if (staged instanceof ElysiaStatus) {
        return staged;
      }
      read.push({
        file: relative(sheet.dir, file),
        sheet: staged.opened.sheet,
      });
    }
    return read;
  };
  /**
   * Story `name` (`Story`, or `file:Story`) of design graph `row` and the
   * sheet of the states file that exports it, whichever direction or
   * section it is. Refused where no file exports it, or where the name
   * is a story of several.
   */
  const storyHeld = (
    row: ArtifactRow,
    sheets: { file: string; sheet: SheetRead }[],
    name: string
  ) => {
    const { file: named, story } = storyRefOf(name);
    const files = filesNamed(
      sheets.map((one) => one.file),
      named
    );
    const holders = sheets.flatMap((one) => {
      const found = one.sheet.stories.find((each) => each.name === story);
      return found && files.includes(one.file)
        ? [{ ...one, story: found }]
        : [];
    });
    const [holder] = holders;
    if (holders.length > 1) {
      return problem(409, {
        code: "artifact-state-ambiguous",
        detail: `${story} is a story of ${holders.length} states files on ${row.name}: name the one to read as file:Story, one of ${holders.map((one) => `${one.file}:${story}`).join(", ")}.`,
      });
    }
    if (!holder) {
      return problem(404, {
        code: "artifact-sheet-story-unknown",
        detail: `${row.name} has no story ${name}; its stories are ${sheets.map((one) => `${one.sheet.stories.map((each) => each.name).join(", ") || "none"} (${one.file})`).join("; ") || "none"}.`,
      });
    }
    return { sheet: holder.sheet, story: holder.story };
  };
  /**
   * A design graph as the session reads it (design graph §4): its
   * picks and pins, its stage, what the daemon's reader drew (each frame's
   * state, read again where the files changed since: `readerReport`), its
   * moves, its stories with the interactions they reach, the person's dials
   * and tuned motion; on asking, one story's args and code, one frame's
   * computed-style delta, a part of it, a strip of its motion, a picture. Read
   * afresh on the workspace it was made in, as its author works on it now: a
   * use that keeps the stage awake. Its stage, each section's problem and
   * its stories are that read's; a stage the read can't reach is said as
   * `unreached` (why), never a stale `live`. The person's panel is served
   * the same stage, live. Its owner's read when `ownersRead`.
   */
  /**
   * The findings of the last `layout` read of each frame, by its artifact
   * and the state it names: a later read with `since` says only what came
   * or went since it. Held while the hub runs; one read after a restart
   * says every finding again.
   */
  const layoutsRead = new Map<string, FindingSaid[]>();
  const readSheet = async (
    row: ArtifactRow,
    since: number | undefined,
    ownersRead: boolean,
    asked: ComponentReadAsk,
    /** Its asker's: a render or a picture the read asks is let go once it aborts. */
    signal: AbortSignal
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: a canvas's read joins its stage, its report, the person's picks and each optional ask in one answer
  ) => {
    if (designOf(row)) {
      if (asked.measure) {
        return problem(400, {
          code: "artifact-read-state-unfit",
          detail: measureWords.designFolder(row.name),
        });
      }
      return await readDesign(row, since, ownersRead);
    }
    const sheet = sheetOf(row);
    // A state in a direction named by its name, read by its key.
    const directed = asked.state
      ? stateDirected(asked.state, sheet?.spec)
      : undefined;
    if (typeof directed === "string") {
      return problem(400, {
        code: "artifact-read-state-unfit",
        detail: directed,
      });
    }
    const ask = directed ? { ...asked, state: directed } : asked;
    const reached = sheet ? await stageRead(sheet) : undefined;
    const opened = reached && "opened" in reached ? reached.opened : undefined;
    let report = opened?.report;
    /** The stage's problems, as of the report the answer says: a draw since the stage was opened may have met or mended one. */
    let errors = opened?.state.errors ?? [];
    let undrawn: SectionUndrawn[] = [];
    let plansUnread: true | undefined;
    let png: string | undefined;
    let layout: LayoutRead | undefined;
    let layoutBefore: FindingSaid[] | null | undefined;
    let measured: MeasureRead | undefined;
    let part: PartStood | undefined;
    let strip: StripRead | undefined;
    if (sheet) {
      const at: StageAt = sheet.workspace;
      // A story name two states files answer to reads no one frame: refused, before any draw, with the `file:Story` names to send.
      const ambiguous =
        report && ask.state && stateAmbiguity(report, ask.state.story);
      if (ambiguous) {
        return problem(409, {
          code: "artifact-state-ambiguous",
          detail: ambiguous,
        });
      }
      // A draw asked of a stage that answered: refused in its own words when it can't be made.
      // A measurement starts from a story: refused without one, naming the live story (the person's states file's first) to send.
      if (ask.measure && !ask.state) {
        return problem(400, {
          code: "artifact-read-state-unfit",
          detail: measureWords.noStory(
            report?.sections.find((one) => one.file === sheet.files[0])
              ?.frames[0]?.story ?? null
          ),
        });
      }
      if (
        opened &&
        (ask.render ||
          ask.png ||
          ask.layout ||
          ask.measure ||
          drawnFor(ask.state))
      ) {
        const rendered = await deps.stageRender(
          at,
          {
            files: sheet.files,
            ...directionsAsked(sheet.spec),
            ...(ask.state ? { state: ask.state } : {}),
            ...(ask.measure
              ? { measure: ask.measure }
              : {
                  ...(ask.png || ask.layout ? { png: true } : {}),
                  ...(ask.layout ? { layout: true } : {}),
                }),
          },
          signal
        );
        if (rendered instanceof ElysiaStatus) {
          return rendered;
        }
        ({ png, undrawn, plansUnread, layout, measured, part, strip } =
          rendered);
        errors = rendered.errors ?? errors;
        report = drawnHeld(row, rendered.report, viewAskedKey(ask));
        if (layout) {
          const frameKey = `${row.id}|${JSON.stringify(ask.state ?? null)}`;
          layoutBefore =
            since === undefined
              ? undefined
              : (layoutsRead.get(frameKey) ?? null);
          layoutsRead.set(frameKey, findingsSaid(layout));
        }
      } else if (opened) {
        // A plain read: the report as the reader drew it, the reader asked where it owes one.
        const read = await readerReport(row, at, sheet.files, opened, signal);
        if (read instanceof ElysiaStatus) {
          return read;
        }
        ({ errors, report, undrawn, plansUnread } = read);
      }
    }
    const stage = opened
      ? sheetState(row, { ...opened.state, errors })
      : undefined;
    const unreached =
      reached && "unreached" in reached ? reached.unreached : undefined;
    const base = ctx.read(row, since, ownersRead);
    const { dials, tuned, picked, layout: _layout, ...picks } = base.state;
    const spec = sheet?.spec;
    const turned = keptDialsOf(
      Object.hasOwn(base.state, "dials") ? dials.value : undefined,
      spec?.dials ?? []
    );
    const sheets = sheet && opened ? await sheetsRead(sheet, opened) : [];
    if (sheets instanceof ElysiaStatus) {
      return sheets;
    }
    const held = ask.story ? storyHeld(row, sheets, ask.story) : undefined;
    if (held instanceof ElysiaStatus) {
      return held;
    }
    const story = held?.story;
    const read: ComponentRead = {
      ...base,
      state: picks,
      ...(stage ? { stage: stageSaid(stage) } : {}),
      ...(unreached ? { unreached } : {}),
      errors: errorsSaid(stage?.errors ?? []),
      ...(report
        ? {
            render: renderSaid(
              report,
              undrawn,
              ask.state?.story,
              plansUnread,
              sheet?.spec
            ),
            moves: movesSaid(report, sheet?.spec),
            stories: sheets.flatMap((one) => storiesSaid(one.sheet, report)),
            ...(ask.state ? { frame: stateSaid(report, ask.state, spec) } : {}),
          }
        : {}),
      ...(opened ? { weight: opened.weight } : {}),
      ...(Object.keys(turned).length > 0 ? { dials: turned } : {}),
      ...(Object.hasOwn(base.state, "tuned") ? { tuned: tuned.value } : {}),
      ...directionsRead(spec, picked),
      ...(story && ask.detail === "story"
        ? {
            story: {
              name: story.name,
              args: story.args,
              code: story.code,
              meta: {
                args: held?.sheet.meta.args,
                code: held?.sheet.meta.code,
              },
            },
          }
        : {}),
      ...(ask.png || ask.layout || strip ? { png: png ?? null } : {}),
      ...(part ? { part } : {}),
      ...(strip ? { strip } : {}),
      ...(layout ? { layout } : {}),
      ...(layoutBefore === undefined ? {} : { layoutBefore }),
      ...(measured ? { measured } : {}),
      hint: READ_HINT,
    };
    return read;
  };
  /**
   * A design folder as the session reads it: the person's picks, pins,
   * dials and pick among its directions, and its stage as it stands after
   * its pages compiled on it (every compile error in `errors`); a stage it
   * can't reach said as `unreached`. A use that keeps the stage awake.
   */
  const readDesign = async (
    row: ArtifactRow,
    since: number | undefined,
    ownersRead: boolean
  ) => {
    const design = designOf(row);
    let state: StageState | undefined;
    let unreached: StageUnreached | undefined;
    if (design) {
      try {
        const opened = await deps.design(design.tree, design.files);
        if (opened instanceof ElysiaStatus) {
          unreached = unreachedOf(opened);
        } else {
          ({ state } = opened.opened);
          writeStage(row, state);
        }
      } catch (error) {
        unreached = unreachedOf(error);
      }
    }
    const base = ctx.read(row, since, ownersRead);
    // A folder's pages take no dials (component.ts `designDialsProblem`).
    const {
      dials: _dials,
      tuned,
      picked,
      layout: _layout,
      ...picks
    } = base.state;
    const read: ComponentRead = {
      ...base,
      state: picks,
      ...(state ? { stage: stageSaid(state) } : {}),
      ...(unreached ? { unreached } : {}),
      errors: errorsSaid(state?.errors ?? []),
      ...(Object.hasOwn(base.state, "tuned") ? { tuned: tuned.value } : {}),
      ...directionsRead(design?.spec, picked),
      hint: designHint(design?.spec.content),
    };
    return read;
  };
  /** A design system round on design graph `row`, asked by `requester`: what the ask did. */
  const askVerify = (requester: InstanceRow, row: ArtifactRow) => {
    const sheet = designOf(row) ? null : sheetOf(row);
    if (!sheet) {
      return Promise.resolve(
        problem(409, {
          code: "artifact-verify-not-sheet",
          detail: `${row.name} is a ${row.kind}: verify is a design graph's.`,
        })
      );
    }
    return deps.verify(requester, {
      id: row.id,
      kind: row.kind,
      name: row.name,
      projectId: row.projectId,
      workspaceId: sheet.workspace,
      files: sheet.files,
    });
  };

  /**
   * Design graph `row`'s state `state` as the panel's Compare stands it
   * beside the person's live drawing (core `ComparedStill`): drawn by the
   * stage's own render in the workspace machine's Chromium, at the live
   * drawing's width and scheme, with its parts read off it as it stands
   * posed. The person's browser draws the compared state from this alone,
   * never a second instance of the component. Refused in its own words
   * when it can't be drawn.
   */
  const comparedStill = async (
    row: ArtifactRow,
    state: StateAsk,
    /** Its asker's: the render is let go once it aborts (another state compared, Compare ended). */
    signal: AbortSignal
  ) => {
    const sheet = sheetOf(row);
    if (!sheet) {
      return problem(409, {
        code: "artifact-compare-unfit",
        detail: `${row.name} draws no states file to compare a state of.`,
      });
    }
    const rendered = await deps.stageRender(
      sheet.workspace,
      {
        files: sheet.files,
        ...directionsAsked(sheet.spec),
        state,
        png: true,
        parts: true,
      },
      signal
    );
    if (rendered instanceof ElysiaStatus) {
      return rendered;
    }
    const { png, parts, pictured } = rendered;
    if (!(png && parts && pictured)) {
      return problem(502, {
        code: "artifact-compare-undrawn",
        detail: `${row.name}'s state ${state.story} wasn't drawn to compare.`,
      });
    }
    return {
      png,
      parts,
      w: pictured.w,
      h: pictured.h,
      ...(pictured.start ? { start: pictured.start } : {}),
    } satisfies ComparedStill;
  };

  return {
    tellTune,
    traceTune,
    argDialsRefused,
    askVerify,
    comparedStill,
    componentHash,
    componentWritten,
    createDesign,
    createSheet,
    readSheet,
    shapesOf,
    updateDesign,
    writeSheet,
    writeStage,
  };
};
