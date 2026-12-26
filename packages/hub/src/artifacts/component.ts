/**
 * A design graph as the agent's tools speak of it (design graph
 * §4): what `artifact_create` and `artifact_update` take beyond its states
 * files (`edges`, `group`, `dials`), the canvas page's address on
 * the stage that carries them, and the bounded answers `artifact_create`,
 * `artifact_read` and `artifact_update` give, every one read from the render
 * report the canvas page posts (core `RenderReport`), never from the files
 * alone. Refusals name the valid shape and one example.
 */

import type { ArtifactPickAsked } from "@cawco/core/artifact-kinds";
import type { CanvasDial } from "@cawco/core/canvas-dial";
import { nameSlug } from "@cawco/core/name-slug";
import { answerShare, fitItems } from "@cawco/core/prompt-budget";
import {
  answersOf,
  type CanvasDirection,
  type CanvasEdge,
  type CanvasSpec,
  type DesignContent,
  type DrawnKept,
  directionKey,
  type FrameRender,
  fileSets,
  fileStoryRef,
  filesNamed,
  framesAlike,
  GRAPH_WIDTHS_SAID,
  type Interaction,
  namedKept,
  type PropKind,
  type PropMeta,
  type RenderReport,
  type RenderState,
  type SectionRender,
  type SectionUndrawn,
  type SheetRead,
  type SheetWeight,
  type StageError,
  type StageErrorKind,
  type StageState,
  stageErrorReason,
  statesEntryOf,
  storyRefOf,
} from "@cawco/core/stage";
import { cutShort } from "@cawco/core/words/helpers";
import { stageRenderWords } from "@cawco/core/words/stage-render";

/** What a design graph's create or update names beyond its files. */
export interface CanvasInput {
  dials?: CanvasDial[] | undefined;
  /** The directions of one design, as the agent names them (each file from its clone's root, as `file` does): arg values over its one states file, or states files of their own. */
  directions?: CanvasDirection[] | undefined;
  edges?: CanvasEdge[] | undefined;
  group?: Record<string, string> | undefined;
  /** Where the pick between its directions is made, or `none` where they are there to compare (core `ARTIFACT_PICKS_ASKED`); its spec keeps `none` alone. */
  pick?: ArtifactPickAsked | undefined;
}

/** An example call, quoted by every refusal of a design graph's shape: the live story the person operates, a state it needs, and a replay dial. */
export const COMPONENT_EXAMPLE =
  'artifact_create({ kind: "component", name: "pairing", title: "Pairing a phone", does: "judge", ask: "Judge pairing a phone: scan the code, approve it, and pin what reads wrong", file: ["src/lib/Pairing.stories.ts:Live", "src/lib/Pairing.stories.ts:Denied"], dials: [{ name: "again", label: "Play again", kind: "action", target: { arg: "again" } }] })';

/** An example of a design's directions as arg values over its one states file, quoted by the create's shape and its refusals. */
const ONE_FILE_EXAMPLE =
  'file: "src/lib/Tray.stories.ts:Live", directions: [{ name: "Family tray", line: "One thing per tray, replaced in place", args: { look: "family" } }, { name: "Status card", line: "One card whose words change", args: { look: "card" } }]';

/** What `artifact_create` takes, said whole when a body is malformed or names no `title`, `does` or `ask`. */
export const CREATE_SHAPE = `artifact_create takes kind, name (a slug, for tools and URLs), title (a few plain words that name it to the person), does (pick | judge | try | draw), ask (one line, what the person does here) and that kind's fields. A design graph: { kind: "component", name, title, does: "judge", ask, file, edges?, group?, dials?, directions?, pick? }; directions [{ name, line, args, recommended? }], two or more, recommended true on one at most, with pick ("quick" | "enlarged", or "none" for directions only to compare, none recommended): each direction the args it sets over every story of the one states file in file, so the graph flips between them in place (${ONE_FILE_EXAMPLE}); a direction that differs in code is a states file of its own instead, [{ file, name, line }], file then left out; a design folder, for work with no project behind it, a stack with no stage or a throwaway idea: { kind: "component", name, title, does: "judge", ask, html (one page) or dir (a folder: index.html at its top and anything it loads, React, Svelte or TypeScript with a package.json for its npm imports), content? ("document" | "chart" | "deck", each shown at its own size; a screen where it names none), directions? }, each direction { html or dir, name, line }, artifact_update with html, dir or directions changing it in place; edges [{ from: "Waiting", to: "Approved", label? }]; dials [{ name, kind: "number" | "color" | "select" | "toggle" | "text" | "action", label?, group?, min?, max?, step?, unit?, options?, target: { arg: "size" } }], each a bounded value a prop of the component takes or an action that replays the story; a product state is a story in file, a choice a direction, and a CSS value (a padding, a corner, a type size) is the person's to set with Tune. Example: ${COMPONENT_EXAMPLE}.`;

/** An example of the person's graph's named stories, quoted by their refusals. */
const NAMED_EXAMPLE =
  'file: ["src/lib/caw/CawSettings.stories.ts:Live", "src/lib/caw/RowQuiet.stories.ts:Before", "src/lib/caw/RowQuiet.stories.ts:After"]';

/** What the person's graph loads, said by each refusal of its named stories. */
const NAMED_RULE = `The person's graph loads the stories you name, each as path:Story (${NAMED_EXAMPLE}): the live story, each state the judgement needs that a press on it does not reach, a Before and an After, each direction's live story, in the order they step through them. A move from a named story (from: "<it>" and a play) comes with it. Your checklist of states stays on a graph of your own with reading: true, which loads whole files.`;

/**
 * A design graph's states entries (core `STATES_ENTRY`) read: each states
 * file as the agent named it, once, and on the person's graph (not
 * `reading`) the stories each names, in the order named; or why they
 * can't be taken.
 */
