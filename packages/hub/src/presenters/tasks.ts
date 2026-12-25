/**
 * A project's tasks as an agent reads them (task-tools.ts): the board as one
 * line per task, by its id with its link's shape said once above them all, a task's file as its sections and to-dos, an attempt as it
 * started, a plan as its steps. A task, a to-do, a plan and a step each by
 * its link, labelled by its title or words (core references.ts), its id
 * (`tsk-12`, `td-3`, a step's) inside the link's destination: the person
 * cannot read an id, and an agent names things as its tools answered them.
 * A to-do with no marker yet by its position (`2.1`). What a task leaves
 * unset reads as the default it falls back to. A task's links are three
 * lines and appear nowhere else: "Part of" (its whole), "Waits on" (every wait, unsettled first, each
 * with where it stands) and "Unblocks"; a write of them, a filing and a
 * close each answer in three lines at most.
 */
import type { AttemptResult, ResultArtifact } from "@cawco/core/deliverables";
import type { ExternalRef } from "@cawco/core/external-items";
import type { SessionPlan, TaskTodo } from "@cawco/core/plan";
import {
  artifactLink,
  markdownLink,
  planLink,
  sessionLink,
  stepLink,
  taskLink,
  todoLink,
} from "@cawco/core/references";
import type { RoutineRunView } from "@cawco/core/routine-kinds";
import { shortId } from "@cawco/core/short-id";
import type {
  AttemptStart,
  StagesView,
  TaskHistoryEvent,
  TaskList,
  TaskRoutine,
  TaskWait,
  WaitState,
} from "@cawco/core/task-views";
import { externalItemWords } from "@cawco/core/words/external-items";
import { stepWaitWords } from "@cawco/core/words/step-waits";
import { taskLinkWords } from "@cawco/core/words/task-links";
import { derivedName } from "@cawco/providers/derived-name";
import { slotLabel } from "../routine-schedule";
import type { TaskComment } from "../task-file";
import type { TaskPage } from "../task-pages";
import type { Closing, LinkOutcome, TaskView } from "../tasks";
import {
  ago,
  ahead,
  count,
  excerpt,
  lasted,
  lines,
  listed,
  quote,
  valueExcerpt,
  valueWords,
} from "./words";

type TaskLine = TaskList["tasks"][number];

/**
 * Who reads the answer: the calling session's project and its own id, for
 * the links that name a task, a to-do, its plan and a step to the person
 * (core references.ts). None in discovery, which writes no links.
 */
export interface LinkScope {
  project: string | null;
  session: string | null;
  /** The titles of the tasks an answer's edges name, by id: each edge reads as its link. */
  titles?: TaskTitles;
}
const NO_LINKS: LinkScope = { project: null, session: null };

/** Tasks' titles by id, what an answer names other tasks by (task-tools.ts reads them with the answer). */
export type TaskTitles = Readonly<Record<string, string>>;

/** A task by its link in the project, labelled by its title; with no project (discovery), its id and its words in quotes. */
const taskName = (links: LinkScope, id: string, title: string): string =>
  links.project
    ? taskLink(links.project, id, derivedName(title))
    : `${id} ${quote(title)}`;

/** A task an edge names, by its link when its title is known; else its id, the one name there is. */
const edgeName = (links: LinkScope, id: string): string => {
  const title = links.titles?.[id];
  return title === undefined ? id : taskName(links, id, title);
};

/** Tasks an edge names, in words. */
const edgesNamed = (links: LinkScope, ids: readonly string[]): string =>
  listed(ids.map((id) => edgeName(links, id)));

/** A wait's target by its link, labelled by its title, question or name; with no project (discovery, the list), a task by its id and its words in quotes, anything else by its words. */
const waitLink = (wait: WaitState, links: LinkScope): string => {
  if (links.project && wait.href) {
    return markdownLink(derivedName(wait.label), wait.href);
  }
  return wait.kind === "task"
    ? `${wait.target} ${quote(wait.label)}`
    : quote(wait.label);
};

/**
 * One wait, as every answer says it: its link and where it stands (`open`,
 * `doing`, `merged`), the chain it is inherited through, or "Blocked: …
 * closed unmerged" while a flag holds it.
 */
