/** Browser-neutral release policy and machine state consumed by API clients. */

import { unhandled } from "./unhandled";
import { unmanagedInstallWords } from "./words/unmanaged-installs";
import { updatesWords } from "./words/updates";

export interface BinaryUpdatePolicy {
  /** One setting for the whole fleet: a machine does not pick its own. */
  autoUpdate: boolean;
  channel: "stable" | "nightly";
}

/**
 * Where a machine stands. `waiting-sessions`: the new build's agent could not
 * speak to a session keeper that holds running children, so the whole update
 * waits for them to end (`heldChildren`), and `installedVersion` is still the
 * old one. A keeper of an earlier build that still holds sessions is no wait:
 * the keeper of the installed build runs beside it and takes every new
 * session at once (`retiringKeepers`). `waiting-for-hub`: a machine other
 * than the hub's own was told to install a build (a command, or auto-update)
 * whose wire protocol its hub does not speak yet, or its hub did not say
 * which it speaks, or the hub's own machine is still deciding the trial of
 * the build it runs (`hubWait`); the install stands, and goes ahead by itself
 * once the hub runs a build that overlaps it and has confirmed it. Nothing
 * failed. `unmanaged`: the machine takes no update by this route, for the
 * reason its `unmanaged` names ({@link UnmanagedReason}).
 */
export const BINARY_UPDATE_PHASES = [
  "none",
  "unmanaged",
  "available",
  "downloading",
  "ready",
  "waiting-sessions",
  "waiting-for-channel",
  "waiting-for-hub",
  "installing",
  "installed",
  "failed-rolled-back",
  "failed",
] as const;

export type BinaryUpdatePhase = (typeof BINARY_UPDATE_PHASES)[number];

/** How far a download of a build is, in bytes of its signed size. */
interface BinaryDownload {
  received: number;
  total: number;
}

/** The newest signed release of one channel, as the release host shows it. */
export interface ChannelRelease {
  notes: string;
  sequence: number;
  version: string;
}

/** What the hub knows of each channel; `null` where the release host has no release. */
export interface BinaryUpdateChannels {
  channels: {
    nightly: ChannelRelease | null;
    stable: ChannelRelease | null;
  };
  /** When the release host was asked, in milliseconds. */
  checkedAt: number;
}

/**
 * The last install or rollback that finished. It is the event a notice
 * announces, so nothing but the finish of an install or rollback sets it, and
 * the next one replaces it: the state's other writes carry it through
 * unchanged, and the session keeper moving to the build later is part of the
 * same update, not a new one. Whether a person has seen it is the hub's
 * record (`POST /api/notices/seen`, as `landed:<machineId>:<at>`), so one
 * acknowledgement holds for every tab and device.
 */
interface BinaryUpdateLanding {
  /** When it finished, in milliseconds: the landing's identity. */
  at: number;
  /** The landed build's release notes. */
  notes?: string;
  outcome: "installed" | "rolled-back";
  /** The build installed, or the build that failed and was rolled back. */
  version: string;
}

/**
 * Kinds of work a restart of the agent or the hub would cut. A turn is not one:
 * the session keeper runs it, and the next agent takes it over where it stands.
 *
 * - `custody`: the agent is still taking over the sessions the keeper holds.
 * - `starting`: a session start the agent is in the middle of.
 * - `image`: an image generation the agent is running.
 * - `workspace`: a delegate's workspace the agent is cutting or archiving.
 * - `command`: a command the hub asked the agent to run (a landing's git).
 * - `tool-call`: a tool call the agent relays to its hub.
 * - `hub-tool-call`: a CawCo tool call the hub is answering, from any machine.
 * - `write`: a message or an answer the agent is handing to a harness.
 * - `opencode`: an OpenCode server operation the agent runs (a config apply,
 *   a session opening, an MCP change, a handoff between server generations).
 * - `opencode-send`: messages the agent holds for OpenCode, not yet handed over.
 */
export type RestartHoldReason =
  | "custody"
  | "starting"
  | "image"
  | "workspace"
  | "command"
  | "tool-call"
  | "hub-tool-call"
  | "write"
  | "opencode"
  | "opencode-send";