export function namedAsked(
  entries: readonly string[],
  reading: boolean
): { files: string[]; named: Record<string, string[]> } | string {
  const files: string[] = [];
  const named: Record<string, string[]> = {};
  for (const entry of entries) {
    const { file, story } = statesEntryOf(entry);
    if (reading && story) {
      return `Your reading (reading: true) loads each states file whole: name ${file} without :${story}.`;
    }
    if (!(reading || story)) {
      return `${file} names no story. ${NAMED_RULE}`;
    }
    if (story) {
      const stories = named[file] ?? [];
      named[file] = stories.includes(story) ? stories : [...stories, story];
    }
    if (!files.includes(file)) {
      files.push(file);
    }
  }
  return { files, named };
}

/**
 * Why the person's graph's named stories (`named`, by their states file as
 * the stage names it) can't open, read against the stage's report: a story
 * its file doesn't export; null when each is one, or the stage reads no
 * `froms` (one from before them).
 */
export function namedProblem(
  report: RenderReport,
  named: Readonly<Record<string, readonly string[]>>
): string | null {
  const { froms } = report;
  if (!froms) {
    return null;
  }
  for (const [file, stories] of Object.entries(named)) {
    const missing = stories.find((story) => !(`${file}:${story}` in froms));
    if (missing) {
      return `${file} exports no story ${missing}. ${NAMED_RULE}`;
    }
  }
  return null;
}

/**
 * `report` as the person's graph loads it (core `namedKept`): of each
 * states file `named` names, its named stories and their moves alone; a
 * file it names none of, whole.
 */
export function namedReport(
  report: RenderReport,
  named: Readonly<Record<string, readonly string[]>> | undefined
): RenderReport {
  if (!named || Object.keys(named).length === 0) {
    return report;
  }
  const froms = report.froms ?? {};
  /** Each states file's stories it loads, by its file: those `named` names of it, with their moves; every one of a file it names none of. */
  const keptOf = new Map(
    Object.entries(named).map(([file, stories]) => {
      const all = Object.entries(froms).flatMap(([ref, from]) => {
        const one = storyRefOf(ref);
        return one.file === file ? [{ name: one.story, from }] : [];
      });
      // A stage from before `froms` reads none: the named stories alone.
      const read =
        all.length > 0 ? all : stories.map((name) => ({ name, from: null }));
      return [file, new Set(namedKept(read, stories).map((one) => one.name))];
    })
  );
  const kept = (ref: string): boolean => {
    const { file, story } = storyRefOf(ref);
    const keep = file === undefined ? undefined : keptOf.get(file);
    return keep === undefined || keep.has(story);
  };
  return {
    ...report,
    sections: report.sections.map((section) => {
      const keep = (story: string) => kept(`${section.file}:${story}`);
      return {
        ...section,
        frames: section.frames.filter((frame) => keep(frame.story)),
        moves: section.moves.filter((move) => keep(move.from) && keep(move.to)),
      };
    }),
    unnamed: report.unnamed.filter(kept),
    ...(report.widthOnly
      ? {
          widthOnly: report.widthOnly
            .map((group) => group.filter(kept))
            .filter((group) => group.length > 1),
        }
      : {}),
    ...(report.codeNamed
      ? { codeNamed: report.codeNamed.filter((one) => kept(one.story)) }
      : {}),
  };
}

/** An example of directions that differ in code, each a states file of its own, quoted by their refusals. */
const DIRECTIONS_EXAMPLE =
  'directions: [{ file: "src/lib/TrayFamily.stories.ts:Live", name: "Family tray", line: "One thing per tray, replaced in place" }, { file: "src/lib/TrayCard.stories.ts:Live", name: "Status card", line: "One card whose words change" }]';

/** An example of a design whose directions are the answers of its one live story, quoted by their refusals. */
const ANSWERS_EXAMPLE =
  'file: "src/lib/DensityPick.stories.ts:Live", directions: [{ answer: "compact", name: "Compact", line: "Rows 28px tall" }, { answer: "roomy", name: "Roomy", line: "Rows 40px tall" }]';

/** Why directions that name an `answer` can't be taken; null when they can, or none names one. */
function answersProblem(directions: readonly CanvasDirection[]): string | null {
  const answering = directions.filter((one) => one.answer !== undefined);
  if (answering.length === 0) {
    return null;
  }
  if (
    answering.length < directions.length ||
    directions.some((one) => one.args) ||
    new Set(directions.map((one) => one.file)).size > 1
  ) {
    return `A design whose choice stands inside one live story names an answer on every direction, each of that one story, with no args. Example: ${ANSWERS_EXAMPLE}.`;
  }
  return new Set(answering.map((one) => one.answer)).size < answering.length
    ? `Two directions name the same answer: each is a value of its own. Example: ${ANSWERS_EXAMPLE}.`
    : null;
}

/** Why more than one of `directions` can't be recommended, naming them; null while one at most is. */
function recommendedTwice(
  directions: readonly Pick<CanvasDirection, "name" | "recommended">[]
): string | null {
  const named = directions.filter((one) => one.recommended);
  return named.length > 1
    ? `${named.map((one) => `“${one.name}”`).join(" and ")} are each recommended, and a design recommends one direction at most: keep \`recommended: true\` on the one you recommend, leave it off the others, and send the call again.`
    : null;
}

/** An example of directions there to compare, quoted by their refusals. */
const COMPARED_EXAMPLE =
  'pick: "none", directions: [{ name: "Before", line: "As it ships today", args: { look: "today" } }, { name: "New", line: "One line per row", args: { look: "lines" } }]';

/** Why `directions` can't stand with nothing asked between them (`pick: "none"`); null when they can. */
function comparedProblem(
  directions: readonly CanvasDirection[] | undefined
): string | null {
  if (!directions || directions.length < 2) {
    return `pick: "none" says a design's directions are there to compare, and this one has no two directions: leave pick out. Example: ${COMPARED_EXAMPLE}.`;
  }
  const recommended = directions.find((one) => one.recommended);
  if (recommended) {
    return `“${recommended.name}” is recommended, and pick: "none" asks for no pick, so there is nothing to recommend it for: leave recommended off, or leave pick: "none" out and ask for the pick. Example: ${COMPARED_EXAMPLE}.`;
  }
  return answersOf(directions).length > 0
    ? `An answer is how the person picks a direction, and pick: "none" asks for no pick: set args on each direction instead. Example: ${COMPARED_EXAMPLE}.`
    : null;
}