const waitWords = (wait: TaskWait, links: LinkScope): string =>
  `${wait.flag ? `Blocked: ${waitLink(wait, links)} ${wait.flag}` : `${waitLink(wait, links)}, ${wait.state}`}${wait.via ? ` (through ${edgeName(links, wait.via)})` : ""}`;

/** A task's "Waits on" line: every wait, unsettled first; nothing when it waits on none. */
const waitsLine = (task: Pick<TaskView, "waits">, links: LinkScope): string =>
  task.waits.length > 0
    ? `${taskLinkWords.waitsOn} ${task.waits.map((wait) => waitWords(wait, links)).join("; ")}.`
    : "";

/** A task's "Unblocks" line: the tasks that wait on it; nothing when none does. */
const unblocksLine = (
  task: Pick<TaskView, "unblocks">,
  links: LinkScope
): string =>
  task.unblocks.length > 0
    ? `${taskLinkWords.unblocks} ${edgesNamed(links, task.unblocks)}.`
    : "";

/** The whole a task is part of, by its link: "Part of [Ship the tray](…)"; nothing when it is part of none. */
const partWords = (
  task: { partOf: string | null },
  links: LinkScope
): string =>
  task.partOf ? `${taskLinkWords.partOf} ${edgeName(links, task.partOf)}` : "";

/** When a to-do task is ready, said once: now, when its waits settle, or once its coordinator lets it go. */
const readyWords = (
  task: Pick<TaskView, "heldBy" | "kind" | "ready" | "waits">,
  links: LinkScope
): string => {
  if (task.kind !== "todo") {
    return "";
  }
  if (task.heldBy) {
    return `Its coordinator, ${edgeName(links, task.heldBy)}, starts it.`;
  }
  return taskLinkWords.ready(
    task.ready ? 0 : task.waits.filter((wait) => !wait.settled).length
  );
};

/** A stage as a model reads it: `draft (active, runs writer)`. */
const stageWords = ({ name, kind, hooks }: StagesView["stages"][number]) => {
  const said = [
    kind,
    ...(hooks.runs ? [`runs ${hooks.runs}`] : []),
    ...(hooks.until ? [`until ${hooks.until}`] : []),
    ...(hooks.after ? [`after ${hooks.after}`] : []),
    ...(hooks.by ? [`only ${hooks.by} moves a task in`] : []),
  ];
  return `${name} (${said.join(", ")})`;
};

/** Where a task's attempts stand, in words; nothing when it has had none. */
const attemptWords = (
  task: Pick<
    TaskLine,
    | "attempts"
    | "lastAttemptFailed"
    | "lastAttemptStopped"
    | "liveAttempt"
    | "queuedStart"
  >
): string[] => {
  if (task.liveAttempt) {
    return ["an attempt runs"];
  }
  if (task.queuedStart) {
    return ["its start waits for owned files"];
  }
  const last = task.attempts.find((attempt) => attempt.by === "attempt");
  if (task.lastAttemptFailed || task.lastAttemptStopped) {
    return [
      `last attempt ${task.lastAttemptFailed ? "failed" : "stopped"}${last?.endedHow ? `: ${last.endedHow}` : ""}`,
    ];
  }
  return [];
};

