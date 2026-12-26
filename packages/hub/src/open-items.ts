/**
 * A session's open items: its open questions, promises, decisions with their
 * reasons, and the files to read again, kept in records rather than prose,
 * so that no summary decides what survives a compaction.
 *
 * - **Filing** ({@link filingPrompt}): before the hub compacts a session
 *   (after a move at its account's limit), before a person's Continue opens
 *   a new session, and once a turn ends with its context within its
 *   compaction policy's `fileRoom` of where its harness compacts it on its
 *   own, later (compaction.ts `fileAtThreshold`), the session takes one turn
 *   whose only job is to file what is open into its records. On a real
 *   13-hour chat, native compaction alone answered 16% of probes, CawCo's summary 35%, native
 *   compaction with the open items filed first 47%, and with only the
 *   records that already existed 17% (the continuation evaluation,
 *   2026-10-16): the filing is what carries.
 * - **Reading** ({@link createOpenItems}): code builds the "Open items"
 *   section from those rows, word for word: the session's plan (the tasks
 *   and to-dos it works on, still open), its task's open to-dos, every
 *   question its delegation tree put to the person, open or answered
 *   and not yet taken (artifacts/questions.ts, its own first, an ended
 *   delegate's taken up by it), its asks (asks.ts: those open, each question with its options
 *   and what waits on it, then its questions answered most lately, with
 *   his answer), what the check of its own work and the work it directs wait
 *   on, every question its project holds open for the person
 *   (open-asks.ts), and last the open tasks it filed, as many of them whole
 *   as a tool's answer has room for. Every harness has it listed after each
 *   of its compactions,
 *   whoever asked for it, each reading the `open_items` tool: Claude Code
 *   and Codex through the agent's SessionStart hook on the `compact` source
 *   (claude.ts, codex-hook.ts), Antigravity through its hook on the next
 *   model call (agy-runtime.ts `#itemsOwed`), pi as a message that starts no turn on its
 *   `compaction_end` (pi-runtime.ts), OpenCode as synthetic input that starts
 *   no turn on its `session.compaction.ended` (CawCo's plugin,
 *   opencode-plugin.ts). A person's Continue opens the new session on it.
 */

import { waitsOf } from "@cawco/core/ask-card";
import { type AskRecord, askLink, askOutcome } from "@cawco/core/asks";
import type {
  ContextFill,
  FiledRecords,
  FilingWrote,
} from "@cawco/core/context-filing";
import type { PlanStep, SessionPlan, TaskTodo } from "@cawco/core/plan";
import { TOOL_ANSWER_CHARS } from "@cawco/core/prompt-budget";
import type { InstanceRow } from "@cawco/core/protocol";
import { taskLink, todoLink } from "@cawco/core/references";
import { askStanceLine } from "@cawco/core/words/ask-lines";
import { changingLines } from "@cawco/core/words/changing-lines";
import { contextWords } from "@cawco/core/words/context";
import { commentAbroad } from "@cawco/core/words-with-files";
import { ElysiaStatus, problem } from "elysia";
import type { QuestionAnswer } from "./artifacts/questions";
import type { Artifacts } from "./artifacts/service";
import type { AskedOf } from "./artifacts/shapes";
import type { Changing } from "./changing";
import type { DbShape } from "./db";
import type { OpenAsk, WorkWait } from "./open-asks";
import type { Plans } from "./plans";
import { ago } from "./presenters/words";
import { recordsProjectOf } from "./records-project";

import type { Tasks } from "./tasks";

/**
 * The filing turn's message: the hub's word to the session, standing alone.
 * It names every record a session has, by the tool that writes it, and asks
 * for nothing else. `then`: what follows the turn, a compaction of this
 * conversation, or a new session continuing it. `fill`: the reading a
 * filing at the session's context threshold fired at, whose turn opens on
 * how full its context is and closes on its harness compacting it later,
 * on its own; the body between is the same.
 */
