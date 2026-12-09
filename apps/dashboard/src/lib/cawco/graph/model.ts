/**
 * The design graph's model of one component under review, read from what
 * its stage page already says (core stage.ts): the states file's sheet
 * (`cawco:sheet`, CSF 3 as the stage reads it) and the agent's canvas spec
 * (`group`, `edges`, from the artifact's address). Nothing is declared
 * twice:
 * - a **state** is a story, named by its CSF `name` when it has one, a
 *   phone twin (`FailedSavePhone` beside `FailedSave`) by its state's name
 *   ", on a phone", else by its export in plain words (CSF 3's own rule;
 *   core stage-graph.ts `shownName`), its note its own doc
 *   comment, its width its `parameters.viewport`, an error state where its
 *   CSF `tags` say `failure`;
 * - a **machine** is a heading the spec's `group` names (a story grouped
 *   under a word that is no story's), its path the file's own order; a
 *   file the spec groups nothing of is one machine, the section's name;
 * - a story the spec groups under another story at another width is that
 *   state at that width (`widths`): the view's width choice draws it, never
 *   a variant of its own;
 * - a **variant** is a story grouped under another at the same width, or,
 *   for a story whose `parameters.records` names a list arg, that list in
 *   three sizes (one, many, the longest names), cut on the page; the state
 *   as written is no variant, it is the state with none picked;
 * - a **move** is a story's `from` or one of the spec's `edges`;
 * - a **phone twin** (core stage-graph.ts `twinOf`: `FailedSavePhone`
 *   beside `FailedSave`) the spec groups under no story is held under its
 *   state as a grouped one is: that state at its width (a phone's when its
 *   story names none), reached by the view's Width, never a row, a step or
 *   a state before or after one.
 *
 * The panel holds names, order, groups, moves and widths; the page resolves
 * a state to its args (core stage-graph.ts `StateRef`).
 */
import {
  type CanvasEdge,
  type CanvasSpec,
  type JudgeAt,
  type SheetOnPage,
  type Story,
  sectionName,
} from "@cawco/core/stage";
import {
  MANY_RECORDS,
  RECORD_SETS,
  type StateRef,
  shownName,
  twinOf,
} from "@cawco/core/stage-graph";
import { type Figure, graphWords as words } from "@cawco/core/words/graph";

/** A way a state is drawn other than as written: a story grouped under it at its width, or a record set. */
interface Variant {
  id: string;
  /** How the panel meets its width (core stage.ts `JudgeAt`); null where its story writes none. */
  judgeAt: JudgeAt | null;
  name: string;
  note: string | null;
  /** How the page draws it from its state's story. */
  variant: NonNullable<StateRef["variant"]>;
  width: number | null;
}

interface GraphState {
  failure: boolean;
  /** Its story's `from`, when it plays one. */
  from: string | null;
  id: string;
  /** How the panel meets its width (core stage.ts `JudgeAt`); null where its story writes none. */
  judgeAt: JudgeAt | null;
  /** 1-based line of its export in the states file. */
  line: number;
  machine: string;
  /**
   * On the person's graph (the spec's `named`), a state its agent did not
   * name: a move's end or start, drawn on the Map and played on the
   * Animation face, never a step of the path or a row of the states menu.
   */
  moveOnly: boolean;
  name: string;
  note: string | null;
  /** Its story has a `play`: the move into it is acted, not only drawn. */
  play: boolean;
  /** The stories under it at its width, then its record sets. */
  variants: Variant[];
  width: number | null;
  /** The state drawn at other widths, by its stories at those widths. */
  widths: { story: string; width: number }[];
}

interface Machine {
  name: string;
  /** Its states in the file's order: the journey's order. */
  path: string[];
}

interface Move {
  between: boolean;
  from: string;
  label: string | null;
  /** The story that plays it, when the states file plays one. */
  played: string | null;
  to: string;
}

/** Whether a state is reached and left in its machine (`holesOf`). */
interface Holes {
  leaves: boolean;
  reaches: boolean;
}

export interface Review {
  /** The states file, from the toolchain root: what every state the panel names is named in. */
  file: string;
  machines: Machine[];
  moves: Move[];
  name: string;
  /** On the person's graph, the stories its agent named, in the order named: his steps. */
  named: readonly string[] | undefined;
  /** The states in the file's order. */
  order: string[];
  states: Record<string, GraphState>;
}

