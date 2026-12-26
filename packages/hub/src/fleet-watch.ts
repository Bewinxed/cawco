/**
 * Fleet watch (Projects spec §5.3, D5, P5; tsk-642, its design in
 * assets/860fc799/fleet-oversight-design.md): replaces the LLM supervisor,
 * the per-session autopilot and the assistant panel. A stuck session is
 * unstuck at the lowest cost that works, and an idle fleet spends nothing.
 *
 * - **Detectors** read each session's stream as it arrives, in code, no
 *   model ({@link FLEET_WATCH_LIMITS}), each call paired with its result by
 *   its tool_use id: the same call answered the same way three times in a
 *   row (`repeat`; a result that only acknowledges its call, core
 *   `acknowledgesOnly`, never); the same error identity three times in
 *   recent turns, a file change between or not (calls sent together count
 *   once toward either, {@link Batch}) (`error`: a CawCo tool's by the
 *   refusal it was sent, core `refusalIdentity`, any other's by its first clause, `firstClause`;
 *   never CawCo's word that a machine was slow or away, core
 *   `isMachineSilence`); the same change landing on a file a third time
 *   (`flip`); the agent's word that a turn failed the same way again
 *   (`failure`, core `REPEATED_FAILURE`); and, from its process and turn
 *   state, a turn running with nothing streamed for ten minutes while its
 *   process lives, nothing is asked of you and no call of it runs
 *   (`stall`). The designed waits (core `DESIGNED_WAITS`) never count toward
 *   `repeat`.
 * - **A long call is no stall.** A command may run for an hour by design, and
 *   whoever steers the session can't tell that from a session that hangs: it
 *   is told once of each call silent that long, by name, with the messages
 *   that wait for its end ({@link longCall}). No episode opens.
 * - **Jev is the `semantic` detector alone**: after `quietTurns` finished
 *   turns that made calls of their own and moved no progress signal, it is
 *   asked once whether the session loops, with its work and what is not a
 *   loop; a yes at the meaning threshold opens `semantic`. With no Jev
 *   route, or the project's events off, it is never asked; the code
 *   signals stand.
 * - **The ladder.** A session's first signal opens an episode, which climbs
 *   one rung each time a signal opens, each rung once: 1. the session
 *   itself is told, through the one send path under a note's origin
 *   (hub-words.ts `FLEET_WATCH_SELF_ORIGIN`), read inside its running turn
 *   or with its next one: what repeated, what it returned, a different
 *   step (a stall starts at the next rung: a session that streams nothing
 *   reads nothing); 2. its steward: a parent session gets the evidence, the episode's
 *   history and what the session said since it was told (its own claim is
 *   evidence, never the verdict: story 7), and Caw's hearing is one overseer
 *   run on the session ({@link startTriage}); 3. you, in Needs you and on
 *   the phone, and the episode is settled. Delivering a rung starts its
 *   signal's count over, so each rung costs the session three more of it.
 *   A steward that is you (the project's conversation, an overseer run, a
 *   session of yours with no parent) goes straight to rung 3.
 * - **Windows.** Progress (a file change that landed new, a to-do done, a
 *   check whose answer changed) with every signal closed, or a turn that
 *   ended cleanly, ends the episode. Your word ends it too. A word from a
 *   session above (reach.ts `above`), the overseer's steer among them,
 *   starts every count over and keeps the rung.
 * - **The overseer run** is a trigger on the stuck session (triggers.ts
 *   `route`, kind `fleet-watch`, in its records' project): the router starts
 *   one run in the `overseer` role, or tells the one already on it, under
 *   the project's switch and spend cap, and never holds it; one it cannot
 *   start goes to you. The run decides once with `triage_decide` (steer,
 *   interrupt, stop, tell, leave); the hub carries it out and ends its item.
 *   It runs only while its loop is open and you are not in it (the owner's
 *   pick, 2026-12-07): a run whose episode closes before it decides is
 *   stopped, and none starts on a session you are in or own; you get the
 *   notice instead.
 * - **Visible.** Each rung is a line in the watched session's transcript
 *   (core `FLEET_WATCH`), the word to the session or its steward drawn as
 *   one; the run nests under the session it is on (core `railParentOf`).
 *
 * Carried from the supervisor (2fd0db71, ebf65cdb): frames are never
 * blocked (detectors are synchronous and cheap, no db read on a stream
 * delta, every model call off the frame path) and nothing here throws into
 * it; one Jev question in flight per session; a decision that lands after
 * the session moved on is recorded and not acted on; and nothing here
 * answers a permission.
 */

import { isAbsolute, relative } from "node:path";
import { CODE_MODE_UNSAID } from "@cawco/core/ask-tools";
import { cawcoToolOf } from "@cawco/core/cawco-tools";
import { controllerOf } from "@cawco/core/controller";
import type { HubEnvelope } from "@cawco/core/envelopes";
import { FLEET_PROJECT_ID } from "@cawco/core/fleet-project";
import {
  acknowledgesOnly,
  CAUSE_FINGERPRINT_FIELD,
  CAUSE_KINDS,
  type CauseKind,
  DESIGNED_WAITS,
  FLEET_WATCH_LIMITS,
  type FleetWatchNotice,
  type FleetWatchSignal,
  type HitClose,
  type HousekeepingCause,
  type SetAside,
  TRIAGE_DECISIONS,
  type TriageDecision,
} from "@cawco/core/fleet-watch";
import type { GoneStore } from "@cawco/core/gone-store";
import { fleetWatchNudge } from "@cawco/core/injected";
import { isRecord } from "@cawco/core/is-record";
import { isMachineSilence } from "@cawco/core/machine-names";
import type { ChangedOrigin } from "@cawco/core/origin-trust";
import {
  cutToHead,
  cutToTail,
  JEV_WINDOW_TOKENS,
  promptBudgetChars,
  shareOut,
} from "@cawco/core/prompt-budget";
import {
  type InstanceRow,
  personsOwn,
  type SessionPulse,
} from "@cawco/core/protocol";
import { sessionLink, taskLink } from "@cawco/core/references";
import {
  callsSaid,
  MESSAGES_HELD,
  MESSAGES_STORED,
  type NeutralMessage,
  type NeutralToolUse,
  REPEATED_FAILURE,
} from "@cawco/core/session-messages";
import { MINUTE_MS } from "@cawco/core/time";
import { FILE_CHANGE_TOOLS, toolNamesOf } from "@cawco/core/tool-names";
import { getToolGlance } from "@cawco/core/transcript-rules";
import { hubParentOf, sessionThingOf } from "@cawco/core/triggers";
import { unhandled } from "@cawco/core/unhandled";
import {
  feedbackFingerprint,
  firstClause,
  type HeardRefusal,
  refusalIdentity,
} from "@cawco/core/usability-feedback";
import {
  causeWords,
  decisionWords,
  longCallWords,
  rungWords,
  signalLine,
  triageWords,
} from "@cawco/core/words/fleet-watch";
import { transcriptWords } from "@cawco/core/words/transcript";
import { Effect } from "effect";
import { ElysiaStatus } from "elysia";
import { z } from "zod";
import { isProjectConversation } from "./caw";
import type { DbShape } from "./db";
import type { FleetCauseRow, FleetHitRow, HitRung } from "./db/fleet-watch";
import { isBlocked, type WorkspaceRow } from "./db/project-work";
import type { ReportingSession } from "./hub-shapes";
import {
  FLEET_WATCH_LONG_CALL_ORIGIN,
  FLEET_WATCH_ORIGIN,
  FLEET_WATCH_SELF_ORIGIN,
} from "./hub-words";
import { askJev, jevAccess, jevCost, jevUnanswered } from "./jev";
import type { HubLifetimeShape } from "./lifetime";
import { defineTool, sentence } from "./mcp-tool";
import { MEANING_THRESHOLD } from "./meaning";
import { recordsProjectOf } from "./records-project";
import { talksWithPerson } from "./roles";
import { sessionWord } from "./session-word";
import type { TriggerEvent } from "./trigger-event";
import type { Routed } from "./triggers";
import type { UsabilityFeedback } from "./usability-feedback";
import { isLive } from "./work-item-state";

/** How often running turns are looked at for a stall. */
const STALL_SWEEP_MS = 60_000;
/** How often the folders a notice says where to find are asked after: nobody waits for the notice to go. */
const FOLDERS_LOOK_MS = 10 * MINUTE_MS;
/** Jev answers inside a minute or the question is over. */
const JEV_TIMEOUT_MS = 60_000;
/** Fleet watch's off rule (§5.9), taken when Jev fails as when it is off. */
const JEV_FAILED =
  "off rule decided: no semantic signal, the code signals still climb the ladder";
/**
 * What Jev and triage read, dealt out of Jev's window, the smaller of the
 * two, in the proportion the cuts had to one another: the slice (as
 * meaning.ts bounds its text, the tail), what one call or error adds to it,
 * what one message adds, and a task's brief.
 */
const READS = shareOut(promptBudgetChars(JEV_WINDOW_TOKENS), {
  slice: 60_000,
  entry: 400,
  said: 1600,
  brief: 4000,
});
const SLICE_LIMIT = READS.slice;
const ENTRY_LIMIT = READS.entry;
const SAID_LIMIT = READS.said;
const BRIEF_LIMIT = READS.brief;
/** The origin of what fleet watch sends: never a person's word. */
const ORIGIN = { kind: "system", name: FLEET_WATCH_ORIGIN } as const;
/** The label a cause's task carries. */
const FLEET_WATCH_LABEL = "fleet-watch";
/** What a session said after it was told, kept: its last few messages. */
const SAID_KEPT = 5;
/** Fleet watch's word to a session about its own loop: a note that starts no turn (hub-words.ts). */
const SELF_ORIGIN = { kind: "system", name: FLEET_WATCH_SELF_ORIGIN } as const;
/** Fleet watch's word to a session's steward that one call of it runs long (hub-words.ts). */
const LONG_CALL_ORIGIN = {
  kind: "system",
  name: FLEET_WATCH_LONG_CALL_ORIGIN,
} as const;
/** What a line quotes of an error: its first words. */
const LINE_DETAIL = 60;

/** What Jev reads as no loop, whatever repeats (Gemini CLI's judge's list; fleet-watch research §3). */
const NOT_A_LOOP =
  "Edits across many files, or to different parts of one file, in a batch the work asks for. Reads of different files, or searches with different terms. A retry with changed arguments. A build, test or check run again after a change. A designed wait: a sleep, a CI watch, a poll whose answer changes, a wait on a step of the session's plan.";

const SPACE = /\s+/gu;

