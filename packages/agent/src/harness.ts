/**
 * The daemon-side harness abstraction (2026-08 rework).
 *
 * A harness is a plugin that turns one coding-agent runtime into cawco's
 * neutral spine: it spawns sessions, translates their events into
 * {@link NeutralMessage} frames, parks permission requests under a `requestId`,
 * and answers the machine-scoped session catalog. The supervisor
 * ({@link ./session SessionSupervisor}) is harness-agnostic — it owns the git
 * worktrees, spin-off bookkeeping, busy tracking and the routing, and defers
 * to whichever {@link Harness} a spawn names.
 *
 * Adding a harness: docs/harnesses.md is the checklist: the steps, and the
 * parts no single member below covers.
 * Implement {@link Harness}, register it in `./harnesses/index.ts`, and if
 * it ships new UI concepts, teach the dashboard's folding layer about them
 * (they arrive as `raw` frames until then).
 */

import type { AskAnswer } from "@cawco/core/asks";
import type { TextAttachment } from "@cawco/core/attachments";
import type { RestartHold } from "@cawco/core/binary-updates";
import type { CutCommand } from "@cawco/core/commands/controls";
import type {
  ControlArgs,
  ControlName,
  ControlResult,
} from "@cawco/core/control-table";
import type { MachineSend } from "@cawco/core/envelopes";
import type { FleetSyncReport, PlacedFleetConfig } from "@cawco/core/fleet";
import type { FolderCarrySession } from "@cawco/core/folder-move";
import type { FramePayload } from "@cawco/core/frames";
import type {
  HarnessCapabilities,
  HarnessReport,
  MachineHarnessReport,
  SignInFault,
} from "@cawco/core/harness";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import type {
  KeeperHarnessKind,
  SessionControlOf,
} from "@cawco/core/harness/traits";
import type { SendPayload, SpawnPayload } from "@cawco/core/protocol";
import {
  type CarrySessionOutcome,
  type CarrySessionRequest,
  type EndedTask,
  type MoveEnded,
  type RanConversation,
  unknownControlWords,
} from "@cawco/core/session/controls";
import type {
  AuthState,
  NeutralMessage,
  NeutralSessionInfo,
  PermissionResult,
  SentMessage,
  SessionMessage,
  StoredRun,
} from "@cawco/core/session-messages";
import type { StandingGrant } from "@cawco/core/standing-grants";
import type { TranscriptWindow, WindowAsk } from "@cawco/core/transcript-types";
import type { leakWords } from "@cawco/core/words/leaks";
import { Schema } from "effect";
import type { NamedStore, StartPlace, StoreUnread } from "./conversation-store";
import type { FleetPart } from "./fleet-parts";
import type { TreeTop } from "./folder-tree";
import type { HarnessCli } from "./harness-cli";
import type { HeldProc, KeeperReading } from "./keepers";
import type { KeeperRefused } from "./sessiond-client";
import type { RingEnd } from "./take-back";

/**
 * What a turn carries to its harness beside its words: the texts it folds in
 * and the pictures it leads with. Files are not here: the supervisor has put
 * them on this machine and named them in the words already.
 */
export interface TurnExtras {
  attachments?: TextAttachment[];
  images?: SendPayload["images"];
}

/** What each refusal below holds: its words, and what caused it when something did. */
const REFUSAL = {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
};

/** A refusal's fields from the arguments an `Error` takes: its words, and `{ cause }` when given. */
const refusal = (
  message: string,
  options?: ErrorOptions
): { message: string; cause?: unknown } =>
  options && "cause" in options
    ? { message, cause: options.cause }
    : { message };

/** Known surviving custody requires an operator decision, not another probe or a replacement. */
export class HarnessRecoveryRefused extends Schema.TaggedError<HarnessRecoveryRefused>()(
  "HarnessRecoveryRefused",
  REFUSAL
) {
  constructor(message: string, options?: ErrorOptions) {
    super(refusal(message, options));
  }
}
/**
 * A reattach that cannot succeed for its own session: its server answered
 * for that session or its directory with an error, or stayed out of reach
 * past its budget. Not retried. The message names the harness and the
 * generation asked. A custody reattach that ends on this is settled as
 * unavailable, so the hub owes its sends and its next start is a start of its
 * own; a start that ends on it fails once, with these words.
 */
export class ReattachFailed extends Schema.TaggedError<ReattachFailed>()(
  "ReattachFailed",
  REFUSAL
) {
  constructor(message: string, options?: ErrorOptions) {
    super(refusal(message, options));
  }
}
/**
 * A {@link ReattachFailed} whose server answered nobody for the whole budget:
 * nothing was refused. Its session is settled as unavailable, a start of it
 * too, so what it was sent waits for its next start and isn't failed.
 */
export class ReattachSilent extends ReattachFailed {}
/** A refusal is final for its launch attempt, including recovery attempts. */
export class SessionAddressRefused extends Schema.TaggedError<SessionAddressRefused>()(
  "SessionAddressRefused",
  REFUSAL
) {
  constructor(message: string, options?: ErrorOptions) {
    super(refusal(message, options));
  }
}
/**
 * A session process that cannot be trusted to run: its CawCo MCP credential
 * did not install (a process this agent launched) or verify (one it attached
 * to), or a Claude Code it attached to carries a workspace boundary hook that
 * can stop holding. The process has been stopped; this is its spawn's
 * failure, with the reason — an end, not a recovery the hub retries.
 */
