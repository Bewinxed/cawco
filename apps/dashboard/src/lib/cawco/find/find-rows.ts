/**
 * The one row recipe every finder list draws: a glyph, the title in its own
 * words with its state's mark, the facts that tell it from its neighbours
 * and its age; under them, only when the match came from a purpose, a
 * report or a moment, the reason it is here. Find, its doorway, Go-to,
 * Waiting for you and the @ menu all build their rows here, so one session
 * reads the same everywhere.
 *
 * A state is drawn as a mark and said to a screen reader (the owner,
 * 2026-12-08: "visuals for online status, not words"). Its words are DESIGN.md's state words (Working, Needs you, Idle, Sleeping,
 * Stopped, Failed, Unreachable) and core/words' nouns (session, delegate,
 * task, routine, preview, decision, report, machine, project).
 */
import type { ArtifactKind } from "@cawco/core/artifact-kinds";
import type { FindSecrets, SecretSpan } from "@cawco/core/find";
import { markedRuns } from "@cawco/core/find-match";
import type { StageKind, StatusPair } from "@cawco/core/views";
import { findSecretWords } from "@cawco/core/words/find-secrets";
import { workWords } from "@cawco/core/words/work";
import type { Component } from "svelte";
import type {
  AgentMarkState,
  TaskMarkState,
} from "#lib/components/ui/agent-mark/index.js";
import {
  IconTerminal as Commit,
  IconListCheck as Decision,
  IconError as Failed,
  IconFileCode as File,
  IconServer as Machine,
  IconFolder as Project,
  IconDocumentAlt as Report,
  IconCalendar as Routine,
} from "#lib/icons.js";

import { ARTIFACT_GLYPH } from "../artifact-glyph";
import type {
  FindArtifact,
  FindChange,
  FindConversation,
  FindLiveState,
  FindMachine,
  FindMoment,
  FindProject,
  FindResult,
  FindRoutine,
  FindTask,
  WaitingItem,
} from "./find-client";

/** A session's mark: its harness's live mark (ui/agent-mark) playing its state. */
interface AgentGlyph {
  /** Its harness; null: the neutral mark. */
  agent: string | null;
  state: AgentMarkState;
}

/** A task's mark (ui/agent-mark `TaskMark`): how it stands and how far its to-dos are. */
interface TaskGlyph {
  task: TaskMarkState;
  todos?: { done: number; total: number };
}

/** A task no row stands for: its kind's own figure, at rest. */
const TASK: TaskGlyph = { task: "idle" };

/** What a row leads with: its kind's glyph, or a session's or a task's live mark (FindGlyph draws each). */
export type RowGlyph = Component | AgentGlyph | TaskGlyph;

/** How a row's glyph is tinted: only a state that asks something, went wrong or is off, and that no live mark plays. */
type Tone = Extract<StatusPair, "live" | "attn" | "fail"> | "quiet" | "off";

/**
 * One run of words a row draws: matched ones strong; one that is part of a
 * secret names it by its key ({@link secretKey}), and is drawn as dots
 * until the person shows that secret (said.ts).
 */
export interface Run {
  matched: boolean;
  secret?: string;
  text: string;
}

export interface Excerpt {
  /** Plain runs and matched runs, in order: matched ones are drawn strong. */
  parts: Run[];
  /** Who said it, or what matched: "you", "report", "purpose", … */
  source: string;
}

/** A row's words, as a run of its own: a secret's or the plain words between them. */
export interface Piece {
  runs: Run[];
  /** The secret these runs are, by key; null for plain words. */
  secret: string | null;
}