/** The tasks a run filed, by id, and how many past the ones its view carries. */
const filedIds = (filed: RoutineRunView["filed"]): string => {
  if (!filed) {
    return "";
  }
  const more = filed.total - filed.tasks.length;
  return `; filed ${filed.tasks.map((task) => task.id).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
};

/** A routine's run, a line: its slot as the dashboard says it (`09:00`, test, by-hand), how it ended and its words. */
const runLine = (run: RoutineRunView, zone: string, now: number): string =>
  `  - ${slotLabel(run.slot, zone)} run ${shortId(run.id)}: ${run.outcome ?? run.state}, started ${ago(run.startedAt, now)}${run.endedAt ? `, after ${lasted(run.endedAt - run.startedAt)}` : ""}${run.verdict ? `, ${run.verdict}` : ""}${run.usd === null ? "" : `, $${run.usd.toFixed(2)}`}${run.reason ? `; ${run.reason}` : ""}${run.output ? `: ${quote(run.output)}` : ""}${filedIds(run.filed)}`;

/** Why a routine stands in Needs you, in words. */
const NEEDS: Record<NonNullable<TaskRoutine["needs"]>["why"], string> = {
  failed: "a slot failed twice",
  deadline: "its deadline passed with no stop",
  failing: "three slots in a row failed, so it is off",
  asked: "a run asks the owner",
};

/** A routine's lines on its task's answer: its trigger, what it waits for from the owner, and its runs from the ledger. */
const routineLines = (routine: TaskRoutine, now: number): string[] => {
  const zone =
    routine.schedule.timeZone ||
    Intl.DateTimeFormat().resolvedOptions().timeZone;
  return [
    `Routine ${shortId(routine.id)}: ${routine.enabled ? "on" : `off${routine.disabledReason ? `: ${routine.disabledReason}` : ""}`} · ${routine.schedule.words}${routine.schedule.nextAt === null ? "" : `, next ${ahead(routine.schedule.nextAt, now)}`} · target ${routine.target} · ${routine.stop ? `stops when: ${quote(routine.stop)}` : "no stop condition, runs until ended"}${routine.deadline === null ? "" : ` · deadline ${ahead(routine.deadline, now)}`}`,
    ...(routine.needs
      ? [
          `Needs the owner: ${NEEDS[routine.needs.why]}${routine.needs.said ? `: ${quote(routine.needs.said)}` : ""}`,
        ]
      : []),
    ...(routine.problem
      ? [`Its routine lines do not read: ${routine.problem}`]
      : []),
    ...checkLines(routine.check, now),
    ...runsLines(routine, zone, now),
  ];
};

/** A routine's check on its task's answer: its command, then each machine as its last run there left it. */
const checkLines = (check: TaskRoutine["check"], now: number): string[] =>
  check
    ? [
        `Check: \`${check.command}\`${check.approved ? "" : " (changed since approved: it runs nothing until the owner approves it)"}`,
        ...check.machines.map(
          (one) =>
            `  - ${one.machine}: ${one.checkedAt === null ? "not checked yet" : `${one.outcome ?? "checked"} ${ago(one.checkedAt, now)}`}${one.said ? `; ${quote(one.said)}` : ""}${one.wokeAt === null ? "" : `, last woke it ${ago(one.wokeAt, now)}`}`
        ),
      ]
    : [];

/** A routine's runs on its task's answer: its own read's newest runs, a list's newest run alone. */
const runsLines = (
  routine: TaskRoutine,
  zone: string,
  now: number
): string[] => {
  if (!routine.runs) {
    return routine.lastRun
      ? ["Last run:", runLine(routine.lastRun, zone, now)]
      : [];
  }
  return routine.runs.length > 0
    ? [
        `Runs, newest ${routine.runs.length} of ${routine.runsTotal ?? routine.runs.length}:`,
        ...routine.runs.map((run) => runLine(run, zone, now)),
      ]
    : ["No runs yet."];
};

/** One task of the board, a line, naming tasks by id: the list says once how an id is linked. */
export const taskLine = (
  task: TaskLine,
  now: number,
  links: LinkScope
): string => {
  const facts = [
    task.stage,
    ...(task.needsYou ? ["needs the operator"] : []),
    ...(task.partOf ? [partWords(task, links)] : []),
    ...(task.routine
      ? [
          `routine: ${task.routine.schedule.words}${task.routine.lastRun ? `, last run ${task.routine.lastRun.outcome ?? task.routine.lastRun.state}${task.routine.lastRun.verdict ? ` ${task.routine.lastRun.verdict}` : ""}` : ""}`,
        ]
      : []),
    ...(task.todos.total > 0
      ? [`to-dos ${task.todos.done}/${task.todos.total}`]
      : []),
    ...(task.waits.some((wait) => !wait.settled)
      ? [
          `waits on ${task.waits
            .filter((wait) => !wait.settled)
            .map((wait) => waitLink(wait, links))
            .join(", ")}`,
        ]
      : []),
    ...attemptWords(task),
    ...(task.startProblem ? [`won't start: ${task.startProblem}`] : []),
    ...(task.type ? [`type ${task.type}`] : []),
    ...(task.labels.length > 0 ? [`labels ${task.labels.join(", ")}`] : []),
    ...(task.links.length > 0
      ? [
          `links ${task.links.map((link) => `${externalItemWords.source[link.source]} ${link.ref}`).join(", ")}`,
        ]
      : []),
    ...Object.entries(task.fields).map(([key, value]) => `${key} ${value}`),
    ...(task.problem ? [`its file: ${task.problem}`] : []),
    `changed ${ago(task.updatedAt, now)}`,
  ];
  return `- ${taskName(links, task.id, task.title)} · ${facts.join(" · ")}`;
};