export class HeldProcessRefused extends Schema.TaggedError<HeldProcessRefused>()(
  "HeldProcessRefused",
  REFUSAL
) {
  constructor(message: string, options?: ErrorOptions) {
    super(refusal(message, options));
  }
}

/** Everything a harness needs from the supervisor while it owns a session. */
export interface HarnessContext {
  /**
   * The workspace boundary a work item's session runs every shell command
   * inside (`./boundary`). Absent on every other session, which runs its
   * commands as it always has.
   */
  readonly boundary?: import("./boundary/state").Boundary;
  /** Whether a turn is in flight — the supervisor's busy set and drain read this. */
  busy: (active: boolean) => void;
  /** The session's event loop ended; the supervisor drops its routing entry. */
  closed?: () => void;
  /**
   * What its environment names the machine's container runtimes by: its own
   * doors to them (session-containers.ts `openContainerDoors`), as
   * `DOCKER_HOST` and `CONTAINER_HOST`, so every container its work starts
   * is known as its and stops as it ends. Absent on a bounded session, whose
   * boundary reaches no runtime.
   */
  readonly containerEnv?: Readonly<Record<string, string>>;
  /**
   * What the session's commands are told of `credential`, the session's own,
   * written where they read it (session-credential.ts `credentialEnv`).
   * Absent in a harness's own host process, whose agent told it as it
   * started it.
   */
  readonly credentialEnv?: (credential: string) => Record<string, string>;
  /** The resolved working directory (after worktree / bootstrap). */
  readonly cwd: string;
  /**
   * The session's process was killed by `signal`, or with none, ended by
   * itself under its turn (its harness's `error` says how): a death of the
   * process, not of the session's work. The supervisor decides whether that
   * is one it starts again or a failure.
   */
  died?: (
    signal: string | undefined,
    error: unknown,
    cut?: CutCommand[]
  ) => void;
  /** Put an envelope the harness built itself on the daemon's hub socket. */
  emit: (envelope: MachineSend) => void;
  /** The session itself died of something the reader should see. */
  failed: (error: unknown) => void;
  /** Ship one neutral frame toward the hub. */
  frame: (message: NeutralMessage) => void;
  /**
   * A host-scope work item's session's scratch dir (host-scratch.ts,
   * core `SpawnPayload.hostScratch`): its commands' `TMPDIR`, with
   * `inputs/` and `outputs/` in it, though they run on the host. Absent on
   * every other session: a bounded one's `TMPDIR` is its boundary's.
   */
  readonly hostTmp?: string;
  readonly ingested?: import("@cawco/core/protocol").IngestMark;
  readonly instanceId: string;
  /**
   * The session keeper refused this session's process its input
   * ({@link KeeperRefused}): said, the session failed with it, and the sends
   * it was handed kept for its next start.
   */
  keeperRefused: (error: KeeperRefused) => void;
  /**
   * What the session left running that can go on without its process, read
   * now; the answered call has it go on (kept-jobs.ts), for a process that is
   * ended next.
   */
  leaves?: () => Promise<() => Promise<void>>;
  /**
   * Which line of a sessiond ring the frame about to be emitted came from
   * (design §7): supplied by the supervisor, read by an adapter reading such
   * a ring. Absent where no ring is read (pi's host, which writes to no
   * keeper).
   *
   * The one producer is claude's `adopt`: its `stamp` runs one statement before
   * `custody.ingest`, and `ingest` emits its frame synchronously, so the stamp
   * lands on that frame and no other.
   */
  line?: (srcEpoch: string, srcSeq: number) => void;
  /**
   * The gate the session reaches its MCP servers through (mcp-gate.ts), on
   * the agent's gateway, with its own token: each fleet server with a
   * command, started at its first call, and each remote one and CawCo's
   * own, relayed with their headers. Its {@link workspace}'s, else its own
   * (an OpenCode location's folder's); a fenced session's, its own with no
   * folder, which reaches CawCo's server alone. Every session the
   * supervisor runs has one; a context built for anything else has none.
   */
  readonly mcpGate?: import("./mcp-gate").McpGate;
  /**
   * Another session made its folder (session-made.ts `isOthersFolder`): the
   * harness loads none of the config or instruction files there. One that
   * can't leave them out is never started in one (session.ts
   * `refuseOthersFolder`).
   */
  readonly othersFolder?: true;
  /**
   * Whether another session has work in this one's {@link workspace} now
   * (session.ts `#othersIn`): what nothing says whose it is there may be
   * that one's, so an end of this session's work there spares it
   * (boundary/work.ts `endSessionWork`). Absent in a harness's own host
   * process, which ends no workspace's work.
   */
  readonly othersInWorkspace?: () => boolean;
  /** The asks the hub holds open of a session taken back, by request id (core `RegisterAckPayload.parkedAsks`). */
  readonly parkedAsks?: readonly string[];
  /** Park a permission request; the supervisor forwards it and tracks the reply. */
  permission: (request: {
    requestId: string;
    toolName: string;
    input: Record<string, unknown>;
    /** The tool says it may destroy something, as the harness passes it on (core `PermissionRequestFrame.destructive`). */
    destructive?: true;
    /** What an "Always allow" would save for this call; absent where the harness can't remember it (core standing-grants.ts). */
    grants?: StandingGrant[];
    /** The harness's own updates that save {@link grants}, passed through whole (core `PermissionRequestFrame.suggestions`). */
    suggestions?: unknown[];
    requestKind?: "tool" | "question";
    /** The subagent of the session whose call it is, by the label it was started with (core `PermissionRequestFrame.subagent`). */
    subagent?: string;
    /** The tool call the ask gates: its `tool_use` id, which names its transcript row. */
    toolUseId?: string;
  }) => void;
  /**
   * A gate was answered elsewhere, or by the adapter's own policy; or, with
   * `cancelled`, withdrawn by the harness before anyone answered it (an
   * interrupt mid-ask). `answer` names who answered when the adapter knows
   * (Full Send, as the session entered it: core `FULL_SEND_ANSWER`).
   */
  permissionResolved?: (
    requestId: string,
    outcome?: "answered" | "cancelled",
    answer?: AskAnswer
  ) => void;
  /** Server-session work waits for durable hub storage of its address. */
  recordSessionAddress?: (sessionId: string) => Promise<void>;
  /**
   * The session's process was stopped because it can no longer be trusted
   * to run ({@link HeldProcessRefused}): its row and work item fail with the
   * reason, which the parent hears, even for a session this agent attached
   * to.
   */
  refused?: (error: HeldProcessRefused) => void;
  /**
   * The harness refused one send, `uuid`: that send failed, with the
   * harness's own words. The session goes on — this is never a session
   * failure ({@link failed}).
   */
  rejected: (uuid: string, error: unknown) => void;
  /** The harness's own session id, once the runtime names it. */
  session: (sessionId: string) => void;
  /** Delivered by the hub, held only by this session's MCP configuration/closures. */
  readonly sessionCredential?: string;
  /**
   * The workspace whose {@link boundary} this is, by id: a delegation
   * workspace's clone, or a place the spawn named (core
   * workspace-id.ts `place`). Absent with the boundary.
   */
  readonly workspace?: string;
}