export interface Row {
  /** When it last moved, ms; null when unknown. */
  at: number | null;
  /** The glyph breathes (live work, DESIGN.md "Live work breathes"); a session's mark plays its own state instead. */
  breathes: boolean;
  /**
   * When it was said, as the transcript's turns say it (a clock time), in
   * place of an age: a place find found in a conversation, which the
   * reader holds beside the turn it points at.
   */
  clock?: string;
  /** What the row draws of `meta` past its project, the shortest words that tell it from its neighbours; `meta` itself when unsaid. */
  facts?: string[];
  glyph: RowGlyph;
  /** Stable across answers, so a row that stays is the same row. */
  key: string;
  /** The machine its first fact names, by id: what that name's mark is read by (place-marks.ts); none where it names none. */
  machineId?: string;
  /** What is known of it past its title and state, whole: a chip's tip and a screen reader say these. */
  meta: string[];
  /** It is a place itself, a project or a machine: its glyph is that place's own mark, read by the id beside it (place-marks.ts). */
  place?: "machine" | "project";
  /** The project it is in, in a column every row of the list shares; null: it is in none. Unsaid in a list of no projects (the places of one conversation), whose facts take that room. */
  project?: string | null;
  /** That project's id: what its mark's hue is read by (place-marks.ts). */
  projectId?: string;
  reason: Excerpt | null;
  /** The secrets its title and reason draw, by key, in drawn order: ↵ shows the first still hidden. */
  secrets: string[];
  /** Read out whole by a screen reader; a hidden secret said as such. */
  spoken: string;
  /**
   * How it stands, in words a screen reader says and the row never draws:
   * its lead glyph shows it, a session's and a task's by the mark they
   * play, any other's by its ink (`tone`).
   */
  state: { tone: Tone; word: string };
  title: string;
  /** Its title's runs: a secret in it drawn as dots. */
  titleParts: Run[];
}

interface Shape {
  /** What its harness's mark plays. */
  mark: AgentMarkState;
  tone: Tone;
  word: string;
}

const STATE: Record<FindLiveState, Shape> = {
  working: { mark: "working", tone: "live", word: "Working" },
  "needs-you": { mark: "needs", tone: "attn", word: "Needs you" },
  idle: { mark: "idle", tone: "quiet", word: "Idle" },
  sleeping: { mark: "idle", tone: "quiet", word: "Sleeping" },
  ended: { mark: "done", tone: "quiet", word: "Stopped" },
  unknown: { mark: "away", tone: "quiet", word: "Unreachable" },
};

/** What a session's mark plays for the state the hub's names give it. */
export const liveMarkState = (state: FindLiveState): AgentMarkState =>
  STATE[state].mark;

const WENT_WRONG = /fail|error/iu;

/** No secret shown: what a row is drawn with when nothing says otherwise. */
const NONE_SHOWN: ReadonlySet<string> = new Set();

/**
 * A secret's key: the result it is in (`kind:id`), the words it is in
 * (`title`, `purpose`, `report`, or `m:<docId>` for a moment) and its place
 * among their secrets. A moment's secret has one key in its row and its
 * peek, so showing it in one shows it in both.
 */
const secretKey = (owner: string, field: string, index: number) =>
  `${owner}|${field}|${index}`;

/**
 * `runs` cut at each of `spans`' edges (counted in the runs' joined words),
 * each run inside a span naming its secret by `keyOf` its index.
 */
function withSecrets(
  runs: readonly { matched: boolean; text: string }[],
  spans: readonly SecretSpan[] | undefined,
  keyOf: (index: number) => string
): Run[] {
  if (!spans?.length) {
    return [...runs];
  }
  const out: Run[] = [];
  let at = 0;
  for (const run of runs) {
    const end = at + run.text.length;
    const cuts = new Set([at, end]);
    for (const [start, stop] of spans) {
      for (const edge of [start, stop]) {
        if (edge > at && edge < end) {
          cuts.add(edge);
        }
      }
    }
    const edges = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i + 1 < edges.length; i += 1) {
      const from = edges[i];
      const to = edges[i + 1];
      const secret = spans.findIndex(
        ([start, stop]) => from >= start && to <= stop
      );
      out.push({
        matched: run.matched,
        text: run.text.slice(from - at, to - at),
        ...(secret >= 0 ? { secret: keyOf(secret) } : {}),
      });
    }
    at = end;
  }
  return out;
}

