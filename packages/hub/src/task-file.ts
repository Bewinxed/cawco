/**
 * A project task as a file (§5.2 of the Projects spec): `tasks/<id>-<slug>.md`
 * in the project's hub folder. Sections from Backlog.md, edges from beads.
 *
 * ```
 * ---
 * stage: draft
 * issue: "https://github.com/acme/app/issues/12"
 * links: ["https://github.com/acme/app/pull/418"]
 * type: writer
 * waits_on: [138, "<artifact id>#head", "https://github.com/acme/app/pull/418"]
 * part_of: 120
 * found_in: 140
 * duplicate_of: 101
 * checks: ["bun test", "bun run lint"]
 * outputs: [post.md]
 * context: [knowledge/brand.md]
 * lands: pr
 * runs_on: apple
 * group: theme
 * owns: [src/theme/**]
 * budget: {usd: 2, turns: 40, minutes: 30}
 * rank: a0V
 * labels: [ui]
 * accounts: [<account id>]
 * on: {cron: "0 9 * * 1-5", zone: Europe/London}
 * target: delegate
 * stop: every open pull request has our answer
 * deadline: 2026-12-01
 * daily_cap_usd: 3
 * keep: true
 * ---
 * # Persist the theme toggle
 *
 * Description.
 *
 * ## Acceptance criteria
 *
 * ## To-dos
 *
 * - [x] [td-1] Token for the toggle
 * - [ ] [td-2] Persist the choice
 *   - [ ] [td-3] Read the stored value on load
 * - [ ] → #152
 * ```
 *
 * - **Ids.** A task's id is `tsk-<n>`, `n` a decimal number one past the
 *   highest the project's folder has ever held (deleted files count, so a
 *   number is never handed out twice). The file is named by it and a slug of
 *   its title at creation: `tasks/tsk-12-persist-the-theme-toggle.md`. The
 *   slug never changes; a later title lives in the file.
 * - **Edges** in the front matter name tasks by number, as the spec writes
 *   them (`waits_on: [138]`); `tsk-138` and `#138` read the same. Everything
 *   else (the API, the tools) says `tsk-138`. `waits_on` also names a
 *   decision card, a pin, a pull request, an Actions run or a session, each
 *   as wait-targets.ts keeps it; `found_in` names a task or a pin.
 * - **Checks** are shell commands the attempt's brief lists for it to run
 *   and quote in its finish_item report (dispatch.ts `checksSection`); the
 *   hub runs none of them. One written `host: <command>` cannot
 *   run inside a boundary (a probe whose scratch fleet delegates, podman):
 *   the brief has the attempt list it under "Not run:" for the host.
 * - **Title** is the body's first line when it is a `# ` heading; a file
 *   without one is titled by its slug.
 * - **To-dos** are checkbox lines under `## To-dos`, nested by indentation.
 *   One may carry an id marker after its box, `[td-3]`, which a session's
 *   plan item quotes; the hub gives every to-do it adds the next one. A to-do
 *   promoted to a task ends in `→ #152`. A to-do without a marker is named by
 *   its position: `2` is the second top-level one, `2.1` its first child.
 *
 * - **A routine** (Projects spec §5.5) is a task that starts on its own:
 *   its file carries `target:` (what each run starts) and, for a schedule,
 *   `on:` (a cron and its zone); event routes may name it too, or instead.
 *   `stop:` is the stop condition the agent that made it wrote, `deadline:`
 *   the day past which, with no stop, it stands in Needs you, and
 *   `daily_cap_usd:`, `mode:` and `keep:` say how its runs go. `check:` is
 *   a shell command run on each machine `check_on:` lists before every
 *   run, whose output alone starts it (routine-check.ts).
 *   The hub keeps its slots, its runs and whether it is on (db
 *   `task_triggers`), never in the file. What of these lines does not read
 *   holds its trigger ({@link ParsedTask} `triggerUnread`).
 *
 * Writes change only what they own. A field change rewrites that field's
 * line in the front matter (comments, unknown keys and order elsewhere stay);
 * a section change rewrites that section; a to-do change rewrites that line.
 * Every other byte is the file as it was, so a hand edit survives the next
 * write through the API, and the parser reads whatever a hand wrote.
 */
import { actorNamed, type ExternalComment } from "@cawco/core/external-items";
import { type FrontMatterLine, frontMatterBlock } from "@cawco/core/fleet";
import { type OfferedMode, PERMISSION_MODES } from "@cawco/core/harness/modes";
import { LANDS_MODES, type LandsMode } from "@cawco/core/injected";
import { fencedLines } from "@cawco/core/markdown-code";
import { isOneOf } from "@cawco/core/one-of";
import type { TaskTodo } from "@cawco/core/plan";
import {
  referenceIn,
  referenceParts,
  taskReference,
} from "@cawco/core/references";
import { ROUTINE_TARGETS, type RoutineTarget } from "@cawco/core/routine-kinds";
import { TEMPORARY_ROOM } from "@cawco/core/state-file";
import { TASK_EDGES } from "@cawco/core/task-edges";
import { TASK_MOVERS, type TaskMover } from "@cawco/core/views";
import { waitHandle, waitTarget } from "@cawco/core/wait-targets";
import { taskLinkWords } from "@cawco/core/words/task-links";
import { commentOfUrl, linkOfUrl } from "@cawco/providers/registry";
import { problem } from "elysia";
import type { WorkBudget } from "./db/stored-types";

/** The front matter fields a task file knows, in the order a new file writes them. */
export const TASK_FIELDS = [
  "stage",
  "issue",
  "links",
  "type",
  "waits_on",
  "part_of",
  "found_in",
  "duplicate_of",
  "checks",
  "outputs",
  "context",
  "lands",
  "runs_on",
  "group",
  "owns",
  "budget",
  "rank",
  "labels",
  "accounts",
  "on",
  "target",
  "stop",
  "deadline",
  "daily_cap_usd",
  "mode",
  "keep",
  "check",
  "check_on",
] as const;
export type TaskField = (typeof TASK_FIELDS)[number];

/** The keys a task file carried before task links were one blocking edge: tasks.ts `migrateLinks` takes them out. */
const LEGACY_LINK_KEYS = ["after", "parent", "related"] as const;

/** A routine's schedule (`on:`): a cron in its zone. */
export interface TaskSchedule {
  /** Five fields, or six with seconds first (Effect's `Cron.parse`). */
  cron: string;
  /** The IANA zone the cron reads in. */
  zone: string;
}

/** The front matter fields that make a task a routine and say how its runs go (§5.5): what the hub's trigger copies. */
const TRIGGER_FIELDS = [
  "on",
  "target",
  "stop",
  "deadline",
  "daily_cap_usd",
  "mode",
  "keep",
  "check",
  "check_on",
] as const satisfies readonly TaskField[];

export interface TaskFields {
  /** The accounts its attempts may run on (account ids); empty: every account. */
  accounts: string[];
  /** What an attempt may spend before the hub stops it; null: the project's default. */
  budget: WorkBudget | null;
  /** A routine's check (`check:`): the shell command its runs are gated by, routine-check.ts; null: none. */
  check: string | null;
  /** The machines a routine's check runs on (`check_on:`), each a hostname or machine id; empty: none. */
  checkOn: string[];
  checks: string[];
  /** Project folder files its attempt's brief carries whole (memory.ts `contextFor`): the conversation's pick. */
  context: string[];
  /** Dollars a routine's runs may spend a day of its zone (`daily_cap_usd:`); null: no cap. */
  dailyCapUsd: number | null;
  /** The day past which a routine with no stop stands in Needs you (`deadline:`, ISO 8601 as written); null: none. */
  deadline: string | null;
  /** The task this one repeats (`duplicate_of`); null when none. */
  duplicateOf: string | null;
  /** The task or pin it was found in (`found_in`, `tsk-12` or `<artifact id>/<n>`); null when none. */
  foundIn: string | null;
  /** Its attempts' group under their parent: one combined report once all have ended. */
  group: string | null;
  /**
   * The GitHub issue or Linear issue it is one record with (sync.ts), by
   * its URL; only the hub's tracker sync writes it. Null when none.
   */
  issue: string | null;
  /** A session's routine kept past its 7 days (`keep:`); null: not kept. */
  keep: boolean | null;
  labels: string[];
  /** Where an attempt's work lands (`main`, `branch`, `pr`, `none`); null: the project's default. */
  lands: LandsMode | null;
  /**
   * Every other external item it links (`links:`), each by its URL: a
   * GitHub issue, pull request or discussion, a Linear issue (core
   * external-items.ts). Written by a person, a session or the sync.
   */
  links: string[];
  /** The mode a conversation run starts the project's conversation in (`mode:`); null: the project's. */
  mode: OfferedMode | null;
  /** A routine's schedule (`on:`); null: none (event routes alone start it, or it is no routine). */
  on: TaskSchedule | null;
  outputs: string[];
  /** Globs of the repository's files its attempt owns: no overlapping live item runs beside it. */
  owns: string[];
  /** The task it is a part of (`part_of`); null when none. */
  partOf: string | null;
  rank: string | null;
  /** Where its attempts run (runs-on.ts): a machine, or a capability like `apple`; null: the project's. */
  runsOn: string | null;
  stage: string | null;
  /** A routine's stop condition, in words (`stop:`); null: it runs until it is ended. */
  stop: string | null;
  /** What a routine's runs start (`target:`); null: it is no routine. */
  target: RoutineTarget | null;
  type: string | null;
  /** What it waits on (`waits_on`), each as wait-targets.ts keeps it: `tsk-12`, a card, a pin, a PR, a run, a session, a date. */
  waitsOn: string[];
}