export const filingPrompt = (
  then: "compacted" | "continued",
  fill?: ContextFill
): string =>
  [
    ...(fill
      ? [contextWords.filingFact(fill.tokens, fill.compactsAt), ""]
      : []),
    `Before this conversation is ${then === "compacted" ? "compacted" : "continued in a new session"}, file everything still open into your records, so it outlives the ${then === "compacted" ? "compaction" : "move"}: the hub lists those records word for word ${then === "compacted" ? "after it" : "in the new session's opening"}. This turn does only that.`,
    "",
    "- Work that must outlive this conversation and every promise made: a task (`task_create`), or a to-do on the task it belongs to (`todo_write` with `task` and `add`). Your task's to-dos you finished: `todo_write` with `tick`.",
    "- A decision taken on a task, with its reason, a constraint the person set (in plain words, never quoting them), an approach ruled out and why, and the files, paths, commands, ids and links to read again: a comment on that task (`task_comment`).",
    "- A question still waiting on the person stays where you asked it: it is listed again from its record.",
    "",
    "Write again only what changed or is missing. Then end your turn.",
    ...(fill ? ["", contextWords.filingLater] : []),
  ].join("\n");

/**
 * The focus the hub's `/compact` carries, on every harness: what its summary
 * keeps. One that takes no focus (Codex) compacts by its own prompt. The open items themselves come back from the records after it,
 * which every harness lists (the module's doc).
 */
export const COMPACT_FOCUS =
  "Keep, word for word where short: what the person asked, decided, ruled out or set as a constraint, with their reasons; what was tried and why it was set aside; where the work stands; the names, numbers, paths, commands, ids and links in play. Open questions, promises and next steps are listed again after this from the session's records.";

/** The heading every Open items section opens with. */
const OPEN_ITEMS_HEADING =
  "## Open items (this session's records, word for word)";

/** What the reader gathered: each source's rows, as stored. */
export interface OpenItemRows {
  /** Its asks: those still open (approvals and questions), then its questions answered most lately, the newest answer first. */
  asks: AskRecord[];
  /** Its open asks off the person's list while what they ask about is changed (changing.ts), by id, each with what brings it back in words (null: the work on it). */
  changing: ReadonlyMap<string, string | null>;
  /** Its plan: the tasks and to-dos it works on, and an attempt's task with its to-dos. */
  plan: SessionPlan | null;
  /** Every question its project holds open for the person, newest first, each naming its asker: the project's list (open-asks.ts). */
  projectAsks: OpenAsk[];
  /** The project its records live in (records-project.ts). */
  projectId: string;
  /** Every question its delegation tree put to the person, open or answered, its own first (artifacts/service.ts `questions`). */
  questions: AskedOf[];
  /** The open tasks it filed, each with its description and open to-dos. */
  tasks: {
    description: string;
    id: string;
    number: number;
    stage: string;
    title: string;
    todos: TaskTodo[];
  }[];
  /** What its work waits on beside those: the asks of the sessions under it, and of the checks of its own work (open-asks.ts `waits`). */
  waits: WorkWait[];
}

/** A step's record by its link, its words the label; a gone one's handle and words. */
const stepRecordWords = (projectId: string, step: PlanStep): string => {
  if (step.gone) {
    return `${step.id} ${step.content}`;
  }
  return step.todo
    ? todoLink(projectId, step.task, step.todo, step.content)
    : taskLink(projectId, step.task, step.content);
};

/** A step's line: its status, then its record ({@link stepRecordWords}). */
const stepLine =
  (projectId: string) =>
  (step: PlanStep): string =>
    `${"  ".repeat(step.depth)}- [${step.status}] ${stepRecordWords(projectId, step)}`;

/** A to-do's line: its link, its words the label, when it has an id and a task; else its marker or position and its words. */
const todoLine =
  (projectId: string, task: string | undefined) =>
  (todo: TaskTodo): string =>
    `${"  ".repeat(todo.depth)}- ${
      task && todo.id
        ? todoLink(projectId, task, todo.id, todo.text)
        : `${todo.id ?? todo.path} ${todo.text}`
    }`;

/** Text under a list line, indented so it stays that line's. */
const under = (text: string): string[] =>
  text
    .trim()
    .split("\n")
    .map((line) => (line ? `  ${line}` : ""));

/** Questions one read of the Open items lists, at most: a page, from `cursor`. Our call. */
const QUESTIONS_PAGE = 30;

