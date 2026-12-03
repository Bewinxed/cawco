/**
 * Fleet watch (Projects spec §5.3, D5, P5): replaces the LLM supervisor, the
 * per-session autopilot and the assistant panel. The invariant: a looping
 * session raises exactly one triage run and one nudge, and an idle fleet
 * spends nothing. No model or Jev call happens without a code signal.
 *
 * - **Detectors** read each session's stream as it arrives, in code, no
 *   model ({@link FLEET_WATCH_LIMITS}): the same tool error three times in
 *   its recent turns (never CawCo's word that a machine was slow or away,
 *   core `isMachineSilence`); finished turns in a row that changed no file; the same
 *   tool call three times in a row; and, from its process and turn state
 *   rather than its transcript, a turn running with nothing streamed for ten
 *   minutes while its process lives and nothing is asked of you. One open
 *   signal per session per kind. A file change whose result comes back
 *   without an error (matched by its tool_use id; the call alone is not
 *   progress, since a failing edit retried is the loop itself) closes every
 *   transcript signal; a different call closes `repeat`; a turn that ends
 *   cleanly closes `error`; any output or the turn's end closes `stall`.
 *   CawCo's own waits and no_reply_needed never count toward `repeat`, by
 *   every harness's name for them (core `cawcoToolOf`).
 * - **Episodes.** A session's first open signal starts an episode; it ends
 *   only on progress the session made (a file change that landed, or a turn
 *   that ended cleanly) with every signal closed. A signal closed any other
 *   way, as `repeat` by a different call, leaves the episode open, so the
 *   retries of one loop raise no second triage. Each episode gets at most
 *   one triage, and one Jev question per signal kind.
 * - **The gate.** Jev on (it has a route, jev.ts `jevAccess`: a TypeSafe
 *   key the hub holds, else OpenRouter): the first signal of each
 *   kind asks Jev one yes/no question about the fresh transcript slice since
 *   the last question; only a yes starts triage. A no is noted, and asked
 *   again only when a new kind opens. Jev failing says so in the session's
 *   transcript and hands the question to no session (§2). Jev off: triage
 *   starts when a second, different kind is open.
 * - **Triage** is a fresh session in the `overseer` role (roles.ts), briefed
 *   with the signals, the slice, the session's work and its steward. It
 *   decides once with `triage_decide` (nudge the steward, interrupt, stop,
 *   tell you, or leave it), then the hub ends it. It never reaches the
 *   watched session's model: a session never judges itself, its steward
 *   does. Its steward is its parent session, or Caw when its parent is the
 *   project's conversation or it has none in the project: a nudge to Caw
 *   is a trigger on the session (triggers.ts), never a send to the
 *   conversation. For the conversation itself, and outside any project
 *   with no parent, you.
 * - **Events off.** With the project's events off nothing wakes a model: the
 *   detectors run, Jev and triage do not, and a second open kind becomes a
 *   needs-you notice.
 * - **Visible.** Each decision is a line in the watched session's transcript
 *   and in its steward's (core `FLEET_WATCH`); a nudge is the steward's line itself.
 *
 * Carried from the supervisor (2fd0db71, ebf65cdb): frames are never
 * blocked (detectors are synchronous and cheap, no db read on a stream
 * delta, every model call off the frame path) and nothing here throws into
 * it; at most {@link TRIAGE_MAX_RUNNING} triage runs at once, the rest
 * queued (its two-call semaphore, so a fleet of looping sessions is not a
 * fleet of triage sessions); one Jev question in flight per session; a
 * decision that lands after the session moved on is recorded and not acted
 * on (its stale-verdict skip); and nothing here answers a permission.
 */