/** One to-do, flat in file order. */
export type Todo = TaskTodo;

/** A section of the body other than the two a task file owns. */
interface TaskSection {
  heading: string;
  text: string;
}

/** Who wrote a comment, as its entry's heading says: the hub's actor. */
export interface TaskCommentAuthor {
  /** The session's instance id, or the approved action's; null when none. */
  id: string | null;
  /** The mover they wrote as (`you`, `session`, …); null when the heading names none it knows. */
  mover: TaskMover | null;
  /** The commit author's name: you, Caw, the session's title. */
  name: string;
}

/** One entry of a task's `## Comments`, written only by the hub (tasks.ts `comment`). */
export interface TaskComment {
  /** When it was written, ms epoch: on its source, for one carried from there. */
  at: number;
  author: TaskCommentAuthor;
  /** Its markdown, as written. */
  text: string;
  /**
   * Set when it was written on an outside source, as its heading names it
   * (its author's login, the source, its URL); the hub's `external_comments`
   * row adds its author's picture and when it was edited (tasks.ts). The
   * board draws the words under `via.author` with the source's mark and a
   * link to `via.url`.
   */
  via: ExternalComment | null;
}

/** A front matter value a task file does not know: one scalar, or a list. */
export type ExtraValue = string | string[];

export interface ParsedTask {
  /** The `## Acceptance criteria` section's text; empty when there is none. */
  acceptance: string;
  /**
   * What its `budget:` line holds that does not read, one sentence each
   * (in `problems` too); null when the line reads or there is none. While
   * set, no attempt at it starts (dispatch.ts `startable`): a budget that
   * does not read is never read as none.
   */
  budgetUnread: string | null;
  /** The `## Comments` section's entries, oldest first. */
  comments: TaskComment[];
  /** The text between the title and the first `## ` section. */
  description: string;
  /** Front matter fields this file carries that a task file does not know, with their values; kept as written. */
  extra: Record<string, ExtraValue>;
  fields: TaskFields;
  /**
   * What its lines of {@link GOVERNING_LISTS} hold that does not read as
   * their lists, one sentence each, quoted (in `problems` too); null when
   * they read or there are none. While set, no attempt at it starts
   * (dispatch.ts `startable`): an entry such a line leaves out would widen
   * what its attempt does.
   */
  listsUnread: string | null;
  /** What in the file could not be read, one sentence each. */
  problems: string[];
  sections: TaskSection[];
  /** The `# ` heading the body opens with, if any. */
  title: string | null;
  todos: Todo[];
  /**
   * What its routine lines ({@link TRIGGER_FIELDS}) hold that does not read,
   * one sentence each (in `problems` too); null when they read or there are
   * none. While set, its trigger fires nothing.
   */
  triggerUnread: string | null;
}