/** Why a design's directions can't be taken, among the canvas's states files `files` (as the agent named them, each without its story); null when they can. */
function directionsProblem(
  directions: readonly CanvasDirection[],
  files: readonly string[] | undefined
): string | null {
  if (directions.length === 1) {
    return `A design graph's directions are two or more of one design: one alone is the design, given as file. Example: ${ONE_FILE_EXAMPLE}.`;
  }
  const names = new Set(directions.map((one) => one.name.trim()));
  if (names.size < directions.length) {
    return `Each direction has a name of its own. Example: ${ONE_FILE_EXAMPLE}.`;
  }
  const twice = recommendedTwice(directions);
  if (twice) {
    return twice;
  }
  const answers = answersProblem(directions);
  if (answers) {
    return answers;
  }
  const shared = directions.filter(
    (one) =>
      one.answer === undefined &&
      !one.args &&
      directions.some((other) => other !== one && other.file === one.file)
  );
  if (shared.length > 0) {
    return `${shared.map((one) => one.name).join(", ")} share a states file with another direction and set no args. A story is a state, which every direction draws: give each direction of one states file the args it sets over its stories. Example: ${ONE_FILE_EXAMPLE}.`;
  }
  const keys = new Set(directions.map(directionKey));
  if (keys.size < directions.length) {
    return `Two directions set the same args over one states file: each sets args of its own. Example: ${ONE_FILE_EXAMPLE}.`;
  }
  const outside = files
    ? directions.filter((one) => !files.includes(one.file))
    : [];
  if (outside.length > 0) {
    return `Each direction is one of file: ${outside.map((one) => one.file).join(", ")} ${outside.length === 1 ? "is" : "are"} not. Leave file out to take the directions' files, as directions that differ in code name them: ${DIRECTIONS_EXAMPLE}.`;
  }
  return null;
}

/** Why a canvas's edges, groups, dials or directions can't be taken, one sentence with the shape; null when they can. `files`: the states files they stand among, as the agent named them. */
export function canvasProblem(
  input: CanvasInput,
  files?: readonly string[]
): string | null {
  if (input.directions?.length) {
    const misfit = directionsProblem(input.directions, files);
    if (misfit) {
      return misfit;
    }
  }
  const compared =
    input.pick === "none" ? comparedProblem(input.directions) : null;
  if (compared) {
    return compared;
  }
  for (const dial of input.dials ?? []) {
    const { target } = dial;
    if (!(typeof target.arg === "string" && target.arg.length > 0)) {
      return `Dial ${dial.name}'s target is a story arg the component takes as a prop, re-rendered in place: { arg: "density" }. A CSS value (a padding, a corner, a type size) is the person's to set with Tune. Example: { name: "density", kind: "number", min: 0, max: 2, step: 1, target: { arg: "density" } }.`;
    }
    if (dial.kind === "select" && !dial.options?.length) {
      return `Dial ${dial.name} is a select: it takes options, like ["sm", "md", "lg"].`;
    }
  }
  return null;
}

/**
 * Why a change `input` to a design's spec `held` can't be taken: what it
 * names ({@link canvasProblem}), or directions that can't stand compared,
 * whichever of the two it changes ({@link comparedProblem}); null when it can.
 */
export const canvasChangeProblem = (
  held: CanvasSpec,
  input: CanvasInput,
  files: readonly string[]
): string | null =>
  canvasProblem({ ...input, pick: undefined }, files) ??
  ((input.pick ?? held.pick) === "none"
    ? comparedProblem(input.directions ?? held.directions)
    : null);

/** The prop kinds a dial of each kind sets a value of, beside `other`, a type docgen can't name, which any dial may set. */
const DIAL_PROP_KINDS: Record<CanvasDial["kind"], readonly PropKind[]> = {
  number: ["number"],
  action: ["number"],
  toggle: ["boolean"],
  select: ["enum", "string", "token-color", "token-size", "token-font"],
  text: ["string", "token-color", "token-size", "token-font"],
  color: ["string", "token-color"],
};

/** A prop's type as written that holds a number (`number`, `string | number`). */
const NUMBER_TYPE = /\bnumber\b/u;

/** A prop as a refusal names it: its name and its type as written. */
const propSaid = (prop: PropMeta) => `${prop.name} (${prop.type.raw})`;

/**
 * Why `dial` can't set `prop`, or null when it can: its kind's value is
 * one the prop's type holds ({@link DIAL_PROP_KINDS}; a number dial over a
 * union naming `number`, a select whose options are all the prop's own).
 */
function dialPropMisfit(dial: CanvasDial, prop: PropMeta): string | null {
  const { name: kind, raw } = prop.type;
  if (kind === "other") {
    return null;
  }
  const numeric = dial.kind === "number" || dial.kind === "action";
  if (numeric && NUMBER_TYPE.test(raw)) {
    return null;
  }
  if (kind === "enum") {
    const held = (prop.options ?? []).map(String);
    if (
      numeric &&
      held.length > 0 &&
      held.every((one) => Number.isFinite(Number(one)))
    ) {
      return null;
    }
    if (dial.kind === "select") {
      const outside = (dial.options ?? []).filter((one) => !held.includes(one));
      return outside.length === 0
        ? null
        : `its options ${outside.join(", ")} are none of ${prop.name}'s values: ${held.join(", ")}`;
    }
  }
  return DIAL_PROP_KINDS[dial.kind].includes(kind)
    ? null
    : `a ${dial.kind} dial sets a value ${propSaid(prop)} can't hold${kind === "enum" ? `; a select over ${(prop.options ?? []).map(String).join(", ")} sets it` : ""}`;
}

