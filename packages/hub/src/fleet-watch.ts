/**
 * Fleet watch (Projects spec §5.3, D5, P5): replaces the LLM supervisor, the
 * per-session autopilot and the assistant panel. The invariant: a looping
 * session raises exactly one triage run and one nudge, and an idle fleet
 * spends nothing. No model or Jev call happens without a code signal.
 *
 * - **Detectors** read each session's stream as it arrives, in code, no
 *   model ({@link FLEET_WATCH_LIMITS}), each call paired with its result by
 *   its tool_use id: the same call answered the same way three times in a
 *   row (`repeat`; calls of one message count once); the same error
 *   identity three times in recent turns, a file change between or not
 *   (`error`: a CawCo tool's by the refusal it was sent, core
 *   `refusalIdentity`, any other's by its first clause, `firstClause`;
 *   never CawCo's word that a machine was slow or away, core
 *   `isMachineSilence`); the same change landing on a file a third time
 *   (`flip`); the agent's word that a turn failed the same way again
 *   (`failure`, core `REPEATED_FAILURE`); and, from its process and turn
 *   state, a turn running with nothing streamed for ten minutes while its
 *   process lives and nothing is asked of you (`stall`). The designed waits
 *   (core `DESIGNED_WAITS`) never count toward `repeat`.
 * - **Progress** is a file change that landed new, a to-do done, or a check
 *   whose answer changed. With every signal closed it, or a turn that ended
 *   cleanly, ends the episode. A word from the person or a session above
 *   (reach.ts `above`) starts a fresh window.
 * - **Jev is the `semantic` detector alone**: after `quietTurns` finished
 *   turns that made calls of their own and moved no progress signal, it is
 *   asked once whether the session loops, with its work and what is not a
 *   loop; a yes at the meaning threshold opens `semantic`. With no Jev
 *   route it is never asked, and the other signals stand.
 * - **Episodes.** A session's first open signal starts an episode; it gets
 *   at most one triage, asked once two kinds are open.
 * - **Triage** is a trigger on the stuck session (triggers.ts `route`, kind
 *   `fleet-watch`, in its records' project): the router starts one overseer
 *   run on it (a fresh session in the `overseer` role, roles.ts), or tells
 *   the one already on it, under the project's switch and spend cap. It is
 *   briefed with the signals, the slice, the session's work and its
 *   steward, decides once with `triage_decide` (steer the session with
 *   words, interrupt, stop, tell you, or leave it), and the hub carries the
 *   decision out and ends its item. A trigger that starts nothing is the
 *   person's to read, as a notice. Its steward is its parent session, or
 *   Caw when its parent is the project's conversation or it has none in the
 *   project; for the conversation itself, and outside any project with no
 *   parent, you.
 * - **Events off.** With the project's events off nothing wakes a model: the
 *   detectors run, Jev and triage do not, and a second open kind becomes a
 *   needs-you notice.
 * - **Visible.** Each decision is a line in the watched session's transcript
 *   and in its steward's (core `FLEET_WATCH`); a steer is the session's line
 *   itself; the run nests under the session it is on (core `railParentOf`).
 *
 * Carried from the supervisor (2fd0db71, ebf65cdb): frames are never
 * blocked (detectors are synchronous and cheap, no db read on a stream
 * delta, every model call off the frame path) and nothing here throws into
 * it; one Jev question in flight per session; a decision that lands after
 * the session moved on is recorded and not acted on (its stale-verdict
 * skip); and nothing here answers a permission.
 */