/** A story's own key in a spec's `group` or `edges`: its export, or `file:Story` across states files. */
const ownName = (file: string, said: string): string | null => {
  if (!said.includes(":")) {
    return said;
  }
  const cut = said.lastIndexOf(":");
  return said.slice(0, cut) === file ? said.slice(cut + 1) : null;
};

/** The list a story's record sets cut, as the sheet reads it: its length when the states file writes it out, unread when it builds it in code; null when it names none or the list is empty. */
function listOf(
  sheet: SheetOnPage,
  story: Story
): { length: number | null } | null {
  const arg = story.records;
  if (!arg) {
    return null;
  }
  const written = story.args[arg] ?? sheet.meta.args[arg];
  if (Array.isArray(written)) {
    return written.length > 0 ? { length: written.length } : null;
  }
  return arg in story.code || arg in sheet.meta.code ? { length: null } : null;
}

/** A list state's three record sets, each cut on the page from its list. */
function recordSets(
  state: GraphState,
  list: { length: number | null },
  figure: (n: number) => Figure
): Variant[] {
  const set = (key: keyof typeof RECORD_SETS, name: string): Variant => ({
    id: `${state.id}:${key}`,
    name,
    note: null,
    width: state.width,
    judgeAt: state.judgeAt,
    variant: { records: RECORD_SETS[key] },
  });
  return [
    set("one", words.recordsOne),
    set(
      "many",
      list.length === null
        ? words.recordsSome
        : words.recordsMany(
            figure(
              Math.min(
                /* @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows */ MANY_RECORDS,
                list.length
              )
            )
          )
    ),
    set("longest", words.recordsLongest),
  ];
}

/** A state from its story, as written. */
function stateOf(
  story: Story,
  machine: string,
  names: ReadonlySet<string>,
  stories: readonly Story[],
  named: readonly string[] | undefined
): GraphState {
  return {
    moveOnly: named !== undefined && !named.includes(story.name),
    id: story.name,
    name: shownName(story, stories),
    note: story.label,
    machine,
    line: story.line,
    width: story.form?.width ?? null,
    judgeAt: story.judgeAt,
    failure: story.tags.includes("failure"),
    from: story.from && names.has(story.from) ? story.from : null,
    play: story.play,
    variants: [],
    widths: [],
  };
}

/** Every move: each story's `from`, then the spec's edges in this file, once each. */
function movesOf(
  file: string,
  states: Record<string, GraphState>,
  order: readonly string[],
  edges: readonly CanvasEdge[]
): Move[] {
  const moves: Move[] = [];
  const seen = new Set<string>();
  const add = (
    from: string | null,
    to: string | null,
    label: string | null,
    played: string | null
  ) => {
    const a = from ? states[from] : undefined;
    const b = to ? states[to] : undefined;
    const key = `${from}→${to}`;
    if (a && b && !seen.has(key)) {
      seen.add(key);
      moves.push({
        from: a.id,
        to: b.id,
        label,
        played,
        between: a.machine !== b.machine,
      });
    }
  };
  for (const id of order) {
    const from = states[id]?.from ?? null;
    if (from) {
      add(from, id, null, id);
    }
  }
  for (const edge of edges) {
    add(
      ownName(file, edge.from),
      ownName(file, edge.to),
      edge.label ?? null,
      null
    );
  }
  return moves;
}

/** The spec's `group` read for one states file: each of its stories, by its export, under the story or heading it groups under. */
function groupOf(file: string, spec: CanvasSpec): Record<string, string> {
  const group: Record<string, string> = {};
  for (const [child, parent] of Object.entries(spec.group ?? {})) {
    const own = ownName(file, child);
    if (own) {
      group[own] = ownName(file, parent) ?? parent;
    }
  }
  return group;
}

/** A phone's width, px: a phone twin's when its story names none (the view's Width, DesignGraph `widths`). */
const PHONE_WIDTH = 390;