/** Which questions a read lists, and how: from `cursor` (a count), each said whole when `detailed`. */
export interface QuestionsPage {
  cursor: number;
  detailed: boolean;
}

/** His words in a line: quoted, cut at `most` characters unless the read is detailed. */
const quoted = (text: string, detailed: boolean, most = 160): string => {
  const flat = detailed ? text.trim() : text.trim().replace(/\s+/gu, " ");
  return `“${!detailed && flat.length > most ? `${flat.slice(0, most - 1)}…` : flat}”`;
};

/** What he answered with, in words. */
const answerWords = (answer: QuestionAnswer, detailed: boolean): string => {
  switch (answer.by) {
    case "pick":
      return `picked ${(answer.options ?? []).map((one) => quoted(one, detailed, 60)).join(", ")}${answer.said ? `, note ${quoted(answer.said, detailed)}` : ""}`;
    case "note":
      return `note ${quoted(answer.said, detailed)}`;
    case "words":
      return `in his own words, no pick: ${quoted(answer.said, detailed)}`;
    case "value":
      return `set ${answer.said}`;
    case "pin":
      return `a pin on it you answered and resolved: ${quoted(answer.said, detailed)}`;
    case "dismiss":
      return answer.said
        ? `dismissed it without a pick, saying ${quoted(answer.said, detailed)}`
        : "dismissed it without a pick or a word";
    default:
      return String(answer.by);
  }
};

/** An artifact's line in the questions part: its link and kind, and whose it is when not the session's. */
const artifactHead = (of: AskedOf): string => {
  const ended = of.session?.ended ? ", ended: yours now" : "";
  const whose = of.session ? `, made in ${of.session.link}${ended}` : "";
  return `- ${of.artifact.link} (${of.artifact.kind}${whose})`;
};

/** A question's lines: answered or dismissed with what he said and when, or open, by its link; detailed, what was asked of a pin and a card's why. */
const questionLines = (
  question: AskedOf["questions"][number],
  detailed: boolean
): string[] => {
  const { answer } = question;
  const open =
    question.state === "changing" ? changingLines.offList(null) : "open";
  // @limit external: RFC 3339 section 5.6: a timestamp's first 16 characters are its date, "T" and hour and minute, YYYY-MM-DDTHH:MM
  const head =
    (question.state === "answered" || question.state === "dismissed") && answer
      ? `${question.state}${answer.by === "words" ? " " : ", "}${answerWords(answer, detailed)} (${answer.at.slice(0, 16).replace("T", " ")})`
      : open;
  return [
    `  - ${head}: ${question.link}`,
    ...(detailed && question.why ? [`    Why: ${question.why}`] : []),
  ];
};

/**
 * The questions part: each artifact by its link, whose it is when not the
 * session's, then each question open, answered or dismissed, by its link (what
 * `question_close` takes), a page of {@link QUESTIONS_PAGE} from the
 * cursor, its own first as the reader gave them.
 */
const questionsPart = (
  asked: readonly AskedOf[],
  page: QuestionsPage
): string[] => {
  const all = asked.flatMap((of) =>
    of.questions.map((question) => ({ of, question }))
  );
  if (all.length === 0) {
    return [];
  }
  const shown = all.slice(page.cursor, page.cursor + QUESTIONS_PAGE);
  const lines: string[] = [
    "### Questions you and your delegates put to the person",
    "An open one waits on him; an answered or dismissed one waits on you: act on it, then close it with question_close (taken, or withdrawn when it no longer applies). One answered in his own words is him talking to you: answer what he said, then take it as the option it plainly approves, or ask again in place with what it raised. A dismissed one he put down without a pick: decide what you can and say what you assumed.",
  ];
  shown.forEach(({ of, question }, n) => {
    if (shown[n - 1]?.of !== of) {
      lines.push(artifactHead(of));
    }
    lines.push(...questionLines(question, page.detailed));
  });
  const next = page.cursor + shown.length;
  if (next < all.length) {
    lines.push(
      `${all.length - next} more questions past these: open_items with cursor ${next}.`
    );
  }
  return lines;
};