/** A task file's name: `tsk-12-some-slug.md`. */
const FILE_NAME = /^tsk-(\d{1,9})(?:-[^/]*)?\.md$/u;
/** A task named by an API caller or a file: `tsk-12`, `#12` or `12`. */
const TASK_REF = /^(?:tsk-|#)?(\d{1,9})$/iu;
const TODO_ID = /^td-(\d{1,6})$/u;
const TODO_PATH = /^\d{1,4}(?:\.\d{1,4})*$/u;
const TODO_LINE = /^([ \t]*)([-*+]) \[( |x|X)\](?: (.*))?$/u;
const TODO_MARKER = /^\[(td-\d{1,6})\]\s*/u;
const PROMOTED = /(?:^|\s)(?:→|->)\s*#(\d{1,9})\s*$/u;
/** A to-do line an attempt's plan left open and offered, until 2026-11-23: up to its `(proposed)`, which {@link TaskDoc.settleOffered} takes off. */
const OFFERED = /^(\s*[-*+] \[[ xX]\] (?:\[td-\d{1,6}\]\s*)?)\(proposed\)\s*/iu;
/** An acceptance criterion's line: a list item, its box ticked, open or absent; its indent, bullet and words. */
const CRITERION_LINE = /^(\s*)([-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/u;
/** The keys of a {@link WorkBudget}, as `budget:` names them. */
const BUDGET_KEYS = [
  "usd",
  "turns",
  "minutes",
] as const satisfies readonly (keyof WorkBudget)[];
const BUDGET_ENTRY =
  /^\s*(usd|turns|minutes)\s*:\s*\$?([0-9]+(?:\.[0-9]+)?)\s*$/u;
const SECTION = /^##\s+(.*?)(?:\s+#+)?\s*$/u;
const SPACES = /\s+/gu;
const TITLE = /^#\s+(.*?)(?:\s+#+)?\s*$/u;
const SEQUENCE_ITEM = /^\s*-\s+(.*)$/u;
const BARE_SCALAR = /^[A-Za-z0-9_][A-Za-z0-9_ ./@+-]*$/u;
const BARE_ITEM = /^[A-Za-z0-9_][A-Za-z0-9_./@+-]*$/u;
const YAML_WORDS = /^(?:true|false|null|yes|no|on|off|~)$/iu;
const SLUG_UNSAFE = /[^a-z0-9]+/gu;
const EDGE_DASHES = /^-+|-+$/gu;
const CR = /\r$/u;
const NOT_LETTERS = /[^a-z]/gu;
const SPACE = /\s/u;
const LEADING_SPACE = /^[ \t]*/u;
const BOX = /\[( |x|X)\]/u;
const MD_EXTENSION = /\.md$/u;
const ID_PREFIX = /^tsk-\d+-?/u;

/** A dollar sign a cap may open with. */
const DOLLAR = /^\$/u;

/** The slug's room in a file name: what `tsk-<number>-<slug>.md` leaves of a file name's 255 bytes after the longest id (9 digits, as {@link FILE_NAME} reads), the extension, and what the temporary file it is written through adds to its name. */
// @limit external: a file name holds 255 bytes on Linux (NAME_MAX, limits.h); this part is what the name's id and extension, and its temporary file's name, leave
const SLUG_LIMIT =
  255 - "tsk-".length - 9 - "-".length - ".md".length - TEMPORARY_ROOM;

// --- ids --------------------------------------------------------------------

export const taskId = (number: number): string => `tsk-${number}`;

/** The to-do a to-do's reference names (`[label](cawco:todo/<project>/tsk-12/td-3)`, or its destination bare), by its project, its task and its id; undefined for any other text. */
export const linkedTodo = (
  ref: string
): { project: string; task: string; todo: string } | undefined => {
  const linked = referenceIn(ref);
  const [project, task, todo] =
    (linked?.kind === "todo" && referenceParts(linked.id, 3)) || [];
  return project && task && todo ? { project, task, todo } : undefined;
};

/** The task a task's reference names (`[label](cawco:task/<project>/tsk-12)`, or its destination bare), or the task of a to-do's, by its project and id; undefined for any other text. */
const linkedTask = (
  ref: string
): { project: string; task: string } | undefined => {
  const linked = referenceIn(ref);
  return (
    (linked?.kind === "task" && taskReference(linked.id)) || linkedTodo(ref)
  );
};

/**
 * The refusal of `ref` where project `projectId`'s tasks are read, when it
 * links a task of another project (a task id alone names one in the
 * project it is read in): every task tool acts in the link's project only,
 * and this call's is another. Undefined for any other reference.
 */
export const anotherProjectRefused = (projectId: string, ref: string) => {
  const linked = linkedTask(ref);
  return linked === undefined || linked.project === projectId
    ? undefined
    : problem(400, {
        code: "task-of-another-project",
        detail: taskLinkWords.anotherProject(ref),
      });
};

/** The number a task reference names (its id, or its link), or undefined when it names none. */
export const taskNumber = (ref: string): number | undefined => {
  const found = TASK_REF.exec(linkedTask(ref)?.task ?? ref.trim());
  return found ? Number(found[1]) : undefined;
};

/** A task reference as `tsk-12`, or undefined when it is not one. */
export const normaliseTaskRef = (ref: string): string | undefined => {
  const number = taskNumber(ref);
  return number === undefined ? undefined : taskId(number);
};

/** The number in a task file's name (`tasks/tsk-12-x.md` → 12), or undefined for any other file. */
export const fileTaskNumber = (path: string): number | undefined => {
  const found = FILE_NAME.exec(path.split("/").at(-1) ?? "");
  return found ? Number(found[1]) : undefined;
};

/** What a task file's name holds around its slug: its id and its extension. */
const SLUG_OF_NAME = /^tsk-\d{1,9}-?|\.md$/gu;

/** The slug in a task file's name (`tasks/tsk-12-fix-it.md` → `fix-it`, `""` with none), or undefined for any other file. */
export const fileTaskSlug = (path: string): string | undefined => {
  const name = path.split("/").at(-1) ?? "";
  if (!FILE_NAME.test(name)) {
    return;
  }
  return name.replace(SLUG_OF_NAME, "");
};

/** A title as a file name's slug: lowercase words joined by `-`, cut at a word. */
export const taskSlug = (title: string): string => {
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(SLUG_UNSAFE, "-")
    .replace(EDGE_DASHES, "");
  if (slug.length <= SLUG_LIMIT) {
    return slug;
  }
  const cut = slug.slice(0, SLUG_LIMIT);
  const lastDash = cut.lastIndexOf("-");
  return lastDash > 8 ? cut.slice(0, lastDash) : cut;
};

/** Where archived task files go: off every list and board, out of every edge's way, kept with their history. */
export const ARCHIVE_DIR = "tasks/archive";

/** A task file's place in the archive: its own name under {@link ARCHIVE_DIR}. */
export const archivePath = (path: string): string =>
  `${ARCHIVE_DIR}/${path.split("/").at(-1) ?? path}`;

export const taskPath = (number: number, title: string): string => {
  const slug = taskSlug(title);
  return `tasks/${taskId(number)}${slug ? `-${slug}` : ""}.md`;
};

/** A title from a file name, for a file whose body has no `# ` heading. */
const titleFromPath = (path: string): string => {
  const name = (path.split("/").at(-1) ?? path).replace(MD_EXTENSION, "");
  const words = name.replace(ID_PREFIX, "").replaceAll("-", " ");
  return words ? words[0].toUpperCase() + words.slice(1) : name;
};

// --- front matter values -------------------------------------------------------

/** A value with its trailing `# comment` dropped (a `#` inside quotes is text). */
const withoutComment = (value: string): string => {
  let quote: string | undefined;
  for (let at = 0; at < value.length; at += 1) {
    const char = value[at];
    if (quote) {
      if (char === quote) {
        quote = undefined;
      }
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "#" && (at === 0 || SPACE.test(value[at - 1]))) {
      return value.slice(0, at).trim();
    }
  }
  return value.trim();
};

/** One YAML scalar's text: quotes taken off (a double-quoted one read as JSON when it can be). */
const unquoted = (value: string): string => {
  const text = value.trim();
  if (text.length >= 2 && text[0] === '"' && text.at(-1) === '"') {
    try {
      return String(JSON.parse(text));
    } catch {
      return text.slice(1, -1);
    }
  }
  if (text.length >= 2 && text[0] === "'" && text.at(-1) === "'") {
    return text.slice(1, -1).replaceAll("''", "'");
  }
  return text;
};

/** A flow sequence's items, split at the commas outside quotes. */
const flowItems = (inner: string): string[] => {
  const items: string[] = [];
  let quote: string | undefined;
  let start = 0;
  for (let at = 0; at < inner.length; at += 1) {
    const char = inner[at];
    if (quote) {
      if (char === quote) {
        quote = undefined;
      }
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ",") {
      items.push(inner.slice(start, at));
      start = at + 1;
    }
  }
  items.push(inner.slice(start));
  return items.map(unquoted).filter((item) => item !== "");
};

/** One field's scalar, its comment and quotes taken off; null when it is empty. */
export const scalarOf = (line: FrontMatterLine): string | null => {
  const value = unquoted(withoutComment(line.value));
  return value === "" ? null : value;
};

/** `[a, b]`, a block sequence under the key, or one bare value as a list of one. */
export const listOf = (line: FrontMatterLine): string[] | undefined => {
  const value = withoutComment(line.value);
  if (value.startsWith("[")) {
    return value.endsWith("]") ? flowItems(value.slice(1, -1)) : undefined;
  }
  if (value === "") {
    return line.under
      .map((under) => SEQUENCE_ITEM.exec(under)?.[1])
      .filter((item): item is string => item !== undefined)
      .map((item) => unquoted(withoutComment(item)))
      .filter((item) => item !== "");
  }
  return [unquoted(value)];
};

/** A block list's item line once its comment is off: `- item`, or `-` alone (an empty item). */
const BLOCK_ITEM = /^-(?:\s|$)/u;

/**
 * What of a list field's line does not read as its list, one sentence each,
 * quoted: an inline list left open, a line under a block list that is not a
 * `- item`, or a line under a value already on the key's line. Empty when
 * it reads whole; {@link listOf} reads what does. `like` is how the field's
 * list is written.
 */
const listUnread = (
  field: string,
  line: FrontMatterLine,
  like = "[a, b]"
): string[] => {
  const value = withoutComment(line.value);
  const open =
    value.startsWith("[") && !value.endsWith("]")
      ? [`${field}: “${value}” is not a list like ${like}.`]
      : [];
  const stray = line.under
    .map((under) => withoutComment(under))
    .filter(
      (under) => under !== "" && (value !== "" || !BLOCK_ITEM.test(under))
    )
    .map(
      (under) =>
        `${field}: “${under}” is not an item of its list; write each item on its own line as - item, or the list as ${like}.`
    );
  return [...open, ...stray];
};

/** A scalar as front matter writes it: bare when YAML would read it back as the same string. */
const renderScalar = (value: string): string =>
  BARE_SCALAR.test(value) && !value.endsWith(" ") && !YAML_WORDS.test(value)
    ? value
    : JSON.stringify(value);

const renderItem = (value: string): string =>
  BARE_ITEM.test(value) && !YAML_WORDS.test(value)
    ? value
    : JSON.stringify(value);

/** `[a, "b:c"]`: a list as front matter writes it, each item bare where YAML reads it back the same. */
export const renderList = (values: readonly string[]): string =>
  `[${values.map(renderItem).join(", ")}]`;

/** An edge's target as the file writes it: a task as its bare number, any other target as kept. */
const renderEdge = (ref: string): string =>
  String(taskNumber(ref) ?? renderItem(ref));

const FIELD_KEYS = {
  stage: "stage",
  issue: "issue",
  links: "links",
  type: "type",
  waits_on: "waitsOn",
  part_of: "partOf",
  found_in: "foundIn",
  duplicate_of: "duplicateOf",
  checks: "checks",
  outputs: "outputs",
  context: "context",
  lands: "lands",
  runs_on: "runsOn",
  group: "group",
  owns: "owns",
  budget: "budget",
  rank: "rank",
  labels: "labels",
  accounts: "accounts",
  on: "on",
  target: "target",
  stop: "stop",
  deadline: "deadline",
  daily_cap_usd: "dailyCapUsd",
  mode: "mode",
  keep: "keep",
  check: "check",
  check_on: "checkOn",
} as const satisfies Record<TaskField, keyof TaskFields>;

/** A front matter field's value, as {@link TaskFields} holds it. */
export type TaskFieldValue<F extends TaskField> =
  TaskFields[(typeof FIELD_KEYS)[F]];

/** A task's edges (core task-edges.ts), each one of its {@link TASK_FIELDS}. */
const EDGE_FIELDS: ReadonlySet<TaskField> = new Set(
  TASK_EDGES satisfies readonly TaskField[]
);

/** A field's value as its line writes it, or undefined when the field should not be written. */
const renderField = (
  field: TaskField,
  value: TaskFields[keyof TaskFields]
): string | undefined => {
  if (value === null || (Array.isArray(value) && value.length === 0)) {
    return;
  }
  if (typeof value === "boolean" || typeof value === "number") {
    return String(value);
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    return "cron" in value ? renderSchedule(value) : renderBudget(value);
  }
  const edge = EDGE_FIELDS.has(field);
  if (Array.isArray(value)) {
    return `[${value.map(edge ? renderEdge : renderItem).join(", ")}]`;
  }
  return edge ? renderEdge(value) : renderScalar(value);
};

/** A budget as front matter writes it: `{usd: 2, turns: 40, minutes: 30}`; nothing when it is empty. */
const renderBudget = (budget: WorkBudget): string | undefined => {
  const parts = (["usd", "turns", "minutes"] as const)
    .filter((key) => budget[key] !== undefined)
    .map((key) => `${key}: ${budget[key]}`);
  return parts.length > 0 ? `{${parts.join(", ")}}` : undefined;
};

/** A schedule as front matter writes it: `{cron: "0 9 * * 1-5", zone: Europe/London}`, the cron always quoted. */
const renderSchedule = (schedule: TaskSchedule): string =>
  `{cron: ${JSON.stringify(schedule.cron)}, zone: ${renderScalar(schedule.zone)}}`;

const emptyFields = (): TaskFields => ({
  stage: null,
  issue: null,
  links: [],
  type: null,
  waitsOn: [],
  partOf: null,
  foundIn: null,
  duplicateOf: null,
  checks: [],
  outputs: [],
  context: [],
  lands: null,
  runsOn: null,
  group: null,
  owns: [],
  budget: null,
  rank: null,
  labels: [],
  accounts: [],
  on: null,
  target: null,
  stop: null,
  deadline: null,
  dailyCapUsd: null,
  mode: null,
  keep: null,
  check: null,
  checkOn: [],
});

/** How `waits_on:` is written. */
const WAITS_LIKE = '[138, "<artifact id>#<card>"]';

/**
 * What of a `waits_on:` line does not read, one sentence each, quoted: the
 * line's own ({@link listUnread}), and each entry that names no task, card,
 * pin, pull request, Actions run, session or date. Empty
 * when it reads whole.
 */
const waitsUnread = (line: FrontMatterLine): string[] => [
  ...listUnread("waits_on", line, WAITS_LIKE),
  ...(listOf(line) ?? [])
    .filter((item) => !waitTarget(item))
    .map(
      (item) =>
        `waits_on: “${item}” is not a task, card, pin, pull request, Actions run, session or date.`
    ),
];

/** `waits_on:`, each target as wait-targets.ts keeps it; what reads as none goes to `problems`. */
const readWaits = (line: FrontMatterLine, problems: string[]): string[] => {
  problems.push(...waitsUnread(line));
  const kept = (listOf(line) ?? []).flatMap((item) => {
    const target = waitTarget(item);
    return target ? [waitHandle(target)] : [];
  });
  return [...new Set(kept)];
};

/** `links:`, each an external item's URL (@cawco/providers registry.ts `linkOfUrl`); what names none goes to `problems`. */
const readLinks = (line: FrontMatterLine, problems: string[]): string[] => {
  problems.push(
    ...listUnread("links", line, '["https://github.com/acme/app/pull/418"]')
  );
  const kept: string[] = [];
  for (const item of listOf(line) ?? []) {
    if (linkOfUrl(item)) {
      kept.push(item.trim());
    } else {
      problems.push(
        `links: “${item}” is not a GitHub issue, pull request or discussion, or a Linear issue.`
      );
    }
  }
  return [...new Set(kept)];
};

/** One task id (`part_of`, `duplicate_of`); what is not one goes to `problems`. */
const readEdge = (
  field: string,
  line: FrontMatterLine,
  problems: string[]
): string | null => {
  const value = scalarOf(line);
  const ref = value === null ? undefined : normaliseTaskRef(value);
  if (value !== null && !ref) {
    problems.push(`${field}: “${value}” is not a task id like 120.`);
  }
  return ref ?? null;
};

/** `found_in:`, a task (`tsk-12`) or a pin (`<artifact id>/<n>`); what is neither goes to `problems`. */
const readFoundIn = (
  line: FrontMatterLine,
  problems: string[]
): string | null => {
  const value = scalarOf(line);
  if (value === null) {
    return null;
  }
  const target = waitTarget(value);
  if (target?.kind === "task" || target?.kind === "pin") {
    return waitHandle(target);
  }
  problems.push(`found_in: “${value}” is neither a task nor a pin.`);
  return null;
};

/** A list field's items as {@link listOf} reads them; each part of its line that does not read goes to `problems`, quoted. */
const readList = (
  field: string,
  line: FrontMatterLine,
  problems: string[]
): string[] => {
  problems.push(...listUnread(field, line));
  return listOf(line) ?? [];
};

/** `lands:` — one of the modes; anything else goes to `problems`. */
const readLands = (
  line: FrontMatterLine,
  problems: string[]
): LandsMode | null => {
  const value = scalarOf(line);
  if (value === null) {
    return null;
  }
  if (isOneOf(LANDS_MODES, value)) {
    return value;
  }
  problems.push(`lands: “${value}” is not one of ${LANDS_MODES.join(", ")}.`);
  return null;
};

/**
 * A mapping line's entries: one per line under it, or its flow mapping's
 * (`{a: 1, b: 2}`) as `split` splits what is inside the braces; undefined
 * when it is neither.
 */
const mappingEntries = (
  line: FrontMatterLine,
  split: (inner: string) => string[]
): string[] | undefined => {
  const value = withoutComment(line.value);
  if (value === "") {
    return line.under.map((under) => withoutComment(under)).filter(Boolean);
  }
  return value.startsWith("{") && value.endsWith("}")
    ? split(value.slice(1, -1))
    : undefined;
};

/**
 * `budget:` — `{usd: 2, turns: 40, minutes: 30}`, or the same keys one per
 * line under it. Dollars are a positive number; turns and minutes whole
 * numbers from 1. What does not read goes to `problems`.
 */
const readBudget = (
  line: FrontMatterLine,
  problems: string[]
): WorkBudget | null => {
  const value = withoutComment(line.value);
  const entries = mappingEntries(line, (inner) =>
    inner.split(",").filter((entry) => entry.trim())
  );
  if (!entries) {
    problems.push(
      `budget: “${value}” is not a budget like {usd: 2, turns: 40, minutes: 30}.`
    );
    return null;
  }
  const budget: WorkBudget = {};
  for (const entry of entries) {
    const found = BUDGET_ENTRY.exec(entry);
    const amount = Number(found?.[2]);
    const key = found?.[1];
    if (
      !(key && isOneOf(BUDGET_KEYS, key)) ||
      amount <= 0 ||
      (key !== "usd" && !Number.isInteger(amount))
    ) {
      problems.push(
        `budget: “${entry.trim()}” is not one of usd (dollars), turns or minutes (whole numbers) with a value above 0.`
      );
      continue;
    }
    budget[key] = amount;
  }
  return Object.keys(budget).length > 0 ? budget : null;
};

/**
 * The list fields an entry left out of would widen what an attempt does,
 * so a line of one that does not read whole holds every attempt
 * ({@link ParsedTask} `listsUnread`): `outputs` (a declared output not
 * passed over lands on the base branch), `owns` (a glob not claimed lets an
 * overlapping item run beside it), `checks` (a command not listed is not
 * run), `accounts` (a list left with no account reads as every account,
 * and which were meant is unknown) and `waits_on` (a wait not kept starts
 * it before what it waits on settles; an entry that names no target is
 * one such wait too). The others narrow what an attempt is given
 * or only sort and draw it (`context`, `labels`, `links`): what does not
 * read is a problem the board shows, and the rest is read.
 */
const GOVERNING_LISTS: ReadonlySet<string> = new Set([
  "outputs",
  "owns",
  "checks",
  "accounts",
  "waits_on",
] satisfies readonly TaskField[]);

const LIST_FIELDS = [
  "checks",
  "outputs",
  "context",
  "owns",
  "labels",
  "accounts",
] as const satisfies readonly TaskField[];
const SCALAR_FIELDS = [
  "stage",
  "issue",
  "type",
  "group",
  "rank",
] as const satisfies readonly TaskField[];

/** A flow mapping's entries (`{a: 1, b: "x, y"}`), split at the commas outside quotes; undefined when it is not one. */
const mappingOf = (line: FrontMatterLine): [string, string][] | undefined => {
  // Split at the commas outside quotes; an entry is no quoted scalar whole.
  const entries = mappingEntries(line, flowItems);
  if (!entries) {
    return;
  }
  const pairs: [string, string][] = [];
  for (const entry of entries.filter((each) => each.trim())) {
    const colon = entry.indexOf(":");
    if (colon === -1) {
      return;
    }
    pairs.push([
      entry.slice(0, colon).trim(),
      unquoted(entry.slice(colon + 1)),
    ]);
  }
  return pairs;
};

/** How `on:` is written. */
const ON_LIKE = '{cron: "0 9 * * 1-5", zone: Europe/London}';

/** `on:` — a cron and its zone; what does not read goes to `problems`. */
const readSchedule = (
  line: FrontMatterLine,
  problems: string[]
): TaskSchedule | null => {
  if (withoutComment(line.value) === "" && line.under.length === 0) {
    return null;
  }
  const pairs = mappingOf(line);
  const cron = pairs?.find(([key]) => key === "cron")?.[1]?.trim();
  const zone = pairs?.find(([key]) => key === "zone")?.[1]?.trim();
  const stray = pairs?.find(([key]) => key !== "cron" && key !== "zone");
  if (!(pairs && cron && zone) || stray) {
    problems.push(
      `on: “${withoutComment(line.value) || line.under.join(" ")}” is not a schedule like ${ON_LIKE}.`
    );
    return null;
  }
  return { cron, zone };
};

/** `target:` — one of the routine targets; anything else goes to `problems`. */
const readTarget = (
  line: FrontMatterLine,
  problems: string[]
): RoutineTarget | null => {
  const value = scalarOf(line);
  if (value === null) {
    return null;
  }
  if (isOneOf(ROUTINE_TARGETS, value)) {
    return value;
  }
  problems.push(
    `target: “${value}” is not one of ${ROUTINE_TARGETS.join(", ")}.`
  );
  return null;
};

/** `daily_cap_usd:` — dollars above 0; anything else goes to `problems`. */
const readCap = (line: FrontMatterLine, problems: string[]): number | null => {
  const value = scalarOf(line);
  if (value === null) {
    return null;
  }
  const amount = Number(value.replace(DOLLAR, ""));
  if (Number.isFinite(amount) && amount > 0) {
    return amount;
  }
  problems.push(
    `daily_cap_usd: “${value}” is not a number of dollars above 0.`
  );
  return null;
};

/** `mode:` — a permission mode CawCo offers; anything else goes to `problems`. */
const readMode = (
  line: FrontMatterLine,
  problems: string[]
): OfferedMode | null => {
  const value = scalarOf(line);
  if (value === null) {
    return null;
  }
  if (isOneOf(PERMISSION_MODES, value)) {
    return value;
  }
  problems.push(
    `mode: “${value}” is not one of ${PERMISSION_MODES.join(", ")}.`
  );
  return null;
};

/** `keep:` — true or false; anything else goes to `problems`. */
const readKeep = (
  line: FrontMatterLine,
  problems: string[]
): boolean | null => {
  const value = scalarOf(line)?.toLowerCase();
  if (value === undefined) {
    return null;
  }
  if (value === "true" || value === "false") {
    return value === "true";
  }
  problems.push(`keep: “${value}” is neither true nor false.`);
  return null;
};

/** `deadline:` — an ISO 8601 date or date-time; what does not read goes to `problems`. */
const readDeadline = (
  line: FrontMatterLine,
  problems: string[]
): string | null => {
  const value = scalarOf(line);
  if (value === null) {
    return null;
  }
  if (Number.isNaN(new Date(value).getTime())) {
    problems.push(
      `deadline: “${value}” is not a date: write an ISO 8601 date or date-time, like 2026-12-01.`
    );
    return null;
  }
  return value;
};

/** Reads one routine line into `fields`; false for a key that is none. */
const readTriggerField = (
  fields: TaskFields,
  field: string,
  line: FrontMatterLine,
  problems: string[]
): boolean => {
  switch (field) {
    case "on":
      fields.on = readSchedule(line, problems);
      return true;
    case "target":
      fields.target = readTarget(line, problems);
      return true;
    case "stop":
      fields.stop = scalarOf(line);
      return true;
    case "deadline":
      fields.deadline = readDeadline(line, problems);
      return true;
    case "daily_cap_usd":
      fields.dailyCapUsd = readCap(line, problems);
      return true;
    case "mode":
      fields.mode = readMode(line, problems);
      return true;
    case "keep":
      fields.keep = readKeep(line, problems);
      return true;
    case "check":
      fields.check = scalarOf(line);
      return true;
    case "check_on":
      fields.checkOn = readList("check_on", line, problems);
      return true;
    default:
      return false;
  }
};

/** Reads one known field into `fields`; false for a key a task file does not know. */
const readField = (
  fields: TaskFields,
  field: string,
  line: FrontMatterLine,
  problems: string[]
): boolean => {
  if (field === "waits_on") {
    fields.waitsOn = readWaits(line, problems);
  } else if (field === "links") {
    fields.links = readLinks(line, problems);
  } else if (field === "part_of") {
    fields.partOf = readEdge(field, line, problems);
  } else if (field === "found_in") {
    fields.foundIn = readFoundIn(line, problems);
  } else if (field === "duplicate_of") {
    fields.duplicateOf = readEdge(field, line, problems);
  } else if (isOneOf(LIST_FIELDS, field)) {
    fields[field] = readList(field, line, problems);
  } else if (isOneOf(SCALAR_FIELDS, field)) {
    fields[field] = scalarOf(line);
  } else if (field === "budget") {
    fields.budget = readBudget(line, problems);
  } else if (field === "lands") {
    fields.lands = readLands(line, problems);
  } else if (field === "runs_on") {
    fields.runsOn = scalarOf(line);
  } else {
    return readTriggerField(fields, field, line, problems);
  }
  return true;
};

/** A field a task file does not know, as its value reads: a list when written as one, else its scalar. */
const extraOf = (line: FrontMatterLine): ExtraValue => {
  const value = withoutComment(line.value);
  if (value.startsWith("[") || (value === "" && line.under.length > 0)) {
    return listOf(line) ?? [];
  }
  return scalarOf(line) ?? "";
};

/** Reads the known fields of a front matter block; what it cannot read goes to `problems`. */
const readFields = (
  lines: FrontMatterLine[],
  problems: string[]
): { fields: TaskFields; extra: Record<string, ExtraValue> } => {
  const fields = emptyFields();
  const extra: Record<string, ExtraValue> = {};
  for (const line of lines) {
    const field = line.key;
    if (field !== undefined && !readField(fields, field, line, problems)) {
      extra[field] = extraOf(line);
    }
  }
  return { fields, extra };
};

/** A task file's lines whose unread parts hold what they govern: its budget's, its governing lists', its routine's. */
const unreadOf = (lines: readonly FrontMatterLine[]) => {
  const budgetUnread: string[] = [];
  const listsUnread: string[] = [];
  const triggerUnread: string[] = [];
  const triggers = new Set<string>(TRIGGER_FIELDS);
  for (const line of lines) {
    const { key } = line;
    if (key === "budget") {
      readBudget(line, budgetUnread);
    } else if (key === "waits_on") {
      listsUnread.push(...waitsUnread(line));
    } else if (key !== undefined && GOVERNING_LISTS.has(key)) {
      listsUnread.push(...listUnread(key, line));
    } else if (key !== undefined && triggers.has(key)) {
      readTriggerField(emptyFields(), key, line, triggerUnread);
    }
  }
  return { budgetUnread, listsUnread, triggerUnread };
};

/** A front matter key a task file may carry beyond its own: what YAML reads bare. */
export const EXTRA_KEY = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/u;

// --- the body ------------------------------------------------------------------

interface BodySection {
  /** Where its heading line is, in the body's lines. */
  at: number;
  /** One past its last line. */
  end: number;
  heading: string;
}

/** What a section heading is called, for matching: lowercase letters only. */
const sectionName = (heading: string): string =>
  heading.toLowerCase().replace(NOT_LETTERS, "");
const isAcceptance = (heading: string): boolean =>
  sectionName(heading).startsWith("acceptance");
const isTodos = (heading: string): boolean =>
  ["todos", "todo"].includes(sectionName(heading));
const isComments = (heading: string): boolean =>
  sectionName(heading) === "comments";

/**
 * A comment entry's heading: `### <name> · <mover>[ · <id>] · <ISO time>`;
 * for one carried from an outside source, `### <login> · <source> · <its
 * URL> · <ISO time>` (`### robinvale · github · https://github.com/acme/app/
 * issues/1#issuecomment-6401439683 · 2026-10-25T09:12:00.000Z`).
 */
const COMMENT_HEADING = /^###\s+(.+)$/u;
const COMMENT_SEPARATOR = " · ";
const MIDDLE_DOT = /·/gu;
/** A carried comment's source and URL, from its heading's middle slots; null for any other. */
const viaOf = (
  name: string,
  slot: string,
  url: string,
  at: number
): ExternalComment | null => {
  const source = linkOfUrl(url)?.provider;
  const externalId = commentOfUrl(url);
  return source === slot && externalId
    ? {
        source,
        externalId,
        url,
        author: actorNamed(source, name),
        at,
        editedAt: null,
        direction: "in",
      }
    : null;
};

/** A comment heading's author, time and source; undefined when it is not one the hub wrote. */
const commentHeading = (
  heading: string
): Omit<TaskComment, "text"> | undefined => {
  const parts = heading.split(COMMENT_SEPARATOR).map((part) => part.trim());
  const at = Date.parse(parts.at(-1) ?? "");
  if (parts.length < 3 || Number.isNaN(at)) {
    return;
  }
  const name = parts[0] ?? "";
  const mover = parts[1] ?? "";
  // @limit external: format: a comment heading's fields are name, mover, an optional id and the date; an id makes four
  const id = parts.length > 3 ? (parts[2] ?? null) : null;
  const via = parts.length === 4 ? viaOf(name, mover, id ?? "", at) : null;
  return {
    at,
    author: {
      name,
      mover: TASK_MOVERS.find((one) => one === mover) ?? null,
      id: via ? null : id,
    },
    via,
  };
};

/** One comment entry and where it stands in the body: its heading's line, and one past its last. */
interface CommentEntry {
  comment: TaskComment;
  end: number;
  heading: number;
}

/** The entries of a `## Comments` section, oldest first, skipping anything inside a code fence (`fenced`). */
const commentEntries = (
  lines: string[],
  section: BodySection | undefined,
  fenced: readonly boolean[]
): CommentEntry[] => {
  const entries: CommentEntry[] = [];
  if (!section) {
    return entries;
  }
  let open:
    | { head: Omit<TaskComment, "text">; heading: number; lines: string[] }
    | undefined;
  const close = (end: number) => {
    if (open) {
      entries.push({
        comment: { ...open.head, text: textOf(open.lines) },
        heading: open.heading,
        end,
      });
    }
  };
  for (let at = section.at + 1; at < section.end; at += 1) {
    const raw = (lines[at] ?? "").replace(CR, "");
    const heading = fenced[at] ? undefined : COMMENT_HEADING.exec(raw)?.[1];
    const head = heading === undefined ? undefined : commentHeading(heading);
    if (head) {
      close(at);
      open = { head, heading: at, lines: [] };
    } else {
      open?.lines.push(raw);
    }
  }
  close(section.end);
  return entries;
};

/** The body's `## ` sections, skipping anything inside a code fence (`fenced`). */
const sectionsOf = (
  lines: string[],
  fenced: readonly boolean[]
): BodySection[] => {
  const sections: BodySection[] = [];
  for (const [at, line] of lines.entries()) {
    const heading = fenced[at] ? undefined : SECTION.exec(line.replace(CR, ""));
    if (heading) {
      const last = sections.at(-1);
      if (last) {
        last.end = at;
      }
      sections.push({ at, end: lines.length, heading: heading[1] });
    }
  }
  return sections;
};

/** Lines as a block of text: blank lines at either end dropped. */
const textOf = (lines: string[]): string =>
  lines
    .map((line) => line.replace(CR, ""))
    .join("\n")
    .trim();

/** Where the title line is in the preamble, or -1. */
const titleLine = (lines: string[], end: number): number => {
  for (let at = 0; at < end; at += 1) {
    if (lines[at].trim() === "") {
      continue;
    }
    return TITLE.test(lines[at].replace(CR, "")) ? at : -1;
  }
  return -1;
};

const indentWidth = (indent: string): number =>
  [...indent].reduce((width, char) => width + (char === "\t" ? 4 : 1), 0);

interface TodoLine extends Todo {
  indent: number;
  /** Its line in the body. */
  line: number;
}

/** A to-do line's words after its box: its marker, text and promoted link. */
const todoWords = (words: string): Pick<Todo, "id" | "promoted" | "text"> => {
  let text = words;
  const marker = TODO_MARKER.exec(text);
  if (marker) {
    text = text.slice(marker[0].length);
  }
  const promoted = PROMOTED.exec(text);
  if (promoted) {
    text = text.slice(0, promoted.index).trimEnd();
  }
  return {
    id: marker?.[1] ?? null,
    text: text.trim(),
    promoted: promoted ? taskId(Number(promoted[1])) : null,
  };
};

/** The checkbox lines of a section, as a tree read off their indentation, skipping anything inside a code fence (`fenced`). */
const todosOf = (
  lines: string[],
  section: BodySection | undefined,
  fenced: readonly boolean[]
) => {
  const todos: TodoLine[] = [];
  if (!section) {
    return todos;
  }
  const stack: { indent: number; children: number; path: string }[] = [];
  let topLevel = 0;
  for (let line = section.at + 1; line < section.end; line += 1) {
    const raw = lines[line].replace(CR, "");
    const box = fenced[line] ? undefined : TODO_LINE.exec(raw);
    if (!box) {
      continue;
    }
    const indent = indentWidth(box[1]);
    while (stack.length > 0 && (stack.at(-1)?.indent ?? 0) >= indent) {
      stack.pop();
    }
    const parent = stack.at(-1);
    let path: string;
    if (parent) {
      parent.children += 1;
      path = `${parent.path}.${parent.children}`;
    } else {
      topLevel += 1;
      path = String(topLevel);
    }
    todos.push({
      ...todoWords(box[4] ?? ""),
      path,
      done: box[3] !== " ",
      depth: stack.length,
      indent,
      line,
    });
    stack.push({ indent, children: 0, path });
  }
  return todos;
};

/** A task's acceptance criteria, one each: its list items, else the whole text as one. */
export const criteriaOf = (acceptance: string): string[] => {
  const items = acceptance
    .split("\n")
    .map((line) => CRITERION_LINE.exec(line.replace(CR, ""))?.[3]?.trim())
    .filter((item): item is string => Boolean(item));
  return items.length > 0 ? items : [acceptance.trim()].filter(Boolean);
};

/** A comment entry's heading line (`addComment`): the hub's actor's, or a carried comment's source and URL. */
const commentHeadingLine = (
  author: TaskCommentAuthor,
  at: Date,
  via: ExternalComment | null
): string => {
  const name = author.name.replace(MIDDLE_DOT, "-").replace(SPACES, " ");
  const slots = via
    ? [via.source, via.url]
    : [author.mover ?? "someone", ...(author.id ? [author.id] : [])];
  return `### ${[name.trim() || "someone", ...slots, at.toISOString()].join(COMMENT_SEPARATOR)}`;
};

// --- the document --------------------------------------------------------------

/**
 * A task file held for reading and for changing in place. `read()` answers
 * what it says; the setters change only their own lines; `toString()` is the
 * file, byte for byte as read wherever nothing was set.
 */
export class TaskDoc {
  /** The front matter's lines, or undefined while the file has none. */
  private front: FrontMatterLine[] | undefined;
  private readonly body: string[];
  /** The body's {@link layout} as last read, and the text it was read of. */
  private laid:
    | { fenced: readonly boolean[]; sections: BodySection[]; text: string }
    | undefined;
  readonly path: string;

  constructor(path: string, content: string) {
    this.path = path;
    const block = frontMatterBlock(content);
    this.front = block?.lines;
    this.body = (block ? block.body : content).split("\n");
  }

  /** A new task's file: its fields, title and sections, the two owned sections always present. */
  static create(
    path: string,
    input: {
      acceptance?: string;
      description?: string;
      fields: Partial<TaskFields>;
      title: string;
      todos?: string[];
    }
  ): TaskDoc {
    const fields = { ...emptyFields(), ...input.fields };
    const front = TASK_FIELDS.flatMap((field) => {
      const value = renderField(field, fields[FIELD_KEYS[field]]);
      return value === undefined ? [] : [`${field}: ${value}`];
    });
    const description = input.description?.trim();
    const acceptance = input.acceptance?.trim();
    const todos = (input.todos ?? []).map(
      (text, index) => `- [ ] [td-${index + 1}] ${text}`
    );
    const lines = [
      "---",
      ...front,
      "---",
      `# ${input.title}`,
      "",
      ...(description ? [description, ""] : []),
      "## Acceptance criteria",
      "",
      ...(acceptance ? [acceptance, ""] : []),
      "## To-dos",
      "",
      ...(todos.length > 0 ? [...todos, ""] : []),
    ];
    return new TaskDoc(path, lines.join("\n"));
  }

  /**
   * Which of the body's lines are fenced code, and its sections. Finding the
   * fences runs a markdown lexer over the whole body, nearly all of what a
   * read costs, so it is done once for the text the body holds: a setter
   * that changes the body changes that text, and the next look reads it anew.
   */
  private layout(): {
    fenced: readonly boolean[];
    sections: BodySection[];
  } {
    const text = this.body.join("\n");
    if (this.laid?.text !== text) {
      const fenced = fencedLines(text);
      this.laid = { fenced, sections: sectionsOf(this.body, fenced), text };
    }
    return this.laid;
  }

  /** What its front matter says alone: the body is not read. */
  fields(): TaskFields {
    return readFields(this.front ?? [], []).fields;
  }

  read(): ParsedTask {
    const problems: string[] = [];
    if (!this.front) {
      problems.push("The file has no front matter (a --- block on top).");
    }
    const { fields, extra } = readFields(this.front ?? [], problems);
    if (this.front && !fields.stage) {
      problems.push("The front matter names no stage.");
    }
    const { budgetUnread, listsUnread, triggerUnread } = unreadOf(
      this.front ?? []
    );
    const { sections } = this.layout();
    const preambleEnd = sections[0]?.at ?? this.body.length;
    const title = titleLine(this.body, preambleEnd);
    const description = textOf(this.body.slice(title + 1, preambleEnd));
    const acceptance = sections.find((section) =>
      isAcceptance(section.heading)
    );
    return {
      fields,
      extra,
      title:
        title === -1
          ? null
          : (TITLE.exec(this.body[title].replace(CR, ""))?.[1] ?? null),
      description,
      acceptance: acceptance
        ? textOf(this.body.slice(acceptance.at + 1, acceptance.end))
        : "",
      todos: this.todoLines().map(
        ({ indent: _indent, line: _line, ...todo }) => todo
      ),
      comments: this.commentEntries().map((entry) => entry.comment),
      sections: sections
        .filter(
          (section) =>
            !(
              isAcceptance(section.heading) ||
              isTodos(section.heading) ||
              isComments(section.heading)
            )
        )
        .map((section) => ({
          heading: section.heading,
          text: textOf(this.body.slice(section.at + 1, section.end)),
        })),
      problems,
      budgetUnread: budgetUnread.join(" ") || null,
      listsUnread: listsUnread.join(" ") || null,
      triggerUnread: triggerUnread.join(" ") || null,
    };
  }

  /**
   * What its `field:` line holds that does not read as its list, one
   * sentence each, quoted ({@link listUnread}); empty when it reads whole or
   * there is none. A line that reads as an empty list reads.
   */
  unreadOfList(field: "accounts"): string[] {
    const line = this.front?.find((each) => each.key === field);
    return line ? listUnread(field, line) : [];
  }

  /** Whether its file makes it a routine: it carries `target:` or `on:` (§5.5), read or not. */
  startsOnItsOwn(): boolean {
    return (this.front ?? []).some(
      (line) => line.key === "target" || line.key === "on"
    );
  }

  /** The title the file gives, else one from its name. */
  title(): string {
    return this.read().title ?? titleFromPath(this.path);
  }

  /** The front matter fields a task file does not know, each as its one scalar; a field written as a list or block is left out. */
  extraFields(): Record<string, string> {
    const known = new Set<string>(TASK_FIELDS);
    const fields: Record<string, string> = {};
    for (const line of this.front ?? []) {
      if (line.key === undefined || known.has(line.key) || line.under.length) {
        continue;
      }
      const value = scalarOf(line);
      if (value !== null && !value.startsWith("[") && !value.startsWith("{")) {
        fields[line.key] = value;
      }
    }
    return fields;
  }

  toString(): string {
    const body = this.body.join("\n");
    if (!this.front) {
      return body;
    }
    const front = this.front.flatMap((line) => [line.raw, ...line.under]);
    return ["---", ...front, "---", body].join("\n");
  }

  // --- front matter ---

  /** Sets one field: its line rewritten in place, added after the known fields, or removed when empty. */
  setField<F extends TaskField>(field: F, value: TaskFieldValue<F>): void {
    const rendered = renderField(field, value);
    const lines = this.front ?? [];
    this.front = lines;
    const at = lines.findIndex((each) => each.key === field);
    if (rendered === undefined) {
      if (at !== -1) {
        lines.splice(at, 1);
      }
      return;
    }
    const written: FrontMatterLine = {
      key: field,
      value: rendered,
      raw: `${field}: ${rendered}`,
      under: [],
    };
    if (at !== -1) {
      lines[at] = written;
      return;
    }
    // After the last known field that comes before it in the canonical order.
    const order = TASK_FIELDS.indexOf(field);
    let after = -1;
    for (const [index, other] of lines.entries()) {
      const rank = isOneOf(TASK_FIELDS, other.key)
        ? TASK_FIELDS.indexOf(other.key)
        : -1;
      if (rank !== -1 && rank < order) {
        after = index;
      }
    }
    lines.splice(after + 1, 0, written);
  }

  /**
   * The links this file carries under the keys task files used before task
   * links were one blocking edge (`after`, `parent`, `related`), each read
   * as a task id; taken out of the front matter. Undefined, nothing taken,
   * when it carries none of them: tasks.ts `migrateLinks` rewrites them.
   */
  takeLegacyLinks():
    { after: string[]; parent: string | null; related: string[] } | undefined {
    const lines = this.front ?? [];
    const legacy = new Set<string>(LEGACY_LINK_KEYS);
    const found = lines.filter(
      (line) => line.key !== undefined && legacy.has(line.key)
    );
    if (found.length === 0) {
      return;
    }
    const tasks = (key: string): string[] => {
      const line = found.find((each) => each.key === key);
      return [
        ...new Set(
          (line ? (listOf(line) ?? []) : [])
            .map((item) => normaliseTaskRef(item))
            .filter((ref): ref is string => ref !== undefined)
        ),
      ];
    };
    this.front = lines.filter((line) => !found.includes(line));
    return {
      after: tasks("after"),
      parent: tasks("parent")[0] ?? null,
      related: tasks("related"),
    };
  }

  /**
   * Sets one field a task file does not know (`priority`, `due`): its line
   * rewritten in place, added at the end of the front matter, or removed
   * when the value is empty. A list is written `[a, b]`.
   */
  setExtra(key: string, value: ExtraValue): void {
    const lines = this.front ?? [];
    this.front = lines;
    const at = lines.findIndex((each) => each.key === key);
    const empty = Array.isArray(value) ? value.length === 0 : value === "";
    if (empty) {
      if (at !== -1) {
        lines.splice(at, 1);
      }
      return;
    }
    const rendered = Array.isArray(value)
      ? `[${value.map(renderItem).join(", ")}]`
      : renderScalar(value);
    const written: FrontMatterLine = {
      key,
      value: rendered,
      raw: `${key}: ${rendered}`,
      under: [],
    };
    if (at === -1) {
      lines.push(written);
    } else {
      lines[at] = written;
    }
  }

  // --- body ---

  setTitle(title: string): void {
    const { sections } = this.layout();
    const at = titleLine(this.body, sections[0]?.at ?? this.body.length);
    if (at === -1) {
      this.body.splice(0, 0, `# ${title}`, "");
    } else {
      this.body[at] = `# ${title}`;
    }
  }

  setDescription(text: string): void {
    const { sections } = this.layout();
    const end = sections[0]?.at ?? this.body.length;
    const title = titleLine(this.body, end);
    const start = title === -1 ? 0 : title + 1;
    const trimmed = text.trim();
    const lines =
      title === -1
        ? [...(trimmed ? [trimmed, ""] : [])]
        : ["", ...(trimmed ? [trimmed, ""] : [])];
    this.body.splice(start, end - start, ...lines);
  }

  setAcceptance(text: string): void {
    this.setSection(isAcceptance, "Acceptance criteria", text, true);
  }

  /**
   * Ticks the acceptance criteria {@link criteriaOf} reads, as a close that
   * found them met writes them: each list item's box set (one added where it
   * had none); text with no list item becomes one ticked item. Answers how
   * many it ticked.
   */
  tickCriteria(): number {
    const section = this.layout().sections.find((each) =>
      isAcceptance(each.heading)
    );
    if (!section) {
      return 0;
    }
    let ticked = 0;
    for (let at = section.at + 1; at < section.end; at += 1) {
      const item = CRITERION_LINE.exec(this.body[at].replace(CR, ""));
      const words = item?.[3]?.trim();
      if (item && words) {
        this.body[at] = `${item[1]}${item[2]} [x] ${words}`;
        ticked += 1;
      }
    }
    if (ticked > 0) {
      return ticked;
    }
    const text = textOf(this.body.slice(section.at + 1, section.end));
    if (!text) {
      return 0;
    }
    this.setAcceptance(`- [x] ${text.replace(SPACES, " ")}`);
    return 1;
  }

  /** Replaces a section's text, or adds the section (the acceptance criteria before the to-dos). */
  private setSection(
    matches: (heading: string) => boolean,
    heading: string,
    text: string,
    beforeTodos: boolean
  ): void {
    const { sections } = this.layout();
    const trimmed = text.trim();
    const lines = ["", ...(trimmed ? [trimmed, ""] : [])];
    const section = sections.find((each) => matches(each.heading));
    if (section) {
      this.body.splice(section.at + 1, section.end - section.at - 1, ...lines);
      return;
    }
    const todos = beforeTodos
      ? sections.find((each) => isTodos(each.heading))
      : undefined;
    const at = todos ? todos.at : this.body.length;
    if (!todos) {
      this.endWithBlank();
    }
    this.body.splice(
      todos ? at : this.body.length,
      0,
      `## ${heading}`,
      ...lines
    );
  }

  /**
   * Adds one line to the `## Notes` section, making the section at the end
   * when there is none: what the hub says about the task (tasks.ts).
   */
  addNote(text: string): void {
    const line = `- ${text.replace(SPACES, " ").trim()}`;
    const section = this.layout().sections.find(
      (each) => each.heading.trim().toLowerCase() === "notes"
    );
    if (!section) {
      this.endWithBlank();
      this.body.push("## Notes", "", line, "");
      return;
    }
    let at = section.end;
    while (at > section.at + 1 && this.body[at - 1]?.trim() === "") {
      at -= 1;
    }
    this.body.splice(at, 0, line);
  }

  /**
   * Adds one entry to the `## Comments` section, making the section at the
   * end when there is none: a `### <name> · <mover>[ · <id>] · <time>`
   * heading, or for one carried from an outside source (`via`) a
   * `### <login> · <source> · <URL> · <time>` one, and the text under it.
   * Only the hub writes one (tasks.ts `comment`); entries are never taken
   * out, and only the hub's sync changes one ({@link editComment}).
   */
  addComment(
    author: TaskCommentAuthor,
    at: Date,
    text: string,
    via: ExternalComment | null = null
  ): void {
    const entry = [commentHeadingLine(author, at, via), "", text.trim(), ""];
    const section = this.layout().sections.find((each) =>
      isComments(each.heading)
    );
    if (!section) {
      this.endWithBlank();
      this.body.push("## Comments", "", ...entry);
      return;
    }
    let { end } = section;
    while (end > section.at + 1 && this.body[end - 1]?.trim() === "") {
      end -= 1;
    }
    this.body.splice(end, 0, "", ...entry.slice(0, -1));
  }

  /** The `## Comments` section's entries, each with where it stands in the body. */
  private commentEntries(): CommentEntry[] {
    const { fenced, sections } = this.layout();
    return commentEntries(
      this.body,
      sections.find((section) => isComments(section.heading)),
      fenced
    );
  }

  /**
   * Rewrites the words of the entry carried from `url` (its heading names
   * it), its heading as it was: the source changed them (tasks.ts
   * `editComment`, the hub's sync alone). Answers false when no entry names
   * that URL.
   */
  editComment(url: string, text: string): boolean {
    const entry = this.entryWhere((comment) => comment.via?.url === url);
    if (entry) {
      this.body.splice(
        entry.heading + 1,
        entry.end - entry.heading - 1,
        "",
        text.trim()
      );
    }
    return entry !== undefined;
  }

  /** The first entry `matches` takes: its heading's line, and one past its last line of words. */
  private entryWhere(
    matches: (comment: TaskComment) => boolean
  ): { end: number; heading: number } | undefined {
    const entry = this.commentEntries().find((each) => matches(each.comment));
    if (!entry) {
      return;
    }
    let { end } = entry;
    while (end > entry.heading + 1 && this.body[end - 1]?.trim() === "") {
      end -= 1;
    }
    return { heading: entry.heading, end };
  }

  /** The `## Comments` section's lines, its heading first and its trailing blank lines left off; undefined when there is none. */
  commentsSection(): string[] | undefined {
    const section = this.layout().sections.find((each) =>
      isComments(each.heading)
    );
    if (!section) {
      return;
    }
    const lines = this.body.slice(section.at, section.end);
    while (lines.length > 1 && lines.at(-1)?.trim() === "") {
      lines.pop();
    }
    return lines;
  }

  /**
   * Puts `lines` (a `## Comments` section, as {@link commentsSection} reads
   * one) in place of this file's section, or at the end when it has none;
   * undefined takes the section out. The hub's own record of the comments
   * put back over an edit made around it (tasks.ts `settle`).
   */
  setCommentsSection(lines: string[] | undefined): void {
    const section = this.layout().sections.find((each) =>
      isComments(each.heading)
    );
    const block = lines ? [...lines, ""] : [];
    if (section) {
      this.body.splice(section.at, section.end - section.at, ...block);
    } else if (lines) {
      this.endWithBlank();
      this.body.push(...block);
    }
  }

  /** Makes the body end in one blank line before something is appended. */
  private endWithBlank(): void {
    while (this.body.length > 1 && this.body.at(-1)?.trim() === "") {
      this.body.pop();
    }
    if (this.body.length > 0 && this.body.at(-1)?.trim() !== "") {
      this.body.push("");
    }
  }

  // --- to-dos ---

  private todoLines(): TodoLine[] {
    const { fenced, sections } = this.layout();
    return todosOf(
      this.body,
      sections.find((section) => isTodos(section.heading)),
      fenced
    );
  }

  /** A to-do by its id (`td-3`) or position (`2.1`), or a refusal sentence. */
  findTodo(ref: string): Todo | string {
    const found = this.findTodoLine(ref);
    if (typeof found === "string") {
      return found;
    }
    const { indent: _indent, line: _line, ...todo } = found;
    return todo;
  }

  /** The task's id from its file name, for sentences. */
  private name(): string {
    const number = fileTaskNumber(this.path);
    return number === undefined ? this.path : taskId(number);
  }

  private findTodoLine(ref: string): TodoLine | string {
    const linked = linkedTodo(ref);
    const name = linked?.todo ?? ref.trim();
    if (linked && linked.task !== this.name()) {
      return `${name} there is a to-do of ${linked.task}, not of ${this.name()}: name ${linked.task} as the task.`;
    }
    const todos = this.todoLines();
    if (TODO_ID.test(name)) {
      return (
        todos.find((todo) => todo.id === name) ??
        `${this.name()} has no to-do ${name}.`
      );
    }
    if (TODO_PATH.test(name)) {
      return (
        todos.find((todo) => todo.path === name) ??
        `${this.name()} has no to-do at position ${name}.`
      );
    }
    return `“${name}” names no to-do: use its link, its id, like td-3, or its position, like 2.1.`;
  }

  /** Ticks or unticks a to-do; answers a refusal sentence, or undefined when done. */
  tickTodo(ref: string, done: boolean): string | undefined {
    const todo = this.findTodoLine(ref);
    if (typeof todo === "string") {
      return todo;
    }
    this.body[todo.line] = this.body[todo.line].replace(
      BOX,
      done ? "[x]" : "[ ]"
    );
  }

  /** Rewords a to-do, keeping its box, marker and promoted link. */
  editTodo(ref: string, text: string): string | undefined {
    const todo = this.findTodoLine(ref);
    if (typeof todo === "string") {
      return todo;
    }
    const box = TODO_LINE.exec(this.body[todo.line].replace(CR, ""));
    const indent = box?.[1] ?? "";
    const bullet = box?.[2] ?? "-";
    const promoted = todo.promoted
      ? ` → #${taskNumber(todo.promoted) ?? ""}`
      : "";
    this.body[todo.line] =
      `${indent}${bullet} [${todo.done ? "x" : " "}] ${todo.id ? `[${todo.id}] ` : ""}${text}${promoted}`;
  }

  /**
   * Adds an open to-do with the task's next marker: after `under`'s last
   * descendant, one level in, or at the end of the list. Answers the new
   * to-do's id, or a refusal sentence.
   */
  addTodo(text: string, under?: string): { id: string } | string {
    const todos = this.todoLines();
    const next =
      Math.max(
        0,
        ...todos.map((todo) => Number(TODO_ID.exec(todo.id ?? "")?.[1] ?? 0))
      ) + 1;
    const id = `td-${next}`;
    let indent = todos[0] ? " ".repeat(todos[0].indent) : "";
    let at: number;
    if (under === undefined) {
      const last = todos.at(-1);
      if (last) {
        at = last.line + 1;
      } else {
        at = this.todoSectionEnd();
      }
    } else {
      const parent = this.findTodoLine(under);
      if (typeof parent === "string") {
        return parent;
      }
      const index = todos.findIndex((todo) => todo.line === parent.line);
      let last = parent;
      for (const todo of todos.slice(index + 1)) {
        if (todo.indent <= parent.indent) {
          break;
        }
        last = todo;
      }
      at = last.line + 1;
      const child = todos[index + 1];
      const step =
        child && child.indent > parent.indent
          ? child.indent - parent.indent
          : 2;
      indent = " ".repeat(parent.indent + step);
    }
    this.body.splice(at, 0, `${indent}- [ ] [${id}] ${text}`);
    return { id };
  }

  /**
   * The to-dos attempts' plans offered ({@link OFFERED}), settled: an
   * unticked one of a `finished` task goes, its own wrapped lines with it,
   * and any other becomes a plain to-do. What stays under one that goes
   * moves up into its place. Answers how many went and how many are plain.
   */
  settleOffered(finished: boolean): { plain: number; removed: number } {
    const counts = { plain: 0, removed: 0 };
    const todos = this.todoLines();
    /** The to-dos the walk is inside, outermost first: where each stood, how far its children move back, and the place they never move past. */
    const inside: { floor: number; indent: number; shift: number }[] = [];
    const gone = new Set<number>();
    for (const [index, todo] of todos.entries()) {
      while ((inside.at(-1)?.indent ?? -1) >= todo.indent) {
        inside.pop();
      }
      const { floor, shift } = inside.at(-1) ?? { floor: 0, shift: 0 };
      const place = Math.max(floor, todo.indent - shift);
      const line = this.body[todo.line];
      const offered = OFFERED.test(line);
      if (offered && finished && !todo.done) {
        counts.removed += 1;
        gone.add(todo.line);
        for (const at of this.wrappedUnder(todo, todos)) {
          gone.add(at);
        }
        const step = Math.max(0, (todos[index + 1]?.indent ?? 0) - todo.indent);
        inside.push({ floor: place, indent: todo.indent, shift: shift + step });
        continue;
      }
      counts.plain += offered ? 1 : 0;
      const plain = line.replace(OFFERED, "$1");
      this.body[todo.line] =
        place === todo.indent
          ? plain
          : `${" ".repeat(place)}${plain.trimStart()}`;
      inside.push({ floor, indent: todo.indent, shift });
    }
    const section = this.layout().sections.find((each) =>
      isTodos(each.heading)
    );
    if (section && gone.size > 0) {
      const kept = this.body
        .slice(section.at + 1, section.end)
        .filter((_, index) => !gone.has(section.at + 1 + index));
      const empty = kept.every((line) => line.trim() === "");
      this.body.splice(
        section.at + 1,
        section.end - section.at - 1,
        ...(empty ? [""] : kept)
      );
    }
    return counts;
  }

  /** The lines a to-do's own words wrap onto: those right after it, indented past it, up to a blank one or the next to-do. */
  private wrappedUnder(todo: TodoLine, todos: readonly TodoLine[]): number[] {
    const next = todos.find((one) => one.line > todo.line)?.line;
    const lines: number[] = [];
    for (let at = todo.line + 1; at < (next ?? this.body.length); at += 1) {
      const line = this.body[at];
      const indent = indentWidth(LEADING_SPACE.exec(line)?.[0] ?? "");
      if (line.trim() === "" || indent <= todo.indent) {
        break;
      }
      lines.push(at);
    }
    return lines;
  }

  /** Where the first to-do of an empty `## To-dos` goes, making the section when there is none. */
  private todoSectionEnd(): number {
    const section = this.layout().sections.find((each) =>
      isTodos(each.heading)
    );
    if (!section) {
      this.endWithBlank();
      this.body.push("## To-dos", "", "");
      return this.body.length - 1;
    }
    let at = section.end;
    while (at > section.at + 1 && this.body[at - 1].trim() === "") {
      at -= 1;
    }
    if (at === section.at + 1) {
      // An empty section: a blank line under the heading, the list, one blank.
      this.body.splice(at, section.end - at, "", "");
      return at + 1;
    }
    return at;
  }
}

/** To-do changes made together, in one commit. A to-do is named by id (`td-3`) or position (`2.1`). */
export interface TodoChanges {
  add?: { text: string; under?: string }[];
  edit?: { todo: string; text: string }[];
  tick?: string[];
  untick?: string[];
}