/**
 * Why an `arg` dial of `dials` can't draw on the canvas whose states files
 * read as `sheets` (each keyed by its file from the toolchain root), or
 * null when each can: every story the canvas loads (its `named` stories
 * of a file, else them all) mounts a component that takes the dial's arg
 * as a prop of a type its kind sets (docgen's props, core `ComponentDoc`),
 * or sets the arg itself in its file (a `render` that takes it). A story
 * whose component or args the stage can't read, or whose component's
 * props it can't, is left to the drawing. Names the dial, the story, the
 * component and the props it could name.
 */
export function argDialsProblem(
  dials: readonly CanvasDial[],
  sheets: readonly { file: string; sheet: SheetRead }[],
  named?: Record<string, string[]>
): string | null {
  const args = dials.filter(
    (one): one is CanvasDial & { target: { arg: string } } =>
      "arg" in one.target
  );
  if (args.length === 0) {
    return null;
  }
  const problems: string[] = [];
  for (const dial of args) {
    const { arg } = dial.target;
    for (const { file, sheet } of sheets) {
      const loads = named?.[file];
      const stories = sheet.stories.filter(
        (one) =>
          one.readOnly?.read !== false &&
          (loads === undefined || loads.includes(one.name))
      );
      const said = stories.flatMap((story) => {
        if (fileSets(arg, story, sheet.meta)) {
          return [];
        }
        const component = story.component ?? sheet.meta.component;
        const doc = sheet.components.find((one) => one.file === component);
        if (!doc || doc.types === "unknown") {
          return [];
        }
        const prop = doc.props.find((one) => one.name === arg);
        if (!prop) {
          return [
            `Dial ${dial.name} sets arg ${arg}, which ${doc.name} (${doc.file}), drawn by story ${file}:${story.name}, does not take. Its props: ${doc.props.map(propSaid).join(", ") || "none"}.`,
          ];
        }
        const misfit = dialPropMisfit(dial, prop);
        return misfit
          ? [
              `Dial ${dial.name} can't set ${doc.name}'s ${arg}, drawn by story ${file}:${story.name}: ${misfit}.`,
            ]
          : [];
      });
      // One story says it for every story of the file that draws the same component.
      if (said[0]) {
        problems.push(said[0]);
        break;
      }
    }
  }
  return problems.length > 0
    ? `${problems.join(" ")} An arg dial sets its arg on every story the graph loads, so each one's component takes it: target one of the props named.`
    : null;
}

/**
 * One direction of a design as a create names it: the args it sets over
 * the design's one states file, the value its one live story answers with,
 * or a states file of its own (a live story's design); or its page (a design folder's): `html`, or `dir`, a
 * folder on the session's machine holding index.html and what it loads.
 */
export interface DirectionInput {
  answer?: string | undefined;
  args?: Record<string, unknown> | undefined;
  dir?: string | undefined;
  file?: string | undefined;
  html?: string | undefined;
  line: string;
  name: string;
  recommended?: boolean | undefined;
}

/** A design graph's edges, groups, dials or directions as `artifact_update` names them: each direction as the agent wrote it ({@link storyDirectionsOf}). */
export type CanvasAsked = Omit<CanvasInput, "directions"> & {
  directions?: DirectionInput[] | undefined;
};

/** Whether a design graph's create names a design folder (`html`, `dir`, or a direction's) instead of states files (core stage.ts `designOf`). */
export const pagesAsked = (input: {
  dir?: string | undefined;
  directions?: readonly DirectionInput[] | undefined;
  html?: string | undefined;
}): boolean =>
  input.html !== undefined ||
  input.dir !== undefined ||
  (input.directions ?? []).some(
    (one) => one.html !== undefined || one.dir !== undefined
  );

/** An example of a design folder, quoted by its refusals. */
const DESIGN_EXAMPLE =
  'artifact_create({ kind: "component", name: "inbox-empty", title: "An empty inbox", does: "judge", ask: "Judge the empty inbox at each width and pin what reads wrong", dir: "/tmp/inbox" })';

/** A design folder's directions example, quoted by their refusals. */
const DESIGN_DIRECTIONS_EXAMPLE =
  'directions: [{ html: "<!doctype html>…", name: "Quiet list", line: "Every thread a row" }, { dir: "/tmp/mockups/cards", name: "Cards", line: "Each thread a card" }]';

/** One part of a design folder: what it is made from, its name and line as a direction's. */
export interface DesignPartAsked {
  from: { html: string } | { dir: string };
  line?: string;
  name?: string;
  recommended?: boolean;
}

/** Why a design folder can't take `dials`: a dial sets an arg, and a page has none; null when it names none. */
export function designDialsProblem(
  dials: readonly CanvasDial[]
): string | null {
  return dials.length > 0
    ? `A design folder's pages have no props, so dial ${dials.map((one) => one.name).join(", ")} has no arg to set. Show a live story of the component to dial its props; the person tunes a page's values by clicking them with Tune.`
    : null;
}

/**
 * A design folder's parts as a create or update names them: its `html` or
 * `dir`, or each direction's; or why they can't be taken, one sentence with
 * the shape.
 */