import { cawcoToolOf } from "@cawco/core/cawco-tools";
import { boundedRead, Gone } from "@cawco/core/effect/bounded";
import type { HubEnvelope } from "@cawco/core/envelopes";
import {
  FLEET_WATCH_LIMITS,
  FLEET_WATCH_WAITS,
  type FleetWatchNotice,
  type FleetWatchSignal,
  TRIAGE_DECISIONS,
  type TriageDecision,
} from "@cawco/core/fleet-watch";
import type { PermissionMode } from "@cawco/core/harness/modes";
import { fleetWatchNudge } from "@cawco/core/injected";
import { isRecord } from "@cawco/core/is-record";
import { isMachineSilence } from "@cawco/core/machine-names";
import type { MachinePath } from "@cawco/core/machine-path";
import { NO_REPLY_TOOL } from "@cawco/core/no-reply";
import {
  cutToHead,
  cutToTail,
  JEV_WINDOW_TOKENS,
  promptBudgetChars,
  shareOut,
} from "@cawco/core/prompt-budget";
import type { InstanceRow, SpawnPayload } from "@cawco/core/protocol";
import { sessionLink } from "@cawco/core/references";
import type { NeutralMessage } from "@cawco/core/session-messages";
import { MINUTE_MS } from "@cawco/core/time";
import { FILE_CHANGE_TOOLS } from "@cawco/core/tool-names";
import { thingParentId } from "@cawco/core/triggers";
import { unhandled } from "@cawco/core/unhandled";
import { decisionWords, signalLine } from "@cawco/core/words/fleet-watch";
import { Deferred, Effect, Exit } from "effect";
import { ElysiaStatus } from "elysia";
import { z } from "zod";
import { isProjectConversation } from "./caw";
import type { DbShape } from "./db";
import { isBlocked } from "./db/project-work";
import { FLEET_WATCH_ORIGIN } from "./hub-words";
import {
  askJev,
  type JevAccess,
  jevAccess,
  jevCost,
  jevUnanswered,
} from "./jev";
import type { HubLifetimeShape } from "./lifetime";
import { defineTool, sentence } from "./mcp-tool";
import { MEANING_THRESHOLD } from "./meaning";
import { sessionWord } from "./session-word";
import type { SpawnProblem } from "./spawn-problems";
import type { TriggerEvent } from "./trigger-event";
import { isLive } from "./work-item-state";

/** Triage runs at once, fleet-wide; the rest wait their turn. */
const TRIAGE_MAX_RUNNING = 2;
/** A triage run that has not ended its turn by then is ended and its slot freed. */
const TRIAGE_DEADLINE_MS = 10 * 60_000;
/** How often running turns are looked at for a stall. */
const STALL_SWEEP_MS = 60_000;
/** Jev answers inside a minute or the question is over. */
const JEV_TIMEOUT_MS = 60_000;
/**
 * What Jev and triage read, dealt out of Jev's window, the smaller of the
 * two, in the proportion the cuts had to one another: the slice (as
 * meaning.ts bounds its text, the tail), what one call or error adds to it,
 * what one message adds, an error's normalised text (compared at this
 * length), and a task's brief.
 */
const READS = shareOut(promptBudgetChars(JEV_WINDOW_TOKENS), {
  slice: 60_000,
  entry: 400,
  said: 1600,
  errorKey: 300,
  brief: 4000,
});
const SLICE_LIMIT = READS.slice;
const ENTRY_LIMIT = READS.entry;
const SAID_LIMIT = READS.said;
const ERROR_KEY_LIMIT = READS.errorKey;
const BRIEF_LIMIT = READS.brief;
/** The origin of what fleet watch sends: never a person's word. */
const ORIGIN = { kind: "system", name: FLEET_WATCH_ORIGIN } as const;

const DIGITS = /\d+/gu;
const HEX = /\b[0-9a-f]{8,}\b/gu;
const SPACE = /\s+/gu;

/** An error's words with what changes between runs (numbers, ids, spacing) folded. */
const errorKey = (text: string): string =>
  text
    .toLowerCase()
    .replace(HEX, "#")
    .replace(DIGITS, "#")
    .replace(SPACE, " ")
    .trim()
    .slice(0, ERROR_KEY_LIMIT);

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

/**
 * Whether a call never counts toward `repeat`: one of CawCo's designed waits
 * (core `FLEET_WATCH_WAITS`), which made again is the wait going on, and
 * no_reply_needed, which stands where a turn's closing words would and takes
 * the same empty input at every silent turn's end.
 */
