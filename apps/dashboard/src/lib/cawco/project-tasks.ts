/**
 * A project's tasks and stages, as the hub serves them under
 * `/api/projects/:id/tasks` and `/api/projects/:id/stages` (the shapes
 * the hub answers in are core's, task-views.ts). Fetch
 * wrappers in the shape `rules.ts` and `delegate-types.ts` set: a refusal from
 * the hub is a bare sentence, and every call throws it whole, so the caller
 * prints the hub's own words (a refused move names the moves that are open).
 *
 * Not to be confused with a session's own plan (plan), which is
 * the hub's too, held in the client by `plan.ts`.
 */

import type { Said } from "@cawco/core/comments/model";
import type { AttemptResult } from "@cawco/core/deliverables";
import type { ExternalComment, ExternalRef } from "@cawco/core/external-items";
import type { HeldSends } from "@cawco/core/held-sends";
import type { LandsMode } from "@cawco/core/injected";
import { shortSha } from "@cawco/core/short-id";
import type {
  Stage,
  StagesView,
  TaskAttempt,
  TaskFlags,
  TaskHistoryActor,
  TaskReviewRead,
  TaskSummary,
  TaskTimes,
  TaskWait,
} from "@cawco/core/task-views";
import type { IssueTracker, TrackerDirection } from "@cawco/core/trackers";
import type { StageKind } from "@cawco/core/views";
import type { WorkItemState } from "@cawco/core/work-items";
import { hub } from "#lib/platform/hub.js";
import { hubFile, type ServedFile } from "#lib/platform/hub-file.js";
import {
  hubData,
  hubDone,
  hubFileRead,
  refusedOrUnreached,
} from "#lib/platform/hub-read.js";
import type { FileSource } from "./files/viewer/file-viewer";

export type {
  Stage,
  StagesView,
  TaskAttempt,
  TaskHistoryEvent,
  TaskList,
  TaskSummary,
  TaskWait,
} from "@cawco/core/task-views";

/**
 * What a task's newest finished attempt said as it finished (the hub's
 * `TaskResult`): its session's `finish_item` report of what it did.
 */
interface TaskResult {
  /** When the attempt finished, ms epoch. */
  at: number;
  headline: string | null;
  /** Its report, in full (markdown). */
  report: string;
  workItemId: string;
}

/**
 * What a task's review shows: the newest session's word on its work, with
 * that session. A session says what it did and what to check with
 * `task_result`; one that finished without it said what it did in its
 * finish report, whose words stand as its summary (its headline the line,
 * the report whole). What it made is its work item's (stores/made.svelte.ts).
 * Null when no session has said anything and the task names no outputs.
 */
export function reviewOf(
  task: Pick<TaskView, "attempts" | "outputs" | "result">
): {
  attempt: TaskAttempt | null;
  result: AttemptResult;
  /** Its words whole, as markdown: where the review draws them in full. */
  whole: string;
} | null {
  const report = task.result;
  // Its attempts alone: a session a trigger on it started hands in nothing.
  const attempts = task.attempts.filter((attempt) => attempt.by === "attempt");
  const newest = attempts.find(
    (attempt) =>
      attempt.result !== null || attempt.workItemId === report?.workItemId
  );
  if (newest?.result) {
    return {
      attempt: newest,
      result: newest.result,
      whole: newest.result.summary,
    };
  }
  if (!report && task.outputs.length === 0) {
    return null;
  }
  return {
    attempt: newest ?? attempts[0] ?? null,
    result: {
      summary: report ? (report.headline ?? report.report) : "",
      check: [],
      at: report?.at ?? 0,
    },
    whole: report
      ? [report.headline, report.report].filter(Boolean).join("\n\n")
      : "",
  };
}

/**
 * A wait that asks you to decide: a card not picked yet. A task's review
 * names these; beside it, its other needs leave them out.
 */
export const decisionWait = (wait: TaskWait): boolean =>
  wait.kind === "card" && !wait.settled;