/** One kind of work a restart would cut now, and what each piece is (a session, a call). */
export interface RestartHold {
  ids: string[];
  reason: RestartHoldReason;
}

/** What a restart would cut right now; ready when nothing. */
export interface RestartReadiness {
  holds: RestartHold[];
  ready: boolean;
}

/**
 * The header a machine's gateway sends each relayed tool call's key under
 * (agent mcp-oauth.ts), the same on every resend; the hub answers a key it
 * has taken with that call's first answer, never running it again (hub
 * tool-call-keys.ts). The IETF's name: "The `Idempotency-Key` HTTP request
 * header field carries this value"
 * (datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header,
 * draft 07, §2).
 */
export const TOOL_CALL_KEY_HEADER = "idempotency-key";

/**
 * Beside {@link TOOL_CALL_KEY_HEADER} on a call the gateway sends again so
 * long after it was made that the hub may have answered it and let its key
 * go: the hub answers it from what it holds of the key, and never takes the
 * key as a new call (hub tool-call-keys.ts).
 */
export const TOOL_CALL_AGAIN_HEADER = "cawco-call-again";

/**
 * Beside {@link TOOL_CALL_KEY_HEADER}: whether this is the first time the
 * call goes to the hub, or it went before with no answer. A hub that may not
 * know every key it took (an update undone, its keys not read) takes a key it
 * does not hold as a new call only on `first` (hub tool-call-keys.ts); a
 * gateway from before this header sends none, which says neither.
 */
export const TOOL_CALL_SENT_HEADER = "cawco-call-sent";
export type ToolCallSent = "again" | "first";

/**
 * The CawCo tools a restart can cut without losing work: the hub stores the
 * call before it runs and finishes it after a restart. `finish_item` stores
 * its submission and `landingSince` before its landing starts,
 * the hub reruns the landing when the machine's agent registers again, and the session is
 * told an outcome the cut call could no longer carry. `handoff` stores its
 * send in the same step that takes it and answers at once: the hub's send
 * queue carries the message from there, through any restart, so a peer's
 * message is never refused for one. `list_sessions` only reads, so a cut
 * one loses nothing, and every session's launch proves its credential with
 * it (the agent's `#installSessionCredential`): refused, it failed the start
 * of every session woken while the fence stood, and what it was sent with it.
 * A call to one of these holds no restart, and a fence lets it through.
 */
export const RESUMABLE_CAWCO_TOOLS: ReadonlySet<string> = new Set([
  "finish_item",
  "handoff",
  "list_sessions",
]);

/**
 * How long an update's fence waits for the work in flight to end, before
 * Install now installs anyway and auto-update tries again later. Ours: just
 * over the 30 s the agent gives a short CawCo tool call (`callDelegationTool`),
 * so every short call admitted before the fence has answered or timed out by
 * its end; the writes to a harness, session starts and OpenCode operations a
 * drain also waits on take seconds. Any longer and the fence, which refuses
 * every new tool call meanwhile, costs the sessions more than it saves them.
 */
export const UPDATE_DRAIN_MS = 45_000;

/**
 * How long auto-update's restart of the machine's services waits on the work
 * in flight it would cut ({@link RestartHoldReason}) before it cuts it.
 *
 * A COMMAND A SESSION LEFT RUNNING IS NEVER SUCH WORK, and no bound ends one:
 * the keeper runs it through the restart, as it runs a turn, and a move or a
 * continuation of its session leaves it running or waits for as long as it
 * does (hub account-carry.ts `moveRowsToAccount`, continuations.ts
 * `waitStep`). What a restart cuts is calls: a relayed tool call may be held
 * open for a day (hub restart-holds.ts), so without a bound one would keep
 * every update from the machine. Past the long ones (an image generation is
 * given 10 minutes, a delegate's workspace takes minutes); each one cut is
 * recorded (`cut`).
 */
export const RESTART_WAIT_CAP_MS = 30 * 60_000;

/**
 * Whether an auto-update that has waited since `since` on work its restart
 * would cut now cuts it (agent binary-update.ts `#drain`): never before
 * {@link RESTART_WAIT_CAP_MS}.
 */
export const waitedOut = (since: number, now = Date.now()): boolean =>
  now - since >= RESTART_WAIT_CAP_MS;