/** How many of a session's answered questions its Open items lists, the newest answer first. */
const ANSWERED_LISTED = 10;

/** An ask's options, as one line: each label, a bar between. */
const optionsLine = (options: readonly { label: string }[]): string =>
  options.map((one) => one.label).join(" | ");

/**
 * An ask's lines: its state (open, with what waits on it or what went
 * ahead, or answered, with when), its link and request id and what it is
 * about, then each question with its options while open, or with his
 * answer once answered.
 */
const askLines = (
  ask: AskRecord,
  now: number,
  changing: OpenItemRows["changing"]
): string[] => {
  const { asked } = ask;
  if (asked.kind !== "question") {
    return [
      `- ${ask.state}, ${ago(ask.raisedAt, now)}: ${askLink(ask)} (${ask.id})`,
    ];
  }
  const about = [
    ask.id,
    ...(asked.task ? [`about ${asked.task}`] : []),
    ...(asked.pin ? [`on pin ${asked.pin.number}`] : []),
  ].join(", ");
  const { answer } = ask;
  if (ask.state === "answered" && answer) {
    const answers =
      answer.result.behavior === "allow" ? (answer.result.answers ?? {}) : {};
    const said = (one: string): string => {
      const given = answers[one];
      if (given === undefined) {
        return "(no answer)";
      }
      return [given]
        .flat()
        .map(commentAbroad)
        .join(", ")
        .replaceAll("\n", "\n    ");
    };
    const how =
      askOutcome(ask) === "dismissed"
        ? "dismissed without an answer"
        : `answered${answer.by.via === "words" ? ` in his words elsewhere (“${answer.by.quote ?? ""}”)` : ""}`;
    return [
      `- ${how}, ${ago(answer.at, now)}: ${askLink(ask)} (${about})`,
      ...asked.questions.map(
        (one) => `  - ${one.question}: ${said(one.question)}`
      ),
    ];
  }
  const waits = askStanceLine(waitsOf(asked));
  const off = changing.get(ask.id);
  const stance = `${asked.blocks ? "blocks work" : "work goes on"}${waits ? ` (${waits})` : ""}`;
  return [
    `- open, ${stance}, asked ${ago(ask.raisedAt, now)}${ask.routedTo ? ", with your parent" : ""}${off === undefined ? "" : `, ${changingLines.offList(off)}`}: ${askLink(ask)} (${about})`,
    ...asked.questions.map(
      (one) => `  - ${one.question} Options: ${optionsLine(one.options)}`
    ),
  ];
};

/**
 * The open tasks the session filed, in `room` characters: every one by its
 * link and stage, and under it its description and open to-dos, the newest
 * filed first, for as many as fit. What the rest say is one task_read away,
 * and the part says so.
 */
const filedPart = (
  { projectId, tasks }: Pick<OpenItemRows, "projectId" | "tasks">,
  room: number
): string[] => {
  if (tasks.length === 0) {
    return [];
  }
  const filed = tasks
    .toSorted((a, b) => b.number - a.number)
    .map((task) => ({
      head: `- ${taskLink(projectId, task.id, task.title)} (${task.stage})`,
      body: [
        ...(task.description.trim() ? under(task.description) : []),
        ...task.todos
          .filter((todo) => !todo.done)
          .map((todo) => `  ${todoLine(projectId, task.id)(todo)}`),
      ],
    }));
  const heading = "### Open tasks you filed, newest first";
  const cut = (told: number) =>
    `The ${filed.length - told} older are named alone: task_read with a task's id reads what it says.`;
  let left =
    room -
    [heading, cut(0), ...filed.map((one) => one.head)].join("\n").length -
    1;
  let whole = 0;
  for (const { body } of filed) {
    left -= body.reduce((sum, line) => sum + line.length + 1, 0);
    if (left < 0) {
      break;
    }
    whole += 1;
  }
  return [
    heading,
    ...(whole < filed.length ? [cut(whole)] : []),
    ...filed.flatMap(({ head, body }, n) =>
      n < whole ? [head, ...body] : [head]
    ),
  ];
};