/** `runs` as pieces: each secret's runs together, the plain words between. */
export function piecesOf(runs: readonly Run[]): Piece[] {
  const pieces: Piece[] = [];
  for (const run of runs) {
    const secret = run.secret ?? null;
    const last = pieces.at(-1);
    if (last && last.secret === secret) {
      last.runs.push(run);
    } else {
      pieces.push({ secret, runs: [run] });
    }
  }
  return pieces;
}

/** An excerpt's matched terms, from the engine's 「 」 marks; its secrets named when `spans` are given. */
export const excerptParts = (
  text: string,
  spans?: readonly SecretSpan[],
  keyOf: (index: number) => string = String
): Run[] => withSecrets(markedRuns(text), spans, keyOf);

const AUTHOR: Record<FindMoment["author"], string> = {
  owner: "you",
  agent: "agent",
  report: "report",
  injected: "injected",
};

/** A moment's excerpt as runs, its secrets keyed by the result it is in (`kind:id`). */
export const momentParts = (owner: string, moment: FindMoment): Run[] =>
  excerptParts(moment.excerpt, moment.secrets, (i) =>
    secretKey(owner, `m:${moment.docId}`, i)
  );

/**
 * The words a moment matched on (its excerpt's 「 」 runs), once each, none a
 * secret holds: what its record is opened at in view (`&match=`,
 * transcript/open-at.svelte.ts).
 */
export function momentTerms(moment: FindMoment): string[] {
  const terms = new Set<string>();
  let at = 0;
  for (const run of markedRuns(moment.excerpt)) {
    const end = at + run.text.length;
    const secret = moment.secrets?.some(
      ([start, stop]) => start < end && stop > at
    );
    const term = run.text.trim();
    if (run.matched && !secret && term.length > 0) {
      terms.add(term);
    }
    at = end;
  }
  return [...terms];
}

const momentReason = (owner: string, moment: FindMoment): Excerpt => ({
  source: AUTHOR[moment.author],
  parts: momentParts(owner, moment),
});

/** The words `runs` read as: a secret not shown said as hidden, once. */
function spokenOf(
  runs: readonly Run[],
  shown: ReadonlySet<string> = NONE_SHOWN
): string {
  return piecesOf(runs)
    .map((piece) =>
      piece.secret && !shown.has(piece.secret)
        ? findSecretWords.hidden
        : piece.runs.map((run) => run.text).join("")
    )
    .join("");
}

/** The secrets `runs` hold, by key, in order. */
export const secretsIn = (runs: readonly Run[]): string[] => [
  ...new Set(runs.flatMap((run) => (run.secret ? [run.secret] : []))),
];

/** The plain words an excerpt reads as. */
const excerptText = (
  excerpt: Excerpt,
  shown: ReadonlySet<string> = NONE_SHOWN
): string => spokenOf(excerpt.parts, shown);

/** Who started it, whole; none for the person's own session, the usual case. */
function roleOf(c: FindConversation): string | null {
  switch (c.role) {
    case "delegate":
      return c.parent ? `delegate of ${c.parent.title}` : "delegate";
    case "attempt":
      return c.task ? `attempt at ${c.task.taskId}` : "attempt";
    case "spin-off":
      return c.parent ? `spin-off of ${c.parent.title}` : "spin-off";
    case "session":
      return null;
  }
}

/** A result's key, which its secrets' keys begin with. */
const ownerOf = (result: FindResult | WaitingItem) =>
  `${result.kind}:${result.id}`;

/** One of a result's own words (`title`, `purpose`, `report`) as runs, its secrets named. */
export const ownParts = (
  result: FindResult,
  field: keyof FindSecrets,
  text: string
): Run[] =>
  withSecrets([{ matched: false, text }], result.secrets?.[field], (i) =>
    secretKey(ownerOf(result), field, i)
  );

const plain = (
  result: FindConversation,
  source: "purpose" | "report",
  text: string
): Excerpt => ({ source, parts: ownParts(result, source, text) });