/**
 * How long an installed build has to become healthy, from the swap, before
 * it is rolled back (cli binary-apply.ts): 180 s. Ours: a build that starts
 * at all answers in seconds (the hub's first 200 on build-box's data is under a
 * second), and a migration moves the deadline for as long as it runs. The
 * hub reads a machine whose connection ended mid-install as on its way back
 * for this long, and its reconnect after it (handover.ts `agent-close`).
 */
export const UPDATE_TRIAL_MS = 180_000;

/**
 * How many trials of one build may end on the hub's silence before the
 * build is failed for good: 3. A rollback only the hub's silence decided
 * (a hub hung through the machine's trial) is no verdict on the build, so
 * auto-update takes the build up again on its first pass the hub answers
 * (agent binary-update.ts `#takeUp`, which runs only after the hub answered
 * for its settings and its offer). A build whose own agent hangs the hub
 * would be retried forever on that rule, each retry hanging the hub again:
 * the third such rollback in a row marks it failed as the build's own fault
 * does, until a person installs it. A rollback for the build's own fault
 * marks it failed at once, whatever came before.
 */
const HUB_SILENT_TRIALS = 3;

/**
 * Why a trial was rolled back, as the failed-version rule reads it: the
 * build's own fault (`own`), the hub's silence (`hub-silent`), or the hub's
 * silence after this machine slept during the trial (`slept`). A sleep is
 * no trial of the build: the network comes back after the wake, not with
 * it, so the hub's silence then says nothing of the build or of the hub.
 */
export type RollbackCause = "own" | "hub-silent" | "slept";

/** The failure a machine's state records: the build, its order, and how many trials of it the hub's silence ended. */
export type RecordedFailure = Pick<
  BinaryUpdateState,
  "failedSequence" | "failedVersion" | "hubSilentTrials"
>;

/**
 * What a rollback of `version` writes of it: failed, at its release
 * `sequence` (the order the updater installs by; absent only when its signed
 * manifest could not be read), and how many trials of it in a row the hub's
 * silence ended. A trial lost to sleep counts toward none: the build is taken
 * up again as after a silent one, and the count stays as it stood.
 */
export function rolledBack(
  before: RecordedFailure,
  failed: { sequence: number | undefined; version: string },
  cause: RollbackCause
): RecordedFailure {
  const { version, sequence } = failed;
  if (cause === "own") {
    return {
      failedVersion: version,
      failedSequence: sequence,
      hubSilentTrials: undefined,
    };
  }
  const earlier =
    before.failedVersion === version ? (before.hubSilentTrials ?? 0) : 0;
  return {
    failedVersion: version,
    failedSequence: sequence,
    hubSilentTrials: cause === "slept" ? earlier : earlier + 1,
  };
}

/**
 * What a confirmed install of the build at release `sequence` leaves of the
 * recorded failure. A failure stands only while its build is newer than every
 * build installed since, by release sequence, the order the updater installs
 * by (cli binary-apply.ts refuses a build not above the running one): an
 * update to a newer build that failed and rolled back, then a lower build
 * installed (a change of channel), still says it. A confirmed install at or
 * above the failed build's sequence (the failed build itself, retried and
 * healthy, among them) ends it, as does any confirmed install when the
 * failure's order is not known.
 */
export function failureAfterInstall(
  state: RecordedFailure,
  sequence: number
): RecordedFailure {
  return state.failedSequence !== undefined && state.failedSequence > sequence
    ? {
        failedVersion: state.failedVersion,
        failedSequence: state.failedSequence,
        hubSilentTrials: state.hubSilentTrials,
      }
    : {
        failedVersion: undefined,
        failedSequence: undefined,
        hubSilentTrials: undefined,
      };
}

/** Whether `version` failed and auto-update does not take it up again by itself ({@link HUB_SILENT_TRIALS}). */
export const failedForGood = (
  state: RecordedFailure,
  version: string
): boolean =>
  state.failedVersion === version &&
  (state.hubSilentTrials ?? HUB_SILENT_TRIALS) >= HUB_SILENT_TRIALS;