/** What `task_read` answers without an id: a page of the board (task-pages.ts), and the project's stages. */
export interface TaskBoard extends TaskPage {
  /** Its tasks, this page's alone. */
  list: TaskList;
  stages: StagesView;
  /** The titles the page's edges name, by id; none in the detailed form. */
  titles?: TaskTitles;
}

/** `task_read` without an id: the stages, how many tasks stand in each, then the page, open work first. */
const taskListWords = (
  board: TaskBoard,
  links: LinkScope = NO_LINKS
): string => {
  const now = Date.now();
  const { counts, list, stages, total } = board;
  const named: LinkScope = {
    ...NO_LINKS,
    ...(board.titles ? { titles: board.titles } : {}),
  };
  return lines(
    `Stages: ${stages.stages.map(stageWords).join(" → ")}.`,
    list.stagesProblems.length > 0 &&
      `stages.md problems: ${list.stagesProblems.join("; ")}`,
    total === 0
      ? "No tasks match."
      : `${count(total, "task")}: ${counts.map((one) => `${one.count} ${one.stage}`).join(", ")}. Open work first; task_read with id reads one.`,
    total > 0 &&
      links.project &&
      `To name one to the person: ${taskLink(links.project, "tsk-12", "its title")}, with its own id.`,
    list.tasks.map((task) => taskLine(task, now, named)),
    board.next_cursor &&
      `More past this page: pass cursor "${board.next_cursor}" with the same filters, or narrow with stage, q, label or type.`,
    list.problems.length > 0 &&
      `Unreadable task files: ${list.problems.join("; ")}`
  );
};

/** A to-do: its link, labelled by its words, while it has a marker; else its position and its words. */
const todoName = (
  todo: TaskTodo,
  links: LinkScope,
  task: string | undefined
): string =>
  links.project && task && todo.id
    ? todoLink(links.project, task, todo.id, todo.text)
    : `${todo.id ?? todo.path} ${todo.text}`;

/** A task's to-dos, nested, each by its link (its marker ends it). */
const todoLines = (
  todos: TaskTodo[],
  links: LinkScope = NO_LINKS,
  task?: string
): string[] =>
  todos.map(
    (todo) =>
      `${"  ".repeat(todo.depth)}- [${todo.done ? "x" : " "}] ${todoName(todo, links, task)}${todo.promoted ? ` → ${edgeName(links, todo.promoted)}` : ""}`
  );

/** An attempt at a task, a line: its session by its link, labelled by the task it works. */
const attemptLine = (
  attempt: TaskView["attempts"][number],
  title: string,
  now: number
): string =>
  `- ${sessionLink(attempt.instanceId, derivedName(title))} · ${attempt.state} · started ${ago(attempt.startedAt, now)}${attempt.endedAt ? ` · ended ${ago(attempt.endedAt, now)}` : ""}${attempt.endedHow ? ` · ${attempt.endedHow}` : ""}${attempt.headline ? `: ${quote(attempt.headline)}` : ""}`;

const artifactWords = (artifact: ResultArtifact): string => {
  const shown = artifact.name ? `${artifact.name}: ` : "";
  switch (artifact.kind) {
    case "link":
      return `${shown}${artifact.url}`;
    case "artifact":
      return artifact.name
        ? artifactLink(artifact.artifactId, artifact.name)
        : `artifact ${shortId(artifact.artifactId)}`;
    case "file":
    case "post":
      return `${shown}${artifact.path}`;
  }
};