/** "Landed 41cb40c18", "landed as 903dc22e9": a commit its words say landed. */
const LANDED = /\blanded(?:\s+(?:as|in))?[\s*`]+([0-9a-f]{7,40})\b/giu;

/**
 * The commits a task's words say landed, short, in the order first said:
 * its description, then its comments. What a review stands on when no
 * session handed in a result (work landed from another session).
 */
export function landedOf(
  task: Pick<TaskView, "comments" | "description">
): string[] {
  const said = [task.description, ...task.comments.map((entry) => entry.text)];
  const shas = said.flatMap((text) =>
    [...text.matchAll(LANDED)].map((match) => shortSha(match[1] ?? ""))
  );
  return [...new Set(shas)];
}

/** The to-do a press or an address opens its task at: another object is another press. */
export interface LinkedTodo {
  id: string;
}

/** One to-do, flat in file order; `depth` nests it. */
export interface Todo {
  depth: number;
  done: boolean;
  id: string | null;
  /** `2.1`: the second top-level to-do's first child. */
  path: string;
  promoted: string | null;
  text: string;
}

/** One task, its file read whole. */
export interface TaskView extends TaskFlags, TaskTimes, TaskReviewRead {
  acceptance: string;
  checks: string[];
  /** Its `## Comments`, oldest first: each written by the hub with who and when. */
  comments: TaskComment[];
  description: string;
  /** The task it repeats (`duplicate_of`); null when none. */
  duplicateOf: string | null;
  /** Front matter fields the file carries that a task file does not know, with their values (a scalar or a list), as the hub reads them. */
  extra: Record<string, string | string[]>;
  foundIn: string | null;
  /** Where it was found, by its link: a task's title, what a pin stands on; null when nowhere. */
  foundInNamed: { href: string; label: string } | null;
  /** sha256 hex of the file as read. */
  hash: string;
  id: string;
  kind: StageKind | null;
  labels: string[];
  /** Where an attempt's work lands, as the file says; null: the project's default. */
  lands: LandsMode | null;
  /** The external items it links (core external-items.ts): its record (the tracker sync's issue) first, then the rest. */
  links: ExternalRef[];
  needsYou: boolean;
  number: number;
  outputs: string[];
  partOf: string | null;
  path: string;
  problems: string[];
  rank: string | null;
  /** What its newest finished attempt handed back; null until one has. */
  result: TaskResult | null;
  /** The machine its sessions run on, or a kind of one (`apple`, `linux`), as the file says; null: any that fits. */
  runsOn: string | null;
  /** The body's other `## ` sections, as written. */
  sections: { heading: string; text: string }[];
  stage: string;
  title: string;
  todos: Todo[];
  type: string | null;
  waitsOn: string[];
}

/** One entry of a task's `## Comments` (the hub's `TaskComment`). */
export interface TaskComment {
  at: number;
  author: TaskHistoryActor;
  /** Its markdown, as written. */
  text: string;
  /** Set when it was written on an outside source: drawn as the words under its author, with the source's mark and a link out. */
  via: ExternalComment | null;
  /** Yours, which no session has yet, and why (core held-sends.ts); absent once one has it. */
  waits?: HeldSends;
}

export interface TaskPatch {
  acceptance?: string;
  description?: string;
  /** Fields a task file does not know, each set, or taken out with "". */
  fields?: Record<string, string | string[]>;
  labels?: string[];
  /** The machine its sessions run on; null: any that fits. */
  runsOn?: string | null;
  title?: string;
}

/**
 * One write of a task's links (the hub's links route, `task_link`'s): what
 * it waits on, the whole it is part of, the task it repeats; `remove` takes
 * the named ones out.
 */
export interface TaskLinks {
  duplicateOf?: string;
  partOf?: string;
  remove?: boolean;
  waitsOn?: string[];
}

export const listTasks = (projectId: string) =>
  hubData(
    hub.api.projects({ id: projectId }).tasks.get({ query: {} }),
    refusedOrUnreached
  );