const neverRepeats = (name: string): boolean => {
  const own = cawcoToolOf(name);
  return (
    own !== undefined && (FLEET_WATCH_WAITS.has(own) || own === NO_REPLY_TOOL)
  );
};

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
  /** Kinds Jev was asked about in this episode, or noted after its no. */
  asked: Set<FleetWatchSignal>;
  id: string;
  jevInFlight: boolean;
  /** Triage started, or a notice raised: this episode gets nothing more. */
  settled: boolean;
}

interface Watch {
  /** Its turn runs now, as its last pulse said. */
  busy: boolean;
  changedThisTurn: boolean;
  /** Its file changes whose results have not come back, by tool_use id. */
  changing: Set<string>;
  episode?: Episode;
  /** Normalised tool errors with the turn each came in. */
  errors: { key: string; turn: number }[];
  errorThisTurn: boolean;
  /** The last tool call and how many times in a row it was made. */
  last?: { count: number; key: string };
  /** ms epoch of the last frame the session streamed. */
  lastOutputAt: number;
  /** How many of the oldest entries were let go of to make room, since it was last taken. */
  leftOut: number;
  /** Open signals, by kind, with their line. */
  open: Map<FleetWatchSignal, string>;
  /** Finished turns in a row that changed no file. */
  quietTurns: number;
  /** What it did since Jev or triage last looked, oldest first. */
  slice: string[];
  sliceLength: number;
  /** Finished turns, counted here. */
  turn: number;
}

interface Triage {
  decided?: TriageDecision;
  /** Its turn ended: the run answered, decided or not. */
  ended: () => void;
  episode: string;
  /** Its session is gone (forgotten, or never started): it will not answer. */
  gone: () => void;
  id: string;
  lines: string[];
  steward: Steward;
  /** Its session's title, the label of the link each of its lines carries. */
  title: string;
  watched: string;
}

/** A watched session waiting for a triage slot, with what Jev read when it said yes. */
interface Queued {
  episode: string;
  seen: string;
  watched: string;
}

export interface FleetWatchDeps {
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
  /** Ends a session (a triage run that decided, or ran out of time). */
  end: (instanceId: string) => void;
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
  /** Delivers one message to a session through the hub's one send path. */
  send: (envelope: HubEnvelope<"send">) => void;
  /** Starts a session in `mode` where its harness has modes, resolved once its machine has it (spawns.ts `spawnSession`): the folder it runs in, or why it did not start. */
  spawn: (
    machineId: string,
    payload: SpawnPayload,
    mode: PermissionMode
  ) => Promise<MachinePath | SpawnProblem>;
  /** Stops a session's process. */
  stop: (instanceId: string) => void;
  /** A trigger on the stuck session, to the router (triggers.ts `route`); false when no session took it. */
  trigger: (projectId: string, event: TriggerEvent) => Promise<boolean>;
}