/**
 * Control `K`'s handler in a harness: called with its own arguments (core
 * control-table.ts), answering what the table says it answers, so one that
 * answers anything else fails to type.
 */
type ControlHandler<K extends ControlName> = (
  ...args: ControlArgs<K>
) => Promise<ControlResult<K>>;

/** A handler for each of controls `K`, under its own name. */
export type ControlHandlers<K extends ControlName> = {
  readonly [P in K]: ControlHandler<P>;
};

/** The controls a harness or a session has a handler for, each under its own name ({@link runControl}). */
export type SomeControls = { readonly [P in ControlName]?: ControlHandler<P> };

/** A live session of harness `H`'s controls: one for each its traits list (core traits.ts `sessionControls`), and no other. */
export type SessionControls<H extends HarnessKind> = ControlHandlers<
  SessionControlOf<H>
>;

/** A command a session runs in the background, in a process of its own that prints to a file. */
export interface RunningCommand {
  command?: string;
  description: string;
  output: string;
  pid: number;
  /** Its start as its keeper is told it (core process-identity.ts `ProcessLineage.since`). */
  since: string;
  started: string;
  taskId: string;
}

/** What goes on without its session's process: a command, or what one left behind. */
export type Leaving =
  RunningCommand | { pid: number; since: string; started: string };

/** What ending a session's process now takes with it (kept-jobs.ts `takes`). */
export interface Takes {
  /** What it left running that can't go on without it, in words; undefined when nothing. */
  ends?: string;
  /** Of that, the processes its commands left behind, as its session is told each ended. */
  endsLeft: readonly EndedTask[];
  /** And the background tasks, by id: what its session is told ended. */
  endsTasks: string[];
  goesOn: readonly Leaving[];
  /** Its process, as the keeper holds it. */
  holder?: HeldProc;
  /** The session's own mark on what its shells start ({@link HarnessSession.shellMark}). */
  shellMark?: string;
}