/**
 * How long a session's tool call is held through this machine's agent
 * restarting (agent mcp-resume.ts): behind the restart's fence, across the
 * process's end, until the next agent carries it on. The brief's bound
 * (2026-12-17: "Only a restart that outlasts a bounded wait fails the call").
 * Ours: the drain ({@link UPDATE_DRAIN_MS}) and an agent's start several
 * times over. It must stay under the hub's keep of a call's key (hub
 * tool-call-keys.ts, twice this), so a call the next agent sends again under
 * its key is answered from its first run, never run twice.
 */
export const RESTART_HOLD_MS = 5 * 60_000;

/**
 * What an agent of a build before the restart hold (agent restart.ts
 * `throughFence`) answered a request behind a raised fence: it was not
 * started. An agent of this build holds such work instead; the hub still
 * reads these words from a machine not yet updated.
 */
export const AGENT_RESTARTING =
  "The agent is restarting. This request was not started; retry it in a minute.";
/**
 * What a request the hub sends again answers when this agent's last process
 * was running it as it ended (agent request-record.ts): not run again, its
 * outcome unknown. The agent asked is back by then.
 */
export const AGENT_RESTARTED_MID_REQUEST =
  "This machine's agent restarted while it was running this request, so it was not run again and whether it finished is not known; look at what it does before asking again.";
export const HUB_RESTARTING =
  "The hub is restarting. This call was not started; call it again in a minute.";

/**
 * What `waiting-for-hub` waits for: the hub to run a build whose wire
 * protocol overlaps the offered one (`behind`), the hub to answer for its
 * protocol at all (`unanswered`, a hub mid-restart), or the trial of the
 * build the hub runs to be confirmed (`trial`): a hub that rolls back must
 * never leave its machines ahead of it on a protocol it does not speak.
 */
export type HubWait = "behind" | "unanswered" | "trial";

/**
 * Why a machine takes no update by this route (`unmanaged`): it runs from a
 * source checkout (`source`); it runs a release build with no installation
 * record beside it, so it was installed some other way (`elsewhere`); its
 * installation record does not read (`unreadable`, the state's `error`
 * says why); or its agent has reported no update state at all
 * (`unreported`: a build from before agents reported this, or one whose
 * updater stopped before it reported), which the hub says for it.
 */
export type UnmanagedReason =
  "source" | "elsewhere" | "unreadable" | "unreported";

/** What a machine that takes no update by this route says, by its reason. */
export const unmanagedWords = (
  reason: UnmanagedReason,
  error: string | undefined
): string => {
  switch (reason) {
    case "source":
      return unmanagedInstallWords.source;
    case "elsewhere":
      return unmanagedInstallWords.elsewhere;
    case "unreadable":
      return unmanagedInstallWords.unreadable(error ?? "");
    case "unreported":
      return unmanagedInstallWords.unreported;
    default:
      unhandled("unmanaged reason", reason);
  }
};

/** What a machine waiting for its hub (`waiting-for-hub`) says it waits for, by its `hubWait`. */
export const hubWaitWords = (version: string, wait: HubWait): string => {
  switch (wait) {
    case "behind":
      return updatesWords.waitsForHubToTake(version);
    case "unanswered":
      return updatesWords.waitsForHubToAnswer(version);
    case "trial":
      return updatesWords.waitsForHubTrial(version);
    default:
      unhandled("hub wait", wait);
  }
};

const counted = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

const HOLD_WORDS: Record<RestartHoldReason, (n: number) => string> = {
  custody: () => "the takeover of this machine's sessions",
  starting: (n) => counted(n, "session starting", "sessions starting"),
  image: (n) => counted(n, "image generation", "image generations"),
  workspace: (n) =>
    counted(
      n,
      "workspace being set up or archived",
      "workspaces being set up or archived"
    ),
  command: (n) => counted(n, "command running", "commands running"),
  "tool-call": (n) => counted(n, "tool call", "tool calls"),
  "hub-tool-call": (n) =>
    counted(n, "tool call at the hub", "tool calls at the hub"),
  write: (n) =>
    counted(n, "message being handed over", "messages being handed over"),
  opencode: (n) => counted(n, "OpenCode operation", "OpenCode operations"),
  "opencode-send": (n) =>
    counted(
      n,
      "session with messages not yet handed to OpenCode",
      "sessions with messages not yet handed to OpenCode"
    ),
};