import { cawcoToolOf } from "@cawco/core/cawco-tools";
import type { HubEnvelope } from "@cawco/core/envelopes";
import {
  DESIGNED_WAITS,
  FLEET_WATCH_LIMITS,
  type FleetWatchNotice,
  type FleetWatchSignal,
  TRIAGE_DECISIONS,
  type TriageDecision,
} from "@cawco/core/fleet-watch";
import { fleetWatchNudge } from "@cawco/core/injected";
import { isRecord } from "@cawco/core/is-record";
import { isMachineSilence } from "@cawco/core/machine-names";
import {
  cutToHead,
  cutToTail,
  JEV_WINDOW_TOKENS,
  promptBudgetChars,
  shareOut,
} from "@cawco/core/prompt-budget";
import type { InstanceRow } from "@cawco/core/protocol";
import { sessionLink } from "@cawco/core/references";
import {
  type NeutralMessage,
  REPEATED_FAILURE,
} from "@cawco/core/session-messages";
import { MINUTE_MS } from "@cawco/core/time";
import { FILE_CHANGE_TOOLS, toolNamesOf } from "@cawco/core/tool-names";
import { sessionThingOf } from "@cawco/core/triggers";
import { unhandled } from "@cawco/core/unhandled";
import {
  firstClause,
  type HeardRefusal,
  refusalIdentity,
} from "@cawco/core/usability-feedback";
import {
  decisionWords,
  signalLine,
  triageWords,
} from "@cawco/core/words/fleet-watch";
import { z } from "zod";
import { isProjectConversation } from "./caw";
import type { DbShape } from "./db";
import { isBlocked } from "./db/project-work";
import { FLEET_WATCH_ORIGIN } from "./hub-words";
import { askJev, jevAccess, jevCost, jevUnanswered } from "./jev";
import type { HubLifetimeShape } from "./lifetime";
import { defineTool, sentence } from "./mcp-tool";
import { MEANING_THRESHOLD } from "./meaning";
import { recordsProjectOf } from "./records-project";
import { sessionWord } from "./session-word";
import type { TriggerEvent } from "./trigger-event";
import type { Routed } from "./triggers";
import { isLive } from "./work-item-state";

/** How often running turns are looked at for a stall. */
const STALL_SWEEP_MS = 60_000;
/** Jev answers inside a minute or the question is over. */
const JEV_TIMEOUT_MS = 60_000;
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
/** What a line quotes of an error: its first words. */
const LINE_DETAIL = 60;

/** What Jev reads as no loop, whatever repeats (Gemini CLI's judge's list; fleet-watch research §3). */
const NOT_A_LOOP =
  "Edits across many files, or to different parts of one file, in a batch the work asks for. Reads of different files, or searches with different terms. A retry with changed arguments. A build, test or check run again after a change. A designed wait: a sleep, a CI watch, a poll whose answer changes, CawCo's wait_item.";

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

interface Episode {
  id: string;
  /** Triage asked for, or a notice raised: this episode gets nothing more. */
  settled: boolean;
}

/** A call waiting for its result, as it was made. */
interface Pending {
  /** Whether it is CawCo's own tool. */
  cawco: boolean;
  /** Its changes to files, when it changes files. */
  changes: { change: string; file: string }[];
  /** Its identity: name and input. */
  key: string;
  /** The assistant message it was made in: calls of one message count once toward `repeat`. */
  message: number;
  /** How many to-dos its list says are done, when it writes one. */
  todosDone?: number;
  /** Its name as fleet watch reads it: a CawCo tool's own, else lowercased. */
  tool: string;
  /** A designed wait (core `DESIGNED_WAITS`): never counted toward `repeat`. */
  wait: boolean;
}

interface Watch {
  /** Its turn runs now, as its last pulse said. */
  busy: boolean;
  /** Whether this turn made a call of its own. */
  called: boolean;
  episode?: Episode;
  /** Errors by their identity, each with the turn it came in and the tool that gave it. */
  errors: { identity: string; tool: string; turn: number }[];
  /** Each file's changes that landed, by their key, with how many times each did. */
  files: Map<string, Map<string, number>>;
  /** Jev's question is out. */
  jevInFlight: boolean;
  /** The last call answered and its result, how many times in a row, and its message. */
  last?: { count: number; key: string; message: number };
  /** ms epoch of the last frame the session streamed. */
  lastOutputAt: number;
  /** How many of the oldest entries were let go of to make room, since it was last taken. */
  leftOut: number;
  /** Assistant messages so far, numbering each call's. */
  messages: number;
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
  /** What it did since Jev or triage last looked, oldest first. */
  slice: string[];
  sliceLength: number;
  /** To-dos done, as its list last said. */
  todosDone: number;
  /** Finished turns, counted here. */
  turn: number;
}