/** A handed-in result, in words. */
const resultLines = (result: AttemptResult, now: number): string[] => [
  `Result, handed in ${ago(result.at, now)}: ${excerpt(result.summary, 1200)}`,
  ...(result.check.length > 0 ? [`To check: ${result.check.join("; ")}`] : []),
  ...(result.artifacts.length > 0
    ? [`Made: ${result.artifacts.map(artifactWords).join("; ")}`]
    : []),
];

const commentLine = (comment: TaskComment, now: number): string =>
  comment.via
    ? `- ${comment.via.author.login} on ${externalItemWords.source[comment.via.source]}, ${ago(comment.at, now)}: ${excerpt(comment.text, 600)} ${comment.via.url}`
    : `- ${comment.author.name}, ${ago(comment.at, now)}: ${excerpt(comment.text, 600)}`;

/** One external item a task links: `GitHub issue #12 “Title”, Open, by robinvale: <url>`, its record marked. */
const linkLine = (link: ExternalRef): string => {
  const words = externalItemWords;
  const state =
    link.stateName || (link.state ? words.state[link.state] : words.unread);
  return `- ${words.source[link.source]} ${words.kind[link.kind]} ${link.ref}${link.title ? ` “${link.title}”` : ""}, ${state}${link.author ? `, by ${link.author.login}` : ""}${link.mode === "record" ? ", its record" : ""}: ${link.url}${link.problem ? `. Its last read stopped short: ${link.problem}` : ""}${link.baselineUnread ? `. ${words.baselineUnread}` : ""}`;
};

const historyLine = (event: TaskHistoryEvent, now: number): string =>
  `- ${ago(event.at, now)}, ${event.actor.name}: ${event.what}${event.reason ? ` (${event.reason})` : ""}`;

/** A done task's cards and pins that moved since its attempt built on them. */
const builtOnLine = (task: TaskView): string =>
  task.builtOn.length > 0
    ? task.builtOn
        .map(
          (moved) =>
            `Built on ${markdownLink(derivedName(moved.label), moved.href)}, ${moved.since} since: reopen it with task_update if that changes the work.`
        )
        .join(" ")
    : "";

/** How a task's attempts run, each unset setting as the default it falls back to. */
const runWords = (task: TaskView): string[] => [
  `type ${task.type ?? "the stage's, else the hub's default"}`,
  `lands ${task.lands ?? "as the project lands"}`,
  `runs on ${task.runsOn ?? "the project's machines"}`,
  ...(task.group ? [`group ${task.group}`] : []),
  ...(task.owns.length > 0 ? [`owns ${task.owns.join(", ")}`] : []),
  ...(task.budget ? [`budget ${valueWords(task.budget)}`] : []),
];

/** Who made a task and who changed it last, and when. */
const timeWords = (task: TaskView, now: number): string =>
  `Created ${ago(task.createdAt, now)}${task.createdBy ? ` by ${task.createdBy.name}` : ""}; changed ${ago(task.updatedAt, now)}${task.updatedBy ? ` by ${task.updatedBy.name}` : ""}.`;

/** What a task's file says: its labels and fields, its sections, its to-dos, checks, outputs and context. */
const fileLines = (task: TaskView, links: LinkScope): string[] =>
  lines(
    task.labels.length > 0 && `Labels: ${task.labels.join(", ")}.`,
    Object.keys(task.extra).length > 0 &&
      `Fields: ${Object.entries(task.extra)
        .map(([key, value]) => `${key} ${valueWords(value)}`)
        .join("; ")}.`,
    task.links.length > 0 &&
      lines(externalItemWords.links, task.links.map(linkLine)),
    task.description.trim() && lines("## Description", task.description.trim()),
    task.acceptance.trim() && lines("## Acceptance", task.acceptance.trim()),
    task.sections.map((section) =>
      lines(`## ${section.heading}`, section.text.trim())
    ),
    task.todos.length > 0
      ? lines("## To-dos", todoLines(task.todos, links, task.id))
      : "No to-dos.",
    task.checks.length > 0 && `Checks: ${task.checks.join("; ")}`,
    task.outputs.length > 0 && `Outputs: ${task.outputs.join(", ")}`,
    task.context.length > 0 && `Context: ${task.context.join(", ")}`
  ).split("\n");