/** One live session, owned by a harness. */
export interface HarnessSession {
  /** Called only after the supervisor has installed this handle. */
  attached: () => void;
  /** For a process taken back: the newest call its turn runs, begun before this agent was; undefined when none runs, or its harness can't say. */
  readonly callRunning?: () =>
    { id: string; input: unknown; name: string } | undefined;
  /**
   * Its controls ({@link CONTROL_INTERRUPT}, …), each mapped to the runtime
   * and run through {@link runControl}: one it has no handler for is
   * refused in core's `unknownControlWords`.
   */
  readonly controls: SomeControls;
  /** Hard teardown, used on drain/shutdown. */
  dispose: () => Promise<void>;
  /**
   * Ends the commands it runs in the background, as its work item has ended,
   * so that the end of none starts a turn. On a harness whose adapter starts
   * that turn; one whose own CLI does is not asked.
   */
  readonly endBackground?: () => Promise<void>;
  /**
   * What a move's stop is about to end with this process: of the background
   * tasks {@link heldForLater} counts, those `ids` names, each with the last
   * of its output, read before it ends, for the session to hear on the new
   * account.
   */
  endedForMove: (ids: readonly string[]) => Promise<MoveEnded>;
  readonly harness: HarnessKind;
  /**
   * For a move's stop: the work this process holds for later that a resume
   * on another account would not bring back (a background task it started:
   * a `command`), as the work a restart would cut is
   * counted for an update (core `RestartHold`). A move nobody needs yet waits
   * for it; one somebody does leaves running what can go on without this
   * process ({@link runsOn}). Empty when it holds none.
   */
  heldForLater: () => RestartHold[];
  /**
   * Since when what {@link heldForLater} counts has run, epoch ms: its oldest
   * background command's start as this daemon first heard of it. Undefined
   * when it holds none, or none whose start is known.
   */
  heldSince: () => number | undefined;
  /**
   * What stopping this session's processes now would lose, in words, beyond
   * what the supervisor sees for itself (a running turn, a parked ask): work
   * the runtime holds in its own process. Nothing when it holds nothing.
   * `forMove`: the stop is a move's, which relaunches it at once on another
   * account with its conversation (core `CarrySessionRequest.stop`): what
   * that resume brings back is not counted, and what it holds for later is
   * {@link heldForLater}'s to say.
   */
  holding: (forMove?: boolean) => string | undefined;
  /** Interrupt the current turn. */
  interrupt: () => Promise<void>;
  /** Its process loaded pi's extensions as it started, and keeps them (started-with.ts). */
  readonly loadsExtensions?: true;
  /**
   * Has the session's next shells read its credential from its file, on a
   * harness that tells each shell anew: one started on THE OLD WAY
   * (session-credential.ts) then needs no new process.
   */
  readonly nameCredentialFile?: () => void;
  /**
   * The supervisor stopped this session for failing the same way again and
   * again ({@link import("@cawco/core/session-messages").REPEATED_FAILURE}), in `words`: kept
   * in the session's own history, so a transcript read back says so as the
   * live one did. A runtime that starts no turn of its own between sends
   * cannot loop that way, and has none.
   */
  noteStopped: (words: string) => Promise<void>;
  /**
   * This process runs a version of its harness other than the machine's
   * (Claude: its initialize reply's `claude_code_version` against the
   * machine's `claude --version`), or holds rules that were taken away since
   * it started (claude-rules.ts `keptOf`): `words` say so once on its row, under
   * `uuid`, and the supervisor puts it to sleep as soon as it is at rest, so
   * its next start runs the machine's. Nothing while it runs the machine's,
   * while either version is not read yet, or while the machine's is below the
   * floor no session starts on (a sleep would leave it nothing to wake on).
   */
  outdated: () => Promise<{ uuid: string; words: string } | undefined>;
  /**
   * The process the session's commands run under: its CLI's (Claude Code,
   * pi's host) or its server's (OpenCode). Undefined while there is none
   * (agent left-running.ts).
   */
  processId: () => Promise<number | undefined>;
  /** Settle a parked permission by its `requestId`. */
  resolvePermission: (requestId: string, result: PermissionResult) => void;
  /**
   * Of the background tasks {@link heldForLater} counts, those that run in
   * a process of their own, below `pid` (this process), and print to a file
   * themselves: they go on when this one is ended outright ({@link stop}; agent kept-jobs.ts). Empty where the harness has none such.
   */
  runsOn: (pid: number) => Promise<RunningCommand[]>;
  /**
   * Push one user turn into the session's prompt stream. CawCo's quiet note
   * (core `isQuietNote`) is no turn: the supervisor hands one only to a
   * session at rest, on a harness that stores it (core descriptor.ts
   * `quietNotes`), which keeps it in the conversation for its next turn,
   * runs no model on it, never says busy for it, and says it read once it is
   * stored.
   */
  send: (message: SentMessage, extras: TurnExtras) => void;
  /** The runtime's own session id, once known. */
  sessionId: string | null;
  /**
   * The variable the harness's shell sets for every command, and sets for
   * nothing else it starts: how what a command left behind is told from an
   * MCP server's helper. Undefined where no such variable is known: then
   * whatever its process left behind counts as a command's.
   */
  readonly shellMark: string | undefined;
  /**
   * End the session gracefully: unblock, interrupt, let the turn settle,
   * close. `outright`: background tasks of it go on ({@link runsOn}), which
   * its process would end on its way out, or end with it, so it is ended at once; only
   * between turns, when nothing of the conversation is still to be written.
   */
  stop: (outright?: boolean) => Promise<void>;
  /**
   * The entry count of each table this session keeps for its own life, by
   * name: summed across live sessions into the agent's memory line
   * ({@link import("./memory").memoryLine}).
   */
  tables: () => Record<string, number>;
  /** Its process is handed the fleet's denied tools as they change (Claude Code); every other reads them as it starts (started-with.ts). */
  readonly takesDenials?: true;
  /**
   * A process taken over holds `message` unread, under `heldAs`: its words,
   * which this agent never had. Starts nothing. Absent on a harness that
   * names none unread as it is taken over.
   */
  readonly takeWords?: (
    heldAs: string,
    message: SentMessage,
    extras: TurnExtras
  ) => void;
  /**
   * Take back a parked permission (WITHDRAW_PERMISSION): the hub could show
   * it to nobody, or it waits on the person, who is not on this session's
   * chat. The call is refused, the model reads `message` as why, and the turn
   * goes on; recorded as withdrawn, never as the reader's dismissal.
   */
  withdrawPermission: (requestId: string, message: string) => void;
}