/** Where the project's tasks live, and its binding to GitHub Issues or Linear (the hub's sync.ts). */
export const readTracker = (projectId: string) =>
  hubData(
    hub.api.projects({ id: projectId }).tracker.get(),
    refusedOrUnreached
  );

/** Binds the project to a connection's repository or team, or `cawco` lets the binding go. */
export const setTracker = (
  projectId: string,
  binding:
    | { tracker: "cawco" }
    | {
        connection: string;
        /** Which way it syncs: `inbound` writes nothing to the tracker; left out, `both`. */
        direction?: TrackerDirection;
        /** GitHub: the Project whose Status carries the stages, each on the option named as it (the hub adds any it lacks); null for none. */
        githubProject?: { id: string } | null;
        target: string;
        tracker: IssueTracker;
      }
) =>
  hubData(
    hub.api.projects({ id: projectId }).tracker.put(binding),
    refusedOrUnreached
  );

/** The project's tasks and their issues synced now; answers where the binding stands after. */
export const syncTracker = (projectId: string) =>
  hubData(
    hub.api.projects({ id: projectId }).tracker.sync.post(),
    refusedOrUnreached
  );

/**
 * The project's GitHub poll run now (the hub's clock.ts `pollGitHubNow`):
 * among what it reads are the GitHub links due a read, a link whose last
 * read failed among them.
 */
export const pollGitHub = (projectId: string): Promise<void> =>
  hubDone(
    hub.api.projects({ id: projectId }).ingress.github.poll.post(),
    refusedOrUnreached
  );

/** The repositories or teams a connection reaches, for a project to be bound to one. */
export const trackerTargets = (connection: string, search?: string) =>
  hubData(
    hub.api
      .connections({ name: connection })
      .targets.get({ query: search ? { search } : {} }),
    refusedOrUnreached
  );

/** The GitHub Projects a connection reaches for a repository, or GitHub's words when it may not read them. */
export const githubProjects = (connection: string, repo: string) =>
  hubData(
    hub.api
      .connections({ name: connection })
      ["github-projects"].get({ query: { repo } }),
    refusedOrUnreached
  );

/** The project's archived tasks, instead of the board's. */
export const listArchived = (projectId: string) =>
  hubData(
    hub.api.projects({ id: projectId }).tasks.get({ query: { archived: "1" } }),
    refusedOrUnreached
  );

/**
 * The tasks whose id, title or description hold `words`, as the hub's list
 * finds them (tasks.ts `q`): the board's, or with `archived` the archive's.
 */
export const findTasks = (projectId: string, words: string, archived = false) =>
  hubData(
    hub.api.projects({ id: projectId }).tasks.get({
      query: { q: words, ...(archived ? { archived: "1" } : {}) },
    }),
    refusedOrUnreached
  );

export const readStages = (projectId: string) =>
  hubData(hub.api.projects({ id: projectId }).stages.get(), refusedOrUnreached);

/** A suggestion you pressed went with your send, as its words stood or changed: it leaves the project's set. */
export const tellSuggestionSent = (projectId: string, text: string) =>
  hubData(
    hub.api.projects({ id: projectId }).suggestions.sent.post({ text }),
    refusedOrUnreached
  );

export const readTask = (projectId: string, taskId: string) =>
  hubData(
    hub.api.projects({ id: projectId }).tasks({ taskId }).get(),
    refusedOrUnreached
  );

export const createTask = (
  projectId: string,
  draft: { title: string; stage?: string }
) =>
  hubData(
    hub.api.projects({ id: projectId }).tasks.post(draft),
    refusedOrUnreached
  );

export const updateTask = (
  projectId: string,
  taskId: string,
  patch: TaskPatch
) =>
  hubData(
    hub.api.projects({ id: projectId }).tasks({ taskId }).patch(patch),
    refusedOrUnreached
  );

/** Moves a task; `reason`, a close reason, is kept in the move's commit and its history. */
export const moveTask = (
  projectId: string,
  taskId: string,
  stage: string,
  reason?: string
) =>
  hubData(
    hub.api
      .projects({ id: projectId })
      .tasks({ taskId })
      .stage.post(reason ? { stage, reason } : { stage }),
    refusedOrUnreached
  );