/** Each story grouped under a state, a phone twin under its own: that state at another width, or a variant of it at its own. */
function holdUnder(
  sheet: SheetOnPage,
  states: Record<string, GraphState>,
  parentOf: (story: string) => string | null
): void {
  for (const story of sheet.stories) {
    const held = states[parentOf(story.name) ?? ""];
    if (!held) {
      continue;
    }
    const twin = twinOf(story, sheet.stories)?.name === held.id;
    const width = story.form?.width ?? (twin ? PHONE_WIDTH : null);
    if (width !== null && width !== held.width) {
      held.widths.push({ story: story.name, width });
      continue;
    }
    held.variants.push({
      id: story.name,
      name: shownName(story, sheet.stories),
      note: story.label,
      width,
      judgeAt: story.judgeAt,
      variant: { story: story.name },
    });
  }
}

/** The review of one states file, as its page said its sheet; its words' figures written by `figure`. */
export function reviewOf(
  sheet: SheetOnPage,
  spec: CanvasSpec,
  figure: (n: number) => Figure
): Review {
  const group = groupOf(sheet.file, spec);
  const names = new Set(sheet.stories.map((one) => one.name));
  const name = sectionName(sheet.meta.title, null, sheet.file);
  /** The story `story` is held under: the one the spec groups it under, else, for a phone twin, its state's. */
  const parentOf = (story: string): string | null => {
    const held = group[story];
    if (held && names.has(held)) {
      return held;
    }
    const named = sheet.stories.find((one) => one.name === story);
    return (named && twinOf(named, sheet.stories)?.name) || null;
  };

  const states: Record<string, GraphState> = {};
  const machines = new Map<string, string[]>();
  for (const story of sheet.stories.filter((one) => !parentOf(one.name))) {
    const machine = group[story.name] ?? name;
    states[story.name] = stateOf(
      story,
      machine,
      names,
      sheet.stories,
      spec.named?.[sheet.file]
    );
    machines.set(machine, [...(machines.get(machine) ?? []), story.name]);
  }
  const order = Object.keys(states);
  holdUnder(sheet, states, parentOf);
  for (const story of sheet.stories) {
    const state = states[story.name];
    const list = state ? listOf(sheet, story) : null;
    if (state && list) {
      state.variants.push(...recordSets(state, list, figure));
    }
  }

  return {
    name,
    file: sheet.file,
    named: spec.named?.[sheet.file],
    states,
    order,
    machines: [...machines].map(([machine, path]) => ({ name: machine, path })),
    moves: movesOf(sheet.file, states, order, spec.edges ?? []),
  };
}

/** Whether `state` has holes in its machine (the map's marks): not a start with no move in, not an end with no move out. */
export function holesOf(review: Review, state: string): Holes {
  const machine = review.machines.find((one) => one.path.includes(state));
  const start = machine?.path[0] === state;
  const end = machine?.path.at(-1) === state;
  return {
    reaches: start || review.moves.some((move) => move.to === state),
    leaves: end || review.moves.some((move) => move.from === state),
  };
}

/**
 * The component's one path: every state in the order the list shows them,
 * each machine's path in turn. The journey's steps walk it and say where
 * he stands on it ("8 of 11"), so the steps and the list count one thing.
 */
export const pathOf = (review: Review): string[] =>
  review.machines.flatMap((machine) => stepsOf(review, machine.path));

/** The states of `path` the person steps to: on his graph, those its agent named alone (`moveOnly`), in the order named. */
export const stepsOf = (review: Review, path: readonly string[]): string[] => {
  const steps = path.filter((id) => !review.states[id]?.moveOnly);
  const { named } = review;
  return named
    ? steps.toSorted((a, b) => named.indexOf(a) - named.indexOf(b))
    : steps;
};

/**
 * The state before `state`: where the move into it starts, when its states
 * file plays one (Hub didn't answer's Filled in), else the state before it
 * on the component's path, else the one after. Compare compares with it,
 * as the move into the kept state plays from it: one state before. A phone
 * twin is never it: it is its state at a phone's width, no state of its
 * own (`holdUnder`).
 */
export function previousOf(review: Review, state: string): string | null {
  const from = review.moves.find(
    (move) => move.to === state && move.played !== null
  )?.from;
  if (from) {
    return from;
  }
  const path = pathOf(review);
  const at = path.indexOf(state);
  return at < 0 ? null : (path[at - 1] ?? path[at + 1] ?? null);
}