/**
 * Control `method` run by its handler in `controls` with its own arguments:
 * one with no handler there is refused in core's `unknownControlWords`, the
 * same refusal from every harness, so a read the harness can't answer comes
 * back as a refusal and never as no answer.
 */
export const runControl = <K extends ControlName>(
  controls: SomeControls,
  method: K,
  args: ControlArgs<K>
): Promise<ControlResult<K>> => {
  const handler: ControlHandler<K> | undefined = controls[method];
  return handler
    ? handler(...args)
    : Promise.reject(new Error(unknownControlWords(method)));
};

/**
 * What a harness cannot do, refused in its own words: an adapter's member
 * for an operation its harness has no way to run. Every member of
 * {@link Harness} and {@link HarnessSession} is required, so a harness that
 * lacks one says so here rather than leaving it out.
 */
class HarnessCannot extends Schema.TaggedError<HarnessCannot>()(
  "HarnessCannot",
  REFUSAL
) {
  constructor(message: string, options?: ErrorOptions) {
    super(refusal(message, options));
  }
}

/** A member that refuses, every time, with `why`. */
export const cannot = (why: string) => (): Promise<never> =>
  Promise.reject(new HarnessCannot(why));

/**
 * The carrier of a harness whose sessions keep no account dir to carry a
 * conversation between (its descriptor's `accountDir`): every request is
 * answered as failed, with `why`, and nothing moves.
 */
export const noCarry = (why: string): SessionCarry => ({
  carrySessions: (requests) =>
    Promise.resolve(
      Object.fromEntries(
        requests.map((request) => [
          request.instanceId,
          { state: "failed", error: why } as const,
        ])
      )
    ),
});

/**
 * What the sends handed to a session's process and not read yet keep it
 * from, in {@link HarnessSession.holding}'s words: stopping the process
 * before it reads them loses them. Nothing when it holds none.
 */
export const unreadSendsHeld = (
  unread: ReadonlySet<string>
): string | undefined =>
  unread.size > 0
    ? `it holds ${unread.size} send(s) it has not read yet`
    : undefined;

/**
 * How much of a session's stored conversation a read returns:
 *
 * - `chain`: what the model reads now (claude: its active chain, which
 *   begins at the last compaction);
 * - `whole`: every message the session ever stored, across compactions and
 *   abandoned branches, for readers that index the whole history rather
 *   than show it.
 *
 * What a transcript shows, the conversation as it was said, is read a window
 * at a time ({@link Harness.readTranscriptWindow}).
 */
export type TranscriptSpan = "chain" | "whole";

/**
 * What {@link SessionSupervisor.reattach} needs of a harness whose sessions are
 * children of a keeper. Claude and pi share custody; OpenCode owns its server
 * ({@link ServerCustody}).
 */
export interface SessiondAdoption {
  /**
   * Takes back the child `spec`'s session runs in. `spec` is the spawn the
   * hub sent for it, read by the same rules as a launch's, so the session
   * runs under every option it launched with (its mode, a fence, its
   * denials, its account).
   */
  adopt: (
    spec: SpawnPayload,
    ctx: HarnessContext,
    options: {
      /** The hub's mark as a seq in this child's ring; absent follows from `head`. */
      afterSeq?: number;
      /** The ring's last seq off the same welcome. */
      head: number;
      /** The hub never heard the session's turn end: what an adapter with no {@link lastEnd} says it by itself for. */
      turnOpen: boolean;
      /** {@link turnRunning}'s answer for this child. */
      turnRunning: boolean;
    }
  ) => Promise<HarnessSession>;
  candidates: () => Promise<{
    /**
     * What every keeper holds, the current keeper's first. `cwd` is what lets
     * a survivor the hub never named be adopted at all; `epoch` is its
     * keeper's per-boot epoch, and with its pid the space its seqs count in
     * (design §7).
     */
    procs: {
      procId: string;
      alive: boolean;
      cwd?: string;
      epoch: string;
      head: number;
      pid: number;
    }[];
  }>;
  /** The keepers there for custody to read, the current one first. */
  keepers: () => Promise<string[]>;
  /**
   * The last turn's end the child's ring holds up to `head`; none when it has
   * dropped it. Absent from an adapter that says its last turn's end again
   * from its harness's own record as it takes the child back (Codex).
   */
  lastEnd?: (instanceId: string, head: number) => Promise<RingEnd | undefined>;
  /** One keeper's word on this harness's children ({@link KeeperPool.read}): its listing of them, its end, or why it could not be read. */
  reading: (keeper: string) => Promise<KeeperReading>;
  /** Whether the child is mid-turn as its ring stands up to `head`; `sessionKey` its conversation, whose record says it when the ring no longer does. */
  turnRunning: (
    instanceId: string,
    head: number,
    sessionKey?: string
  ) => Promise<boolean>;
}

/** The sessions are children of a keeper (sessiond): each has a process of its own, and the agent takes it back. */
export interface KeeperCustody extends SessiondAdoption {
  readonly kind: "keeper";
}

/**
 * The sessions live in a server that outlives the agent. It holds many at
 * once, and proves no absence by not listing one: the agent asks it, never
 * reads its listing as an answer.
 */