/** Each hold in words, in order: `2 tool calls`, `1 image generation`. A kind a newer build names is still counted. */
export const holdPhrases = (holds: readonly RestartHold[]): string[] =>
  holds.map(({ reason, ids }) =>
    (
      HOLD_WORDS[reason] ??
      ((n: number) => counted(n, "piece of work", "pieces of work"))
    )(ids.length)
  );

/** What opens {@link waitingWords}: what follows it is the work in flight, in words. */
export const WORK_IN_FLIGHT = "waiting for work in flight to end: ";

/**
 * What a restart that waits says it waits for, an update's and an account
 * move's alike: `waiting for work in flight to end: 1 command running`.
 */
export const waitingWords = (holds: readonly RestartHold[]): string =>
  `${WORK_IN_FLIGHT}${holdPhrases(holds).join(", ")}`;

/** Every hold of `lists`, one entry per reason, each id once. */
export function mergeHolds(
  ...lists: (readonly RestartHold[])[]
): RestartHold[] {
  const grouped = new Map<RestartHoldReason, Set<string>>();
  for (const { reason, ids } of lists.flat()) {
    const known = grouped.get(reason) ?? new Set<string>();
    for (const id of ids) {
      known.add(id);
    }
    grouped.set(reason, known);
  }
  return [...grouped]
    .filter(([, ids]) => ids.size > 0)
    .map(([reason, ids]) => ({ reason, ids: [...ids] }));
}

/**
 * A process in a session keeper's unit that neither the keeper nor one of
 * its sessions runs: while one is there, the keeper is not stopped (agent
 * service-manager/keeper-job.ts), and the next look after it ends stops it.
 */
export interface KeptProcess {
  /** Its command line, from `/proc/<pid>/cmdline`. */
  command: string;
  pid: number;
}

/** A keeper of an earlier build still holding sessions while the current one takes every new start. */
export interface RetiringKeeper {
  /** Processes in its unit CawCo did not start, while they keep it from going: its hand-over finishes once they end. */
  kept?: KeptProcess[];
  /**
   * It is there and gave no welcome on the updater's last look: it is left
   * as it is, and `sessions` is what it held when it last answered (0 when
   * it never did).
   */
  notAnswering?: true;
  /** Its sessions, and any other process it holds (a workspace's boundary, an OpenCode server). */
  sessions: number;
  /** Its build. */
  version: string;
}

/** The parts of a build a service manager runs, each as it is asked after once its build was kept (cli crash-watch.ts). */
export const CRASH_PARTS = [
  "agent",
  "dashboard",
  "hub",
  "keeper",
  "preview",
] as const;
export type CrashPart = (typeof CRASH_PARTS)[number];

/**
 * Why a machine stays on a build one part of which keeps ending, instead of
 * going back to the one before: the update changed the hub's database, which
 * the build before can't open as it stands (`database`); the build before
 * doesn't speak to the rest of the fleet as it is now (`fleet`); or there is
 * none here (`none`).
 */
export type CrashStay = "database" | "fleet" | "none";

/** A build one part of which kept ending by itself after the build was kept (cli crash-watch.ts). */
export interface BuildCrash {
  /** When it was called, in milliseconds: the event a notice announces, as `crashed:<machineId>:<at>`. */
  at: number;
  /** How that part's last run ended: "exited with code 1". */
  how: string;
  part: CrashPart;
  /** Why the machine stays on it; absent once it went back to the build before. */
  stays?: CrashStay;
  version: string;
}