/** A task's handed-in result, or that its attempts have handed in none. */
const taskResultLine = (task: TaskView, now: number): string | false => {
  if (task.result) {
    return `Result, handed in ${ago(task.result.at, now)} by work item ${shortId(task.result.workItemId)}${task.result.headline ? `: ${quote(task.result.headline)}` : ""}\n${task.result.report}`;
  }
  return task.attempts.length > 0 && "No result handed in yet.";
};

/** The work on a task: its attempts, its result, its comments, its history. */
const workLines = (task: TaskAnswer, now: number): string[] =>
  lines(
    task.attempts.length > 0
      ? lines(
          "## Attempts, newest first",
          task.attempts.map((attempt) => attemptLine(attempt, task.title, now))
        )
      : "No attempts yet.",
    task.startProblem && `It won't start: ${task.startProblem}`,
    taskResultLine(task, now),
    task.comments.length > 0 &&
      lines(
        "## Comments",
        task.comments.map((comment) => commentLine(comment, now))
      ),
    task.problems.length > 0 &&
      `Its file's problems: ${task.problems.join("; ")}`,
    task.history &&
      (task.history.length > 0
        ? lines(
            "## History, oldest first",
            task.history.map((event) => historyLine(event, now))
          )
        : "No history yet.")
  ).split("\n");

/** A task as a tool answers it: its view, its history when asked, and the titles of the tasks its edges name. */
export type TaskAnswer = TaskView & {
  history?: TaskHistoryEvent[];
  titles?: TaskTitles;
};

/** The links a task's answer writes: the caller's, with the titles its edges name. */
const scopeOf = (task: TaskAnswer, links: LinkScope): LinkScope =>
  task.titles
    ? { ...links, titles: { ...links.titles, ...task.titles } }
    : links;

/** Where a task stands, after its link on its answer's first line. */
const standsWords = (task: TaskView): string =>
  `${task.stage}${task.needsYou ? " · needs the operator" : ""} · ${task.path}`;

/** A task whole below its first line: its fields, sections, to-dos, attempts, result and comments. */
const taskBody = (task: TaskAnswer, links: LinkScope): string => {
  const now = Date.now();
  return lines(
    timeWords(task, now),
    task.partOf && `${partWords(task, links)}.`,
    waitsLine(task, links),
    unblocksLine(task, links),
    builtOnLine(task),
    `Runs: ${runWords(task).join("; ")}.`,
    task.routine ? lines(routineLines(task.routine, now)) : false,
    fileLines(task, links),
    workLines(task, now)
  );
};

/** One task whole, led by its link. */
const taskWords = (task: TaskAnswer, links: LinkScope = NO_LINKS): string => {
  const scope = scopeOf(task, links);
  return lines(
    `${taskName(scope, task.id, task.title)} · ${standsWords(task)}`,
    taskBody(task, scope)
  );
};

/** `task_read`: the board, or one task. */
export const taskReadWords = (
  read: TaskBoard | TaskAnswer,
  links: LinkScope = NO_LINKS
): string =>
  "list" in read ? taskListWords(read, links) : taskWords(read, links);

/** Where a task stands on a filing's first line: its stage, its whole, where it was found. */
const filedWhere = (task: TaskAnswer, links: LinkScope): string =>
  [
    ` in ${task.stage}`,
    ...(task.partOf ? [`part of ${edgeName(links, task.partOf)}`] : []),
    ...(task.foundInNamed ? [`found in ${foundInName(task, links)}`] : []),
  ].join(", ");

/** Where a task was found: a task or a pin, by its link, labelled by its title or what the pin stands on. */
const foundInName = (task: TaskAnswer, links: LinkScope): string => {
  const named = task.foundInNamed;
  if (named && links.project) {
    return markdownLink(derivedName(named.label), named.href);
  }
  return named ? quote(named.label) : "";
};