export interface ServerCustody {
  /** Abort a server-held turn without adopting or waking its session. */
  abortSession: (sessionKey: string, dir: string) => Promise<boolean>;
  /** Authoritative server activity, when the runtime owns turns outside this daemon. */
  busyInstances: () => Promise<string[]>;
  readonly kind: "server";
  /**
   * Whether a server this adapter's sessions run in still runs, held by a
   * keeper or not (OpenCode's): its sessions, and any turn in them, outlived
   * the agent.
   */
  serversRunning: () => Promise<boolean>;
  /** Exact addresses retained by this adapter, never reconstructed by guessing. */
  sessionAddresses: () => import("@cawco/core/protocol").SessionAddress[];
  readonly sessionPresent: (
    sessionKey: string,
    dir: string
  ) => Promise<boolean>;
  /**
   * The sessions whose work runs inside the keeper's child `procId`: an
   * adapter whose sessions share one server process (OpenCode's) names those
   * that server holds now.
   */
  sessionsOn: (procId: string) => string[];
  /** Lifecycle guards read the supervisor's one machine recovery barrier. */
  readonly setCustodyReadiness: (read: () => boolean) => void;
  /**
   * The server's part in a stop: confirm the conversation's turn and
   * resources ended without adopting it (`key`; shared with another row, its
   * routing alone goes), or, for a row that named none, that no unclaimed
   * runner in `directory` remains. Throws when the row names no directory.
   * `waiting` hands the supervisor what it tells the hub: the end waits on
   * runners it could not claim.
   */
  stop: (request: ServerStopRequest) => Promise<ServerStop>;
  /** Complete post-stop reading; unknown server runners must remain untouched. */
  unclaimedRunners: (
    directory: string,
    claimed: readonly string[]
  ) => Promise<{ count: number; readStartedAt: number }>;
}

/** What a server-held stop needs of the supervisor. */
export interface ServerStopRequest {
  /** What the hub said other rows hold, the shared check's start. */
  claimed: readonly string[];
  directory: string | undefined;
  /** Nothing will reattach it (a stop's `forget`): what was kept to reattach it goes too. */
  forget: boolean;
  instanceId: string;
  /** The conversation it holds, when it named one. */
  key: string | null | undefined;
  /** A person's press of Stop, by its request, and when it reached this machine, ms; undefined for the hub's own next try. */
  press: { at: number; id: string } | undefined;
  /** Whether another of the supervisor's own rows holds conversation `key`. */
  sharedElsewhere: (key: string) => boolean;
  /** The sends the hub says were not read as it was stopped, by uuid: none is read later. */
  unread: readonly string[];
}

/** How a server-held stop ended: confirmed, or waiting on runners nobody claimed. */
export type ServerStop =
  | {
      ended: Extract<FramePayload, { kind: "stopped" }>["ended"];
      sharedConversation: boolean;
      waiting?: undefined;
    }
  | {
      ended?: undefined;
      sharedConversation?: undefined;
      waiting: string;
    };

/** A subagent's start or end, as one neutral frame says it. */
export interface SubagentChange {
  kind: "started" | "ended";
  taskId: string;
}

/**
 * What a carry of sessions between accounts asks of the supervisor that
 * carries them ({@link Harness.carrier}): the process it carries for a
 * session now, whether anything of the session runs here or is on its way,
 * and the drop of one whose process it ended or found gone.
 */
export interface CarryHost {
  /** Whether a reattach has claimed the session's child and is deciding it. */
  adopting: (instanceId: string) => boolean;
  /**
   * Why the session's process cannot be ended for a move now, in words:
   * what stopping it would lose that its resume on the new account does not
   * bring back. `later` when that is only work it holds for later. Nothing
   * when it is at rest.
   */
  awakeForMove: (
    instanceId: string,
    session: HarnessSession
  ) => Promise<{ why: string; unsure?: true; later?: true } | undefined>;
  /** The session is no longer carried: its process ended for the carry, or found gone. */
  drop: (
    instanceId: string,
    how: { why: "carried" | "exited"; ended: HarnessSession }
  ) => void;
  /** What `takes` says can go on without the session's process does from now, or this throws and none does (kept-jobs.ts). */
  keep: (instanceId: string, takes: Takes) => Promise<void>;
  /** Whether something sent to the session is still on its way. */
  queued: (instanceId: string) => boolean;
  /** The process carried for the session now. */
  running: (instanceId: string) => HarnessSession | undefined;
  /** What ending the session's process now takes with it, and what of that can go on (kept-jobs.ts). */
  takes: (instanceId: string, session: HarnessSession) => Promise<Takes>;
}

/**
 * A harness's own part in a move of a project's folder (folder-carry.ts):
 * how one session's stored conversation is filed again for its new folder
 * on this machine; what of it goes to another machine, each file or folder
 * under the name it goes by; how what arrived is filed where the harness
 * reads it there (`mine`: its part of what was received); and how the copy
 * left here once it was carried away is removed.
 */
export interface FolderCarry {
  drop: (one: FolderCarrySession) => Promise<void>;
  here: (one: FolderCarrySession, jobId: string) => Promise<void>;
  take: (one: FolderCarrySession, mine: string) => Promise<void>;
  tops: (one: FolderCarrySession, jobId: string) => Promise<TreeTop[]>;
}

/** A harness's carry of its sessions' conversations into the account directory each row is to say ({@link CONTROL_CARRY_SESSIONS}). */
export interface SessionCarry {
  carrySessions: (
    requests: CarrySessionRequest[]
  ) => Promise<Record<string, CarrySessionOutcome>>;
}