/**
 * The Open items section, built from `rows`: each source under its own
 * heading, what waits on an answer before the tasks it filed, its rows as
 * stored; a source with nothing open says nothing. With nothing open anywhere
 * it says so, so a reader knows the records were read. A page past the first
 * holds its questions alone: the first said the rest.
 */
function openItemsSection(
  rows: OpenItemRows,
  page: QuestionsPage,
  now = Date.now()
): string {
  if (page.cursor > 0) {
    return [OPEN_ITEMS_HEADING, ...questionsPart(rows.questions, page)].join(
      "\n"
    );
  }
  const parts: string[] = [];
  const steps = (rows.plan?.steps ?? []).filter(
    (step) => step.status !== "completed"
  );
  if (steps.length > 0) {
    parts.push(
      "### Your plan's open tasks and to-dos",
      ...steps.map(stepLine(rows.projectId))
    );
  }
  const todos = (rows.plan?.todos ?? []).filter((todo) => !todo.done);
  if (rows.plan?.taskId && todos.length > 0) {
    parts.push(
      "### Your task's open to-dos",
      ...todos.map(todoLine(rows.projectId, rows.plan.taskId))
    );
  }
  parts.push(...questionsPart(rows.questions, page));
  if (rows.asks.length > 0) {
    parts.push(
      "### Your asks to the person (an answer arrives as a message; withdraw one that stopped applying with question_close)",
      ...rows.asks.flatMap((ask) => askLines(ask, now, rows.changing))
    );
  }
  const checks = rows.waits.filter((one) => one.ofCheck);
  if (checks.length > 0) {
    parts.push(
      "### What the check of your work waits on (whom it names answers it, neither you nor question_close; its word comes to you)",
      ...checks.map((one) => one.line)
    );
  }
  const waits = rows.waits.filter((one) => !one.ofCheck);
  if (waits.length > 0) {
    parts.push(
      "### What the work you direct waits on (answer one that waits on you with answer_delegate, by its request)",
      ...waits.map((one) => one.line)
    );
  }
  if (rows.projectAsks.length > 0) {
    parts.push(
      "### Every open question to the person in this project, newest first, each with the session that asked it (record his words that answer one with record_pick; close one whose work moved on with question_close and the evidence)",
      ...rows.projectAsks.map((one) => `${one.line} · ${ago(one.at, now)}`)
    );
  }
  parts.push(
    ...filedPart(
      rows,
      TOOL_ANSWER_CHARS - OPEN_ITEMS_HEADING.length - parts.join("\n").length
    )
  );
  return [
    OPEN_ITEMS_HEADING,
    ...(parts.length > 0
      ? parts
      : [
          "Nothing open is filed: the records hold no open plan step, to-do, task, question to the person or ask.",
        ]),
  ].join("\n");
}

/** A to-do as {@link recordsOf} compares it: its task, place, tick and words. */
const todoRecord =
  (task: string) =>
  (todo: TaskTodo): string =>
    [task, todo.path, todo.done ? "x" : " ", todo.text].join("\t");

/**
 * What `rows` hold, each record one line to compare (core `FiledRecords`):
 * what a filing at the threshold counts what it wrote against
 * ({@link filingWrote}). A step is its status and the record it names.
 */
export const recordsOf = (rows: OpenItemRows): FiledRecords => ({
  steps: (rows.plan?.steps ?? []).map((step) =>
    [step.status, step.id].join("\t")
  ),
  todos: [
    ...(rows.plan?.taskId
      ? (rows.plan.todos ?? []).map(todoRecord(rows.plan.taskId))
      : []),
    ...rows.tasks.flatMap((task) => task.todos.map(todoRecord(task.id))),
  ],
  tasks: rows.tasks.map((task) => task.id),
});

/**
 * What a filing wrote, from its session's records as it started (`before`)
 * and as its turn ended (`after`): each kind of record of `after` not in
 * `before`, counted (a step closed or new counts, a step dropped does
 * not). The to-dos of a task it filed count with that task, not again as
 * to-dos.
 */