export function designPartsOf(input: {
  dials?: readonly CanvasDial[] | undefined;
  dir?: string | undefined;
  directions?: readonly DirectionInput[] | undefined;
  file?: string | string[] | undefined;
  html?: string | undefined;
}): DesignPartAsked[] | string {
  if (input.file !== undefined) {
    return `A design graph shows live stories (file) or a design folder (html, dir, or each direction's), never both. Example: ${DESIGN_EXAMPLE}.`;
  }
  const dialed = designDialsProblem(input.dials ?? []);
  if (dialed) {
    return dialed;
  }
  const directions = input.directions ?? [];
  if (directions.length === 0) {
    if (input.html !== undefined && input.dir !== undefined) {
      return "A design folder takes one of html or dir.";
    }
    return [
      {
        from:
          input.html === undefined
            ? { dir: input.dir ?? "" }
            : { html: input.html },
      },
    ];
  }
  if (input.html !== undefined || input.dir !== undefined) {
    return `A design with directions takes each one's page on its direction: leave html and dir out. Example: ${DESIGN_DIRECTIONS_EXAMPLE}.`;
  }
  if (directions.length === 1) {
    return `A design's directions are two or more of one design: one alone is the design, given as html or dir. Example: ${DESIGN_DIRECTIONS_EXAMPLE}.`;
  }
  const names = new Set(directions.map((one) => one.name.trim()));
  const unpaged = directions.filter(
    (one) =>
      one.file !== undefined ||
      one.args !== undefined ||
      (one.html === undefined) === (one.dir === undefined)
  );
  if (names.size < directions.length || unpaged.length > 0) {
    return `Each direction of a design folder has a name of its own and its page: html, or dir holding index.html. Example: ${DESIGN_DIRECTIONS_EXAMPLE}.`;
  }
  return directions.map((one) => ({
    from: one.html === undefined ? { dir: one.dir ?? "" } : { html: one.html },
    name: one.name,
    line: one.line,
    ...(one.recommended ? { recommended: true } : {}),
  }));
}

/**
 * Where each part of a design folder stands in it: one alone at its top,
 * each direction in a folder of its own named by its name as a slug, each
 * once. Each part's page is its folder's index.html.
 */
export const designPlaces = (parts: readonly DesignPartAsked[]): string[] => {
  if (parts.length === 1 && parts[0]?.name === undefined) {
    return [""];
  }
  const taken = new Set<string>();
  return parts.map((part, at) => {
    const base = nameSlug(part.name ?? "") || `direction-${at + 1}`;
    let slug = base;
    for (let n = 2; taken.has(slug); n += 1) {
      slug = `${base}-${n}`;
    }
    taken.add(slug);
    return slug;
  });
};

/** A design part's page at place `place` ({@link designPlaces}): its index.html. */
export const designPageAt = (place: string): string =>
  place ? `${place}/index.html` : "index.html";

/**
 * A live story's design's directions as its canvas takes them, each
 * naming its states file: one that sets args or an answer and names none takes the
 * design's one states file (`file`, the create's own); or why one names
 * none.
 */
export function storyDirectionsOf(
  directions: readonly DirectionInput[] | undefined,
  file: string | readonly string[] | undefined
): CanvasDirection[] | undefined | string {
  if (directions === undefined) {
    return;
  }
  const asked = [file ?? []].flat();
  const sheets = [...new Set(asked.map((one) => statesEntryOf(one).file))];
  const taken: CanvasDirection[] = [];
  for (const one of directions) {
    const own =
      one.file ??
      (one.args || one.answer !== undefined ? sheets[0] : undefined);
    if (own === undefined) {
      return `Each direction of a design sets args over its one states file: { name, line, args }, with file naming that states file. Example: ${ONE_FILE_EXAMPLE}.`;
    }
    if (one.file === undefined && sheets.length > 1) {
      return `A direction that sets args or an answer and names no file takes the design's one states file, and file names ${sheets.length}: ${sheets.join(", ")}. Name each direction's file. Example: ${ONE_FILE_EXAMPLE}.`;
    }
    taken.push({
      file: own,
      name: one.name,
      line: one.line,
      ...(one.answer === undefined ? {} : { answer: one.answer }),
      ...(one.args ? { args: one.args } : {}),
      ...(one.recommended ? { recommended: true } : {}),
    });
  }
  return taken;
}

/** What a design folder's create answers beside its link: what the person can do there, and its next reads. */
export const designHint = (content: DesignContent | undefined): string =>
  `The design graph shows ${content ? `this ${content} at the panel's own width, in the person's scheme,` : `each page at ${GRAPH_WIDTHS_SAID} wide, light and dark,`} with the person's pins, served by Vite. artifact_update({ id, html | dir | directions }) changes it in place, and the open panel takes the change by hot reload, picks and pins kept; \`errors\` names each compile error, which the page shows too. artifact_read({ id }) answers their pins and pick, and png: true adds its picture. artifact_browse({ id }) opens it in your browser tool.`;

/** The canvas's spec its page is given: its name, edges, groups, dials and directions (each its states file as the stage names it). */
export const specOf = (name: string, input: CanvasInput): CanvasSpec => ({
  name,
  ...(input.edges?.length ? { edges: input.edges } : {}),
  ...(input.group && Object.keys(input.group).length > 0
    ? { group: input.group }
    : {}),
  ...(input.dials?.length ? { dials: input.dials } : {}),
  ...(input.directions?.length ? { directions: input.directions } : {}),
  ...(input.directions?.length && input.pick === "none"
    ? { pick: input.pick }
    : {}),
});

/**
 * The directions with each file as the stage names it (from the toolchain
 * root, `staged`), where the agent named it from its clone's root
 * (`asked`, in the same order): the file that ends the same.
 */
export const directionsStaged = (
  directions: readonly CanvasDirection[],
  asked: readonly string[],
  staged: readonly string[]
): CanvasDirection[] =>
  directions.map((one) => {
    const at = asked.indexOf(one.file);
    const same = staged[at];
    const file =
      same !== undefined && (one.file === same || one.file.endsWith(`/${same}`))
        ? same
        : (staged.find(
            (each) => one.file === each || one.file.endsWith(`/${each}`)
          ) ?? one.file);
    return { ...one, file };
  });

/** The direction `key` names in `spec` ({@link directionKey}: the person's pick, a frame's direction); none where the canvas has no directions. */
export const directionOf = (
  spec: CanvasSpec | undefined,
  key: string | undefined
): CanvasDirection | undefined =>
  key === undefined
    ? undefined
    : spec?.directions?.find((one) => directionKey(one) === key);