export interface BinaryUpdateState {
  availableVersion?: string;
  channel: BinaryUpdatePolicy["channel"];
  /**
   * The ids of the last Install now commands this machine acted on, oldest
   * first: one delivered again is answered and not acted on twice.
   */
  commands?: string[];
  /**
   * The build that kept crashing here after it was kept: the hub offers it to
   * no machine while one says so (hub binary-updates.ts), and the next build
   * kept here ends it.
   */
  crashed?: BuildCrash;
  /**
   * What the last install cut: the work in flight when it was applied anyway,
   * because a person pressed Install now or auto-update had waited its cap.
   * Kept until the next install.
   */
  cut?: RestartHold[];
  /**
   * How far this machine's download of `availableVersion` from its hub is,
   * while `downloading`; absent in every other phase.
   */
  download?: BinaryDownload;
  error?: string;
  /**
   * The release sequence of `failedVersion`, the order the updater installs
   * by; written with it, and absent when its signed manifest could not be read.
   */
  failedSequence?: number;
  /**
   * The build that failed to come up and was rolled back (or whose trial
   * ended undecided). Not retried by itself, unless `hubSilentTrials` says
   * its trials ended on the hub's silence ({@link failedForGood}). Ends when
   * a build at or above its sequence is confirmed ({@link failureAfterInstall}).
   */
  failedVersion?: string;
  /** Children a keeper the new build cannot speak to holds, while they are the reason for waiting (`waiting-sessions`). */
  heldChildren?: number;
  /** True on the machine that runs the hub. */
  hostsHub: boolean;
  /**
   * While `downloading`, and the hub still fetches the build from its
   * release host: how far the hub's own fetch is, which the machine waits
   * on. Absent in every other phase, and once the hub holds the build.
   */
  hubFetch?: BinaryDownload;
  /**
   * How many trials of `failedVersion` in a row were rolled back because
   * the hub gave no answer for this machine's row (cli binary-health.ts
   * `HealthProblem`), not for the build's own fault; absent when its last
   * rollback was the build's own. Written with `failedVersion`, always.
   */
  hubSilentTrials?: number;
  /** What `waiting-for-hub` waits for ({@link HubWait}). */
  hubWait?: HubWait;
  installedVersion: string;
  /** The build whose session keeper could not start; the keeper is not handed to it again by itself. */
  keeperFailedVersion?: string;
  /**
   * The last time the agent found a session keeper wedged (alive, socket
   * open, no welcome) and restarted it, or (`retiring`) removed it, which
   * ended every session it held. The event a notice announces, as
   * `keeper:<machineId>:<at>`; the next one replaces it.
   */
  keeperRestart?: {
    /** When the wedge was called, in milliseconds: the restart's identity. */
    at: number;
    /** Processes the keeper held, each a session or a helper, ended with it. */
    children: number;
    /** Where what the keeper was doing was saved, on that machine. */
    diagnostics: string;
    /** Dials in a row that got no welcome. */
    dials: number;
    /** The wedged keeper's pid. */
    pid: number;
    /** It was a retiring keeper (an earlier build's, after a handover), removed rather than restarted: no session starts on it again. */
    retiring?: true;
    /** From the first silent dial to the call. */
    silentForMs: number;
  };
  /** The last install or rollback that finished. */
  landed?: BinaryUpdateLanding;
  notes?: string;
  phase: BinaryUpdatePhase;
  /**
   * Keepers of earlier builds still holding sessions after a handover, each
   * with how many: every new session starts on the current keeper
   * (`sessiondVersion`), and each of these exits once the last session it
   * holds has ended or gone to sleep. Absent when there is none.
   */
  retiringKeepers?: RetiringKeeper[];
  /**
   * The current session keeper stopped answering, and the watchdog does not
   * restart it while its unit holds these processes CawCo did not start: no
   * session starts on the machine until they end, and the next look after
   * that restarts it. Absent while it answers.
   */
  sessiondKept?: KeptProcess[];
  /** The build of the current session keeper, the one every new session starts on: the `keeper` link. */
  sessiondVersion?: string;
  /**
   * The build whose trial no update helper could decide (cli binary-apply.ts
   * `endUndecided`), with `phase` `failed`: it may be the build that runs, its
   * health never confirmed, not rolled back, and not installed again by
   * itself (`failedVersion` names it too). Stays until a newer build is
   * taken up.
   */
  unconfirmedVersion?: string;
  /** Why the machine takes no update by this route, with `phase` `unmanaged`; absent in every other phase. */
  unmanaged?: UnmanagedReason;
  /** When anything in this state last changed. Not an identity for anything. */
  updatedAt: number;
  /** What `ready` waits for: the work in flight a restart would cut now. */
  waitingOn?: RestartHold[];
  /** When auto-update first waited on work in flight; it installs anyway once its cap has passed. */
  waitingSince?: number;
}