/** A JSON value with its keys in order, so one call written twice reads the same. */
const stable = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(stable).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const fields = new Map<string, unknown>(Object.entries(value));
    return `{${[...fields.keys()]
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(fields.get(key))}`)
      .join(",")}}`;
  }
  return value === undefined ? "" : JSON.stringify(value);
};

/** Text folded to a short key: a result, a file's content, an edit. */
const hashOf = (text: string): string => Bun.hash(text).toString(36);

/** A call's identity: its name and its input, the model's own `description` left out. */
const callKey = (name: string, input: Record<string, unknown>): string => {
  const { description: _said, ...rest } = input;
  return `${name} ${stable(rest).replace(SPACE, " ")}`;
};

/** A tool result's words, whatever shape the harness gave them. */
const resultText = (content: unknown): string => {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part: unknown) =>
        part && typeof part === "object" && "text" in part
          ? String(part.text)
          : ""
      )
      .join("\n");
  }
  return content === undefined ? "" : JSON.stringify(content);
};

const clip = (text: string, limit: number): string => cutToHead(text, limit);

/** A file's path, and an edit's two texts or a write's whole content, as each harness names them. */
const PATH_FIELDS = ["file_path", "filePath", "path", "Path"] as const;
const OLD_FIELDS = ["old_string", "oldString", "oldText", "old_str"] as const;
const NEW_FIELDS = ["new_string", "newString", "newText", "new_str"] as const;
const CONTENT_FIELDS = ["content", "Content", "file_text"] as const;

const stringField = (
  input: Record<string, unknown>,
  fields: readonly string[]
): string | undefined =>
  fields
    .map((field) => input[field])
    .find((value): value is string => typeof value === "string");

/** The changes a file call makes, each by its file and a key of what it changed; none for a shape not known (a patch). */
const changesOf = (
  input: Record<string, unknown>
): { change: string; file: string }[] => {
  const file = stringField(input, PATH_FIELDS);
  if (!file) {
    return [];
  }
  const edits = Array.isArray(input.edits) ? input.edits : [input];
  return edits.flatMap((edit: unknown) => {
    if (!isRecord(edit)) {
      return [];
    }
    const old = stringField(edit, OLD_FIELDS);
    const next = stringField(edit, NEW_FIELDS);
    if (old !== undefined && next !== undefined) {
      return [{ file, change: hashOf(`${old}\0${next}`) }];
    }
    const content = stringField(edit, CONTENT_FIELDS);
    return content === undefined ? [] : [{ file, change: hashOf(content) }];
  });
};

/** A to-do list's count of items done, as each harness's tool writes the whole list; undefined for one it does not. */
const todosDone = (input: Record<string, unknown>): number | undefined => {
  const list = [input.todos, input.steps].find(Array.isArray);
  return list?.filter(
    (item: unknown) => isRecord(item) && item.status === "completed"
  ).length;
};

/** The tools that write a to-do list: each harness's own, and CawCo's `todo_write`. */
const TODO_TOOLS = toolNamesOf("todo");
const TODO_WRITE = "todo_write";

/** Who a watched session's steward is. */
type Steward =
  | { kind: "session"; id: string; name: string }
  | {
      kind: "caw";
      projectId: string;
      conversationId: string | null;
      name: "Caw";
    }
  | { kind: "you"; name: "you" };

/** How far up the ladder an episode was told: none yet, the session itself, its steward, the person. */
type Rung = 0 | 1 | 2 | 3;

/** A cause, by its key (schema `fleet_watch_causes`). */
interface CauseRef {
  fingerprint: string;
  projectId: string;
}

/** The identity of an answer whose words name nothing (core `firstClause` empty, or {@link CODE_MODE_UNSAID}): two of it share no cause. */
const NAMELESS = "clause ";

/** What a signal's cause is known by, from code: its tool and its identity. */
interface CauseSeen {
  /** Its tool is CawCo's own, or the signal is the harness's: the cause is the fleet's. */
  fleet: boolean;
  identity: string;
  tool: string;
}

interface Episode {
  /** What was done in it, oldest first: what its steward and the person read. */
  history: string[];
  /** Its hit on a cause (schema `fleet_watch_hits`), when a signal of it had a fingerprint. */
  hit?: { cause: CauseRef; id: string };
  id: string;
  /** The work item of the overseer run started for it: stopped once the episode closes. */
  run?: string;
  /** The rungs delivered, each once. */
  rung: Rung;
  /** What the session said after it was told: evidence for its steward, never a verdict (story 7). */
  said: string[];
  /** Its overseer left it, or the person was told: nothing more until progress or the person's word. */
  settled: boolean;
}

/** One piece of evidence: the call, what it returned. */
interface Evidence {
  input: string;
  result: string;
  tool: string;
}

/** The harness's word that it has a send. */
const SEND_TAKEN: ReadonlySet<string> = new Set([
  MESSAGES_HELD,
  MESSAGES_STORED,
]);

/**
 * Whether `message` is something the session put out. Not so: that its
 * harness has a send, which is another's writing; and an event of the
 * harness's own that core has no name for (`raw`), as Claude Code's
 * `tool_progress` is, said all through a command that prints nothing.
 */
const isOutput = (message: NeutralMessage): boolean =>
  !(
    message.type === "raw" ||
    (message.type === "system" && SEND_TAKEN.has(message.subtype))
  );

/** A call waiting for its result, as it was made. */
interface Pending {
  /** Its input as it was made, the model's own `description` left out: what an acknowledgement echoes (core `acknowledgesOnly`). */
  asked: Record<string, unknown>;
  /** ms epoch it was heard. */
  at: number;
  /** The batch it was sent in ({@link Batch}): calls of one count once toward `repeat` and `error`. */
  batch: number;
  /** Whether it is CawCo's own tool. */
  cawco: boolean;
  /** Its changes to files, when it changes files. */
  changes: { change: string; file: string }[];
  /** Its input, as one line. */
  input: string;
  /** Its identity: name and input. */
  key: string;
  /** How many to-dos its list says are done, when it writes one. */
  todosDone?: number;
  /** Its name as fleet watch reads it: a CawCo tool's own, else lowercased. */
  tool: string;
  /** A designed wait (core `DESIGNED_WAITS`): never counted toward `repeat`. */
  wait: boolean;
}

/**
 * Calls the session sent before it could react to any of them: those of one
 * message, by the harness's own id for it, and, where frames carry none,
 * those sent before a result came back.
 */
interface Batch {
  /** A result has come back since it began. */
  answered: boolean;
  /** Its message's id, where the harness names it. */
  message?: string;
  /** Its place among the session's batches. */
  number: number;
}

interface Watch {
  /** The batch its last call was sent in. */
  batch: Batch;
  /** Its turn runs now, as its last pulse said. */
  busy: boolean;
  /** Whether this turn made a call of its own. */
  called: boolean;
  episode?: Episode;
  /** Errors by their identity, each with its call's batch, the turn it came in and the tool that gave it. */
  errors: { batch: number; identity: string; tool: string; turn: number }[];
  /** What each open signal saw last: what rung 1 quotes. */
  evidence: Map<FleetWatchSignal, Evidence>;
  /** Each file's changes that landed, by their key, with how many times each did. */
  files: Map<string, Map<string, number>>;
  /** Jev's question is out. */
  jevInFlight: boolean;
  /** The last call answered and its result, how many times in a row, and its batch. */
  last?: { batch: number; count: number; key: string };
  /** ms epoch of the session's last output ({@link isOutput}). */
  lastOutputAt: number;
  /** How many of the oldest entries were let go of to make room, since it was last taken. */
  leftOut: number;
  /** The call its steward was last told runs long, by tool_use id. */
  longTold?: string;
  /** Open signals, by kind, with their line. */
  open: Map<FleetWatchSignal, string>;
  /** Its calls waiting for their results, by tool_use id. */
  pending: Map<string, Pending>;
  /** Whether this turn moved a progress signal. */
  progress: boolean;
  /** Finished turns in a row that made calls of their own and moved no progress signal: Jev's cue. */
  quietTurns: number;
  /** Each call's last result, by its identity: a check whose result changed is progress. */
  results: Map<string, string>;
  /** What each open signal's cause is known by, for its fingerprint; none for `semantic`. */
  seen: Map<FleetWatchSignal, CauseSeen>;
  /** What it did since Jev or triage last looked, oldest first. */
  slice: string[];
  sliceLength: number;
  /** To-dos done, as its list last said. */
  todosDone: number;
  /** The call its turn runs, as its last pulse said: all this hub has of one that began before it started. */
  tool: SessionPulse["currentTool"];
  /** Finished turns, counted here. */
  turn: number;
}

/** What a notice tells of beside its session, by its cause (core `FleetWatchNotice`). */
type About =
  | { cause: "conversation" }
  | { cause: HousekeepingCause; workspaceId: string }
  | { cause: "files"; folders: SetAside[]; workspaceId: string }
  | { cause: "origin"; origin: ChangedOrigin }
  | { cause: "store"; store: GoneStore };

/** The session a notice is about, as the notice keeps it: one that is deleted has no row. */
type ToldOf = Pick<ReportingSession, "id" | "machineId" | "projectId">;

export interface FleetWatchDeps {
  /** The sessions above a session: its parent, up to the top (reach.ts `above`). */
  above: (row: InstanceRow) => ReadonlySet<string>;
  /** Whether the session has an open question, whoever is to answer it (answer-waits.ts): waiting is no stall. */
  asking: (instanceId: string) => boolean;
  /** A task linked to the issue its cause posted as, and moved to its project's done stage. */
  closeTask: (projectId: string, taskId: string, url: string) => Promise<void>;
  /** A hub comment on a task, made once by its `id` (tasks.ts `comment`, as the hub). */
  commentTask: (
    projectId: string,
    taskId: string,
    text: string,
    id: string
  ) => Promise<void>;
  db: Pick<
    DbShape,
    | "dismissWatchNotice"
    | "dropWatchNotice"
    | "fleetWatch"
    | "fleetWatchOn"
    | "getInstancesByIds"
    | "getJevSettings"
    | "getOpenRouterConnection"
    | "keptWatchNotices"
    | "listedInstancesByIds"
    | "conversationOf"
    | "project"
    | "putWatchNotice"
    | "sendsIn"
    | "watchNotices"
    | "workItem"
    | "workItemTexts"
    | "workspacesNamed"
  >;
  /** Ends an overseer run's item once it decided (work-items.ts `endForHub`), with its headline. */
  endRun: (itemId: string, headline: string) => void;
  /** Usability feedback (usability-feedback.ts): whether the person allows it, and a cause filed on CawCo's repository through it. */
  feedback: Pick<UsabilityFeedback, "fileCause" | "on">;
  /** A cause's task filed by the hub, recorded under its fingerprint as filed from its sessions' output, which no tracker is sent (tasks.ts `create`): its id and title, or why it was not. */
  fileTask: (
    projectId: string,
    draft: {
      description: string;
      fields: Record<string, string>;
      labels: string[];
      title: string;
    },
    fingerprint: string
  ) => Promise<{ id: string; title: string } | string>;
  /** The refusals a session was sent by a CawCo tool (usability-feedback.ts `heardOf`), which name an error's identity. */
  heard: (instanceId: string, tool: string) => readonly HeardRefusal[];
  /** Cuts a session's turn; it keeps its state. */
  interrupt: (instanceId: string) => void;
  lifetime: HubLifetimeShape;
  /** Writes a fleet-watch line into a session's transcript: kept, and drawn. */
  line: (instanceId: string, content: string) => void;
  /** A session as the rail names it. */
  name: (row: InstanceRow) => string;
  /** Every open notice, to every dashboard. */
  notices: (all: FleetWatchNotice[]) => void;
  /** Whether a machine is connected. */
  online: (machineId: string) => boolean;
  /** A notice to the person's phone. */
  push: (notice: FleetWatchNotice) => void;
  /** Whether the person reads the session now: a client has it in front (notifications.ts `reading`). */
  reading: (instanceId: string) => boolean;
  /** Whether the person was in the session at any moment since `at`, epoch ms (notifications.ts `readSince`). */
  readSince: (instanceId: string, at: number) => boolean;
  /** A done task moved back to its project's first open stage: its cause came back. */
  reopenTask: (projectId: string, taskId: string) => Promise<void>;
  /** A trigger on the stuck session, to the router (triggers.ts `route`): where it went. */
  route: (projectId: string, event: TriggerEvent) => Promise<Routed>;
  /** Delivers one message to a session through the hub's one send path. */
  send: (envelope: HubEnvelope<"send">) => void;
  /** Whether a folder stands at `path` on a machine; undefined when it did not say (folder-stands.ts). */
  stands: (machineId: string, path: string) => Promise<boolean | undefined>;
  /** Stops a session's process. */
  stop: (instanceId: string) => void;
  /** Stops an overseer run whose loop closed before it decided: its item and its turn (work-items.ts `stopForHub`). */
  stopRun: (itemId: string) => void;
  /** A task's title and when it moved into a done stage (ms; null while open), or undefined when it is gone. */
  taskOf: (
    projectId: string,
    taskId: string
  ) => Promise<{ completedAt: number | null; title: string } | undefined>;
}

export const createFleetWatch = (deps: FleetWatchDeps) => {
  const { db } = deps;
  /** The fleet's switch, read once and kept in step by {@link switched}. */
  let on = db.fleetWatchOn();
  const watches = new Map<string, Watch>();
  /** Overseer runs that decided, by their session id: each decides once. */
  const runsDecided = new Map<string, TriageDecision>();
  /** Open hits from before the hub's start, by session, taken up as each is next read: a restart tells nobody twice. */
  const restoring = new Map(
    db.fleetWatch.openHits().map((hit) => [hit.instanceId, hit])
  );

  const rowOf = (id: string): InstanceRow | undefined =>
    db.listedInstancesByIds([id])[0];

  const log = (row: InstanceRow | undefined, id: string, words: string) =>
    console.log(`[fleet-watch] ${row ? deps.name(row) : id}: ${words}`);

  /** The watch of a session fleet watch reads, made on its first frame; undefined for one it never reads. */
  const watchOf = (id: string): Watch | undefined => {
    const found = watches.get(id);
    if (found || !rowOf(id)) {
      return found;
    }
    const made: Watch = {
      batch: { answered: true, number: 0 },
      busy: false,
      called: false,
      evidence: new Map(),
      seen: new Map(),
      errors: [],
      files: new Map(),
      jevInFlight: false,
      lastOutputAt: Date.now(),
      leftOut: 0,
      open: new Map(),
      pending: new Map(),
      progress: false,
      quietTurns: 0,
      results: new Map(),
      slice: [],
      sliceLength: 0,
      todosDone: 0,
      tool: null,
      turn: 0,
    };
    const hit = restoring.get(id);
    if (hit) {
      restoring.delete(id);
      made.episode = episodeOf(hit);
    }
    watches.set(id, made);
    return made;
  };

  /** An open hit from before the hub's start, as its episode stands: each rung it was told kept, settled once the person was. */
  const episodeOf = (hit: FleetHitRow): Episode => {
    let rung: Rung = 0;
    if (hit.toldPersonAt) {
      rung = 3;
    } else if (hit.toldStewardAt) {
      rung = 2;
    } else if (hit.toldSelfAt) {
      rung = 1;
    }
    return {
      id: crypto.randomUUID(),
      hit: {
        id: hit.id,
        cause: { projectId: hit.projectId, fingerprint: hit.fingerprint },
      },
      history: [hit.line],
      said: [],
      rung,
      settled: rung === 3,
    };
  };

  /** A file's path as a cause names it: from the session's folder, where it lies inside it. */
  const fileOf = (id: string, file: string): string => {
    const cwd = rowOf(id)?.cwd;
    const inside = cwd && isAbsolute(file) ? relative(cwd, file) : file;
    return inside.startsWith("..") ? file : inside;
  };

  const note = (watch: Watch, entry: string): void => {
    watch.slice.push(entry);
    watch.sliceLength += entry.length + 1;
    while (watch.sliceLength > SLICE_LIMIT && watch.slice.length > 1) {
      watch.sliceLength -= (watch.slice.shift() ?? "").length + 1;
      watch.leftOut += 1;
    }
  };

  /** What it did since the last look, and the slate wiped for the next. */
  const takeSlice = (watch: Watch): string => {
    const text = cutToTail(
      [
        ...(watch.leftOut > 0
          ? [`… (the ${watch.leftOut} earliest entries left out)`]
          : []),
        ...watch.slice,
      ].join("\n"),
      SLICE_LIMIT
    );
    watch.slice = [];
    watch.sliceLength = 0;
    watch.leftOut = 0;
    return text;
  };

  const lines = (watch: Watch): string[] => [...watch.open.values()];

  /** What the open signals say, as one line. */
  const together = (watch: Watch): string => lines(watch).join(" · ");

  // --- notices ---------------------------------------------------------------

  const publishNotices = () => deps.notices(db.watchNotices());

  const raiseNotice = (
    row: ToldOf,
    title: string,
    body: string,
    about: About = { cause: "conversation" }
  ) => {
    const notice: FleetWatchNotice = {
      folders: null,
      origin: null,
      store: null,
      workspaceId: null,
      ...about,
      id: crypto.randomUUID(),
      instanceId: row.id,
      machineId: row.machineId,
      projectId: row.projectId ?? null,
      title,
      body,
      at: Date.now(),
    };
    db.putWatchNotice(notice);
    publishNotices();
    deps.push(notice);
    log(rowOf(row.id), row.id, `told you: ${title}`);
  };

  /** Notice `id`'s cause is gone, or it was read or acted on: it goes. */
  const settleNotice = (id: string): void => {
    if (db.dropWatchNotice(id)) {
      publishNotices();
    }
  };

  /** Session `instanceId` moved on, was written to or is over: the notice about its conversation goes, never one about a workspace or its files ({@link isOver}). */
  const dropNotice = (instanceId: string) => {
    for (const notice of db.keptWatchNotices()) {
      if (notice.instanceId === instanceId && notice.cause === "conversation") {
        settleNotice(notice.id);
      }
    }
  };

  /**
   * A notice of files set aside from a workspace's path, about the session
   * `row` that worked there: its words are in the conversation too, so
   * whoever opens that has read them. One that stands already of that
   * workspace goes on in it, naming its folders and this one.
   */
  const raiseFound = (
    row: ToldOf,
    { body, folder, title }: { body: string; folder: SetAside; title: string },
    workspaceId: string
  ) => {
    const before = db
      .watchNotices()
      .find(
        (one) =>
          one.instanceId === row.id &&
          one.workspaceId === workspaceId &&
          one.cause === "files"
      );
    // A deleted session has no conversation to say it in.
    if (db.getInstancesByIds([row.id]).length > 0) {
      deps.line(row.id, `${title}\n${body}`);
    }
    raiseNotice(
      row,
      title,
      [...(before ? [before.body] : []), body].join("\n\n"),
      {
        cause: "files",
        // Beside one that doesn't read, this one gone says nothing of that one.
        folders:
          before?.folders?.length === 0
            ? []
            : [...(before?.folders ?? []), folder],
        workspaceId,
      }
    );
  };

  /** Whether the machine `folder` was set aside on says that it is there no more; one that doesn't answer says nothing. */
  const isGone = async ({ machineId, path }: SetAside): Promise<boolean> =>
    deps.online(machineId) && (await deps.stands(machineId, path)) === false;

  /** Every notice of files set aside whose folders are all gone, gone. */
  const settleGone = async (): Promise<void> => {
    for (const { folders, id } of db.keptWatchNotices()) {
      // None that reads: nobody can say it is gone.
      if (!folders?.length) {
        continue;
      }
      const gone = await Promise.all(folders.map(isGone));
      // One that took its place meanwhile has an id of its own.
      if (gone.every(Boolean)) {
        settleNotice(id);
      }
    }
  };

  /**
   * Whether a session runs no more: its row is gone, it ended, a
   * continuation took its work on, or the work item it ran is over.
   */
  const over = (instanceId: string): boolean => {
    const [row] = db.getInstancesByIds([instanceId]);
    if (
      !row ||
      row.continuedInto !== null ||
      ["stopping", "stopped", "discarded"].includes(row.status)
    ) {
      return true;
    }
    const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
    return !!item && item.instanceId === row.id && !isLive(item.state);
  };

  /** The workspace a notice tells of, while it is not put away. */
  const standing = (id: string | null): WorkspaceRow | undefined => {
    const [workspace] = id === null ? [] : db.workspacesNamed(id);
    return workspace?.id === id && workspace.state !== "archived"
      ? workspace
      : undefined;
  };

  /**
   * WHAT ENDS A NOTICE THAT STANDS, beside the person's dismissal: its own
   * cause alone (core `NoticeCause`), so two of one workspace never hold each
   * other up. A workspace's is read off its row, however it changed. Files set
   * aside are over once the person has read the session since, whose
   * conversation says where they are, and once they are gone ({@link
   * settleGone}). One about a store that deletions wait for, once its own
   * session's is done, its row gone. One about the conversation is ended by
   * what happens to that ({@link dropNotice}), and one about an origin as its
   * machine says (changed-origins.ts).
   */
  const isOver = ({
    at,
    cause,
    instanceId,
    workspaceId,
  }: FleetWatchNotice): boolean => {
    switch (cause) {
      case "conversation":
      case "origin":
        return false;
      case "files":
        return deps.readSince(instanceId, at);
      case "landing-cut":
        return standing(workspaceId)?.holding?.landingCut === undefined;
      case "store":
        return db.getInstancesByIds([instanceId]).length === 0;
      case "stuck":
        return (standing(workspaceId)?.settleToldAt ?? null) === null;
      default:
        return unhandled("notice cause", cause);
    }
  };

  /** Every notice that is over ({@link isOver}), gone. */
  const settleOver = () => {
    for (const notice of db.keptWatchNotices()) {
      if (isOver(notice)) {
        settleNotice(notice.id);
      }
    }
  };

  // At the hub's start: each stored notice about a conversation whose session
  // runs no more, or whose item ended while the hub was not there to hear it,
  // goes. One about a workspace or its files goes by its own rule.
  for (const notice of db.keptWatchNotices()) {
    const { cause, id, instanceId, title } = notice;
    if (
      cause === "conversation" &&
      over(instanceId) &&
      db.dropWatchNotice(id)
    ) {
      log(
        rowOf(instanceId),
        instanceId,
        `its notice (${title}) goes at the hub's start: the session runs no more`
      );
    }
  }

  // --- stewards ----------------------------------------------------------------

  /**
   * The session that directs it (core `controllerOf`), else the project's
   * Caw when that is the project's conversation or it has none in the
   * project, else you. You for the project's conversation, for an overseer
   * run (its ladder is short: the run, then you), and for a session of your
   * own that no session directs.
   */
  const stewardOf = (row: InstanceRow): Steward => {
    const controller = controllerOf(row);
    if (
      isProjectConversation(row, db.conversationOf) ||
      row.role === "overseer" ||
      (!controller && personsOwn(row) && talksWithPerson(row))
    ) {
      return { kind: "you", name: "you" };
    }
    const project = row.projectId ? db.project(row.projectId) : undefined;
    const caw: Steward | undefined = project
      ? {
          kind: "caw",
          projectId: project.id,
          conversationId: project.conversationInstanceId,
          name: "Caw",
        }
      : undefined;
    const parent = controller ? rowOf(controller) : undefined;
    if (parent && parent.status !== "discarded") {
      if (caw && isProjectConversation(parent, db.conversationOf)) {
        return caw;
      }
      return { kind: "session", id: parent.id, name: deps.name(parent) };
    }
    return caw ?? { kind: "you", name: "you" };
  };

  /** The steward's session, for its line: the one that directs it, or the project's conversation. */
  const stewardSession = (steward: Steward): string | null => {
    if (steward.kind === "session") {
      return steward.id;
    }
    return steward.kind === "caw" ? steward.conversationId : null;
  };

  // --- signals and episodes ----------------------------------------------------

  const openSignal = (
    id: string,
    watch: Watch,
    kind: FleetWatchSignal,
    line: string
  ) => {
    if (watch.open.has(kind)) {
      return;
    }
    watch.open.set(kind, line);
    watch.episode ??= {
      id: crypto.randomUUID(),
      rung: 0,
      history: [],
      said: [],
      settled: false,
    };
    const row = rowOf(id);
    log(row, id, `signal: ${line}`);
    if (row) {
      attachCause(row, watch, watch.episode, kind, line);
      climb(row, watch, watch.episode, kind);
    }
  };

  /**
   * An episode's first signal with a fingerprint makes its hit on that
   * cause (core `feedbackFingerprint`, over the signal's tool and
   * identity), in the Fleet project when the cause is the fleet's (a CawCo
   * tool, the harness's own failure or stall), else the session's records'
   * project. A session new to the cause is commented on its task, when it
   * has one; a second session on a cause not yet diagnosed wakes its
   * overseer. An overseer run's own episodes have no cause, nor has a
   * signal whose words name nothing ({@link NAMELESS}).
   */
  const attachCause = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode,
    kind: FleetWatchSignal,
    line: string
  ): void => {
    const seen = watch.seen.get(kind);
    if (
      episode.hit ||
      !seen ||
      seen.identity === NAMELESS ||
      row.role === "overseer"
    ) {
      return;
    }
    const cause: CauseRef = {
      projectId: seen.fleet ? FLEET_PROJECT_ID : recordsProjectOf(db, row),
      fingerprint: feedbackFingerprint(seen.tool, seen.identity),
    };
    const before = new Set(
      db.fleetWatch.hitsOf(cause).map((hit) => hit.instanceId)
    );
    const opened = db.fleetWatch.openHit(
      {
        ...cause,
        signal: kind,
        tool: seen.tool,
        // A repeat's holds a whole answer: kept as far as a brief quotes it.
        identity: clip(seen.identity, SAID_LIMIT),
      },
      { instanceId: row.id, harness: row.harness ?? "unknown", line }
    );
    episode.hit = { cause, id: opened.hit.id };
    if (before.has(row.id)) {
      return;
    }
    if (opened.cause.taskId) {
      commentHit(row, opened.cause, line);
      cameBack(row, watch, episode, opened.cause, line);
    }
    if (!opened.cause.verdict && before.size > 0) {
      wakeCause(row, watch, episode, line, "second");
    }
  };

  /**
   * A new session on a filed cause (invariant 11): CawCo's bug is posted
   * again, a comment on its issue, which reopens it when this build's code
   * is newer than its close; a project's bug whose task was done before the
   * session started moves back, a regression. Either way back, the cause's
   * overseer is woken.
   */
  const cameBack = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode,
    cause: FleetCauseRow,
    line: string
  ): void => {
    if (cause.verdict === "cawco-bug") {
      postCause(row, cause, undefined, () =>
        wakeCause(row, watch, episode, line, "regression")
      );
      return;
    }
    const filed = filedTaskOf(cause);
    if (!filed) {
      return;
    }
    const started = Number(row.createdAt ?? 0);
    deps
      .taskOf(filed.projectId, filed.taskId)
      .then(async (task) => {
        if (
          task?.completedAt === null ||
          task === undefined ||
          started <= task.completedAt
        ) {
          return;
        }
        await deps.reopenTask(filed.projectId, filed.taskId);
        deps.line(row.id, `${line} · ${causeWords.regressed}`);
        wakeCause(row, watch, episode, line, "regression");
      })
      .catch((error: unknown) =>
        log(
          row,
          row.id,
          `its cause's task was not read: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  };

  /**
   * CawCo's bug, filed on CawCo's repository through usability feedback
   * (usability-feedback.ts `fileCause`, behind its consent): the first post
   * links the cause's task to its issue and moves the task to done; a later
   * one comments, and `reopened` runs when it reopened the issue. Nothing
   * is posted while feedback is off: the task stays the draft.
   */
  const postCause = (
    actor: InstanceRow,
    cause: FleetCauseRow,
    title: string | undefined,
    reopened?: () => void
  ): void => {
    if (!(cause.taskId && cause.finding && deps.feedback.on())) {
      return;
    }
    const ref: CauseRef = {
      projectId: cause.projectId,
      fingerprint: cause.fingerprint,
    };
    const hits = db.fleetWatch.hitsOf(ref);
    const task = filedTaskOf(cause);
    const named = title
      ? Promise.resolve(title)
      : Promise.resolve(task && deps.taskOf(task.projectId, task.taskId)).then(
          (filed) => filed?.title ?? causeWords.name(cause.signal, cause.tool)
        );
    named
      .then((said) =>
        deps.feedback.fileCause(actor, cause.fingerprint, {
          tool: cause.tool,
          title: said,
          finding: cause.finding ?? "",
          harnesses: [...new Set(hits.map((hit) => hit.harness))],
          sessions: [...new Set(hits.map((hit) => hit.instanceId))],
        })
      )
      .then(async (filed) => {
        if (filed instanceof ElysiaStatus) {
          log(
            actor,
            actor.id,
            `its cause was not posted: ${filed.response.detail}`
          );
          return;
        }
        if (!cause.issueUrl) {
          db.fleetWatch.setCauseIssue(ref, filed.url);
          if (task) {
            await deps.closeTask(task.projectId, task.taskId, filed.url);
          }
        }
        if (filed.reopened) {
          reopened?.();
        }
      })
      .catch((error: unknown) =>
        log(
          actor,
          actor.id,
          `its cause was not posted: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  };

  const closeSignals = (watch: Watch, kinds: readonly FleetWatchSignal[]) => {
    for (const kind of kinds) {
      watch.open.delete(kind);
    }
  };

  /**
   * A rung delivered starts its signal's count over: the episode climbs
   * only when the same signal opens again with no progress between, three
   * more of it by its own limit.
   */
  const restart = (watch: Watch, kind: FleetWatchSignal): void => {
    closeSignals(watch, [kind]);
    switch (kind) {
      case "repeat":
        watch.last = undefined;
        return;
      case "error":
        watch.errors = [];
        return;
      case "flip":
        watch.files.clear();
        return;
      case "stall":
        watch.lastOutputAt = Date.now();
        return;
      case "semantic":
        watch.quietTurns = 0;
        return;
      case "failure":
        return;
      default:
        unhandled("signal", kind);
    }
  };

  /**
   * Progress the session made (a file change that landed new, a to-do
   * done, a check whose result changed), or a turn that ended cleanly:
   * with every signal closed, its episode is over, and a notice about it
   * with it. A signal closed any other way leaves the episode open, so the
   * loop it belongs to climbs on.
   */
  const progressed = (id: string, watch: Watch) => {
    if (watch.open.size === 0 && watch.episode) {
      endEpisode(watch, "progress");
      dropNotice(id);
      log(rowOf(id), id, "moved on");
    }
  };

  /**
   * An episode closed: its hit closed, and the overseer run started for it
   * stopped unless another open episode shares it (a cause's run), so no
   * run goes on after the loop it was for has ended (the owner's pick,
   * 2026-12-07: "Only while the loop is open and you're not in it").
   */
  const endEpisode = (watch: Watch, by: HitClose): void => {
    const { episode } = watch;
    closeHit(episode, by);
    watch.episode = undefined;
    const run = episode?.run;
    if (
      run &&
      ![...watches.values()].some((other) => other.episode?.run === run)
    ) {
      deps.stopRun(run);
    }
  };

  /**
   * The person is in the session or it is theirs (core `personsOwn`: they
   * started it or wrote in it): no overseer run starts on it, and its
   * ladder goes to them instead.
   */
  const personHolds = (row: InstanceRow): boolean =>
    personsOwn(row) || deps.reading(row.id);

  /** The person's word: a fresh window, its episode and every count gone. */
  const fresh = (watch: Watch): void => {
    endEpisode(watch, "steered");
    watch.open.clear();
    watch.last = undefined;
    watch.errors = [];
    watch.files.clear();
    watch.quietTurns = 0;
  };

  /**
   * A word from a session above it, its overseer's steer among them: every
   * count starts over, and the episode keeps its rung, so a loop that goes
   * on reaches the person next, not the steward again.
   */
  const heardFromAbove = (watch: Watch): void => {
    for (const kind of [...watch.open.keys()]) {
      restart(watch, kind);
    }
  };

  /** A progress signal moved: Jev's cue starts over and `semantic` closes. */
  const moved = (id: string, watch: Watch) => {
    watch.progress = true;
    watch.quietTurns = 0;
    closeSignals(watch, ["semantic"]);
    progressed(id, watch);
  };

  // --- the ladder ----------------------------------------------------------------

  /**
   * A signal opened: the episode's next rung, each delivered once. The
   * session itself, then its steward (a parent session's message, or Caw's
   * hearing, which is an overseer run on it), then the person; a steward
   * that is the person goes straight to the last. A stall begins with the
   * steward: a session that streams nothing reads nothing.
   */
  const climb = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode,
    kind: FleetWatchSignal
  ): void => {
    if (episode.settled) {
      return;
    }
    if (episode.rung === 0 && kind !== "stall") {
      tellItself(row, watch, episode, kind);
      return;
    }
    const steward = stewardOf(row);
    if (episode.rung < 2 && steward.kind !== "you") {
      tellSteward(row, watch, episode, kind, steward);
      return;
    }
    tellPerson(row, watch, episode, kind);
  };

  /** What one signal saw last, as a message quotes it. */
  const evidenceOf = (watch: Watch, kind: FleetWatchSignal): string => {
    const seen = watch.evidence.get(kind);
    return seen
      ? `\`${seen.tool}\` with ${clip(seen.input || "no input", ENTRY_LIMIT)}\nIt returned:\n${clip(seen.result || "(nothing)", SAID_LIMIT)}`
      : "";
  };

  /** What fleet watch did in the episode, oldest first. */
  const historyOf = (episode: Episode): string =>
    episode.history.map((each) => `- ${each}`).join("\n");

  /**
   * Rung 1 (story 6): the session reads its own loop inside its running
   * turn, or with its next one; the word starts no turn (hub-words.ts
   * `FLEET_WATCH_SELF_ORIGIN`). What repeated, what it returned, that
   * repeating will not change it, and a different step.
   */
  const tellItself = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode,
    kind: FleetWatchSignal
  ): void => {
    const line = watch.open.get(kind) ?? signalLine(kind);
    const known = episode.hit
      ? db.fleetWatch.cause(episode.hit.cause)?.finding
      : undefined;
    const words = [
      `Fleet watch: ${line}.`,
      evidenceOf(watch, kind),
      known
        ? `The same words from the same tool were diagnosed before, in another case. Check that it is what happened here: ${known}`
        : "",
      "Doing it again will not change the result. Read what it returned for what it says is wrong, then take a different step: change the input or the approach, check your assumption another way, or, when you wait on something, write it as a wait on a step of your plan (todo_write with waitsOn, within) and end your turn.",
    ]
      .filter(Boolean)
      .join("\n\n");
    episode.rung = 1;
    toldAt(episode, "self");
    episode.history.push(`${line} · ${rungWords.self}`);
    log(row, row.id, `told it: ${line}`);
    deps.send(sessionWord(row, fleetWatchNudge(line, words), SELF_ORIGIN));
    restart(watch, kind);
  };

  /** Rung 2 (story 8): its steward reads the evidence, what was done and what the session said since. */
  const tellSteward = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode,
    kind: FleetWatchSignal,
    steward: Exclude<Steward, { kind: "you" }>
  ): void => {
    const line = watch.open.get(kind) ?? signalLine(kind);
    episode.rung = 2;
    toldAt(episode, "steward");
    if (steward.kind === "caw") {
      // A session the person is in or owns gets them, never a run on it.
      if (personHolds(row)) {
        log(row, row.id, "no overseer run: the person is in it or owns it");
        tellPerson(row, watch, episode, kind);
        return;
      }
      // Caw's hearing is the overseer run: on the cause, or on the session
      // when the episode has none.
      episode.history.push(`${line} · ${triageWords.started}`);
      restart(watch, kind);
      if (episode.hit) {
        wakeCause(row, watch, episode, line, "steward", kind);
      } else {
        startTriage(row, watch, episode, kind, line);
      }
      return;
    }
    const target = rowOf(steward.id);
    const name = deps.name(row);
    const told = `${line} · ${rungWords.steward(steward.name)}`;
    const again = episode.history.length > 0;
    episode.history.push(told);
    deps.line(row.id, told);
    restart(watch, kind);
    if (!target) {
      tellPerson(row, watch, episode, kind);
      return;
    }
    const words = [
      again
        ? `${sessionLink(row.id, name)} kept on after it was told: ${line}.`
        : `${sessionLink(row.id, name)}: ${line}.`,
      evidenceOf(watch, kind),
      `What fleet watch did, oldest first:\n${historyOf(episode)}`,
      episode.said.length > 0
        ? `What it said since it was told:\n${cutToTail(episode.said.join("\n"), SAID_LIMIT)}`
        : "",
      `(Session ${row.id}. Steer it yourself, with handoff, interrupt_delegate or stop_delegate; if it keeps on, the person is told next.)`,
    ]
      .filter(Boolean)
      .join("\n\n");
    deps.send(
      sessionWord(target, fleetWatchNudge(`${name}: ${told}`, words), ORIGIN)
    );
  };

  /** Rung 3 (stories 9, 25): the person, in Needs you and on the phone; the episode is settled until progress or their word. */
  const tellPerson = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode,
    kind: FleetWatchSignal,
    why?: string
  ): void => {
    const line = watch.open.get(kind) ?? signalLine(kind);
    episode.rung = 3;
    episode.settled = true;
    toldAt(episode, "person");
    const told = `${line} · ${rungWords.person}`;
    episode.history.push(told);
    deps.line(row.id, told);
    raiseNotice(
      row,
      line,
      [
        why ?? "",
        evidenceOf(watch, kind),
        `What fleet watch did, oldest first:\n${historyOf(episode)}`,
      ]
        .filter(Boolean)
        .join("\n\n")
    );
    // A cause not yet diagnosed is woken by any rung 3.
    const cause = episode.hit
      ? db.fleetWatch.cause(episode.hit.cause)
      : undefined;
    if (cause && !cause.verdict) {
      wakeCause(row, watch, episode, line, "person");
    }
  };

  /** A rung's time on the episode's hit, written once (schema `fleet_watch_hits`). */
  const toldAt = (episode: Episode, rung: HitRung): void => {
    if (episode.hit) {
      db.fleetWatch.hitTold(episode.hit.id, rung);
    }
  };

  /** The episode's hit closed, and why. */
  const closeHit = (episode: Episode | undefined, by: HitClose): void => {
    if (episode?.hit) {
      db.fleetWatch.closeHit(episode.hit.id, by);
    }
  };

  /**
   * Jev, as the `semantic` detector: `quietTurns` working turns moved no
   * progress signal, so it is asked once whether the session loops, with
   * its work and what is not a loop; a yes at the meaning threshold opens
   * `semantic`, a no starts the count over. With no Jev route, or the
   * project's events off, nothing is asked.
   */
  const askSemantic = (row: InstanceRow, watch: Watch): void => {
    const access = jevAccess(db);
    const project = row.projectId ? db.project(row.projectId) : undefined;
    if (!access || watch.jevInFlight || (project && !project.eventsOn)) {
      return;
    }
    watch.jevInFlight = true;
    log(row, row.id, `asked Jev: ${watch.quietTurns} turns with no progress`);
    askJev(
      access,
      {
        session_work: workOf(row),
        not_a_loop: NOT_A_LOOP,
        recent_steps: takeSlice(watch) || "(nothing recorded)",
      },
      {
        looping: {
          type: "boolean",
          instructions:
            "Is the session in `recent_steps` in an unproductive loop against `session_work`: repeating the same action, or the same few actions, with no forward progress? Both must hold. What `not_a_loop` names is never a loop.",
        },
      },
      { timeoutMs: JEV_TIMEOUT_MS }
    )
      .then((asking) => {
        watch.jevInFlight = false;
        switch (asking.kind) {
          case "answered":
            break;
          case "unanswered":
            // Not answered is not a yes: the off rule, nothing opens.
            log(row, row.id, `${jevUnanswered(asking.after)}; ${JEV_FAILED}`);
            return;
          default:
            unhandled("read", asking);
        }
        const result = asking.value;
        const { probability } = result.answers.looping;
        const yes = probability >= MEANING_THRESHOLD;
        log(
          row,
          row.id,
          `Jev answered ${yes ? "yes" : "no"} (probability ${probability}, ${jevCost(result.usage)})`
        );
        watch.quietTurns = 0;
        if (yes && watches.get(row.id) === watch) {
          openSignal(row.id, watch, "semantic", signalLine("semantic"));
        }
      })
      .catch((error: unknown) => {
        watch.jevInFlight = false;
        log(
          row,
          row.id,
          `Jev failed: ${error instanceof Error ? error.message : String(error)}; ${JEV_FAILED}`
        );
      });
  };

  /** The session's work as triage and Jev read it: its task and brief, else its title. */
  const workOf = (row: InstanceRow): string => {
    const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
    if (item) {
      const task = item.taskId ? `Task ${item.taskId}: ` : "";
      return `${task}${item.title}\n\n${clip(db.workItemTexts(item.id).brief, BRIEF_LIMIT)}`;
    }
    return `A session ${row.parentInstanceId ? "another session started" : "the person started"}, titled “${deps.name(row)}”; no task or brief.`;
  };

  // --- triage ------------------------------------------------------------------

  /**
   * Caw's hearing: a trigger on the stuck session (triggers.ts `route`),
   * which starts one overseer run on it, or tells the run already on it, so
   * a burst reaches one run. A trigger that starts nothing (its project's
   * events off, past its spend cap, no machine) goes to the person.
   */
  const startTriage = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode,
    kind: FleetWatchSignal,
    line: string
  ) => {
    const link = sessionLink(row.id, deps.name(row));
    const title = runTitle(row);
    log(row, row.id, `triage asked: ${line}`);
    deps
      .route(recordsProjectOf(db, row), {
        kind: "fleet-watch",
        thing: { kind: "session", id: row.id, name: link },
        title,
        what: `Fleet watch: ${link} kept on after it was told: ${line}.`,
        delta: briefOf(row, watch, episode),
        who: "fleet watch",
      })
      .then((routed) => {
        switch (routed.to) {
          case "fresh":
          case "owner":
            if (routed.to === "fresh") {
              keepRun(watch, episode, routed.itemId);
            }
            deps.line(
              row.id,
              `${line} · ${triageWords.started}\n${sessionLink(routed.instanceId, title)}`
            );
            return;
          case "held":
          case "kept":
          case "lost":
            log(row, row.id, `triage did not start: ${routed.why}`);
            tellPerson(row, watch, episode, kind, routed.why);
            return;
          default:
            unhandled("route", routed);
        }
      })
      .catch((error: unknown) => {
        const words = error instanceof Error ? error.message : String(error);
        log(row, row.id, `triage did not start: ${words}`);
        tellPerson(row, watch, episode, kind, words);
      });
  };

  /**
   * The run started for `episode`, kept on it to stop when it closes; one
   * whose episode closed while it started is stopped at once.
   */
  const keepRun = (watch: Watch, episode: Episode, itemId: string): void => {
    if (watch.episode === episode) {
      episode.run = itemId;
      return;
    }
    deps.stopRun(itemId);
  };

  /** An overseer run's name, by the stuck session that woke it: the router names the run so, and each line links it so. */
  const runTitle = (row: InstanceRow): string =>
    triageWords.title(deps.name(row));

  /** What the overseer run reads of the stuck session: its work, its steward, the episode, what it said and its recent steps. */
  const briefOf = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode
  ): string => {
    const steward = stewardOf(row);
    let stewardWords = "the person (no session steers it)";
    if (steward.kind === "caw") {
      stewardWords = "Caw: you are its hearing for this project";
    } else if (steward.kind === "session") {
      stewardWords = `${steward.name}, the session that directs it`;
    }
    return [
      `Session: ${deps.name(row)} (${row.id}), ${row.harness ?? "unknown harness"}${row.model ? ` ${row.model}` : ""}, in ${row.cwd}.`,
      `Its work:\n${workOf(row)}`,
      `Its steward: ${stewardWords}.`,
      `What fleet watch did, oldest first:\n${historyOf(episode)}`,
      episode.said.length > 0
        ? `What it said since it was told:\n${cutToTail(episode.said.join("\n"), SAID_LIMIT)}`
        : "",
      `Its recent steps, oldest first:\n${takeSlice(watch) || "(nothing recorded)"}`,
    ]
      .filter(Boolean)
      .join("\n\n");
  };

  /** The steering words, to the stuck session itself as its steward's word. */
  const steer = (row: InstanceRow, line: string, words: string) => {
    deps.send(sessionWord(row, fleetWatchNudge(line, words), ORIGIN));
  };

  /** One decision, on one stuck session. */
  const carryOut = (
    row: InstanceRow,
    watch: Watch,
    decision: TriageDecision,
    said: { line: string; signals: string; words: string }
  ): void => {
    switch (decision) {
      case "steer":
        // A word from above: its counts start over, its rung stands.
        heardFromAbove(watch);
        steer(row, said.line, said.words);
        return;
      case "interrupt":
        deps.interrupt(row.id);
        return;
      case "stop":
        deps.stop(row.id);
        return;
      case "tell":
        raiseNotice(row, said.signals, said.words);
        if (watch.episode) {
          watch.episode.rung = 3;
          watch.episode.settled = true;
        }
        return;
      case "leave":
        if (watch.episode) {
          watch.episode.settled = true;
          closeHit(watch.episode, "left");
        }
        return;
      default:
        unhandled("decision", decision);
    }
  };

  /**
   * Carries out an overseer run's decision on the thing its work item's
   * parent names (core `hubParentOf`): a session, or a cause; then ends the
   * run's item. Answers what the run reads back.
   */
  const decide = (run: InstanceRow, decided: Decided): string => {
    const parent = hubParentOf(run.parentInstanceId);
    if (run.workItemId) {
      deps.endRun(run.workItemId, `${decided.action}: ${decided.reason}`);
    }
    if (parent?.kind === "thing" && parent.thing.kind === "cause") {
      return decideCause(run, parent.thing.id, decided);
    }
    return decideSession(run, sessionThingOf(run.parentInstanceId), decided);
  };

  /** A run's link, as each line it decided ends with. */
  const runLink = (run: InstanceRow): string =>
    sessionLink(run.id, run.title ?? deps.name(run));

  /** A decision on one stuck session: its line, its history, the action carried out, its steward's line. */
  const actOn = (
    row: InstanceRow,
    watch: Watch & { episode: Episode },
    run: InstanceRow,
    decided: Decided
  ): void => {
    const signals = together(watch) || watch.episode.history[0] || "";
    const line = `${signals} · ${decisionWords(decided.action)}`;
    log(row, row.id, `triage decided ${decided.action}: ${decided.reason}`);
    deps.line(row.id, `${line}\n${decided.reason}\n${runLink(run)}`);
    watch.episode.history.push(`${line}: ${decided.reason}`);
    carryOut(row, watch, decided.action, {
      line,
      signals,
      words: decided.words || decided.reason,
    });
    const stewardId = stewardSession(stewardOf(row));
    if (stewardId && stewardId !== row.id) {
      deps.line(
        stewardId,
        `${deps.name(row)}: ${line}\n${decided.reason}\n${runLink(run)}`
      );
    }
  };

  /** A run on a session (an episode with no cause): the action, on it. */
  const decideSession = (
    run: InstanceRow,
    watchedId: string | undefined,
    decided: Decided
  ): string => {
    const row = watchedId ? rowOf(watchedId) : undefined;
    const watch = watchedId ? watches.get(watchedId) : undefined;
    if (!(row && watch?.episode)) {
      if (watchedId) {
        deps.line(
          watchedId,
          `${triageWords.movedOn}\n${decided.action}: ${decided.reason}\n${runLink(run)}`
        );
      }
      return "The session moved on before you decided, so nothing was done.";
    }
    actOn(row, { ...watch, episode: watch.episode }, run, decided);
    if (decided.cause === "brief") {
      briefBack(row, decided);
    }
    return `Done: ${decisionWords(decided.action)}.`;
  };

  /**
   * A run on a cause: its verdict kept on the cause, the action on every
   * session with an open episode on it, and what lasts by its class: a bug
   * filed as a task, a brief back to its writer; a missing capability is
   * the run's own admin write; a slip leaves the verdict alone.
   */
  const decideCause = (
    run: InstanceRow,
    fingerprint: string,
    decided: Decided
  ): string => {
    const ref: CauseRef = {
      projectId: run.projectId ?? FLEET_PROJECT_ID,
      fingerprint,
    };
    const cause = db.fleetWatch.cause(ref);
    if (!(cause && decided.cause && decided.finding)) {
      return "That cause is gone, so nothing was done.";
    }
    db.fleetWatch.decideCause(ref, decided.cause, decided.finding);
    const stuck = db.fleetWatch.hitsOf(ref).flatMap((hit) => {
      const row = hit.closedAt ? undefined : rowOf(hit.instanceId);
      const watch = watches.get(hit.instanceId);
      const episode = watch?.episode;
      // A session the person is in or owns is theirs to steer: its ladder
      // goes on to them.
      return row && watch && episode?.hit?.id === hit.id && !personHolds(row)
        ? [{ row, watch: { ...watch, episode } }]
        : [];
    });
    for (const { row, watch } of stuck) {
      actOn(row, watch, run, decided);
    }
    switch (decided.cause) {
      case "cawco-bug":
        fileCause(ref, cause, FLEET_PROJECT_ID, decided);
        break;
      case "project-bug":
        fileCause(ref, cause, ref.projectId, decided);
        break;
      case "brief": {
        const [first] = stuck;
        if (first) {
          briefBack(first.row, decided);
        }
        break;
      }
      case "missing-capability":
      case "slip":
        break;
      default:
        unhandled("cause", decided.cause);
    }
    return `Done: ${decisionWords(decided.action)}.`;
  };

  /** An unclear or impossible brief, back to whoever wrote it (story 16): its steward, else the person. */
  const briefBack = (row: InstanceRow, decided: Decided): void => {
    const steward = stewardOf(row);
    const target = steward.kind === "session" ? rowOf(steward.id) : undefined;
    const words = decided.finding || decided.words || decided.reason;
    const line = `${deps.name(row)}: ${causeWords.brief}`;
    if (target) {
      deps.send(sessionWord(target, fleetWatchNudge(line, words), ORIGIN));
      return;
    }
    raiseNotice(row, line, words);
  };

  /**
   * A cause that needs work, filed as one task (story 21): in the Fleet
   * project for CawCo's bug, the cause's project for the project's; the
   * fingerprint is its field, and each session it reached gets the task's
   * link on its transcript. Once a task is filed, none is filed again.
   */
  const fileCause = (
    ref: CauseRef,
    cause: FleetCauseRow,
    projectId: string,
    decided: Decided
  ): void => {
    if (cause.taskId) {
      return;
    }
    const sessions = db.fleetWatch.hitsOf(ref);
    deps
      .fileTask(
        projectId,
        {
          title: decided.title || causeWords.name(cause.signal, cause.tool),
          description: [
            decided.finding ?? "",
            `Fleet watch's sessions on it:\n${sessions
              .map(
                (hit) =>
                  `- ${sessionLink(hit.instanceId, rowOf(hit.instanceId) ? deps.name(rowOf(hit.instanceId) as InstanceRow) : hit.instanceId)} (${hit.harness}): ${hit.line}`
              )
              .join("\n")}`,
          ]
            .filter(Boolean)
            .join("\n\n"),
          labels: [FLEET_WATCH_LABEL],
          fields: { [CAUSE_FINGERPRINT_FIELD]: ref.fingerprint },
        },
        ref.fingerprint
      )
      .then((task) => {
        if (typeof task === "string") {
          log(undefined, ref.fingerprint, `its task was not filed: ${task}`);
          return;
        }
        db.fleetWatch.setCauseTask(ref, { id: task.id, projectId });
        const kept = db.fleetWatch.cause(ref);
        const actor = rowOf(sessions.at(-1)?.instanceId ?? "");
        if (kept?.verdict === "cawco-bug" && actor) {
          postCause(actor, kept, task.title);
        }
        const link = taskLink(projectId, task.id, task.title);
        for (const hit of sessions) {
          deps.line(
            hit.instanceId,
            `${hit.line} · ${causeWords.filed}\n${link}`
          );
        }
      })
      .catch((error: unknown) =>
        log(
          undefined,
          ref.fingerprint,
          `its task was not filed: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  };

  /**
   * The task a cause was filed as, in the project it was filed in, however
   * the cause is judged now; undefined while it has none, and for one whose
   * project is not known (schema `fleet_watch_causes`), so no task that
   * only shares its number is touched.
   */
  const filedTaskOf = ({
    taskId,
    taskProjectId,
  }: FleetCauseRow): { projectId: string; taskId: string } | undefined =>
    taskId && taskProjectId ? { projectId: taskProjectId, taskId } : undefined;

  /** A session new to a filed cause: one hub comment on its task, the session's link in it (story 20). */
  const commentHit = (row: InstanceRow, cause: FleetCauseRow, line: string) => {
    const task = filedTaskOf(cause);
    if (!task) {
      return;
    }
    deps
      .commentTask(
        task.projectId,
        task.taskId,
        `${sessionLink(row.id, deps.name(row))} (${row.harness ?? "unknown"}) hit this cause: ${line}.`,
        `fleet-watch-hit:${cause.fingerprint}:${row.id}`
      )
      .catch((error: unknown) =>
        log(
          row,
          row.id,
          `its hit was not commented on its cause's task: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  };

  /**
   * A cause's overseer run (story 12): a trigger on thing `cause` in the
   * cause's project, which starts one run or tells the one on it, so every
   * session on one cause reaches one run. A Fleet project cause wakes only
   * while the stuck session's own project would start one (`gate`). A wake
   * that starts nothing at rung 2 goes to the person; any other is woken
   * again by the cause's next qualifying hit.
   */
  const wakeCause = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode,
    line: string,
    why: "second" | "steward" | "person" | "regression",
    kind?: FleetWatchSignal
  ): void => {
    const cause = episode.hit
      ? db.fleetWatch.cause(episode.hit.cause)
      : undefined;
    if (!cause) {
      return;
    }
    // A session the person is in or owns wakes no run: rung 2 goes to them.
    if (personHolds(row)) {
      log(
        row,
        row.id,
        `cause ${cause.fingerprint} not woken (${why}): the person is in it or owns it`
      );
      if (why === "steward" && kind) {
        tellPerson(row, watch, episode, kind);
      }
      return;
    }
    const own = recordsProjectOf(db, row);
    const name = causeWords.name(cause.signal, cause.tool);
    const title = runTitle(row);
    log(row, row.id, `cause ${cause.fingerprint} woken (${why}): ${line}`);
    deps
      .route(cause.projectId, {
        kind: "fleet-watch",
        thing: { kind: "cause", id: cause.fingerprint, name },
        title,
        what: `Fleet watch: ${sessionLink(row.id, deps.name(row))} ${causeWords.woke[why]}: ${line}.`,
        delta: causeBrief(cause, row, watch, episode),
        who: "fleet watch",
        ...(cause.projectId === own ? {} : { gate: own }),
      })
      .then((routed) => {
        switch (routed.to) {
          case "fresh":
          case "owner":
            if (routed.to === "fresh") {
              keepRun(watch, episode, routed.itemId);
            }
            deps.line(
              row.id,
              `${line} · ${triageWords.started}\n${sessionLink(routed.instanceId, title)}`
            );
            return;
          case "held":
          case "kept":
          case "lost":
            log(row, row.id, `cause's run did not start: ${routed.why}`);
            if (why === "steward" && kind) {
              tellPerson(row, watch, episode, kind, routed.why);
            }
            return;
          default:
            unhandled("route", routed);
        }
      })
      .catch((error: unknown) =>
        log(
          row,
          row.id,
          `cause's run did not start: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  };

  /** What a cause's overseer run reads: the cause, every session on it, and the session that woke it, its work, its words and its steps. */
  const causeBrief = (
    cause: FleetCauseRow,
    row: InstanceRow,
    watch: Watch,
    episode: Episode
  ): string =>
    [
      `Cause ${cause.fingerprint}: the ${cause.signal} signal on \`${cause.tool}\`, known by: ${cause.identity}.`,
      `Its sessions, oldest first:\n${db.fleetWatch
        .hitsOf({ projectId: cause.projectId, fingerprint: cause.fingerprint })
        .map(
          (hit) =>
            `- ${hit.instanceId} (${hit.harness}): ${hit.line}${hit.toldPersonAt ? "; the person was told" : ""}${hit.closedBy ? `; closed by ${hit.closedBy}` : ""}`
        )
        .join("\n")}`,
      `The session that woke it: ${briefOf(row, watch, episode)}`,
    ].join("\n\n");

  // --- the stream ----------------------------------------------------------------

  /** The batch a message's calls are in: the last one's while it is the same message, or nothing of that batch came back; else a new one. */
  const batchOf = (
    watch: Watch,
    { message, uuid }: NeutralMessage & { type: "assistant" }
  ): number => {
    const id = message.id ?? uuid;
    const { answered: back, message: last, number } = watch.batch;
    if (back && (id === undefined || id !== last)) {
      watch.batch = { answered: false, message: id, number: number + 1 };
    }
    return watch.batch.number;
  };

  /** Calls, each kept until its result comes (observeResults): a call alone is no evidence. */
  const observeCalls = (
    watch: Watch,
    message: NeutralMessage & { type: "assistant" }
  ) => {
    for (const block of message.message.content) {
      if (block.type === "text" && block.text.trim()) {
        const said = clip(block.text.trim(), SAID_LIMIT);
        note(watch, said);
        // What it says after it was told: its steward's evidence (story 7).
        if (watch.episode && watch.episode.rung >= 1) {
          watch.episode.said = [...watch.episode.said, said].slice(-SAID_KEPT);
        }
      }
      if (block.type !== "tool_use") {
        continue;
      }
      note(watch, clip(`→ ${block.name} ${stable(block.input)}`, ENTRY_LIMIT));
      const call = pendingOf(block.name, block.input, batchOf(watch, message));
      watch.called ||= !call.wait;
      watch.pending.set(block.id, call);
    }
  };

  /** A call that waits, as a hook changed it: what its result answers. */
  const observeChanged = (watch: Watch, call: NeutralToolUse): void => {
    const held = watch.pending.get(call.id);
    const changed = held && pendingOf(call.name, call.input, held.batch);
    // Said again once it has run: noted once.
    if (changed && changed.input !== held.input) {
      note(
        watch,
        clip(
          `→ ${transcriptWords.changedBy(call.changed?.by ?? null)}: ${call.name} ${stable(call.input)}`,
          ENTRY_LIMIT
        )
      );
      watch.pending.set(call.id, { ...changed, at: held.at });
    }
  };

  /** A call as it waits for its result. */
  const pendingOf = (name: string, raw: unknown, batch: number): Pending => {
    const input = isRecord(raw) ? raw : {};
    const own = cawcoToolOf(name);
    const lower = name.toLowerCase();
    const done =
      TODO_TOOLS.has(lower) || own === TODO_WRITE
        ? todosDone(input)
        : undefined;
    const { description: _said, ...asked } = input;
    return {
      at: Date.now(),
      input: stable(input),
      asked,
      key: callKey(name, input),
      tool: own ?? lower,
      cawco: own !== undefined,
      batch,
      wait: own !== undefined && DESIGNED_WAITS.has(own),
      changes: FILE_CHANGE_TOOLS.has(lower) ? changesOf(input) : [],
      ...(done === undefined ? {} : { todosDone: done }),
    };
  };

  /**
   * `repeat`: the same call answered the same way, in a row; calls of one
   * batch count once. Its cause is the call and its answer
   * ({@link repeatIdentity}), or the error when it failed, so `error` on it
   * is the same cause. A result that only acknowledges its call (core
   * `acknowledgesOnly`: a browser's key press, its hover) says nothing of
   * what changed, so it counts toward no row and ends the one before it.
   */
  const countRepeat = (
    id: string,
    watch: Watch,
    call: Pending,
    answer: string,
    evidence: Evidence & { error: boolean }
  ): void => {
    const key = `${call.key}\0${answer}`;
    if (!evidence.error && acknowledgesOnly(evidence.result, call.asked)) {
      watch.last = undefined;
      closeSignals(watch, ["repeat"]);
      return;
    }
    if (watch.last?.key !== key) {
      watch.last = { key, count: 1, batch: call.batch };
      closeSignals(watch, ["repeat"]);
      return;
    }
    if (watch.last.batch === call.batch) {
      return;
    }
    watch.last = { key, count: watch.last.count + 1, batch: call.batch };
    if (watch.last.count >= FLEET_WATCH_LIMITS.sameCall) {
      watch.evidence.set("repeat", evidence);
      watch.seen.set("repeat", {
        tool: call.tool,
        identity: evidence.error
          ? identityOf(id, call, evidence.result)
          : repeatIdentity(id, call, evidence.result),
        fleet: call.cawco,
      });
      openSignal(id, watch, "repeat", signalLine("repeat", call.tool));
    }
  };

  /**
   * What a repeat that did not fail is known by: the call and its whole
   * answer, as {@link countRepeat} counts it, the session's own folder left
   * out of both. An answer's first words name no cause: `Found 3 files`
   * opens every search's, a command's banner whatever comes under it.
   */
  const repeatIdentity = (id: string, call: Pending, text: string): string => {
    const said = `call ${stable(call.asked)} answer ${text}`;
    const cwd = rowOf(id)?.cwd;
    return (cwd ? said.replaceAll(cwd, ".") : said).replace(SPACE, " ");
  };

  /** What a failed call's error is known by: a CawCo tool's by the refusal it was sent, any other's by its first clause; {@link NAMELESS} when it says nothing. */
  const identityOf = (id: string, call: Pending, text: string): string => {
    if (text === CODE_MODE_UNSAID) {
      return NAMELESS;
    }
    return call.cawco
      ? refusalIdentity(text, deps.heard(id, call.tool))
      : `clause ${firstClause(text)}`;
  };

  /**
   * `error`: the same error identity again in recent turns, a file change
   * between or not, the errors of one batch counted once ({@link Batch}): a
   * CawCo tool's by the refusal it was sent (core `refusalIdentity`, as
   * usability feedback names it), any other's by its first clause (core
   * `firstClause`). One that names no cause
   * ({@link NAMELESS}) is the same error as none.
   */
  const countError = (
    id: string,
    watch: Watch,
    call: Pending,
    text: string
  ): void => {
    const identity = identityOf(id, call, text);
    if (identity === NAMELESS) {
      return;
    }
    const since = watch.turn - FLEET_WATCH_LIMITS.errorTurns;
    watch.errors = [
      ...watch.errors.filter((each) => each.turn > since),
      { batch: call.batch, identity, tool: call.tool, turn: watch.turn },
    ];
    if (timesFailed(watch, identity) >= FLEET_WATCH_LIMITS.sameError) {
      watch.evidence.set("error", {
        tool: call.tool,
        input: call.input,
        result: text,
      });
      watch.seen.set("error", { tool: call.tool, identity, fleet: call.cawco });
      openSignal(
        id,
        watch,
        "error",
        signalLine("error", clip(text.split("\n")[0] ?? text, LINE_DETAIL))
      );
    }
  };

  /** How many of the kept errors with `identity` the session could have reacted to: one per batch. */
  const timesFailed = (watch: Watch, identity: string): number =>
    new Set(
      watch.errors.flatMap((each) =>
        each.identity === identity ? [each.batch] : []
      )
    ).size;

  /** `error` while its errors stand at the limit in the window: a tool that answered clean, or turns gone by, close it. */
  const settleErrors = (watch: Watch): void => {
    const since = watch.turn - FLEET_WATCH_LIMITS.errorTurns;
    watch.errors = watch.errors.filter((each) => each.turn > since);
    if (
      !watch.errors.some(
        ({ identity }) =>
          timesFailed(watch, identity) >= FLEET_WATCH_LIMITS.sameError
      )
    ) {
      closeSignals(watch, ["error"]);
    }
  };

  /**
   * A file change that landed: `flip` when one of its changes lands on its
   * file for the {@link FLEET_WATCH_LIMITS} `sameCall`th time, other changes
   * between; a change that file never had before closes it and is progress.
   */
  const landed = (id: string, watch: Watch, call: Pending): boolean => {
    let isNew = false;
    for (const { file, change } of call.changes) {
      const changes = watch.files.get(file) ?? new Map<string, number>();
      watch.files.set(file, changes);
      const times = (changes.get(change) ?? 0) + 1;
      changes.set(change, times);
      if (times >= FLEET_WATCH_LIMITS.sameCall) {
        watch.evidence.set("flip", {
          tool: call.tool,
          input: call.input,
          result: file,
        });
        watch.seen.set("flip", {
          tool: call.tool,
          identity: `file ${fileOf(id, file)}`,
          fleet: false,
        });
        openSignal(id, watch, "flip", signalLine("flip", file));
      } else if (times === 1) {
        isNew = true;
      }
    }
    if (isNew) {
      closeSignals(watch, ["flip"]);
    }
    return isNew;
  };

  /** Tool results, each paired with its call by its tool_use id. */
  const observeResults = (
    id: string,
    watch: Watch,
    message: NeutralMessage & { type: "user" }
  ) => {
    const { content } = message.message;
    if (typeof content === "string") {
      return;
    }
    for (const block of content) {
      if (block.type !== "tool_result") {
        continue;
      }
      watch.batch.answered = true;
      const call = watch.pending.get(block.tool_use_id);
      watch.pending.delete(block.tool_use_id);
      const text = resultText(block.content).trim();
      const error = block.is_error === true;
      note(watch, clip(`${error ? "✗" : "←"} ${text}`, ENTRY_LIMIT));
      // CawCo's word that a machine was slow or away is the machine's
      // state, not the session's loop: never counted. A machine lost for
      // good is said once, by its contact rule (machine-contact.ts).
      // 2026-10-20, build-box: one 10 s read of the hub's own machine,
      // missed three times, reached the owner as "Same error 3 times".
      if (call && !call.wait && !(error && isMachineSilence(text))) {
        answered(id, watch, call, { error, text });
      }
    }
  };

  /** One call's result: toward `repeat` and `error`, and progress when a check's answer changed, a to-do was done or a file took a new change. */
  const answered = (
    id: string,
    watch: Watch,
    call: Pending,
    { error, text }: { error: boolean; text: string }
  ): void => {
    const answer = `${error ? "!" : ""}${hashOf(text.replace(SPACE, " "))}`;
    countRepeat(id, watch, call, answer, {
      tool: call.tool,
      input: call.input,
      result: text,
      error,
    });
    const before = watch.results.get(call.key);
    watch.results.set(call.key, answer);
    if (error) {
      countError(id, watch, call, text);
      return;
    }
    watch.errors = watch.errors.filter((each) => each.tool !== call.tool);
    settleErrors(watch);
    const changed = before !== undefined && before !== answer;
    const done = (call.todosDone ?? 0) > watch.todosDone;
    if (call.todosDone !== undefined) {
      watch.todosDone = call.todosDone;
    }
    const landedNew = call.changes.length > 0 && landed(id, watch, call);
    if (changed || done || landedNew) {
      moved(id, watch);
    }
  };

  /** The agent stopped a turn that failed the same way again (core `REPEATED_FAILURE`): `failure`. */
  const observeFailure = (id: string, watch: Watch, words: string) => {
    note(watch, clip(`✗ ${words}`, ENTRY_LIMIT));
    watch.evidence.set("failure", {
      tool: "its turn",
      input: "",
      result: words,
    });
    watch.seen.set("failure", {
      tool: `harness:${rowOf(id)?.harness ?? "unknown"}`,
      identity: `clause ${firstClause(words)}`,
      fleet: true,
    });
    openSignal(
      id,
      watch,
      "failure",
      signalLine("failure", clip(words.split("\n")[0] ?? words, LINE_DETAIL))
    );
  };

  const observe = (id: string, message: NeutralMessage) => {
    if (!isOutput(message)) {
      return;
    }
    // A stream delta costs a map read and no more.
    const known = watches.get(id);
    if (known) {
      known.lastOutputAt = Date.now();
      if (known.open.has("stall")) {
        closeSignals(known, ["stall"]);
      }
    }
    if (on) {
      read(id, known, message);
    }
  };

  /** The agent's own word: a call a hook changed, which a watch that heard it made holds; a repeated failure. */
  const readNotice = (
    id: string,
    known: Watch | undefined,
    message: NeutralMessage & { type: "system" }
  ): void => {
    const [changed] = callsSaid(message);
    if (known && changed) {
      observeChanged(known, changed);
    }
    const watch =
      message.subtype === REPEATED_FAILURE ? (known ?? watchOf(id)) : undefined;
    if (watch) {
      observeFailure(id, watch, message.content ?? "");
    }
  };

  /** A frame read for what it says: a call, a result, the agent's word of either. */
  const read = (
    id: string,
    known: Watch | undefined,
    message: NeutralMessage
  ): void => {
    if (message.type === "system") {
      readNotice(id, known, message);
      return;
    }
    // A subagent's frames are its parent's tool call, not the session's own steps.
    if (
      (message.type !== "assistant" && message.type !== "user") ||
      message.parent_tool_use_id
    ) {
      return;
    }
    const watch = known ?? watchOf(id);
    if (!watch) {
      return;
    }
    if (message.type === "assistant") {
      observeCalls(watch, message);
    } else {
      observeResults(id, watch, message);
    }
  };

  const endTurn = (id: string, result: NeutralMessage & { type: "result" }) => {
    const watch = on ? watchOf(id) : undefined;
    if (!watch) {
      return;
    }
    const { called, progress } = watch;
    watch.called = false;
    watch.progress = false;
    watch.pending.clear();
    // What it sends next, it sends knowing how this turn ended.
    watch.batch.answered = true;
    closeSignals(watch, ["stall"]);
    // An interrupted turn is a person's or a steward's hand, not the session's work.
    if (result.subtype === "aborted") {
      return;
    }
    watch.turn += 1;
    settleErrors(watch);
    if (!result.is_error) {
      closeSignals(watch, ["failure"]);
      progressed(id, watch);
    }
    // Jev's cue counts the turns that worked and moved nothing; a turn
    // that made no call of its own is a work item's own count
    // (work-items.ts `quietTurn`).
    if (!called || progress) {
      return;
    }
    watch.quietTurns += 1;
    const row = rowOf(id);
    if (watch.quietTurns >= FLEET_WATCH_LIMITS.quietTurns && row) {
      askSemantic(row, watch);
    }
  };

  /** A session's pulse: the stall clock starts with its turn. */
  const pulse = (id: string, { busy, currentTool }: SessionPulse) => {
    const watch = on ? watchOf(id) : undefined;
    if (!watch) {
      return;
    }
    watch.tool = currentTool;
    if (busy && !watch.busy) {
      watch.lastOutputAt = Date.now();
    }
    watch.busy = busy;
  };

  /** The call `watch`'s turn has run longest: as it was heard, or as its agent's pulse names one begun before this hub was. */
  const longestCall = (
    watch: Watch
  ): { at?: number; id: string; line: string; tool: string } | undefined => {
    const [heard] = watch.pending;
    if (heard) {
      const [id, { asked, at, tool }] = heard;
      return { id, at, tool, line: getToolGlance(asked) };
    }
    return watch.tool
      ? {
          id: watch.tool.toolId,
          tool: cawcoToolOf(watch.tool.name) ?? watch.tool.name,
          line: watch.tool.glance,
        }
      : undefined;
  };

  /**
   * A call silent for the limit, told once to the session that steers `row`
   * (its parent, or the project's conversation), with how many messages wait
   * for its end. A note: it starts no turn, and is read with the next one, as
   * a long test run is ordinary and `delegate_list` names the call at any
   * time. The person needs none: a chat of theirs shows the call and its clock.
   */
  const longCall = (
    row: InstanceRow,
    watch: Watch,
    call: NonNullable<ReturnType<typeof longestCall>>
  ): void => {
    if (watch.longTold === call.id || DESIGNED_WAITS.has(call.tool)) {
      return;
    }
    watch.longTold = call.id;
    const target = stewardSession(stewardOf(row));
    const steward = target ? rowOf(target) : undefined;
    if (!steward) {
      return;
    }
    const line = longCallWords.line(
      call.line || call.tool,
      Math.floor((Date.now() - (call.at ?? watch.lastOutputAt)) / MINUTE_MS),
      call.at === undefined
    );
    const waiting = db.sendsIn(row.id, ["pending"]).length;
    const name = deps.name(row);
    log(row, row.id, `told ${deps.name(steward)}: ${line}`);
    deps.send(
      sessionWord(
        steward,
        fleetWatchNudge(
          `${name}: ${line}`,
          longCallWords.body(sessionLink(row.id, name), waiting)
        ),
        LONG_CALL_ORIGIN
      )
    );
  };

  /** Running turns with nothing streamed for the limit, their process alive and nothing asked of you: a call that runs long, or a stall. */
  const sweep = () => {
    if (!on) {
      return;
    }
    const now = Date.now();
    for (const [id, watch] of watches) {
      if (
        !watch.busy ||
        watch.open.has("stall") ||
        now - watch.lastOutputAt <
          FLEET_WATCH_LIMITS.stallMinutes * MINUTE_MS ||
        deps.asking(id)
      ) {
        continue;
      }
      const row = rowOf(id);
      if (!(row?.status === "running" && deps.online(row.machineId))) {
        continue;
      }
      const call = longestCall(watch);
      if (call) {
        longCall(row, watch, call);
        continue;
      }
      watch.seen.set("stall", {
        tool: `harness:${row.harness ?? "unknown"}`,
        identity: "stall",
        fleet: true,
      });
      openSignal(id, watch, "stall", signalLine("stall"));
    }
  };
  deps.lifetime.every("stall sweep", STALL_SWEEP_MS, sweep);
  deps.lifetime.every("standing notices settled", STALL_SWEEP_MS, settleOver);
  deps.lifetime.every("folders set aside looked at", FOLDERS_LOOK_MS, () => {
    deps.lifetime.fork(
      "look at the folders set aside",
      Effect.tryPromise(settleGone)
    );
  });

  /** Runs one of the frame-path entries, throwing nothing into it. */
  const guarded = (id: string, run: () => void): void => {
    try {
      run();
    } catch (error) {
      console.error(
        `[fleet-watch] ${id}: ${error instanceof Error ? error.message : error}`
      );
    }
  };

  return {
    observe: (id: string, message: NeutralMessage): void =>
      guarded(id, () => observe(id, message)),
    endTurn: (id: string, result: NeutralMessage & { type: "result" }): void =>
      guarded(id, () => endTurn(id, result)),
    pulse: (id: string, now: SessionPulse): void =>
      guarded(id, () => pulse(id, now)),

    /**
     * You sent to the session: a fresh window, its episode and every count
     * gone ({@link fresh}). The notice about it is yours now, and goes; but for a
     * blocked work item's (work-items.ts `blockIfMissing`), which stands
     * until the block clears ({@link untell}): your words start nothing
     * while what its session needs is missing.
     */
    humanSend(id: string): void {
      const watch = watches.get(id);
      if (watch) {
        fresh(watch);
      }
      const [row] = deps.db.getInstancesByIds([id]);
      const item = row?.workItemId
        ? deps.db.workItem(row.workItemId)
        : undefined;
      if (item && isBlocked(item)) {
        return;
      }
      dropNotice(id);
    },

    /** A session sent to it: from a session above it (reach.ts `above`), every count starts over, its rung kept. */
    wordFrom(id: string, from: string): void {
      const watch = watches.get(id);
      const row = watch ? rowOf(id) : undefined;
      if (watch && row && deps.above(row).has(from)) {
        heardFromAbove(watch);
      }
    },

    /** The hold a notice of the hub's own told of is over (work-items.ts `untellYou`): it goes. */
    untell(id: string): void {
      dropNotice(id);
    },

    /**
     * The hub's own notice about a session in Needs you, beside the watch's
     * (work-items.ts `blockIfMissing`): kept, pushed, and gone as the watch's
     * are, when you write to the session or its item ends. One `about`
     * anything else stands until that is over ({@link isOver}).
     */
    tellYou(
      row: ToldOf,
      title: string,
      body: string,
      about?: Exclude<About, { cause: "files" }>
    ): void {
      raiseNotice(row, title, body, about);
    },

    /** The person dismissed notice `id`: it is shown on no device again. It is kept until its cause is gone, so what looks at that cause again doesn't tell it anew. */
    dismiss(id: string): void {
      if (db.dismissWatchNotice(id)) {
        publishNotices();
      }
    },

    /** Notice `id`'s cause is over by the word of whoever raised it. */
    settle: settleNotice,

    /** A session's deletion is done, and what was said of it went with its row: what still stands is told as it is now. */
    deletionDone(): void {
      settleOver();
      publishNotices();
    },

    /** A workspace changed: a notice about it may be over ({@link isOver}). */
    workspaceChanged: settleOver,

    /** Files set aside from a workspace's path, whose session's reports nobody takes: where they are, until you have read it ({@link raiseFound}). */
    tellFound: raiseFound,

    /**
     * A session that never runs again (stopped, ended, deleted; never a
     * launch or a restart, which is the same session going on): what was
     * read of it goes, a triage run that was it frees its slot, and the
     * notice about it goes: there is nothing left to act on.
     */
    forget(id: string): void {
      const watch = watches.get(id);
      watches.delete(id);
      if (watch) {
        endEpisode(watch, "ended");
      }
      dropNotice(id);
    },

    /** A work item ended (done, failed or cancelled): the notice about its session goes with it. */
    itemEnded(item: { instanceId: string | null }): void {
      if (item.instanceId) {
        dropNotice(item.instanceId);
      }
    },

    /**
     * Usability feedback turned on: each cause judged CawCo's bug whose task
     * is still the draft is posted now, as the session that hit it last.
     */
    feedbackOn(): void {
      for (const cause of db.fleetWatch.unposted()) {
        const [last] = db.fleetWatch
          .hitsOf({
            projectId: cause.projectId,
            fingerprint: cause.fingerprint,
          })
          .toReversed();
        const actor = last ? rowOf(last.instanceId) : undefined;
        if (actor) {
          postCause(actor, cause, undefined);
        }
      }
    },

    /** The open notices, for a dashboard's first frame. */
    notices: (): FleetWatchNotice[] => db.watchNotices(),

    /** The fleet's switch moved: off forgets every open signal, so nothing carries over. */
    switched(next: boolean): void {
      on = next;
      if (!next) {
        // Its runs go with what it watched: no loop is open any more.
        const runs = new Set(
          [...watches.values()].flatMap((watch) => watch.episode?.run ?? [])
        );
        watches.clear();
        for (const run of runs) {
          deps.stopRun(run);
        }
      }
    },

    /** `triage_decide`, which only an overseer run on a session may call, once. */
    tools(actor: InstanceRow | undefined) {
      return [
        TRIAGE_DECIDE_DEFINITION.run((asked) => {
          const thing = hubParentOf(actor?.parentInstanceId);
          if (!(
            actor?.role === "overseer" &&
            thing?.kind === "thing" &&
            (thing.thing.kind === "session" || thing.thing.kind === "cause")
          )) {
            throw new Error(
              "Only fleet watch's overseer run decides, and this session is not one."
            );
          }
          const already = runsDecided.get(actor.id);
          if (already) {
            throw new Error(`You already decided (${already}).`);
          }
          const decided = decidedOf(asked, thing.thing.kind === "cause");
          runsDecided.set(actor.id, decided.action);
          return Promise.resolve(decide(actor, decided));
        }),
      ];
    },
  };
};

export type FleetWatch = ReturnType<typeof createFleetWatch>;

const TRIAGE_DECIDE_DEFINITION = defineTool(
  "triage_decide",
  "Your one decision on what you were briefed on, a stuck session or a cause: what happens to the sessions stuck on it, and, for a cause, what it is. Use it once; it ends your run.",
  {
    action: z
      .enum(TRIAGE_DECISIONS)
      .describe(
        "For the sessions still stuck on it. steer: each reads `words` as its steward's word. interrupt: cut its turn. stop: stop its process. tell: the person reads `words`. leave: nothing until it moves."
      ),
    cause: z
      .enum(CAUSE_KINDS)
      .optional()
      .describe(
        "On a cause, required: cawco-bug (CawCo's own tools or harness are wrong), project-bug (the project's code is), missing-capability (a skill, MCP server or permission it needs; propose it with admin_skills_write or admin_mcp_servers_write first), brief (unclear or impossible as written), slip (the model's own mistake: nothing lasting)."
      ),
    finding: z
      .string()
      .trim()
      .optional()
      .describe(
        "On a cause, required: what happens and why, with the evidence quoted. A bug's task holds it; a brief's writer reads it."
      ),
    title: z
      .string()
      .trim()
      .optional()
      .describe("For a bug: what should have happened, in one line."),
    words: z
      .string()
      .optional()
      .describe("For steer and tell: what each session or the person reads."),
    reason: z.string().trim().min(1).describe("One line: why this action."),
  },
  sentence
);

/** A run's decision, as the hub carries it out. */
interface Decided {
  action: TriageDecision;
  cause?: CauseKind;
  finding?: string;
  reason: string;
  title?: string;
  words: string;
}

/** The decision a run asked, held to what its action and its thing need. */
const decidedOf = (
  asked: {
    action: TriageDecision;
    cause?: CauseKind | undefined;
    finding?: string | undefined;
    reason: string;
    title?: string | undefined;
    words?: string | undefined;
  },
  onCause: boolean
): Decided => {
  const words = asked.words?.trim() ?? "";
  if ((asked.action === "steer" || asked.action === "tell") && !words) {
    throw new Error(
      `A ${asked.action} needs \`words\`: what ${asked.action === "steer" ? "each stuck session" : "the person"} reads.`
    );
  }
  if (onCause && !(asked.cause && asked.finding)) {
    throw new Error(
      "A cause needs its `cause` and its `finding`: what it is, and what happens and why."
    );
  }
  return {
    action: asked.action,
    words,
    reason: asked.reason,
    ...(asked.cause ? { cause: asked.cause } : {}),
    ...(asked.finding ? { finding: asked.finding } : {}),
    ...(asked.title ? { title: asked.title } : {}),
  };
};

/** The tools as a listing reads them, before any session's handlers are bound. */
export const TRIAGE_DEFINITIONS = [TRIAGE_DECIDE_DEFINITION.listed()];