/** A frame with the states file of the section that drew it. */
interface FrameHeld {
  file: string;
  frame: FrameRender;
}

/** What names a frame of states file `file` in an answer: its direction's name (the frame's own, where the directions are arg values), else the file. */
const directionNamed = (
  spec: CanvasSpec | undefined,
  file: string,
  direction: string | undefined
): string => directionOf(spec, direction ?? file)?.name ?? file;

/**
 * The room an answer gives its list of frames, half of what Claude Code
 * passes on of a tool's answer (core prompt-budget.ts `TOOL_ANSWER_CHARS`):
 * past the whole it writes the answer to a file, its errors and moves with
 * it. The frames that don't fit are counted, with how to read one.
 */
const FRAMES_ROOM = answerShare(30_000);

/** How much of a frame's body a reading walked, when it was not all. */
const elementsSaid = (frame: FrameRender) =>
  frame.elements
    ? {
        elements: stageRenderWords.elementsRead(
          frame.elements.read,
          frame.elements.of
        ),
      }
    : {};

/** One frame as an answer lists it: never its args, its delta or its chain. */
const frameLine = (
  { frame, file }: FrameHeld,
  spec: CanvasSpec | undefined
) => ({
  story: frame.story,
  direction: directionNamed(spec, file, frame.direction),
  label: frame.label,
  form: frame.form,
  interaction: frame.interaction,
  scheme: frame.scheme,
  width: frame.width,
  state: frame.state,
  box: { w: frame.box.w, h: frame.box.h },
  ...elementsSaid(frame),
  ...(frame.error ? { error: frame.error } : {}),
});

/** The sections of `report` holding story `name` (`Story`, or `file:Story`, core `filesNamed`). */
const holdersIn = (report: RenderReport, name: string): SectionRender[] => {
  const { file, story } = storyRefOf(name);
  const files = filesNamed(
    report.sections.map((section) => section.file),
    file
  );
  return report.sections.filter(
    (section) =>
      files.includes(section.file) &&
      section.frames.some((frame) => frame.story === story)
  );
};

/**
 * The frames a read lists, as many as {@link FRAMES_ROOM} holds: a state
 * read's from the asked state (`Story`, or `file:Story`) on, in the section that
 * holds it; any other read's every section's, in the canvas's order. With
 * the words for what was left out, when anything was.
 */
function framesListed(
  report: RenderReport,
  state: string | undefined,
  spec: CanvasSpec | undefined
): { cut?: string; listed: ReturnType<typeof frameLine>[] } {
  const story = state ? storyRefOf(state).story : undefined;
  const holder = state ? holdersIn(report, state)[0] : undefined;
  if (holder) {
    const from = holder.frames.findIndex((frame) => frame.story === story);
    const listed = fitItems(
      holder.frames
        .slice(from)
        .map((frame) => frameLine({ file: holder.file, frame }, spec)),
      FRAMES_ROOM
    );
    return listed.length < holder.frames.length
      ? {
          listed,
          cut: `${listed.length} of ${holder.frames.length} frames of ${holder.file} listed, from ${story} on: read another with state: { story, interaction }.`,
        }
      : { listed };
  }
  const frames = report.sections.flatMap((section) =>
    section.frames.map((frame) =>
      frameLine({ file: section.file, frame }, spec)
    )
  );
  const listed = fitItems(frames, FRAMES_ROOM);
  return frames.length > listed.length
    ? {
        listed,
        cut: `${listed.length} of ${frames.length} frames listed: read one with state: { story, interaction }.`,
      }
    : { listed };
}

/**
 * The states files of `report` a browser is drawing now whose frames are
 * all `unseen`: no draw of them as they stand yet, one within moments. A
 * read waits on them a moment, and says those that outlast it.
 */
const drawingUnseen = (report: RenderReport): string[] =>
  report.sections
    .filter(
      (section) =>
        report.drawing?.includes(section.file) &&
        section.frames.every((frame) => frame.state === "unseen")
    )
    .map((section) => section.file);

/** The states files of `report` no browser drew as they stand and none is drawing: every frame `unseen`, no draw held. */
const unopenedOf = (report: RenderReport, drawing: readonly string[]) =>
  report.sections
    .filter(
      (section) =>
        !(section.drawn || drawing.includes(section.file)) &&
        section.frames.length > 0 &&
        section.frames.every((frame) => frame.state === "unseen")
    )
    .map((section) => section.file);

/** A render report as an answer says it: who drew, each section's frames (bounded; a state read's from that state, in its section), the unnamed stories, the stories that differ only by width, the labels that say code and the frames that look alike, what failed, the sections a browser is still drawing, and the sections the read's render did not draw. */
export function renderSaid(
  report: RenderReport,
  undrawn: readonly SectionUndrawn[] = [],
  state?: string,
  plansUnread?: true,
  spec?: CanvasSpec
) {
  const { listed, cut } = framesListed(report, state, spec);
  const drawing = drawingUnseen(report);
  const unopened = unopenedOf(report, report.drawing ?? []);
  const alike = framesAlike(report.sections);
  return {
    by: report.by,
    at: report.at,
    sections: report.sections.map((section) => ({
      file: section.file,
      title: section.title,
      frames: section.frames.length,
      ...(section.notForced.length > 0 ? { notForced: section.notForced } : {}),
    })),
    frames: listed,
    ...(cut ? { cut } : {}),
    unnamed: report.unnamed,
    ...(report.widthOnly?.length ? { widthOnly: report.widthOnly } : {}),
    ...(report.codeNamed?.length ? { codeNamed: report.codeNamed } : {}),
    ...(alike.length > 0 ? { alike } : {}),
    ...(report.page.errors.length > 0
      ? { pageErrors: report.page.errors }
      : {}),
    ...(drawing.length > 0
      ? { drawing: stageRenderWords.drawing(drawing) }
      : {}),
    ...(unopened.length > 0
      ? { unopened: stageRenderWords.unopened(unopened) }
      : {}),
    ...(undrawn.length > 0 ? { undrawn } : {}),
    ...(plansUnread && undrawn.length > 0 ? { plansUnread } : {}),
  };
}