/** The facet a harness of kind `K` carries, per the traits table: a type error when the two disagree. */
type CustodyOf<K extends HarnessKind> = K extends KeeperHarnessKind
  ? KeeperCustody
  : ServerCustody;

/** What says where a start keeps its conversation ({@link Harness.startsIn}). */
export type StartAsk = Pick<
  SpawnPayload,
  "accountDir" | "cwd" | "homeLoginMove" | "resume" | "workspace"
>;

/** One harness adapter. Implemented per runtime; registered in `./harnesses`. */
export interface Harness<K extends HarnessKind = HarnessKind> {
  /**
   * The machine's provider accounts changed (one signed in, keyed, moved in
   * or forgotten): the harness takes the change into what it runs. Absent
   * from a harness that reads the accounts afresh on its own.
   */
  accountsChanged: () => Promise<void>;
  /** What `register` reports as this harness's auth, cached from {@link detect}. */
  auth: AuthState;
  /**
   * Whether its {@link auth}, {@link authReason} or {@link signInFaults} can
   * move between its reports, as its sessions run (pi's sign-in checked at a
   * spawn, OpenCode's server refusing or a provider refusing a turn): the
   * daemon sends a moved word on its next heartbeat.
   */
  readonly authMovesLive: boolean;
  /**
   * Why a session of this harness cannot start here, when the harness can
   * say, cached beside {@link auth}: pi's sign-in check failed, OpenCode's server refusing
   * to start ({@link HarnessReport.authReason}).
   */
  readonly authReason: string | undefined;
  readonly capabilities: HarnessCapabilities;
  /**
   * The carry of this harness's sessions between account directories, for
   * the supervisor `host` (its descriptor's `accountDir`, whose session data
   * lives in an account's directory). A harness whose sessions move with no
   * data of theirs refuses each request ({@link noCarry}).
   */
  carrier: (host: CarryHost) => SessionCarry;
  /**
   * `true` when {@link listSessions} reads the harness's servers' databases
   * on the stores thread (OpenCode's, multi-gigabyte on build-box). The
   * register carries only the catalogs read from plain files; this one
   * follows on a beat, so no register waits on that read.
   */
  readonly catalogFromServer: boolean;
  /** Its CLI on this machine, as the machine's capability probe reports it (capabilities.ts `probeCapabilities`). */
  readonly cli: HarnessCli;
  /** How it holds a session that outlives the agent ({@link HarnessTraits.custody}, which the table states and this type holds it to). */
  readonly custody: CustodyOf<K>;
  /**
   * Every file the harness keeps of a stored conversation deleted, found by
   * the conversation's own id, never by what a listing says of it. Done too
   * for one its store has none of; throws {@link StoreUnread} while that
   * store can't be read, so the caller asks again. `accountId`: the account
   * it is stored for, null for the machine's own; absent when the caller
   * can't say.
   */
  deleteSession: (
    sessionKey: string,
    dir?: string,
    accountId?: string | null
  ) => Promise<void>;
  /** What this machine can do with the harness — install, version, auth. */
  detect: () => Promise<MachineHarnessReport>;
  /** Its `detect` starts nothing, so a tool move re-reads it unasked (daemon.ts `reportTools`). */
  readonly detectStartsNothing: boolean;
  dispose: () => Promise<void>;
  /**
   * The fleet content this harness's own copy holds on disk now, hashed as the
   * hub hashes it. Absent from a harness that converges no content.
   */
  fleetHoldings: () => Promise<import("@cawco/core/fleet").FleetHoldings>;
  /**
   * Where this harness's fleet sync ({@link syncFleet}) writes: the dir every
   * file it writes or links for the fleet hangs from, as this process
   * resolves it (pi's `PI_CODING_AGENT_DIR`, OpenCode's `XDG_CONFIG_HOME`).
   * A converge's record keeps it, so a machine whose harness writes
   * elsewhere now converges every part once (fleet-converged.ts `homes`).
   * Every harness that has `syncFleet` has it.
   */
  fleetHome: () => string;
  /**
   * Each fleet hook as this harness's sessions run it: the hooks the harness
   * set and the places' files hold as they were last written
   * (fleet-harness-set.ts `hookStatesInSet`). A harness that runs the
   * fleet's hooks from that set has it; Claude Code, whose own converge
   * writes the set and reports what it handed out, does not. A converge of
   * the hooks reads it once every harness's converge has ended
   * (fleet-converger.ts `#syncFleet`), so it reads what Claude Code's wrote.
   */
  fleetHooks: () => Promise<
    Record<string, import("@cawco/core/fleet").FleetItemState>
  >;
  /** What the harness has of what cawco last put on it, without changing it. */
  fleetStatus: () => Promise<FleetSyncReport>;
  /**
   * How its stored conversations follow a project's folder that moved
   * (folder-carry.ts, core `CONTROL_FOLDER_SESSIONS_CARRY`).
   */
  readonly folderCarry: FolderCarry;
  /** The stored session under `sessionKey`; null when this harness keeps none under it. */
  getSessionInfo: (
    sessionKey: string,
    dir?: string
  ) => Promise<NeutralSessionInfo | null>;
  getSessionMessages: (
    sessionKey: string,
    dir?: string,
    tail?: number,
    span?: TranscriptSpan
  ) => Promise<SessionMessage[]>;
  /** A heal of a live session's fleet MCP servers reaches it ({@link CONTROL_MCP_FLEET_HEAL}). */
  readonly healsFleetMcp: boolean;
  /**
   * The hub restarted since this harness's live sessions connected to it:
   * whatever connection to the hub they hold that does not come back by
   * itself is made again. Absent for a harness whose connections do.
   */
  hubRestarted: () => Promise<void>;
  readonly kind: K;
  /** What a session is told of processes its commands left running, where the harness ends them itself (leak-watch.ts); core `leakWords.left` where it leaves them be. */
  readonly leftBehind?: typeof leakWords.left;
  /** The stored sessions this harness can resume. */
  listSessions: (dir?: string) => Promise<NeutralSessionInfo[]>;
  /** The machine-scoped controls this harness owns, each under its own name. */
  readonly machineControls: SomeControls;
  /**
   * Every provider the harness's own catalog names, by id and name: the
   * providers an account can be for through it. Absent from a harness with
   * no catalog of providers of its own.
   */
  providerList: () => Promise<{ id: string; name: string }[]>;
  /**
   * The session's messages, oldest first, over the {@link TranscriptSpan}
   * asked for (`chain` when none). `tail` keeps only the newest.
   */
  /**
   * A window of the session's conversation as it was said, what a
   * transcript shows: every turn across its compactions, each compaction
   * where it happened, no branch the conversation left. Reading one costs
   * the window, never the whole stored conversation (core `WindowAsk`).
   */
  readTranscriptWindow: (
    sessionKey: string,
    dir: string | undefined,
    ask: WindowAsk
  ) => Promise<TranscriptWindow>;
  /** Reopen surviving custody, or leave the instance sleeping if it is gone. */
  reattach: (
    spec: SpawnPayload,
    ctx: HarnessContext
  ) => Promise<HarnessSession | undefined>;
  /** A manual `/compact` replaces its process at rest ({@link COMPACT_RELAUNCH}). */
  readonly relaunchesOnManualCompact: boolean;
  renameSession: (
    sessionKey: string,
    title: string,
    dir?: string
  ) => Promise<void>;
  /**
   * What an agent restart would cut of this adapter's own work, now: the work
   * it runs in the agent's process, never its runtime's turns. Absent for an
   * adapter whose runtime holds all of it under the keeper.
   */
  restartHolds: () => import("@cawco/core/binary-updates").RestartHold[];
  /** The machine's own sign-ins their providers last refused, cached beside {@link auth} (OpenCode's, {@link HarnessReport.signInFaults}). */
  readonly signInFaults: SignInFault[];
  /** Start a session; resolves once the runtime handle is in place. */
  spawn: (spec: SpawnPayload, ctx: HarnessContext) => Promise<HarnessSession>;
  /**
   * A launch in workspace `workspace`, with `cwd` its directory: the folder
   * where the harness saves a tool result too large to hand the model, which
   * it tells the model to read, as that session's own (the boundary reads it,
   * `boundaryFor`), and the spawn as it is launched to keep its results
   * there. Absent for a harness that saves none.
   */
  spill: (
    spec: SpawnPayload,
    cwd: string,
    workspace: string
  ) => Promise<{ dir: string; spec: SpawnPayload }>;
  /**
   * Where a start as asked keeps its conversation: every start is refused
   * while it does not read (conversation-store.ts `refuseShut`), before
   * anything of it runs. Undefined where that is told only as it starts.
   */
  startsIn: (ask: StartAsk) => Promise<StartPlace | undefined>;
  /** What a stored session ran with, from this harness's own records (core `StoredRun`). */
  storedRun: (sessionKey: string, dir?: string) => Promise<StoredRun>;
  /** Each store the conversations `ran` were in, with those of it (conversation-store.ts `nameStores`). Undefined for Claude Code, whose own pass names them (claude-kept.ts). */
  storesOf: (
    ran: readonly RanConversation[]
  ) => Promise<NamedStore[] | undefined>;
  /** The subagent this frame starts or ends, for the pulse's count of a session's running subagents; which frames say so is the harness's. */
  subagentChange: (message: NeutralMessage) => SubagentChange | undefined;
  /**
   * Applies the parts `parts` of the hub's fleet config (fleet-parts.ts) to
   * this harness's own files, every other part left as its last converge
   * wrote it; reports per entry of those parts.
   */
  syncFleet: (
    config: PlacedFleetConfig,
    parts: ReadonlySet<FleetPart>
  ) => Promise<FleetSyncReport>;
  tagSession: (
    sessionKey: string,
    tag: string | null,
    dir?: string
  ) => Promise<void>;
  /** Its sessions run under the fleet's rows of Claude Code settings (core harness-config.ts): none starts where one of them isn't known (fleet-unopened.ts). */
  readonly takesSettingsRows: boolean;
}

/** A harness whose sessions are children of a keeper. */
export type KeeperHarness = Harness & { readonly custody: KeeperCustody };
/** A harness whose sessions live in a server that outlives the agent. */
export type ServerHarness = Harness & { readonly custody: ServerCustody };

export const isKeeperHarness = (adapter: Harness): adapter is KeeperHarness =>
  adapter.custody.kind === "keeper";
export const isServerHarness = (adapter: Harness): adapter is ServerHarness =>
  adapter.custody.kind === "server";