export const filingWrote = (
  before: FiledRecords,
  after: FiledRecords
): FilingWrote => {
  const fresh = (was: readonly string[], now: readonly string[]) => {
    const had = new Set(was);
    return now.filter((one) => !had.has(one));
  };
  const filed = new Set(fresh(before.tasks, after.tasks));
  return {
    steps: fresh(before.steps, after.steps).length,
    todos: fresh(before.todos, after.todos).filter(
      (todo) => !filed.has(todo.slice(0, todo.indexOf("\t")))
    ).length,
    tasks: filed.size,
  };
};

export interface OpenItemsDeps {
  /** The session's questions off the person's list (changing.ts `ofAsker`). */
  readonly changing: Changing["ofAsker"];
  db: Pick<DbShape, "asks" | "getInstancesByIds" | "wentOnAs" | "workItem">;
  /** A session's plan as its followers hold it (plans.ts `read`), or its refusal. */
  plan: Plans["read"];
  /** Every question the project `row`'s records live in holds open for the person (open-asks.ts `of`). */
  projectAsks: (row: InstanceRow) => OpenAsk[];
  /** Every question a session's delegation tree put to the person (artifacts/service.ts `questions`), or the refusal of a session the hub does not have. */
  questions: Artifacts["questions"];
  tasks: Pick<Tasks, "list" | "words">;
  /** What the session's work waits on beside its project's questions (open-asks.ts `waits`). */
  waits: (row: InstanceRow) => WorkWait[];
}

/** The open tasks `instanceId` filed in `projectId`, each as its file says it; the first refused read. */
const filedTasks = async (
  deps: OpenItemsDeps,
  projectId: string,
  instanceId: string
) => {
  const list = await deps.tasks.list(projectId);
  if (list instanceof ElysiaStatus) {
    return list;
  }
  // A task's file keeps the id its filer had then.
  const ids = new Set([instanceId, ...deps.db.wentOnAs(instanceId)]);
  const open = list.tasks.filter(
    (task) =>
      !!task.createdBy?.id &&
      ids.has(task.createdBy.id) &&
      task.kind !== "done" &&
      task.kind !== "dropped" &&
      task.archivedAt === null
  );
  const reads = await deps.tasks.words(
    projectId,
    open.map((task) => task.id)
  );
  if (reads instanceof ElysiaStatus) {
    return reads;
  }
  const filed: OpenItemRows["tasks"] = [];
  for (const read of reads.values()) {
    if (read instanceof ElysiaStatus) {
      return read;
    }
    filed.push({
      id: read.id,
      number: read.number,
      stage: read.stage,
      title: read.title,
      description: read.description,
      todos: read.todos,
    });
  }
  return filed;
};

export const createOpenItems = (deps: OpenItemsDeps) => {
  /** Every source's rows for `instanceId`, read in the project its records live in; the first refused read. */
  const rows = async (instanceId: string) => {
    const [row] = deps.db.getInstancesByIds([instanceId]);
    if (!row) {
      return problem(404, {
        code: "open-items-session-unknown",
        detail: `No session ${instanceId} on this hub.`,
      });
    }
    const projectId = recordsProjectOf(deps.db, row);
    const plan = await deps.plan(instanceId);
    if (plan instanceof ElysiaStatus) {
      return plan;
    }
    const asks = [
      ...deps.db.asks.openOf(instanceId),
      ...deps.db.asks.answeredOf(instanceId, ANSWERED_LISTED),
    ];
    const questions = deps.questions(instanceId);
    if (questions instanceof ElysiaStatus) {
      return questions;
    }
    const tasks = await filedTasks(deps, projectId, instanceId);
    if (tasks instanceof ElysiaStatus) {
      return tasks;
    }
    const held: OpenItemRows = {
      projectId,
      asks,
      changing: new Map(
        deps
          .changing(instanceId)
          .map(({ question, until }) => [question, until] as const)
      ),
      projectAsks: deps.projectAsks(row),
      plan,
      questions,
      tasks,
      waits: deps.waits(row),
    };
    return held;
  };
  return {
    rows,
    /** The Open items section for `instanceId`, built now from its records: its questions from `page`'s cursor, said whole when detailed. */
    read: async (
      instanceId: string,
      page: QuestionsPage = { cursor: 0, detailed: false }
    ) => {
      const held = await rows(instanceId);
      return held instanceof ElysiaStatus ? held : openItemsSection(held, page);
    },
  };
};