export const createFleetWatch = (deps: FleetWatchDeps) => {
  const { db } = deps;
  /** The fleet's switch, read once and kept in step by {@link switched}. */
  let on = db.fleetWatchOn();
  const watches = new Map<string, Watch>();
  /** Sessions fleet watch never reads (its own triage runs), decided once. */
  const ignored = new Set<string>();
  /** Triage runs by their own session id. */
  const running = new Map<string, Triage>();
  const queue: Queued[] = [];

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
      changing: new Set(),
      changedThisTurn: false,
      errors: [],
      errorThisTurn: false,
      lastOutputAt: Date.now(),
      open: new Map(),
      quietTurns: 0,
      slice: [],
      sliceLength: 0,
      leftOut: 0,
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
    watch.episode ??= {
      id: crypto.randomUUID(),
      asked: new Set(),
      jevInFlight: false,
      settled: false,
    };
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
   * Progress the session made (a file change that landed, a turn that ended
   * cleanly): with every signal closed, its episode is over, and a notice
   * about it with it. A signal closed any other way leaves the episode
   * open, so the loop it belongs to raises no second triage.
   */
  const progressed = (id: string, watch: Watch) => {
    if (watch.open.size === 0 && watch.episode) {
      watch.episode = undefined;
      dropNotice(id);
      log(rowOf(id), id, "moved on");
    }
  };

  /** The next step for an episode, by the project's Caw, Jev and how many kinds are open. */
  const consider = (row: InstanceRow, watch: Watch): void => {
    const { episode } = watch;
    if (!episode || episode.settled || episode.jevInFlight) {
      return;
    }
    const project = row.projectId ? db.project(row.projectId) : undefined;
    if (project && !project.eventsOn) {
      if (watch.open.size >= 2) {
        episode.settled = true;
        const title = together(watch);
        deps.line(row.id, `${title} · ${decisionWords("tell")}`);
        raiseNotice(
          row,
          title,
          `Caw is off in ${project.name}, so fleet watch woke no model. Look at the session, or turn Caw on so triage decides next time.`
        );
      }
      return;
    }
    const access = jevAccess(db);
    if (!access) {
      if (watch.open.size >= 2) {
        startTriage(row, watch, episode, takeSlice(watch));
      }
      return;
    }
    if ([...watch.open.keys()].some((kind) => !episode.asked.has(kind))) {
      askGate(row, watch, episode, access);
    }
  };

  /** One yes/no question to Jev over the fresh slice; only a yes starts triage. */
  const askGate = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode,
    access: JevAccess
  ): void => {
    for (const kind of watch.open.keys()) {
      episode.asked.add(kind);
    }
    episode.jevInFlight = true;
    const signals = together(watch);
    const seen = takeSlice(watch);
    log(row, row.id, `asked Jev about: ${signals}`);
    askJev(
      access,
      {
        signals,
        session_work: workOf(row),
        transcript_slice: seen || "(nothing since the last look)",
      },
      {
        stuck: {
          type: "boolean",
          instructions:
            "Is the session in `transcript_slice` stuck, looping or off-task against `session_work`, rather than making progress on it? `signals` is what code noticed.",
        },
      },
      { timeoutMs: JEV_TIMEOUT_MS }
    )
      .then((asking) => {
        episode.jevInFlight = false;
        switch (asking.kind) {
          case "answered":
            break;
          case "unanswered": {
            const words = jevUnanswered(asking.after);
            log(row, row.id, words);
            // Not answered is not a no: it says so, and starts no triage (§2).
            deps.line(row.id, `${signals} · ${words}, so no triage ran`);
            return;
          }
          default:
            unhandled("read", asking);
        }
        const result = asking.value;
        const { probability } = result.answers.stuck;
        const yes = probability >= MEANING_THRESHOLD;
        log(
          row,
          row.id,
          `Jev answered ${yes ? "yes" : "no"} (probability ${probability}, ${jevCost(result.usage)})`
        );
        if (watch.episode !== episode || episode.settled) {
          return;
        }
        if (yes) {
          startTriage(row, watch, episode, seen);
          return;
        }
        // A no is noted; a kind that opened meanwhile is asked about now.
        consider(row, watch);
      })
      .catch((error: unknown) => {
        episode.jevInFlight = false;
        const words = error instanceof Error ? error.message : String(error);
        log(row, row.id, `Jev failed: ${words}`);
        // Jev failing says so, and hands the question to no session (§2).
        deps.line(
          row.id,
          `${signals} · Jev couldn't answer, so no triage ran\n${words}`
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

  const startTriage = (
    row: InstanceRow,
    watch: Watch,
    episode: Episode,
    seen: string
  ) => {
    episode.settled = true;
    queue.push({ watched: row.id, episode: episode.id, seen });
    log(row, row.id, `triage queued: ${together(watch)}`);
    drain();
  };

  const drain = (): void => {
    while (running.size < TRIAGE_MAX_RUNNING && queue.length > 0) {
      const next = queue.shift();
      const watch = next ? watches.get(next.watched) : undefined;
      const row = next ? rowOf(next.watched) : undefined;
      // It moved on while it waited, or is gone: nothing to triage.
      if (next && watch && row && watch.episode?.id === next.episode) {
        launch(row, watch, next);
      }
    }
  };

  /** The harness triage runs on: the project's Caw's, else the session's own. */
  const harnessFor = (
    row: InstanceRow
  ): { harness: SpawnPayload["harness"]; model: string | null } => {
    const project = row.projectId ? db.project(row.projectId) : undefined;
    return project
      ? { harness: project.cawHarness, model: project.cawModel }
      : { harness: row.harness, model: null };
  };

  const launch = (row: InstanceRow, watch: Watch, queued: Queued) => {
    const id = crypto.randomUUID();
    const steward = stewardOf(row);
    const seen = cutToTail(
      [queued.seen, takeSlice(watch)].filter(Boolean).join("\n"),
      SLICE_LIMIT
    );
    const triage: Triage = {
      id,
      title: `Triage · ${deps.name(row)}`,
      watched: row.id,
      episode: queued.episode,
      steward,
      lines: lines(watch),
      ended: () => undefined,
      gone: () => undefined,
    };
    running.set(id, triage);
    // The run's answer is the end of its turn, within the deadline.
    const turn = Deferred.makeUnsafe<void, Gone>();
    triage.ended = () => {
      Deferred.doneUnsafe(turn, Exit.void);
    };
    triage.gone = () => {
      Deferred.doneUnsafe(turn, Exit.fail(new Gone({ what: `triage ${id}` })));
    };
    deps.lifetime.fork(
      `triage ${id}`,
      boundedRead<void, never, never>(
        TRIAGE_DEADLINE_MS,
        Deferred.await(turn)
      ).pipe(
        Effect.match({
          onSuccess: () => {
            if (running.get(id) === triage) {
              finish(triage, "its turn ended first");
            }
          },
          onFailure: ({ after, reason }) => {
            if (running.get(id) !== triage) {
              return;
            }
            if (reason === "dead") {
              release(triage);
              return;
            }
            log(row, row.id, "triage ran out of time");
            finish(
              triage,
              `it did not end its turn within ${Math.round(after / 60_000)} min`
            );
          },
        })
      )
    );
    const { harness, model } = harnessFor(row);
    const brief = briefOf(row, triage, seen);
    log(row, row.id, `triage started (${id}) on ${harness}`);
    /** Its session did not start: said in the log and on the watched session's transcript, and the triage is gone. */
    const unstarted = (words: string) => {
      log(row, row.id, `triage could not start: ${words}`);
      deps.line(
        row.id,
        `${triage.lines.join(" · ")} · triage couldn't start\n${words}`
      );
      triage.gone();
    };
    deps
      .spawn(
        row.machineId,
        {
          instanceId: id,
          cwd: row.cwd,
          harness,
          ...(model ? { model } : {}),
          ...(row.projectId ? { projectId: row.projectId } : {}),
          title: triage.title,
          role: "overseer",
          // Its thing is the session it checks (core `thingParentId`):
          // nested under it in the rails (core `railParentOf`), there to
          // open while it runs and after.
          parent: {
            instanceId: thingParentId({ kind: "session", id: row.id }),
          },
          requestId: crypto.randomUUID(),
        },
        // The hub's own reader, which nobody watches: it never parks on a
        // permission prompt, as summarisers never do.
        "bypassPermissions"
      )
      .then((spawned) => {
        if (spawned instanceof ElysiaStatus) {
          unstarted(spawned.response.detail);
          return;
        }
        deps.send({
          verb: "send",
          machineId: row.machineId,
          instanceId: id,
          payload: {
            instanceId: id,
            message: {
              type: "user",
              uuid: crypto.randomUUID(),
              message: { role: "user", content: brief },
              parent_tool_use_id: null,
              origin: ORIGIN,
            },
          },
        });
      })
      .catch((error: unknown) =>
        unstarted(error instanceof Error ? error.message : String(error))
      );
  };

  const briefOf = (row: InstanceRow, triage: Triage, seen: string): string => {
    const { steward } = triage;
    let stewardWords = "the person (no session steers it)";
    if (steward.kind === "caw") {
      stewardWords =
        "Caw: a session of its for this project, the one on this session or a fresh one (the trigger router)";
    } else if (steward.kind === "session") {
      stewardWords = `${steward.name}, the session that started it`;
    }
    return [
      "You are fleet watch's triage in CawCo. Code noticed signals on one session. Decide once what happens with triage_decide, then end your turn. You never message the session you are looking at; its steward steers it.",
      `Session: ${deps.name(row)} (${row.id}), ${row.harness ?? "unknown harness"}${row.model ? ` ${row.model}` : ""}, in ${row.cwd}.`,
      `Its work:\n${workOf(row)}`,
      `Its steward: ${stewardWords}.`,
      `Signals:\n${triage.lines.map((line) => `- ${line}`).join("\n")}`,
      `What it did since fleet watch last looked, oldest first:\n${seen || "(nothing recorded)"}`,
      "Decisions: nudge (its steward reads your `words` and steers it), interrupt (cut its turn now), stop (stop its process), tell (the person reads your `words` and decides), leave (it is making progress; nothing is sent). Give a one-line `reason` with each.",
    ].join("\n\n");
  };

  const release = (triage: Triage) => {
    running.delete(triage.id);
    drain();
  };

  /** A triage run is over: its session ends, and an undecided one says so in the watched transcript. */
  /** The triage run's session, as a link its lines end with: it opens there, running or stopped. */
  const runLink = (triage: Triage): string =>
    sessionLink(triage.id, triage.title);

  const finish = (triage: Triage, undecided: string) => {
    if (!triage.decided) {
      deps.line(
        triage.watched,
        `${triage.lines.join(" · ")} · triage didn't decide\nIts turn ended without a decision: ${undecided}.\n${runLink(triage)}`
      );
    }
    deps.end(triage.id);
    release(triage);
  };

  /** The nudge, to the steward: a session's message, or a trigger on the session (triggers.ts). */
  const nudge = (
    row: InstanceRow,
    steward: Steward,
    line: string,
    words: string
  ) => {
    const name = deps.name(row);
    const body = `${words}\n\n(Session ${row.id}. Fleet watch never tells a session about itself: steer it yourself, with handoff, interrupt_delegate or stop_delegate.)`;
    const content = fleetWatchNudge(`${name}: ${line}`, body);
    const target = steward.kind === "session" ? rowOf(steward.id) : undefined;
    if (target) {
      deps.send(sessionWord(target, content, ORIGIN));
      return;
    }
    if (steward.kind !== "caw") {
      raiseNotice(row, line, words);
      return;
    }
    deps
      .trigger(steward.projectId, {
        kind: "fleet-watch",
        thing: { kind: "session", id: row.id, name: sessionLink(row.id, name) },
        what: `Fleet watch judged ${sessionLink(row.id, name)}: ${line}.`,
        delta: content,
        who: "fleet watch",
      })
      .then((woken) => {
        if (!woken) {
          raiseNotice(row, line, words);
        }
      })
      .catch((error: unknown) => {
        log(
          row,
          row.id,
          `Caw was not woken: ${error instanceof Error ? error.message : String(error)}`
        );
        raiseNotice(row, line, words);
      });
  };

  /** Carries out a decision; answers what the triage reads back. */
  const decide = (
    triage: Triage,
    decision: TriageDecision,
    words: string,
    reason: string
  ): string => {
    const row = rowOf(triage.watched);
    const watch = watches.get(triage.watched);
    triage.decided = decision;
    const signals = triage.lines.join(" · ");
    log(row, triage.watched, `triage decided ${decision}: ${reason}`);
    if (!(row && watch?.episode?.id === triage.episode)) {
      deps.line(
        triage.watched,
        `${signals} · it moved on before triage decided\nTriage said ${decision}: ${reason}\n${runLink(triage)}`
      );
      return "The session moved on before you decided, so nothing was done. End your turn.";
    }
    const { steward } = triage;
    // With no steward session, a nudge is the person's to read.
    const done =
      decision === "nudge" && steward.kind === "you" ? "tell" : decision;
    const line = `${signals} · ${decisionWords(done, steward.name)}`;
    deps.line(row.id, `${line}\n${reason}\n${runLink(triage)}`);
    if (done === "nudge") {
      nudge(row, steward, line, words);
    } else if (done === "interrupt") {
      deps.interrupt(row.id);
    } else if (done === "stop") {
      deps.stop(row.id);
    } else if (done === "tell") {
      raiseNotice(row, signals, words || reason);
    }
    // The steward's own line, where the nudge itself is not it.
    const stewardId = stewardSession(steward);
    if (done !== "nudge" && stewardId && stewardId !== row.id) {
      deps.line(
        stewardId,
        `${deps.name(row)}: ${line}\n${reason}\n${runLink(triage)}`
      );
    }
    return `Done: ${decisionWords(done, steward.name)}. End your turn now.`;
  };

  // --- the stream ----------------------------------------------------------------

  const observeCalls = (
    id: string,
    watch: Watch,
    message: NeutralMessage & { type: "assistant" }
  ) => {
    for (const block of message.message.content) {
      if (block.type === "text" && block.text.trim()) {
        note(watch, clip(block.text.trim(), SAID_LIMIT));
      }
      if (block.type !== "tool_use") {
        continue;
      }
      note(watch, clip(`→ ${block.name} ${stable(block.input)}`, ENTRY_LIMIT));
      // A file change is progress once its result comes back clean
      // (observeResults): a failing edit retried is the loop itself.
      if (FILE_CHANGE_TOOLS.has(block.name.toLowerCase())) {
        watch.changing.add(block.id);
      }
      countCall(
        id,
        watch,
        block.name,
        isRecord(block.input) ? block.input : {}
      );
    }
  };

  /** One call toward `repeat`: the same call again counts, a different one closes it (the episode stays: no progress yet), one that {@link neverRepeats} is neither. */
  const countCall = (
    id: string,
    watch: Watch,
    name: string,
    input: Record<string, unknown>
  ): void => {
    if (neverRepeats(name)) {
      return;
    }
    const key = callKey(name, input);
    if (watch.last?.key === key) {
      watch.last.count += 1;
    } else {
      watch.last = { key, count: 1 };
      closeSignals(watch, ["repeat"]);
    }
    if (watch.last.count >= FLEET_WATCH_LIMITS.sameCall) {
      openSignal(id, watch, "repeat", signalLine("repeat", name));
    }
  };

  /** A tool's error, toward `error`: the same one three times in its recent turns opens it. */
  const countError = (id: string, watch: Watch, text: string): void => {
    note(watch, clip(`✗ ${text}`, ENTRY_LIMIT));
    // CawCo's word that a machine was slow or away is the machine's
    // state, not the session's loop: never counted here. A machine lost
    // for good is said once, by its contact rule (machine-contact.ts).
    // 2026-10-20, build-box: one 10 s read of the hub's own machine, missed
    // three times, reached the owner as "Same error 3 times".
    if (isMachineSilence(text)) {
      return;
    }
    watch.errorThisTurn = true;
    const key = errorKey(text);
    const since = watch.turn - FLEET_WATCH_LIMITS.errorTurns;
    watch.errors = [
      ...watch.errors.filter((each) => each.turn > since),
      { key, turn: watch.turn },
    ];
    const same = watch.errors.filter((each) => each.key === key).length;
    if (same >= FLEET_WATCH_LIMITS.sameError) {
      openSignal(
        id,
        watch,
        "error",
        signalLine("error", clip(text.split("\n")[0] ?? text, 60))
      );
    }
  };

  /** Tool results: a file change's clean one is progress, an error counts toward `error`. */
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
      const changing = watch.changing.delete(block.tool_use_id);
      if (block.is_error) {
        countError(id, watch, resultText(block.content).trim());
      } else if (changing) {
        watch.changedThisTurn = true;
        watch.quietTurns = 0;
        closeSignals(watch, ["error", "repeat", "quiet"]);
        progressed(id, watch);
      }
    }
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
    if (
      !on ||
      (message.type !== "assistant" && message.type !== "user") ||
      message.parent_tool_use_id
    ) {
      return;
    }
    // A subagent's frames (above) are its parent's tool call, not the session's own steps.
    const watch = known ?? watchOf(id);
    if (!watch) {
      return;
    }
    if (message.type === "assistant") {
      observeCalls(id, watch, message);
    } else {
      observeResults(id, watch, message);
    }
  };

  const endTurn = (id: string, result: NeutralMessage & { type: "result" }) => {
    const triage = running.get(id);
    if (triage) {
      triage.ended();
      return;
    }
    const watch = on ? watchOf(id) : undefined;
    if (!watch) {
      return;
    }
    const changed = watch.changedThisTurn;
    const errored = watch.errorThisTurn;
    watch.changedThisTurn = false;
    watch.errorThisTurn = false;
    watch.changing.clear();
    closeSignals(watch, ["stall"]);
    // An interrupted turn is a person's or a steward's hand, not the session's work.
    if (result.subtype === "aborted") {
      return;
    }
    watch.turn += 1;
    if (!(result.is_error || errored)) {
      closeSignals(watch, ["error"]);
      progressed(id, watch);
    }
    if (changed) {
      return;
    }
    watch.quietTurns += 1;
    if (watch.quietTurns >= FLEET_WATCH_LIMITS.quietTurns) {
      openSignal(id, watch, "quiet", signalLine("quiet"));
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
     * You sent to the session: its notice is yours now, and goes; but for a
     * blocked work item's (work-items.ts `blockIfMissing`), which stands
     * until the block clears ({@link untell}): your words start nothing
     * while what its session needs is missing.
     */
    humanSend(id: string): void {
      const [row] = deps.db.getInstancesByIds([id]);
      const item = row?.workItemId
        ? deps.db.workItem(row.workItemId)
        : undefined;
      if (item && isBlocked(item)) {
        return;
      }
      dropNotice(id);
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
      running.get(id)?.gone();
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
        queue.length = 0;
      }
    },

    /** `triage_decide`, which only a triage run may call. */
    tools(actor: InstanceRow | undefined) {
      return [
        TRIAGE_DECIDE_DEFINITION.run(({ decision, words, reason }) => {
          const triage = actor ? running.get(actor.id) : undefined;
          if (!triage) {
            throw new Error(
              "Only a fleet-watch triage run decides, and this session is not one."
            );
          }
          if (triage.decided) {
            throw new Error(
              `You already decided (${triage.decided}). End your turn.`
            );
          }
          const said = words?.trim() ?? "";
          if ((decision === "nudge" || decision === "tell") && !said) {
            throw new Error(
              `A ${decision} needs \`words\`: what ${decision === "nudge" ? "the session's parent" : "the person"} reads.`
            );
          }
          return Promise.resolve(decide(triage, decision, said, reason));
        }),
      ];
    },
  };
};

export type FleetWatch = ReturnType<typeof createFleetWatch>;

const TRIAGE_DECIDE_DEFINITION = defineTool(
  "triage_decide",
  "Your one decision on the session you were briefed on: nudge, interrupt, stop, tell or leave. Use it once, then end your turn.",
  {
    decision: z
      .enum(TRIAGE_DECISIONS)
      .describe(
        "nudge: its steward reads `words`. interrupt: cut its turn. stop: stop its process. tell: the person reads `words`. leave: nothing."
      ),
    words: z
      .string()
      .optional()
      .describe("For nudge and tell: what the steward or the person reads."),
    reason: z.string().trim().min(1).describe("One line: why."),
  },
  sentence
);

/** The tools as a listing reads them, before any session's handlers are bound. */
export const TRIAGE_DEFINITIONS = [TRIAGE_DECIDE_DEFINITION.listed()];