/**
 * Why a hub-side match is here, when its title alone does not say it: its
 * purpose or its last report matched the words, or a moment did.
 */
function nameReason(c: FindConversation): Excerpt | null {
  if (c.matched.includes("title")) {
    return null;
  }
  if (c.matched.includes("purpose") && c.purpose) {
    return plain(c, "purpose", c.purpose);
  }
  if (c.matched.includes("report") && c.lastReport) {
    return plain(c, "report", c.lastReport.headline);
  }
  const [moment] = c.moments;
  return moment ? momentReason(ownerOf(c), moment) : null;
}

/** Ages as the board says them: 2m, 41m, 3h, 6d, then the date. */
export function age(at: number | null, now: number): string {
  if (at === null) {
    return "";
  }
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) {
    return "now";
  }
  if (s < 3600) {
    return `${Math.floor(s / 60)}m`;
  }
  if (s < 86_400) {
    return `${Math.floor(s / 3600)}h`;
  }
  if (s < 7 * 86_400) {
    return `${Math.floor(s / 86_400)}d`;
  }
  return new Date(at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

const words = (...all: (string | null | undefined)[]): string[] =>
  all.filter((w): w is string => Boolean(w));

type Drawn = Omit<Row, "spoken" | "key" | "at" | "secrets" | "titleParts">;

function finish(
  result: FindResult | WaitingItem,
  at: number | null,
  drawn: Drawn,
  now: number,
  shown: ReadonlySet<string> = NONE_SHOWN
): Row {
  // The hub's spans count in its own title: a row that draws other words
  // there (a waiting item) draws them plainly.
  const titleParts =
    "score" in result && drawn.title === result.title
      ? ownParts(result, "title", drawn.title)
      : [{ matched: false, text: drawn.title }];
  const row = { ...drawn, key: ownerOf(result), at, titleParts };
  return {
    ...row,
    secrets: secretsIn([...titleParts, ...(row.reason?.parts ?? [])]),
    spoken: [
      spokenOf(titleParts, shown),
      row.state.word,
      ...row.meta,
      at === null ? "" : `${age(at, now)} ago`,
      row.reason
        ? `${row.reason.source}: ${excerptText(row.reason, shown)}`
        : "",
    ]
      .filter(Boolean)
      .join(", "),
  };
}

const ARTIFACT_NOUN: Record<ArtifactKind, string> = {
  page: "page",
  canvas: "canvas",
  preview: "preview",
  component: "component",
  browser: "browser",
};

/**
 * The glyph a row of what reference kind `kind` names wears, before the
 * hub says which row it is (a chip put back into the composer while it is
 * asked): a session's, its resting state's; an artifact's, a page's.
 */
export function referenceGlyph(kind: string): RowGlyph {
  switch (kind) {
    case "task":
      return TASK;
    case "routine":
      return Routine;
    case "project":
      return Project;
    case "machine":
      return Machine;
    case "artifact":
      return ARTIFACT_GLYPH.page;
    case "commit":
      return Commit;
    case "file":
      return File;
    default:
      return { agent: null, state: "idle" };
  }
}

const STAGE_KIND_WORD: Record<string, string> = {
  you: "Waits on you",
  active: "Active",
  waiting: "Waiting",
  todo: "To do",
  done: "Done",
  dropped: "Dropped",
};

type Reason = "name" | "moment";

/**
 * A session the hub never ran (started from a terminal): the hub can say
 * where it was run, not whether it runs now, so the row says that among
 * its facts and plays no live state. It cannot be named in a message (no handle); it opens by its
 * session id, machine and folder.
 */
const TERMINAL: Shape = {
  mark: "away",
  tone: "quiet",
  word: "From a terminal",
};

function conversationRow(r: FindConversation, reason: Reason): Drawn {
  const fromTerminal = r.instanceId === null;
  const s = fromTerminal ? TERMINAL : STATE[r.state];
  const [moment] = r.moments;
  return {
    title: r.title,
    glyph: { agent: r.harness, state: s.mark },
    breathes: false,
    state: { word: s.word, tone: s.tone },
    project: r.project?.name ?? null,
    projectId: r.project?.id,
    machineId: r.machine.id,
    // Who started it is Peek's to say: the words tell nobody which one to pick.
    facts: words(
      r.machine.name,
      fromTerminal ? "from a terminal" : null,
      r.role === "attempt" ? roleOf(r) : null
    ),
    meta: words(
      r.project?.name,
      fromTerminal ? null : roleOf(r),
      r.machine.name
    ),
    reason:
      reason === "moment" && moment
        ? momentReason(ownerOf(r), moment)
        : nameReason(r),
  };
}

/** What a task's mark plays for its stage's kind. */
const TASK_STATE: Record<StageKind, TaskMarkState> = {
  todo: "idle",
  waiting: "idle",
  active: "working",
  you: "needs",
  done: "done",
  dropped: "stopped",
};

function taskRow(r: FindTask): Drawn {
  const kindWord = r.stageKind ? STAGE_KIND_WORD[r.stageKind] : undefined;
  const standing = r.stageKind ? TASK_STATE[r.stageKind] : "idle";
  return {
    title: r.title,
    glyph: {
      task: r.lastAttemptFailed ? "failed" : standing,
      todos: r.todos,
    },
    breathes: false,
    state: {
      word: r.lastAttemptFailed ? "Failed" : (kindWord ?? r.stage),
      tone: "quiet",
    },
    project: r.project?.name ?? null,
    projectId: r.project?.id,
    facts: [r.taskId],
    meta: words(
      r.taskId,
      r.project?.name,
      kindWord || r.lastAttemptFailed ? r.stage : null,
      r.todos.total > 0 ? `${r.todos.done} of ${r.todos.total} to-dos` : null
    ),
    reason: null,
  };
}

function routineRow(r: FindRoutine): Drawn {
  const next = new Date(r.nextRun).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  let word = "Paused";
  let tone: Tone = "off";
  if (r.enabled) {
    word = r.lastOutcome ?? "Not run yet";
    tone = WENT_WRONG.test(word) ? "fail" : "quiet";
  }
  return {
    title: r.title,
    glyph: Routine,
    breathes: false,
    state: { word, tone },
    project: r.project?.name ?? null,
    projectId: r.project?.id,
    facts: [],
    meta: words(r.project?.name, r.enabled ? `next ${next}` : null),
    reason: null,
  };
}

const projectRow = (r: FindProject): Drawn => ({
  title: r.title,
  glyph: Project,
  breathes: false,
  state: { word: "Project", tone: "quiet" },
  place: "project",
  project: null,
  projectId: r.id,
  meta: [],
  reason: null,
});

const machineRow = (r: FindMachine): Drawn => ({
  title: r.title,
  glyph: Machine,
  breathes: false,
  state: { word: r.online ? "Online" : "Offline", tone: "quiet" },
  machineId: r.id,
  place: "machine",
  project: null,
  meta: [],
  reason: null,
});

function artifactRow(r: FindArtifact): Drawn {
  const glyph =
    r.kind === "decision" ? Decision : ARTIFACT_GLYPH[r.artifactKind];
  let word = r.seen ? "Seen" : "Unseen";
  if (r.picksToMake) {
    word = "Picks to make";
  }
  return {
    title: r.title,
    glyph,
    breathes: false,
    state: { word, tone: r.picksToMake ? "attn" : "quiet" },
    project: r.project?.name ?? null,
    projectId: r.project?.id,
    facts: [`from ${r.conversation.title}`],
    meta: words(r.project?.name, `from ${r.conversation.title}`),
    reason: null,
  };
}

/** A path as a row says it: its name, and the two folders that hold it. */
const pathParts = (path: string): { folder: string; name: string } => {
  const parts = path.split("/");
  return { name: parts.at(-1) ?? path, folder: parts.slice(-3, -1).join("/") };
};

const changeRow = (r: FindChange): Drawn => {
  const file = r.kind === "file" ? pathParts(r.what) : null;
  return {
    // A path holding a secret is drawn whole, its dots counted in it.
    title: file && !r.secrets?.title ? file.name : r.what,
    glyph: r.kind === "commit" ? Commit : File,
    breathes: false,
    state: {
      word: r.landed ? workWords.landedOn("main") : "Not landed",
      tone: "quiet",
    },
    project: r.project?.name ?? null,
    projectId: r.project?.id,
    facts: [file ? file.folder : `from ${r.conversation.title}`],
    meta: words(
      file ? r.what : null,
      r.project?.name,
      r.branch,
      `from ${r.conversation.title}`
    ),
    reason: null,
  };
};

function drawnOf(result: FindResult, reason: Reason): Drawn {
  const { kind } = result;
  switch (result.kind) {
    case "conversation":
      return conversationRow(result, reason);
    case "task":
      return taskRow(result);
    case "routine":
      return routineRow(result);
    case "project":
      return projectRow(result);
    case "machine":
      return machineRow(result);
    case "artifact":
    case "decision":
      return artifactRow(result);
    case "commit":
    case "file":
      return changeRow(result);
    default:
      throw new Error(`a find result of an unknown kind: ${kind}`);
  }
}

/**
 * A result as a row. `reason` is the ↳ line a section asks for: a hub-side
 * match explains itself (purpose, report), a transcript match leads with
 * its first moment. `shown` are the secrets the person showed: its spoken
 * words say those, and say the rest as hidden.
 */
export const rowOf = (
  result: FindResult,
  now: number,
  reason: Reason = "name",
  shown: ReadonlySet<string> = NONE_SHOWN
): Row =>
  finish(
    result,
    // An online machine is there now, as its Online says: no age beside it.
    result.kind === "machine" && result.online ? null : result.lastActivity,
    drawnOf(result, reason),
    now,
    shown
  );

/** A report's why as its row's word; an artifact's is already its words (Needs you's line). */
const WHY_WORD: Record<string, string> = {
  unread: "Unread",
  "unread, failed": "Unread, failed",
};

function waitingGlyph(item: WaitingItem): RowGlyph {
  switch (item.kind) {
    case "decision":
      return Decision;
    case "report":
      return item.why === "unread, failed" ? Failed : Report;
    case "task":
      return { task: "needs" };
    case "artifact":
      break;
  }
  return ARTIFACT_GLYPH[item.artifactKind ?? "preview"];
}

/** A thing waiting for him, on the same recipe. */
export function waitingRow(item: WaitingItem, now: number): Row {
  // A task waits on him by being here; its stage goes on the meta line.
  const task = item.kind === "task";
  const from = item.conversation ? `from ${item.conversation.title}` : null;
  return finish(
    item,
    item.since,
    {
      title: item.kind === "report" ? `“${item.title}”` : item.title,
      glyph: waitingGlyph(item),
      breathes: false,
      state: {
        word: task ? "Waits on you" : (WHY_WORD[item.why] ?? item.why),
        tone: item.why === "unread, failed" ? "fail" : "attn",
      },
      // What it waits for leads its facts; a report's is its being here.
      facts: words(item.kind === "report" ? null : item.why, from),
      project: item.project?.name ?? null,
      projectId: item.project?.id,
      meta: words(item.project?.name, task ? item.why : null, from),
      reason: null,
    },
    now
  );
}

/** The noun a kind is counted by in a folded Go-to row ("3 previews match …"). */
export function kindNoun(result: FindResult, count: number): string {
  let one: string = result.kind;
  if (result.kind === "artifact") {
    one = ARTIFACT_NOUN[result.artifactKind];
  } else if (result.kind === "conversation") {
    one = "session";
  }
  return count === 1 ? one : `${one}s`;
}

/** The glyph a folded Go-to row leads with: its kind's. */
export const kindGlyph = (result: FindResult): RowGlyph =>
  result.kind === "task" ? TASK : drawnOf(result, "name").glyph;