/** The moves a report read: each flow move's animations, as the timeline lists them. */
export const movesSaid = (report: RenderReport, spec: CanvasSpec | undefined) =>
  report.sections.flatMap((section) =>
    section.moves.map((move) => ({
      from: move.from,
      to: move.to,
      ...(move.direction === undefined
        ? {}
        : { direction: directionNamed(spec, section.file, move.direction) }),
      animations: move.animations.map((one) => ({
        target: one.target,
        property: one.property,
        duration: one.duration,
        delay: one.delay,
        easing: one.easing,
      })),
      ...(move.stillRunning
        ? { unsettled: stageRenderWords.moveUnsettled(move.stillRunning) }
        : {}),
      ...(move.error ? { error: move.error } : {}),
    }))
  );

/** Each story with the interactions a browser drew it in and the args it sets of its own. */
export const storiesSaid = (
  sheet: SheetRead | undefined,
  report: RenderReport
) =>
  (sheet?.stories ?? []).map((story) => {
    const frames = report.sections
      .flatMap((section) => section.frames)
      .filter((frame) => frame.story === story.name);
    return {
      name: story.name,
      label: story.label,
      interactions: [...new Set(frames.map((frame) => frame.interaction))],
      argsChanged: [...Object.keys(story.args), ...Object.keys(story.code)],
      ...(story.from && story.play ? { from: story.from } : {}),
    };
  });

/** A frame a read asks for (core `RenderState`): its story, interaction and (optionally) how it is drawn, its direction by its key (a direction set by its args), the part of it and the strip of its motion. */
export type StateAsk = RenderState;

/** Whether a read of `state` is drawn for it, whatever else it asks: a part, a strip or a reduced motion is read off a page of its own, never off the last draw. */
export const drawnFor = (state: StateAsk | undefined): boolean =>
  state?.part !== undefined ||
  state?.strip !== undefined ||
  state?.reducedMotion === true;

/**
 * `state` with its direction as the design names it (its name, or its key)
 * read as the stage draws it: a direction set by its args by its key; a
 * direction that is a states file of its own as its story in that file
 * (`file:Story`), no direction left. Or why it names none of the design's
 * directions, naming each.
 */
export const stateDirected = (
  state: StateAsk,
  spec: CanvasSpec | undefined
): StateAsk | string => {
  if (state.direction === undefined) {
    return state;
  }
  const directions = spec?.directions ?? [];
  const named = directions.find(
    (one) =>
      one.name === state.direction || directionKey(one) === state.direction
  );
  if (!named) {
    return `${state.direction} is no direction of this design: its directions are ${directions.map((one) => one.name).join(", ") || "none"}.`;
  }
  if (named.args) {
    return { ...state, direction: directionKey(named) };
  }
  const { file, story } = storyRefOf(state.story);
  if (filesNamed([named.file], file).length === 0) {
    return `${state.story} names ${file}, and direction ${named.name} is ${named.file}: send story ${story} with it.`;
  }
  const { direction: _drawnAsItsFile, ...rest } = state;
  return { ...rest, story: fileStoryRef(named.file, story) };
};

/**
 * Why `report` can't answer a state read of story `name`: a name two or
 * more of its states files answer to, in the words that name each
 * `file:Story` to send instead; null when it names one.
 */
export const stateAmbiguity = (
  report: RenderReport,
  name: string
): string | null => {
  const holders = holdersIn(report, name);
  return holders.length > 1
    ? stageRenderWords.storyInSeveral(
        storyRefOf(name).story,
        holders.map((section) => section.file)
      )
    : null;
};

/**
 * Why no frame of `drawn` (the story's, as the report has them drawn)
 * answers `ask`: the interactions drawn at the width, scheme and direction
 * it names, where any is; else each width, scheme and direction the story
 * is drawn at.
 */
const unmatchedSaid = (
  drawn: readonly FrameHeld[],
  ask: StateAsk,
  interaction: Interaction,
  spec: CanvasSpec | undefined
): string => {
  if (drawn.length === 0) {
    return stageRenderWords.storyUndrawn(ask.story);
  }
  const here = drawn.filter(({ frame }) => standsAt(frame, ask));
  return here.length > 0
    ? stageRenderWords.interactionUnreached(ask.story, interaction, [
        ...new Set(here.map(({ frame }) => frame.interaction)),
      ])
    : stageRenderWords.placeUndrawn(ask.story, [
        ...new Set(
          drawn.map(({ frame, file }) =>
            stageRenderWords.drawnAt(
              frame.width,
              frame.scheme,
              frame.direction === undefined
                ? null
                : directionNamed(spec, file, frame.direction)
            )
          )
        ),
      ]);
};

/** Whether `frame` is drawn at the width, scheme and direction `ask` names: any, where it names none. */
const standsAt = (frame: FrameRender, ask: StateAsk): boolean =>
  (!ask.direction || frame.direction === ask.direction) &&
  (!ask.scheme || frame.scheme === ask.scheme) &&
  (!ask.width || frame.width === ask.width);