/**
 * `task_create`, in three lines at most: the task filed, by its link, with
 * its stage, its whole and where it was found; what it waits on; when it is
 * ready, and what Jev or the hub suggests of it.
 */
export const taskCreatedWords = (
  created: TaskAnswer & { suggest?: unknown },
  links: LinkScope = NO_LINKS
): string => {
  const scope = scopeOf(created, links);
  return lines(
    `Filed ${taskName(scope, created.id, created.title)}${filedWhere(created, scope)}.`,
    waitsLine(created, scope),
    [
      readyWords(created, scope),
      created.suggest === undefined
        ? ""
        : `Suggested, not set: ${valueExcerpt(created.suggest, 600)}`,
    ]
      .filter(Boolean)
      .join(" ")
  );
};

/** What still waits after a close: each task by its link, on what. */
const stillWords = (still: Closing["stillWaiting"], links: LinkScope): string =>
  still
    .map(
      (each) =>
        `${edgeName(links, each.id)} on ${listed(each.on.map((wait) => waitLink(wait, links)))}`
    )
    .join("; ");

/**
 * A close, in three lines at most: the task and its new stage, a drop's
 * waits taken out and a whole it closed; what became ready; what still
 * waits, on what.
 */
const closedWords = (
  task: TaskAnswer & { closing: Closing },
  links: LinkScope
): string => {
  const { closing } = task;
  const first = [
    `${taskName(links, task.id, task.title)} is ${task.kind === "dropped" ? `dropped, in ${task.stage}` : task.stage}.`,
    closing.unwaited.length > 0
      ? `It is out of the waits of ${edgesNamed(links, closing.unwaited)}.`
      : "",
    closing.wholeClosed
      ? `Its whole, ${edgeName(links, closing.wholeClosed)}, is done too.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return lines(
    first,
    closing.nowReady.length > 0 &&
      `Now ready: ${edgesNamed(links, closing.nowReady)}.`,
    closing.stillWaiting.length > 0 &&
      `Still waiting: ${stillWords(closing.stillWaiting, links)}.`
  );
};

/** `task_update`: the task as it stands now, led by its link; a close says what it did around it. */
export const taskChangedWords = (
  task: TaskAnswer & { closing?: Closing },
  links: LinkScope = NO_LINKS
): string => {
  const scope = scopeOf(task, links);
  if (task.closing) {
    return closedWords({ ...task, closing: task.closing }, scope);
  }
  return lines(
    `${taskName(scope, task.id, task.title)} now: ${standsWords(task)}`,
    taskBody(task, scope)
  );
};

/** The waits a link write leaves, said after its first words: how many, then each. */
const waitsLeft = (task: TaskAnswer, links: LinkScope): string =>
  task.waits.length > 0
    ? `waits on ${task.waits.length}: ${task.waits.map((wait) => waitWords(wait, links)).join("; ")}`
    : "waits on nothing";

/**
 * `task_link`, in three lines at most: what the write did and what the task
 * waits on now (or the duplicate closed and the waits it moved); what it
 * unblocks; when it is ready.
 */
export const taskLinkedWords = (
  task: TaskAnswer & { linked: LinkOutcome },
  links: LinkScope = NO_LINKS
): string => {
  const scope = scopeOf(task, links);
  const name = taskName(scope, task.id, task.title);
  const { linked } = task;
  if (linked.duplicateOf) {
    return `${name} closed as a duplicate of ${edgeName(scope, linked.duplicateOf)}.${linked.moved.length > 0 ? ` ${count(linked.moved.length, "wait")} moved to it: ${edgesNamed(scope, linked.moved)}.` : ""}`;
  }
  const did = [
    ...(linked.removed.length > 0
      ? [
          `no longer waits on ${listed(linked.removed.map((wait) => waitLink(wait, scope)))}`,
        ]
      : []),
    ...(linked.partOf === null ? ["is part of nothing now"] : []),
    ...(linked.partOf ? [`is part of ${edgeName(scope, linked.partOf)}`] : []),
  ];
  return lines(
    `${name} ${[...did, waitsLeft(task, scope)].join("; ")}.`,
    unblocksLine(task, scope),
    readyWords(task, scope)
  );
};

/** `task_start` and `task_retry`: the attempt as it started, or that it waits. */
export const attemptStartWords = (start: AttemptStart): string =>
  lines(
    start.text,
    start.instanceId && start.workspaceId
      ? `Its workspace ${shortId(start.workspaceId)}; type ${start.type ?? "the hub's default"}.`
      : `It has no session yet: it waits for owned files; type ${start.type ?? "the hub's default"}; lands ${start.lands}.`
  );

/** A plan step's box: done, under way, or not yet. */
const STEP_BOX: Record<SessionPlan["steps"][number]["status"], string> = {
  completed: "x",
  in_progress: "~",
  pending: " ",
};

/** A plan's steps, nested, each with its status, by its link (its id ends it). */
const stepLines = (plan: SessionPlan, links: LinkScope): string[] =>
  plan.steps.map(
    (step) =>
      `${"  ".repeat(step.depth)}- [${STEP_BOX[step.status]}] ${links.session ? stepLink(links.session, step.id, step.content) : `${step.id} ${step.content}`}${step.priority ? ` (${step.priority})` : ""}${stepWaitLine(step)}`
  );

/** What a step waits on, after its line: its target, and its deadline when it has one. */
const stepWaitLine = (
  step: Pick<SessionPlan["steps"][number], "waitsOn" | "waitsUntil">
): string =>
  step.waitsOn
    ? ` · waits on ${step.waitsOn}${step.waitsUntil ? `, until ${step.waitsUntil}` : ""}`
    : "";

/** What a plan is called: its first step's words, else Plan (the dashboard's chip reads it so too). */
const planName = (plan: SessionPlan): string =>
  plan.steps[0]?.content || "Plan";

/** A task's id and title, what an answer about its to-dos, comments or file names it by. */
interface TaskNamed {
  id: string;
  title: string;
}

/** `todo_write`: the plan as it stands, or the task's to-dos. */
export const todoWrittenWords = (
  written:
    | (SessionPlan & { droppedWaits?: string[]; personChanged?: string })
    | (TaskNamed & { todos: TaskTodo[] }),
  links: LinkScope = NO_LINKS
): string => {
  if ("steps" in written) {
    const plan = links.session
      ? `Your plan, ${planLink(links.session, derivedName(planName(written)))}`
      : "Your plan";
    return lines(
      written.steps.length > 0 ? `${plan}:` : `${plan} has no steps.`,
      stepLines(written, links),
      written.droppedWaits &&
        written.droppedWaits.length > 0 &&
        stepWaitWords.dropped(written.droppedWaits),
      written.personChanged &&
        `The person changed it: ${written.personChanged}`,
      written.todos &&
        written.todos.length > 0 &&
        lines(
          "Your task's to-dos:",
          todoLines(written.todos, links, written.taskId)
        )
    );
  }
  return lines(
    `The to-dos of ${taskName(links, written.id, written.title)}:`,
    todoLines(written.todos, links, written.id)
  );
};

/** `task_comment`: the task's comments, the newest yours. */
export const taskCommentedWords = (
  commented: TaskNamed & { comments: TaskComment[] },
  links: LinkScope = NO_LINKS
): string => {
  const now = Date.now();
  return lines(
    `Commented on ${taskName(links, commented.id, commented.title)}; its comments:`,
    commented.comments.map((comment) => commentLine(comment, now))
  );
};

/** `task_result`: what was handed in. */
export const taskResultWords = (result: AttemptResult): string =>
  lines(
    resultLines(result, Date.now()),
    "Calling task_result again replaces it."
  );

/** `task_archive`. */
export const taskArchivedWords = (
  archived: TaskNamed & { archivedAt: number | null; path: string },
  links: LinkScope = NO_LINKS
): string => {
  const name = taskName(links, archived.id, archived.title);
  return archived.archivedAt === null
    ? `${name} is back on the board, at ${archived.path}.`
    : `Archived ${name} to ${archived.path}.`;
};