/** Moves a task's file into tasks/archive/ in one commit; the hub refuses while an attempt at it is live. */
export const archiveTask = (projectId: string, taskId: string) =>
  hubData(
    hub.api.projects({ id: projectId }).tasks({ taskId }).archive.post({}),
    refusedOrUnreached
  );

export const linkTask = (projectId: string, taskId: string, link: TaskLinks) =>
  hubData(
    hub.api.projects({ id: projectId }).tasks({ taskId }).links.post(link),
    refusedOrUnreached
  );

/** Every commit to the task's file, oldest first. */
export const readHistory = (projectId: string, taskId: string) =>
  hubData(
    hub.api.projects({ id: projectId }).tasks({ taskId }).history.get(),
    refusedOrUnreached
  );

/**
 * A comment, its words and what it carries, written by the hub into the
 * task's `## Comments` as yours.
 * `id` is the comment's, chosen by its sender: the hub writes it once
 * however often it is sent (id.ts `idForWords`).
 */
export const addComment = (
  projectId: string,
  taskId: string,
  { attachments, text }: Said,
  id: string
) =>
  hubData(
    hub.api
      .projects({ id: projectId })
      .tasks({ taskId })
      .comments.post({ text, ...(attachments ? { attachments } : {}), id }),
    refusedOrUnreached
  );

export const addTodo = (
  projectId: string,
  taskId: string,
  todo: { text: string; under?: string }
) =>
  hubData(
    hub.api.projects({ id: projectId }).tasks({ taskId }).todos.post(todo),
    refusedOrUnreached
  );

/** Ticks, unticks or rewords one to-do, named by id (`td-3`) or position (`2.1`). */
export const changeTodo = (
  projectId: string,
  taskId: string,
  todo: string,
  change: { done?: boolean; text?: string }
) =>
  hubData(
    hub.api
      .projects({ id: projectId })
      .tasks({ taskId })
      .todos({ todo })
      .patch(change),
    refusedOrUnreached
  );

/**
 * A fresh attempt at a task whose last one failed, in that attempt's
 * workspace while its clone is there. It reports to the session named, or
 * the project's conversation; the hub refuses, in a sentence, when there is neither.
 */
export const retryTask = (
  projectId: string,
  taskId: string,
  parentInstanceId?: string
) =>
  hubData(
    hub.api
      .projects({ id: projectId })
      .tasks({ taskId })
      .retry.post(parentInstanceId ? { parentInstanceId } : {}),
    refusedOrUnreached
  );

/** A file of the project's folder as its bytes, for an image, video or audio output. */
export const folderRawFile = (projectId: string, path: string): ServedFile =>
  hubFile(hub.api.projects({ id: projectId }).folder.raw, { path });

/** A file of the project's folder as the file viewer reads it: as it stands, or as commit `sha` left it. */
export const folderFileSource = (
  projectId: string,
  path: string,
  sha: string | null
): FileSource => {
  const { copy, raw, view } = hub.api.projects({ id: projectId }).folder;
  return sha === null
    ? { file: hubFile(raw, { path }), view: hubFile(view, { path }) }
    : {
        file: hubFile(copy, { path, sha }),
        view: hubFile(view, { path, sha }),
      };
};

/**
 * A file of the project's folder as the project page shows it (`?file=`,
 * FolderFile): its address in the dashboard, which any surface links to and
 * a reload or a shared link opens. Its folders' slashes stay as they read.
 */
export const folderFileHref = (projectId: string, path: string): string =>
  `/project/${encodeURIComponent(projectId)}?${new URLSearchParams({ file: path }).toString().replaceAll("%2F", "/")}`;

/**
 * A label as typed, as every editor writes it (the sheet's and the bulk
 * bar's): trimmed and lower case, so `Launch` and `launch` are one label.
 * Empty: nothing to add.
 */
export const labelOf = (typed: string): string => typed.trim().toLowerCase();