/** One frame's computed-style delta from rest, the transitions it fires, where its elements are written, and its parts. */
export function stateSaid(
  report: RenderReport,
  ask: StateAsk,
  spec: CanvasSpec | undefined
) {
  const interaction = ask.interaction ?? "rest";
  const { story } = storyRefOf(ask.story);
  const held = holdersIn(report, ask.story).flatMap((section) =>
    section.frames
      .filter((one) => one.story === story)
      .map((one): FrameHeld => ({ frame: one, file: section.file }))
  );
  const frame = held.find(
    (one) => one.frame.interaction === interaction && standsAt(one.frame, ask)
  )?.frame;
  if (!frame) {
    return {
      story: ask.story,
      interaction,
      state: "none" as const,
      why: unmatchedSaid(
        held.filter((one) => one.frame.state !== "unseen"),
        ask,
        interaction,
        spec
      ),
    };
  }
  return {
    story: frame.story,
    interaction: frame.interaction,
    scheme: frame.scheme,
    width: frame.width,
    state: frame.state,
    box: frame.box,
    text: frame.text,
    parts: frame.parts,
    ...elementsSaid(frame),
    ...(frame.error ? { error: frame.error } : {}),
    ...(frame.interaction === "rest"
      ? {}
      : {
          delta: frame.delta?.changed ?? [],
          ...(frame.delta?.more
            ? {
                moreDeltas: stageRenderWords.andMore(
                  frame.delta.more,
                  "deltas"
                ),
              }
            : {}),
          animations: frame.delta?.animations ?? [],
          ...(frame.delta && frame.delta.changed.length === 0
            ? {
                finding: `The CSS has a ${frame.interaction} rule reaching ${frame.story} and nothing changes.`,
              }
            : {}),
        }),
  };
}

/** The weight as an answer says it: its totals. */
export const weightSaid = (weight: SheetWeight | null | undefined) =>
  weight
    ? {
        modules: weight.modules,
        bytes: weight.bytes,
      }
    : null;

/** One section's problem in an answer (`errorsSaid`). */
export interface ErrorSaid {
  column: number | null;
  file: string;
  frame?: string;
  kind?: StageErrorKind;
  line: number | null;
  message: string;
}

/** The most of a code frame an answer carries: a frame is a few lines around the place, and one of minified code is a line this long or longer. */
const FRAME_MAX = answerShare(1200);

/**
 * Each section's problem as an answer says it: its kind (optional on the
 * wire, as `StageError` has it), file, place, the line of its message that
 * names it whole (core `stageErrorReason`), and its code frame when it has
 * one, kept to {@link FRAME_MAX}.
 */
export const errorsSaid = (errors: StageError[]): ErrorSaid[] =>
  // One a person's page alone met is no part of what was drawn here: its agent hears it in a message of its own.
  errors
    .filter((one) => !one.viewer)
    .map((one) => ({
      ...(one.kind ? { kind: one.kind } : {}),
      file: one.file,
      line: one.line,
      column: one.column,
      message: stageErrorReason(one.message),
      ...(one.frame ? { frame: cutShort(one.frame, FRAME_MAX) } : {}),
    }));

/** A stage as an answer says it: its compile errors are the answer's own `errors` ({@link errorsSaid}), said once. */
export type StageSaid = WithoutErrors<StageState>;

/** Each of union `T`'s members without its `errors`. */
type WithoutErrors<T> = T extends unknown ? Omit<T, "errors"> : never;

/** Stage `state` as an answer says it ({@link StageSaid}). */
export const stageSaid = ({
  errors: _errors,
  ...said
}: StageState): StageSaid => said;

/** What a design graph's answers point at next. */
export const READ_HINT =
  "artifact_read({ id, detail: 'story', story: 'Waiting' }) for its args; { state: { story, interaction: 'hover' } } for a state's delta; { render: true } draws it now; { png: true, state } a frame's picture; { layout: true, state } its alignment guides, their numbers and its tokens; state.part one piece of it with its file:line; state.strip its motion pictured at points of its run.";

/** Whether every frame a report lists for `story` (or all) is unseen: the stage's own page has not drawn it since its file changed. */
export const unseen = (report: RenderReport, story?: string): boolean => {
  const frames = report.sections
    .flatMap((section) => section.frames)
    .filter((frame) => !story || frame.story === story);
  return (
    frames.length === 0 || frames.every((frame) => frame.state === "unseen")
  );
};

/**
 * A stage's report with the canvas's last draws held past the stage: its
 * host keeps what a browser drew in memory alone, so a stage that slept,
 * restarted, or whose daemon or clone was made again answers every frame
 * `unseen`, 0×0, drawn at 1970. Each section the stage holds a draw of
 * (`drawn`) is kept in place of the one `had` reads for its file; each it
 * holds none of, every frame
 * unseen, whose files hash as the kept draw's did, is that draw again: the
 * same content, already drawn. A file changed since stays unseen until the
 * stage's own page reads it, and a stage's standing problem (`failed`)
 * stands. The report's time and page errors are its newest draw's. Answers the
 * report and the record to keep, one entry per states file the canvas has.
 */
export function drawsHeld(
  report: RenderReport,
  had: (file: string) => DrawnKept | undefined
): { kept: Record<string, DrawnKept>; report: RenderReport } {
  const kept: Record<string, DrawnKept> = {};
  let newest: Omit<DrawnKept, "section"> = {
    at: report.at,
    by: report.by,
    errors: report.page.errors,
  };
  const sections = report.sections.map((section): SectionRender => {
    if (section.drawn) {
      const { drawn, ...rest } = section;
      kept[section.file] = {
        at: drawn.at,
        by: drawn.by,
        // The page's errors ride with the newest draw the stage answers.
        errors: drawn.at === report.at ? report.page.errors : [],
        section: rest,
      };
      return section;
    }
    const last = had(section.file);
    if (last) {
      kept[section.file] = last;
    }
    // A draw kept before the stage's own page read every report (a person's panel's, `by: "panel"`, its stories maybe the named ones alone) is not held: the reader reads that content again.
    const restored =
      last &&
      last.by === "stage" &&
      section.hash !== "" &&
      last.section.hash === section.hash &&
      section.frames.every((frame) => frame.state === "unseen");
    if (!restored) {
      return section;
    }
    if (last.at > newest.at) {
      newest = { at: last.at, by: last.by, errors: last.errors };
    }
    return { ...last.section, drawn: { at: last.at, by: last.by } };
  });
  return {
    kept,
    report: {
      ...report,
      at: newest.at,
      by: "stage",
      page: { errors: newest.errors },
      sections,
    },
  };
}