export interface FleetWatchDeps {
  /** The sessions above a session: its parent, up to the top (reach.ts `above`). */
  above: (row: InstanceRow) => ReadonlySet<string>;
  /** Whether the session waits on someone now: on you (core `waitingOnYou`: an ask parked, a card or canvas in Needs you), or on its parent agent (an ask routed there). */
  asking: (instanceId: string) => boolean;
  db: Pick<
    DbShape,
    | "dropWatchNotice"
    | "fleetWatchOn"
    | "getInstancesByIds"
    | "getJevSettings"
    | "getOpenRouterConnection"
    | "listedInstancesByIds"
    | "project"
    | "putWatchNotice"
    | "watchNotices"
    | "workItem"
    | "workItemTexts"
  >;
  /** Ends an overseer run's item once it decided (work-items.ts `endForHub`), with its headline. */
  endRun: (itemId: string, headline: string) => void;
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
  /** A trigger on the stuck session, to the router (triggers.ts `route`): where it went. */
  route: (projectId: string, event: TriggerEvent) => Promise<Routed>;
  /** Delivers one message to a session through the hub's one send path. */
  send: (envelope: HubEnvelope<"send">) => void;
  /** Stops a session's process. */
  stop: (instanceId: string) => void;
}

export const createFleetWatch = (deps: FleetWatchDeps) => {
  const { db } = deps;
  /** The fleet's switch, read once and kept in step by {@link switched}. */
  let on = db.fleetWatchOn();
  const watches = new Map<string, Watch>();
  /** Sessions fleet watch never reads (its own triage runs), decided once. */
  const ignored = new Set<string>();
  /** Overseer runs that decided, by their session id: each decides once. */
  const decided = new Map<string, TriageDecision>();

  const rowOf = (id: string): InstanceRow | undefined =>
    db.listedInstancesByIds([id])[0];

  const log = (row: InstanceRow | undefined, id: string, words: string) =>
    console.log(`[fleet-watch] ${row ? deps.name(row) : id}: ${words}`);

  /** The watch of a session fleet watch reads, made on its first frame; undefined for one it never reads. */
  const watchOf = (id: string): Watch | undefined => {
    const found = watches.get(id);
    if (found || ignored.has(id)) {
      return found;
    }
    const row = rowOf(id);
    if (!row) {
      return;
    }
    // Its own triage runs.
    if (row.role === "overseer") {
      ignored.add(id);
      return;
    }
    const made: Watch = {
      busy: false,
      called: false,
      errors: [],
      files: new Map(),
      jevInFlight: false,
      lastOutputAt: Date.now(),
      leftOut: 0,
      messages: 0,
      open: new Map(),
      pending: new Map(),
      progress: false,
      quietTurns: 0,
      results: new Map(),
      slice: [],
      sliceLength: 0,
      todosDone: 0,
      turn: 0,
    };
    watches.set(id, made);
    return made;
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

  const raiseNotice = (row: InstanceRow, title: string, body: string) => {
    const notice: FleetWatchNotice = {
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
    log(row, row.id, `told you: ${title}`);
  };

  const dropNotice = (instanceId: string) => {
    if (db.dropWatchNotice(instanceId)) {
      publishNotices();
    }
  };

  /**
   * Whether a notice's session runs no more: its row is gone, it ended, a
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

  // At the hub's start: each stored notice whose session runs no more, or
  // whose item ended while the hub was not there to hear it, goes.
  for (const notice of db.watchNotices()) {
    if (over(notice.instanceId) && db.dropWatchNotice(notice.instanceId)) {
      log(
        rowOf(notice.instanceId),
        notice.instanceId,
        `its notice (${notice.title}) goes at the hub's start: the session runs no more`
      );
    }
  }

  // --- stewards ----------------------------------------------------------------

  /** Its parent, else the project's conversation when the parent is it or it has none in the project, else you. */
  const stewardOf = (row: InstanceRow): Steward => {
    // The project's conversation: a session never judges itself, so its steward is you.
    if (isProjectConversation(row, db.project)) {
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
    const parent = row.parentInstanceId
      ? rowOf(row.parentInstanceId)
      : undefined;
    if (parent && parent.status !== "discarded") {
      if (caw && isProjectConversation(parent, db.project)) {
        return caw;
      }
      return { kind: "session", id: parent.id, name: deps.name(parent) };
    }
    return caw ?? { kind: "you", name: "you" };
  };

  /** The steward's session, for its line: its parent, or the project's conversation. */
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
    watch.episode ??= { id: crypto.randomUUID(), settled: false };
    const row = rowOf(id);
    log(row, id, `signal: ${line}`);
    if (row) {
      consider(row, watch);
    }
  };

  const closeSignals = (watch: Watch, kinds: readonly FleetWatchSignal[]) => {
    for (const kind of kinds) {
      watch.open.delete(kind);
    }
  };

  /**
   * Progress the session made (a file change that landed new, a to-do
   * done, a check whose result changed), or a turn that ended cleanly:
   * with every signal closed, its episode is over, and a notice about it
   * with it. A signal closed any other way leaves the episode open, so the
   * loop it belongs to raises no second triage.
   */
  const progressed = (id: string, watch: Watch) => {
    if (watch.open.size === 0 && watch.episode) {
      watch.episode = undefined;
      dropNotice(id);
      log(rowOf(id), id, "moved on");
    }
  };

  /** A fresh window (a word from the person or a session above): its episode goes, and every count with it. */
  const fresh = (watch: Watch): void => {
    watch.episode = undefined;
    watch.open.clear();
    watch.last = undefined;
    watch.errors = [];
    watch.files.clear();
    watch.quietTurns = 0;
  };

  /** A progress signal moved: Jev's cue starts over and `semantic` closes. */
  const moved = (id: string, watch: Watch) => {
    watch.progress = true;
    watch.quietTurns = 0;
    closeSignals(watch, ["semantic"]);
    progressed(id, watch);
  };

  /** The next step for an episode: triage once two kinds are open, or you with the project's events off. */
  const consider = (row: InstanceRow, watch: Watch): void => {
    const { episode } = watch;
    if (!episode || episode.settled || watch.open.size < 2) {
      return;
    }
    const project = row.projectId ? db.project(row.projectId) : undefined;
    if (project && !project.eventsOn) {
      episode.settled = true;
      const title = together(watch);
      deps.line(row.id, `${title} · ${decisionWords("tell")}`);
      raiseNotice(
        row,
        title,
        `Caw is off in ${project.name}, so fleet watch woke no model. Look at the session, or turn Caw on so triage decides next time.`
      );
      return;
    }
    startTriage(row, watch, episode, takeSlice(watch));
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
            // Not answered is not a yes: nothing opens.
            log(row, row.id, jevUnanswered(asking.after));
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
          `Jev failed: ${error instanceof Error ? error.message : String(error)}`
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
   * Triage: a trigger on the stuck session (triggers.ts `route`), which
   * starts one overseer run on it, or tells the run already on it, so a
   * burst reaches one run. A trigger that starts nothing (its project's
   * events off, past its spend cap, no machine) is the person's to read.
   */
  const startTriage = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode,
    seen: string
  ) => {
    episode.settled = true;
    const signals = together(watch);
    const name = deps.name(row);
    const link = sessionLink(row.id, name);
    log(row, row.id, `triage asked: ${signals}`);
    deps
      .route(recordsProjectOf(db, row), {
        kind: "fleet-watch",
        thing: { kind: "session", id: row.id, name: link },
        what: `Fleet watch: ${link} looks stuck: ${signals}.`,
        delta: briefOf(row, watch, seen),
        who: "fleet watch",
      })
      .then((routed) => {
        switch (routed.to) {
          case "fresh":
          case "owner":
            deps.line(
              row.id,
              `${signals} · ${triageWords.started}\n${sessionLink(routed.instanceId, triageTitle(name))}`
            );
            return;
          case "held":
          case "lost":
            log(row, row.id, `triage did not start: ${routed.why}`);
            deps.line(row.id, `${signals} · ${decisionWords("tell")}`);
            raiseNotice(row, signals, routed.why);
            return;
          default:
            unhandled("route", routed);
        }
      })
      .catch((error: unknown) => {
        const words = error instanceof Error ? error.message : String(error);
        log(row, row.id, `triage did not start: ${words}`);
        raiseNotice(row, signals, words);
      });
  };

  /** A triage run's title, as the router names a fresh session on its thing. */
  const triageTitle = (name: string): string => `Triage · ${name}`;

  /** What the overseer run reads of the stuck session: its work, its steward, the signals and its recent steps. */
  const briefOf = (row: InstanceRow, watch: Watch, seen: string): string => {
    const steward = stewardOf(row);
    let stewardWords = "the person (no session steers it)";
    if (steward.kind === "caw") {
      stewardWords = "Caw: you are its hearing for this project";
    } else if (steward.kind === "session") {
      stewardWords = `${steward.name}, the session that started it`;
    }
    return [
      `Session: ${deps.name(row)} (${row.id}), ${row.harness ?? "unknown harness"}${row.model ? ` ${row.model}` : ""}, in ${row.cwd}.`,
      `Its work:\n${workOf(row)}`,
      `Its steward: ${stewardWords}.`,
      `Signals:\n${lines(watch)
        .map((line) => `- ${line}`)
        .join("\n")}`,
      `What it did since fleet watch last looked, oldest first:\n${seen || "(nothing recorded)"}`,
    ].join("\n\n");
  };

  /** The steering words, to the stuck session itself as its steward's word. */
  const steer = (row: InstanceRow, line: string, words: string) => {
    deps.send(sessionWord(row, fleetWatchNudge(line, words), ORIGIN));
  };

  /** One decision, on one stuck session. */
  const carryOut = (
    row: InstanceRow,
    decision: TriageDecision,
    said: { line: string; signals: string; words: string }
  ): void => {
    switch (decision) {
      case "steer":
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
        return;
      case "leave":
        return;
      default:
        unhandled("decision", decision);
    }
  };

  /**
   * Carries out an overseer run's decision on the session its thing names
   * (its work item's parent, core `sessionThingOf`), then ends the run's
   * item; answers what the run reads back.
   */
  const decide = (
    run: InstanceRow,
    decision: TriageDecision,
    words: string,
    reason: string
  ): string => {
    const watchedId = sessionThingOf(run.parentInstanceId);
    const row = watchedId ? rowOf(watchedId) : undefined;
    const watch = watchedId ? watches.get(watchedId) : undefined;
    const link = sessionLink(
      run.id,
      run.title ?? triageTitle(row ? deps.name(row) : "")
    );
    if (run.workItemId) {
      deps.endRun(run.workItemId, `${decision}: ${reason}`);
    }
    if (!(row && watch?.episode?.settled)) {
      if (watchedId) {
        deps.line(
          watchedId,
          `${triageWords.movedOn}\n${decision}: ${reason}\n${link}`
        );
      }
      return "The session moved on before you decided, so nothing was done.";
    }
    const signals = together(watch);
    const steward = stewardOf(row);
    const line = `${signals} · ${decisionWords(decision)}`;
    log(row, row.id, `triage decided ${decision}: ${reason}`);
    deps.line(row.id, `${line}\n${reason}\n${link}`);
    carryOut(row, decision, { line, signals, words: words || reason });
    // The steward's own line.
    const stewardId = stewardSession(steward);
    if (stewardId && stewardId !== row.id) {
      deps.line(stewardId, `${deps.name(row)}: ${line}\n${reason}\n${link}`);
    }
    return `Done: ${decisionWords(decision)}.`;
  };

  // --- the stream ----------------------------------------------------------------

  /** Calls, each kept until its result comes (observeResults): a call alone is no evidence. */
  const observeCalls = (
    watch: Watch,
    message: NeutralMessage & { type: "assistant" }
  ) => {
    watch.messages += 1;
    for (const block of message.message.content) {
      if (block.type === "text" && block.text.trim()) {
        note(watch, clip(block.text.trim(), SAID_LIMIT));
      }
      if (block.type !== "tool_use") {
        continue;
      }
      note(watch, clip(`→ ${block.name} ${stable(block.input)}`, ENTRY_LIMIT));
      const call = pendingOf(block.name, block.input, watch.messages);
      watch.called ||= !call.wait;
      watch.pending.set(block.id, call);
    }
  };

  /** A call as it waits for its result. */
  const pendingOf = (name: string, raw: unknown, message: number): Pending => {
    const input = isRecord(raw) ? raw : {};
    const own = cawcoToolOf(name);
    const lower = name.toLowerCase();
    const done =
      TODO_TOOLS.has(lower) || own === TODO_WRITE
        ? todosDone(input)
        : undefined;
    return {
      key: callKey(name, input),
      tool: own ?? lower,
      cawco: own !== undefined,
      message,
      wait: own !== undefined && DESIGNED_WAITS.has(own),
      changes: FILE_CHANGE_TOOLS.has(lower) ? changesOf(input) : [],
      ...(done === undefined ? {} : { todosDone: done }),
    };
  };

  /** `repeat`: the same call answered the same way, in a row; calls of one message count once. */
  const countRepeat = (
    id: string,
    watch: Watch,
    call: Pending,
    answer: string
  ): void => {
    const key = `${call.key}\0${answer}`;
    if (watch.last?.key !== key) {
      watch.last = { key, count: 1, message: call.message };
      closeSignals(watch, ["repeat"]);
      return;
    }
    if (watch.last.message === call.message) {
      return;
    }
    watch.last = { key, count: watch.last.count + 1, message: call.message };
    if (watch.last.count >= FLEET_WATCH_LIMITS.sameCall) {
      openSignal(id, watch, "repeat", signalLine("repeat", call.tool));
    }
  };

  /**
   * `error`: the same error identity again in recent turns, a file change
   * between or not: a CawCo tool's by the refusal it was sent (core
   * `refusalIdentity`, as usability feedback names it), any other's by its
   * first clause (core `firstClause`).
   */
  const countError = (
    id: string,
    watch: Watch,
    call: Pending,
    text: string
  ): void => {
    const identity = call.cawco
      ? refusalIdentity(text, deps.heard(id, call.tool))
      : `clause ${firstClause(text)}`;
    const since = watch.turn - FLEET_WATCH_LIMITS.errorTurns;
    watch.errors = [
      ...watch.errors.filter((each) => each.turn > since),
      { identity, tool: call.tool, turn: watch.turn },
    ];
    const same = watch.errors.filter((each) => each.identity === identity);
    if (same.length >= FLEET_WATCH_LIMITS.sameError) {
      openSignal(
        id,
        watch,
        "error",
        signalLine("error", clip(text.split("\n")[0] ?? text, LINE_DETAIL))
      );
    }
  };

  /** `error` while its errors stand at the limit in the window: a tool that answered clean, or turns gone by, close it. */
  const settleErrors = (watch: Watch): void => {
    const since = watch.turn - FLEET_WATCH_LIMITS.errorTurns;
    watch.errors = watch.errors.filter((each) => each.turn > since);
    const counts = new Map<string, number>();
    for (const each of watch.errors) {
      counts.set(each.identity, (counts.get(each.identity) ?? 0) + 1);
    }
    if (
      ![...counts.values()].some(
        (count) => count >= FLEET_WATCH_LIMITS.sameError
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
    countRepeat(id, watch, call, answer);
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
    openSignal(
      id,
      watch,
      "failure",
      signalLine("failure", clip(words.split("\n")[0] ?? words, LINE_DETAIL))
    );
  };

  const observe = (id: string, message: NeutralMessage) => {
    // Every frame is output: a stream delta costs a map read and no more.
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

  /** A frame read for what it says: a call, a result, the agent's word of a repeated failure. */
  const read = (
    id: string,
    known: Watch | undefined,
    message: NeutralMessage
  ): void => {
    if (message.type === "system") {
      const watch =
        message.subtype === REPEATED_FAILURE
          ? (known ?? watchOf(id))
          : undefined;
      if (watch) {
        observeFailure(id, watch, message.content ?? "");
      }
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
  const pulse = (id: string, busy: boolean) => {
    const watch = on ? watchOf(id) : undefined;
    if (!watch) {
      return;
    }
    if (busy && !watch.busy) {
      watch.lastOutputAt = Date.now();
    }
    watch.busy = busy;
  };

  /** Running turns with nothing streamed for the limit, their process alive and nothing asked of you. */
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
      if (row?.status === "running" && deps.online(row.machineId)) {
        openSignal(id, watch, "stall", signalLine("stall"));
      }
    }
  };
  deps.lifetime.every("stall sweep", STALL_SWEEP_MS, sweep);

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
    pulse: (id: string, busy: boolean): void =>
      guarded(id, () => pulse(id, busy)),

    /**
     * You sent to the session: a fresh window, its episode and every count
     * gone ({@link fresh}). Its notice is yours now, and goes; but for a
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

    /** A session sent to it: from a session above it (reach.ts `above`), a fresh window, as the person's word is. */
    wordFrom(id: string, from: string): void {
      const watch = watches.get(id);
      const row = watch ? rowOf(id) : undefined;
      if (watch && row && deps.above(row).has(from)) {
        fresh(watch);
      }
    },

    /** The hold a notice of the hub's own told of is over (work-items.ts `untellYou`): it goes. */
    untell(id: string): void {
      dropNotice(id);
    },

    /**
     * The hub's own notice about a session in Needs you, beside the watch's
     * (work-items.ts `blockAsleep`): kept, pushed, and gone as the watch's
     * are, when you write to the session or its item ends.
     */
    tellYou(row: InstanceRow, title: string, body: string): void {
      raiseNotice(row, title, body);
    },

    /**
     * A session that never runs again (stopped, ended, deleted; never a
     * launch or a restart, which is the same session going on): what was
     * read of it goes, a triage run that was it frees its slot, and its
     * notice goes: there is nothing left to act on.
     */
    forget(id: string): void {
      watches.delete(id);
      ignored.delete(id);
      dropNotice(id);
    },

    /** A work item ended (done, failed or cancelled): its session's notice goes with it. */
    itemEnded(item: { instanceId: string | null }): void {
      if (item.instanceId) {
        dropNotice(item.instanceId);
      }
    },

    /** The open notices, for a dashboard's first frame. */
    notices: (): FleetWatchNotice[] => db.watchNotices(),

    /** The fleet's switch moved: off forgets every open signal, so nothing carries over. */
    switched(next: boolean): void {
      on = next;
      if (!next) {
        watches.clear();
      }
    },

    /** `triage_decide`, which only an overseer run on a session may call, once. */
    tools(actor: InstanceRow | undefined) {
      return [
        TRIAGE_DECIDE_DEFINITION.run(({ decision, words, reason }) => {
          if (!(
            actor?.role === "overseer" && sessionThingOf(actor.parentInstanceId)
          )) {
            throw new Error(
              "Only fleet watch's overseer run on a session decides, and this session is not one."
            );
          }
          const already = decided.get(actor.id);
          if (already) {
            throw new Error(`You already decided (${already}).`);
          }
          const said = words?.trim() ?? "";
          if ((decision === "steer" || decision === "tell") && !said) {
            throw new Error(
              `A ${decision} needs \`words\`: what ${decision === "steer" ? "the stuck session" : "the person"} reads.`
            );
          }
          decided.set(actor.id, decision);
          return Promise.resolve(decide(actor, decision, said, reason));
        }),
      ];
    },
  };
};

export type FleetWatch = ReturnType<typeof createFleetWatch>;

const TRIAGE_DECIDE_DEFINITION = defineTool(
  "triage_decide",
  "Your one decision on the stuck session you were briefed on: steer, interrupt, stop, tell or leave. Use it once; it ends your run.",
  {
    decision: z
      .enum(TRIAGE_DECISIONS)
      .describe(
        "steer: the session reads `words` as its steward's word. interrupt: cut its turn. stop: stop its process. tell: the person reads `words`. leave: nothing."
      ),
    words: z
      .string()
      .optional()
      .describe("For steer and tell: what the session or the person reads."),
    reason: z.string().trim().min(1).describe("One line: why."),
  },
  sentence
);

/** The tools as a listing reads them, before any session's handlers are bound. */
export const TRIAGE_DEFINITIONS = [TRIAGE_DECIDE_DEFINITION.listed()];