// --- what the views say -------------------------------------------------------

/** `ready` → `Ready`, `follow_up` → `Follow up`: a stage as a column head says it. */
export const stageLabel = (name: string): string => {
  const words = name.replace(/[-_]+/gu, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "No stage";
};

/** Where a new task starts: the first stage of kind todo, else the first stage. */
export const firstTodoStage = (stages: Stage[]): Stage | undefined =>
  stages.find((stage) => stage.kind === "todo") ?? stages[0];

/**
 * The stages you may move a task to from `from`, worked out as the hub does
 * (`movesFrom` in stages.ts): a stage whose `by:` names someone else is
 * closed, and a move must be listed for you. The hub still checks every move;
 * this only says which ones the pickers offer.
 */
export const movesFrom = (stages: StagesView, from: string): Set<string> =>
  new Set(
    stages.stages
      .filter(
        (to) =>
          to.name !== from &&
          (!to.hooks.by || to.hooks.by === "you") &&
          stages.moves.some(
            (move) =>
              (move.from === "*" || move.from === from) &&
              (move.to === "*" || move.to === to.name) &&
              move.who.includes("you")
          )
      )
      .map((to) => to.name)
  );

/**
 * Where a task waiting on you goes once you approve it: the first stage
 * after its own, in the project's order, that the moves allow you, short
 * of a dropped one (social: review → scheduled; seo: review → approved).
 * When that is an active stage, which would start a session on work you
 * just approved, a done stage open to you goes first. Null when none is
 * open to you.
 */
export const approveTarget = (
  stages: StagesView,
  from: string
): Stage | null => {
  const allowed = movesFrom(stages, from);
  const at = stages.stages.findIndex((stage) => stage.name === from);
  const open = stages.stages.filter((stage) => allowed.has(stage.name));
  const next = open.find(
    (stage) => stage.kind !== "dropped" && stages.stages.indexOf(stage) > at
  );
  const done =
    next?.kind === "active"
      ? open.find((stage) => stage.kind === "done")
      : undefined;
  return done ?? next ?? null;
};

/** What a card and a row say about a task's attempts and edges. */
export function flagsOf(task: TaskSummary | TaskView): {
  /** Its waits not settled yet: what it still waits on. */
  waiting: TaskWait[];
  failed: boolean;
  live: boolean;
  queued: boolean;
  startProblem: string | null;
  stopped: boolean;
} {
  return {
    live: task.liveAttempt,
    waiting: task.waits.filter((wait) => !wait.settled),
    failed: task.lastAttemptFailed,
    stopped: task.lastAttemptStopped,
    queued: task.queuedStart,
    startProblem: task.startProblem,
  };
}

/**
 * One output an attempt handed in, by the name the task file gives it
 * (`outputs: [post.md]`): the hub serves it from where it copied it
 * (`assets/<task>/`), a picture as itself and anything else as text.
 */
export const outputFile = (
  projectId: string,
  taskId: string,
  name: string
): ServedFile =>
  hubFile(hub.api.projects({ id: projectId }).tasks({ taskId }).outputs.file, {
    name,
  });

/** The page of an output an attempt handed in: the file viewer on the copy the hub keeps in the project's folder (hub workspaces.ts `outputsFolder`). */
export const outputHref = (
  projectId: string,
  taskId: string,
  name: string
): string => folderFileHref(projectId, `assets/${taskId}/${name}`);

/**
 * An output's words, whole, as the hub serves `file` (a task's
 * `outputFile` or the folder's `folderRawFile`); throws the hub's sentence
 * when it refuses.
 */
export const readOutputText = async (file: ServedFile): Promise<string> =>
  await (await hubFileRead(file.ask(), refusedOrUnreached)).blob.text();

/** A session's state on a task as a status word (working / done / failed). */
export const attemptWord = (state: WorkItemState): string =>
  ({
    starting: "Working",
    running: "Working",
    done: "Done",
    failed: "Failed",
    cancelled: "Stopped",
  })[state];
