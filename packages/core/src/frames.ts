/** Named frame shapes keep schema and generated-client names independent of union order. */

import type { AccountBorrowFrame } from "./accounts";
import type { BrowserAskFrame, ConnectAskFrame } from "./act-asks";
import type { ActionsFrame } from "./actions";
import type { ArtifactKind } from "./artifact-kinds";
import type { ArtifactNeedsFrame } from "./artifact-needs";
import type { AskAnswer, SourceFacts } from "./asks";
import type { AwayNote } from "./away-note";
import type {
  BrowserFrame,
  BrowserHandedBackFrame,
  BrowserListFrame,
  KeptSignInsFrame,
  ListedBrowser,
  PasskeyAdvertFrame,
  PasskeyQrFrame,
  PasskeyStatusFrame,
} from "./browser";
import type { CommandQueueFrame, CutCommand } from "./commands/controls";
import type {
  FleetConvergeFrame,
  FleetPlugin,
  FleetSkillMeta,
  FleetSyncReport,
  MarketplaceLink,
  MarketplaceRead,
} from "./fleet";
import type { FleetMcpServerView } from "./fleet-secrets";
import type { FleetWatchNoticesFrame } from "./fleet-watch";
import type { FolderMoveProgressFrame } from "./folder-move";
import type { GoneStore } from "./gone-store";
import type { HarnessKind } from "./harness/kinds";
import type { HubAuthFrame } from "./hub-auth";
import type { InstallsFrame } from "./install";
import type { MadeView } from "./linked";
import type { MoveJob, MoveProgressFrame, MovesFrame } from "./move";
import type { DeskAlertFrame, PersonFrame } from "./notifications";
import type { PermissionPresentation } from "./permission-presentation";
import type {
  PreviewDown,
  PreviewSource,
  PreviewUnavailable,
} from "./preview/protocol";
import type { PreviewSettings } from "./preview/routes";
import type { OffersWaitingFrame } from "./project-conversation";
import type { ProjectRow } from "./project-row";
import type { SuggestionsChangedFrame } from "./project-suggestions";
import type {
  BuildInfo,
  ContinuationJob,
  DelegateEvent,
  InstanceRow,
  MachineFacts,
  MachineInventory,
  MachineStatus,
  SessionPulse,
  StoredTranscript,
  Verb,
  WorkItemSummary,
} from "./protocol";
import type { FailureKind } from "./relaunch";
import type {
  ModeAsk,
  NeutralMessage,
  NeutralSessionInfo,
  SendRecord,
} from "./session-messages";
import type {
  StageCloneFrame,
  StageFrame,
  StageState,
  StagesFrame,
} from "./stage";
import type { StandingGrant } from "./standing-grants";
import type { RelayFrame, RelayJourneyFrame } from "./stream-relay";
import type { TailnetHttps, TailnetOrigin } from "./tailnet-https";
import type { AccountLimits, MachineGoLimits, UsageSpend } from "./usage/types";
import type { WorkspaceCutFrame } from "./workspace/controls";

interface FleetMcpFrame {
  kind: "fleet_mcp";
  servers: FleetMcpServerView[];
}

/**
 * Machine-originated: the machine's fleet report (what `fleetStatus`
 * answers), sent unasked when a harness's reading of a fleet MCP server moved
 * with no fleet change: a server OpenCode held failed connected when CawCo
 * started it again. The hub keeps it as `agents.fleet`, as it keeps a sync's.
 */
export interface FleetReportFrame {
  /** The generation whose converge has ended on the machine (core `FleetAck`). */
  convergedGeneration: number;
  /**
   * The generation of the fleet's desired state the converge that wrote it
   * reached: the fleet MCP changes the deltas up to it carried are the
   * sessions' to take now. Null for a report read again unasked, which
   * landed no delta.
   */
  generation: number | null;
  instanceId?: undefined;
  kind: "fleet_report";
  report: FleetSyncReport;
}

export interface PreviewFrame {
  /**
   * The artifact the session's panel shows (Projects spec §5.10), with its
   * title, the head's name, and its ask, the head's line under it, from the
   * first frame, while its page is still on its way. `name` is its slug,
   * never shown; no ask on one made before asks were kept.
   */
  artifact: {
    ask?: string;
    id: string;
    kind: ArtifactKind;
    name: string;
    title: string;
  };
  /**
   * Every artifact the session holds, by id, newest first: republished when
   * one is removed, so a panel's open list drops it at once.
   */
  artifacts?: string[];
  /** A design graph the hub draws itself, from the build of this key (stage-build.ts `BuiltCanvas`): nothing on its machine is waited on. Absent for one only its live stage draws, and for any other kind. */
  graph?: string;
  instanceId: string;
  kind: "preview";
  /**
   * Host mode's whole origin for the session (`scheme://name[:port]` from
   * the fleet's pattern, whose scheme is how those names are served, not how
   * the client reached the hub), beside `port` ({@link PreviewAddress}).
   */
  origin?: string;
  /**
   * The session's own preview port, listened on in either mode: a client
   * that reached the hub by any address but one under host mode's domain
   * loads the preview from it ({@link previewRoute}).
   */
  port?: number;
  /**
   * The project whose origin serves what the panel shows: a project's page
   * (Projects spec §5.8), served on its project's origin alone, at
   * `/__cawco/page/<artifact id>/` there ({@link projectPagePlace}). Then
   * `port`, `origin` and `tailnet` are that origin's. Absent for
   * anything served on the session's own origin.
   */
  project?: string;
  /** Identifies one successful open, including a rebuild of the same source. */
  revision: string;
  /**
   * Identifies the show: new with each show of an artifact (artifact_show,
   * artifact_create, the person's own open), kept while that show is only
   * published anew at a new `revision` (an update's re-show, the preview
   * mode set again). A tab's Close holds until it moves (dashboard
   * preview/closed-here.ts).
   */
  show: string;
  source?: PreviewSource;
  /**
   * A sheet's stage, or a workspace preview's server (`serve`), as its doc
   * keeps it (`meta.stage`), the frame published
   * again at the same revision on each change: for a panel that holds no doc
   * of its own (the app's), as the dashboard's pane reads it from the doc.
   */
  stage?: StageState;
  state: "open" | "closed";
  /** The session's origin on the tailnet name while the hub serves HTTPS there ({@link PreviewAddress}). */
  tailnet?: TailnetOrigin;
  /**
   * Why the hub knows what it shows can't be shown now (hub
   * preview-unavailable.ts): the pane draws it and loads no frame. Absent
   * while the hub knows nothing in its way; the frame is published again,
   * at the same revision, as that moves (its machine away or back, its
   * workspace retired or cut again, its files moved in or lost).
   */
  unavailable?: PreviewUnavailable;
}

/**
 * Everything that tab reads of its session, whole, on open and again on
 * every change of it.
 */
/** An open question on an artifact's elements, as its ask parks (core asks.ts, its `on`). */
export interface ArtifactQuestionFrame {
  input: Record<string, unknown>;
  instanceId: string;
  raisedAt?: number;
  requestId: string;
}

export interface ArtifactSessionFrame {
  /**
   * The session's open browser ask for the browser its panel shows (its
   * artifact or its key), whole as it parks and gone as it settles: the tab
   * alone carries its reason. Null while none is open.
   */
  ask: { browserAsk: BrowserAskFrame; requestId: string } | null;
  /**
   * The browser the session's panel shows, as the hub lists it, whole on
   * each change of it: null while the panel shows no browser, or its machine
   * has reported none for that key.
   */
  browser: ListedBrowser | null;
  /** The session that made the tab's artifact, which the tab follows: named by the hub, as the tab's socket names only the artifact. */
  instanceId: string;
  /** Every machine of the fleet: the session's own is named in the pane's states, and a page's place picker offers the online ones. */
  machines: {
    hostname: string;
    machineId: string;
    online: boolean;
    os: string;
  }[];
  /** The session's panel, open; null while it shows nothing. */
  preview: PreviewFrame | null;
  /**
   * The open questions agents ask on the tab's artifact's elements (core
   * element-asks.ts, `artifact_ask`), each as its ask parks: answered from
   * the tab by the person's press (core artifact-session.ts `ARTIFACT_ANSWER`).
   */
  questions: ArtifactQuestionFrame[];
  /** The session's row; null once the hub lists it no more. */
  session: {
    cwd: string;
    id: string;
    machineId: string;
    projectId: string | null;
    title: string | null;
  } | null;
  type: "artifact.session";
  /** The session is in a turn, its delegates' included: a pin its last send carried shows it live. */
  working: boolean;
}

interface MessageFrame {
  harness: HarnessKind;
  instanceId: string;
  keepAlive?: true;
  kind: "frame";
  message: NeutralMessage;
}

interface SendFrame {
  instanceId: string;
  keepAlive?: true;
  /** Hub-originated: a send's record, as it stands after its latest change. */
  kind: "send";
  record: SendRecord;
}

/**
 * Daemon-originated: a send the machine was handed and no process took: it
 * found no live process for its session, or the process it was handed to went
 * away (slept, exited, failed, relaunched, refused by the session keeper)
 * before reading it. Whole, as it was sent, under the hand-off it was given
 * (`SendPayload.delivery`); the hub owes it to the session's next process.
 */
interface HeldSendFrame {
  instanceId: string;
  kind: "held_send";
  send: import("./protocol").SendPayload;
}

/**
 * Daemon-originated: a send handed over again that its session has taken
 * already (agent taken-sends.ts). No turn started on it; its record is read,
 * and no turn follows that read.
 */
interface TakenSendFrame {
  /**
   * The process that took it is gone, and the session's was started again
   * since: whether the session still has it, its conversation says. Absent
   * while the process that took it runs.
   */
  cut?: true;
  instanceId: string;
  kind: "taken_send";
  uuid: string;
}

interface RejectedFrame {
  error: string;
  instanceId: string;
  /** Daemon-originated: one send did not go; its record fails and the session goes on. */
  kind: "rejected";
  uuid: string;
}

/** One keyed collection's changes: each entry that moved, whole, and the keys that went. */
export interface BoardKeyed<Entry> {
  removed: string[];
  upserts: Entry[];
}

/**
 * Hub-originated: Recent's stored transcripts by key, a row by its id and a
 * transcript by `machineId:sessionId`. `whole`: the list whole, the first on
 * every socket, and whatever a page held before and this leaves out is
 * gone; else only what moved, sent when something did.
 */
export interface StoredFrame {
  instanceId?: undefined;
  kind: "stored";
  rows: BoardKeyed<InstanceRow>;
  transcripts: BoardKeyed<StoredTranscript>;
  whole: boolean;
}

/**
 * What moved on the board, by collection. Each collection is keyed: a
 * session by its id, a machine's facts, status and inventory each by the
 * machine's id. The small lists beside them travel whole when they move.
 * A collection or list absent did not move.
 */
export interface BoardChanges {
  continuations?: ContinuationJob[];
  /**
   * The ids sessions had before the hub folded each one's continuations
   * into it (a continuation anything but the person's own Continue asked
   * for, and those of hubs before migration 0128): former id → its id now,
   * whole. A tab or link that names a former id is that session.
   */
  formerIds?: Record<string, string>;
  handoffs?: Record<string, { from: string; at: number }>;
  /** What each machine has installed and reports, by machine. */
  inventories?: BoardKeyed<MachineInventory>;
  /** Each machine's live status, by machine. */
  machineStatus?: BoardKeyed<MachineStatus>;
  /** Each machine's facts, by machine. */
  machines?: BoardKeyed<MachineFacts>;
  /**
   * The hub's notices record, when it found it damaged at start: notices
   * are off and `noticesSeen` is not a record of anything until it is reset
   * (hub notices.ts). Null when the record reads whole.
   */
  noticesDamaged?: import("./protocol").DamagedHubRecord | null;
  /** The notice ids a person acknowledged, on any tab or device (hub notices.ts). */
  noticesSeen?: string[];
  /**
   * The fleet's preview mode (Settings › Previews): a switch moves every
   * preview origin, so a decision page loaded before it loads again, its
   * embeds at their new origins.
   */
  previewSettings?: PreviewSettings;
  previews?: PreviewFrame[];
  /** The sessions the board lists, by id. */
  sessions?: BoardKeyed<InstanceRow>;
}

/**
 * Hub-originated: the first frame on every socket, reconnects included. With
 * no `since` it is the board whole: every collection and list present, and
 * whatever a page held before and this leaves out is gone. With `since` it
 * answers a page that named the board it holds (its run and version, on its
 * socket's address): only what moved after that version, as a `board` frame
 * carries it. `kind` and `protocol` hold across every wire version, so a
 * page built for an older one finds its way out through them.
 */
interface InstancesFrame extends BoardChanges {
  hubBuild: BuildInfo;
  /**
   * This hub's run, one value per hub start: the numbering every stream on
   * this socket counts in, and the board's versions too. A newest transcript
   * page names the run its `seq` came from (`TranscriptPage.hubRun`); a page
   * of this run resumes its stream here from that `seq`, and one of another
   * run is read again.
   */
  hubRun: string;
  kind: "instances";
  /** Every project move the hub is carrying; each change after this arrives on the `moves` frame. */
  moves: MoveJob[];
  protocol: number;
  /** Each session's pulse now, whole: each change after arrives on its `pulse` frame. */
  pulses: Record<string, SessionPulse>;
  /** The version of the board the page held; absent when this is the board whole. */
  since?: number;
  /** The board's version this frame brings the page to. */
  version: number;
}

/** Hub-originated: what moved on the board since the frame before, and the version it is at now. */
interface BoardFrame extends BoardChanges {
  kind: "board";
  version: number;
}

export interface PermissionRequestFrame {
  /** The hub's own ask this frame stands for (core asks.ts), absent on a session process's own prompt. */
  askId?: string;
  /** A browser ask's browser, reason and origin; absent on every other ask. */
  browserAsk?: BrowserAskFrame;
  /** A connect ask's server, reason, address and access; absent on every other ask. */
  connectAsk?: ConnectAskFrame;
  /**
   * The tool the call uses says of itself that it may destroy something (its
   * MCP `destructiveHint: true`), told by the harness that asks or by the
   * hub for a connection's tool. Never CawCo's own reading of a call: absent
   * where nobody said so.
   */
  destructive?: true;
  /**
   * What "Always allow" would save for this very call, as the session's
   * adapter reads its harness's own offer: the card says every one of them
   * and offers the button only with one (core standing-grants.ts).
   */
  grants?: StandingGrant[];
  harness: HarnessKind;
  input: Record<string, unknown>;
  instanceId: string;
  kind: "permission_request";
  /**
   * The session whose conversation made this ask, when the ask is not
   * parked on that session's own row (a delegate type proposal, parked
   * under its own id on machine "hub"). The ask is drawn and answered
   * in that session's pane, at `toolUseId`, as its own asks are.
   */
  originInstanceId?: string;
  /**
   * What the ask says on every surface, read once by the hub as it parks it
   * (permission-presentation.ts): the daemon's leg does not carry it, and the
   * hub fills it before anything else reads the frame.
   */
  presentation: PermissionPresentation;
  /** The launch that raised this request; daemon replays retain it verbatim. */
  processGeneration?: string;
  /** When the hub first parked this ask, ms epoch. Absent only on the daemon-to-hub leg. */
  raisedAt?: number;
  requestId: string;
  /** `tool` for a permission, `question` for an AskUserQuestion-shaped prompt. */
  requestKind?: "tool" | "question";
  /** `parent` when the ask is left to the session's parent, not the person. */
  routedTo?: "parent";
  /** Where an install the ask proposes fetches from (hub source-facts.ts). */
  sourceFacts?: SourceFacts;
  /** The step of the asking session's plan it was asked at, by id (core plan.ts `stepAt`), stamped by the hub; absent when it was at work on none. */
  step?: string;
  /** The subagent of the session whose call this is, by the label it was started with; absent when the call is the session's own. */
  subagent?: string;
  /**
   * The harness's own updates that save {@link grants} (Claude's
   * `PermissionUpdate[]`), held as the provider's: passed through whole and
   * handed back with an "Always allow". Absent where a word is enough
   * (`PermissionResult.remember`).
   */
  suggestions?: unknown[];
  toolName: string;
  /** The tool call the ask gates, as its transcript message names it. */
  toolUseId?: string;
}

/** A parked ask as the hub holds it and every screen reads it (`/api/pending`): an `Envelope` whose payload is its permission request. */
export interface ParkedAsk {
  instanceId?: string;
  machineId: string;
  payload: ParkedRequest;
  requestId?: string;
  verb: Verb;
}

/**
 * A permission request as a daemon sends it to the hub: what the hub stamps
 * as it parks the ask (`presentation`, `raisedAt`) is not on it yet.
 */
export type DaemonPermissionRequestFrame = Omit<
  PermissionRequestFrame,
  "presentation" | "raisedAt"
>;

/**
 * An ask as it comes to be parked (hub pending.ts `remember`): a session
 * process's prompt, which says nothing of what the hub stamps on it as it
 * parks it (`presentation`, `raisedAt`), or one the hub raises itself,
 * which may carry its own first stamp.
 */
export interface ArrivingAsk extends Omit<ParkedAsk, "payload"> {
  payload: DaemonPermissionRequestFrame &
    HubAskFields &
    Partial<Pick<PermissionRequestFrame, "presentation" | "raisedAt">>;
}

/** A parked ask's permission request, and what an ask the hub raised itself carries beside it ({@link HubAskFields}). */
interface ParkedRequest extends PermissionRequestFrame, HubAskFields {}

/**
 * What an ask the hub raises itself carries beside its frame: read as it is
 * presented, and kept with it once parked, for whatever reads the ask again
 * (a move's settling at the hub's start, a delegate's wait on it). An ask
 * parked before the ask kept them reads as a plain one: none of them is
 * guessed for it.
 */
interface HubAskFields {
  /** A design-system proposal's id (hub design-system.ts). */
  designProposal?: string;
  /** A project move's approval: its job, and the git terms of what it runs (hub moves.ts). */
  move?: { details: string[]; jobId: string };
  /** The project a proposal is for. */
  projectId?: string;
  /** Who made a proposal, in the card's words. */
  proposer?: string;
  /** A delegate type proposal's id (hub type-proposals.ts). */
  typeProposal?: string;
}

interface PermissionSettledFrame {
  /** What won, and where, when the ask was answered (`outcome: answered`) and the hub knows. */
  answer?: AskAnswer;
  /** Off the person's list while what it asks about is changed (core changing.ts), nobody having answered: it is parked again as the change ends, under the same id, and what they had typed in it is kept. */
  changing?: true;
  instanceId: string;
  /** An ask is over, whoever settled it; every client removes its parked card. */
  kind: "permission_settled";
  outcome?: "answered" | "cancelled";
  /**
   * A cancelled ask's process ended with it open: nobody answered it, and the
   * hub keeps a permission prompt for the session's next process (hub asks.ts
   * `keep`) instead of taking it off every screen.
   */
  processEnded?: boolean;
  processGeneration?: string;
  /**
   * Why a cancelled ask went unanswered, when the hub could say: it could not
   * show it at all (an ask from a session or launch it holds no live row for).
   * Such an ask was never parked on any screen, so this frame is the only
   * word a transcript gets of it.
   */
  reason?: string;
  requestId: string;
  /** The asking tool, for the line a screen writes about an ask it never held. */
  toolName?: string;
}

interface UsageFrame {
  /** Every Antigravity account's own limits; absent from an older hub. */
  antigravity?: AccountLimits[];
  /** Hub-originated: every Claude account's own limits, every machine's Go plan, and the fleet's spend. */
  claude: AccountLimits[];
  kind: "usage";
  openCodeGo: MachineGoLimits[];
  spend: UsageSpend;
}

interface StoppedFrame {
  discard: boolean;
  /** Positive server-session receipt; absent receipts cannot confirm OpenCode. */
  ended?: {
    harness: HarnessKind;
    sessionId?: string;
    resourcesClosed: true;
    reason?: string;
  };
  instanceId: string;
  /** Authoritative daemon confirmation, never merely delivery of a stop request. */
  kind: "stopped";
}

export interface AsleepFrame {
  /**
   * Its process died while the daemon ran it, and nothing of the daemon's
   * stopped it: on a signal (an OOM kill, a sessiond restart, a stray
   * `kill`), or with none, by itself under its turn (an OpenCode server that
   * crashed); `error` says how. The hub starts it again with the turn it
   * cut, unless it died so right after the last such start.
   */
  died?: { cut?: CutCommand[]; error: string; signal?: string };
  instanceId: string;
  /** The daemon stopped an at-rest session's processes, or one ended of its own accord; its next message wakes it. */
  kind: "asleep";
}

interface RecoveryUnavailableFrame {
  instanceId: string;
  /** Recovery found no live handle; stored conversations remain resumable. */
  kind: "recovery_unavailable";
  reason: string;
}

/**
 * A machine's stored transcripts moved (agent catalog-index.ts): each one
 * written or added since the last such frame, as the machine's listing reads
 * it now, and each one removed or no longer a session. The hub keeps them in
 * its copy of the machine's catalog (hub views/catalogs.ts): a move never
 * costs a listing of the whole machine.
 */
export interface CatalogMovedFrame {
  instanceId?: undefined;
  kind: "catalog_moved";
  moved: NeutralSessionInfo[];
  /** Harness session ids. */
  removed: string[];
}

/** A harness whose `listSessions` did not answer within its bound: left out of the listing, not read as having none. */
export interface HarnessUnanswered {
  /** The milliseconds it was given. */
  after: number;
  harness: HarnessKind;
}

/** A harness whose `listSessions` refused (threw): left out of the listing with its error, not read as having none. */
export interface HarnessFailed {
  error: string;
  harness: HarnessKind;
}

/**
 * Why a machine's agent refused a control call or an `fs` request, typed
 * where it refused it: `not-running`, the agent runs no process for the
 * session (a session asleep, ended, or not this machine's); `missing`, the
 * path an `fs` request names is not there (its error's `ENOENT`);
 * `commit-gone`, a workspace's cut again found `origin` no longer holds the
 * commit it retired on (core workspace/controls.ts `CutCommitGone`);
 * `page-moved`, a sign-in's page opened on another origin in the browser of
 * those who keep it (core browser.ts `SignInPageMoved`);
 * `store-unread`, a harness's stored conversations can't be read now, so
 * whether one is among them can't be said (agent conversation-store.ts), and
 * `store` is the one that is not there, where that is why;
 * `unknown`, any other refusal, its message as it was said.
 */
export type ControlRefusal =
  | { kind: "not-running"; message: string }
  | { kind: "missing"; message: string }
  | { kind: "commit-gone"; message: string }
  | { kind: "page-moved"; landed: string | null; message: string }
  | { kind: "store-unread"; message: string; store: GoneStore | null }
  | {
      kind: "unknown";
      message: string;
      /** It needs a folder that is not there now, as when its disk is away (agent start-folder.ts `PlaceAway`): asked again once that is back, it may go. Absent from an earlier agent. */
      away?: true;
      /** The agent ended while it ran the request, and it was not run again: `asked` to, by a restart or an update, or by `itself`, which the request may have caused. Absent from an earlier agent. */
      agentEnded?: "asked" | "itself";
      /** A workspace's cut refused for what waiting never changes (core workspace/controls.ts `CutNever`): it is not asked again by itself. Absent from an earlier agent, whose every refusal is taken for one that passes. */
      final?: true;
      /** A preview's start the machine refused: the hop that is down (core preview/protocol.ts `PreviewStartDown`). A daemon from before it said one says it in its words alone (preview proxy.ts `startRefused`). */
      down?: PreviewDown;
    };

export interface ControlResultFrame {
  /** A refusal's words, as said; {@link refusal} is what a reader decides on. */
  error?: string;
  /** `listSessions` only, and only when some harness's listing threw: those harnesses, whose sessions `result` leaves out. */
  failed?: HarnessFailed[];
  instanceId?: string;
  /** No `instanceId` when the call it answers was machine-scoped. */
  kind: "control_result";
  /**
   * The hub's word on a request a dashboard asked that its machine's beats
   * stopped naming before it answered (hub machine-calls.ts
   * `watchForwarded`): no answer came, `after` ms in. `error` says it in
   * words for a page that reads only those.
   */
  lapsed?: { after: number; reason: "timeout" | "dead" };
  ok: boolean;
  /** Why the machine's agent refused the call, typed; absent on an answer, and on a refusal the hub made itself. */
  refusal?: ControlRefusal;
  requestId: string;
  result?: unknown;
  /** `listSessions` only, and only when some harness did not list in time: those harnesses, whose sessions `result` leaves out. */
  unanswered?: HarnessUnanswered[];
}

interface ErrorFrame {
  /** Sent by agents from before a refused stop's `message` was said on its row; nothing reads it. */
  endReason?: string;
  instanceId?: string;
  /** Hub-originated routing failures (e.g. target machine offline). */
  kind: "error";
  /** A failed session's typed kind, when what failed typed it (core `KindedError`); `message` is its words. */
  lastErrorKind?: FailureKind;
  message: string;
  /** A start that found no permission mode to start its session on: the page asks for one (core `ModeAsk`); `message` is never shown where this is read. */
  modeAsk?: ModeAsk;
  requestId?: string;
  /** A start (`verb` spawn) that failed before it replaced the process its session already runs: that process goes on, and takes what the session is sent. */
  running?: true;
  verb?: Verb;
}

interface SessionAddressFrame {
  instanceId: string;
  kind: "session_address";
  processGeneration: string;
  sessionId: string;
}

interface ScratchWorktreeFrame {
  instanceId: string;
  kind: "scratch_worktree";
  processGeneration: string;
  worktree: import("./protocol").ScratchWorktree;
}

/** Daemon-originated: where a session the hub had no word of works, as its machine read it (core `SessionWorkplace`). */
interface SessionWorkplaceFrame {
  instanceId: string;
  kind: "session_workplace";
  processGeneration: string;
  workplace: import("./workspace/controls").SessionWorkplace;
}

interface PulseFrame {
  instanceId: string;
  /** Daemon-originated: a session's coarse now-state, throttled to about once per second. */
  kind: "pulse";
  pulse: SessionPulse;
}

interface WorkItemFrame {
  instanceId: string;
  item: WorkItemSummary;
  /** Hub-originated: a delegate work item's state; `instanceId` is its parent's. */
  kind: "work_item";
}

/**
 * What made the hub offer to make a plain session a project (project-offers.ts);
 * `caw` when nothing did: Caw proposed it in conversation and you said yes.
 * `plan` is only on offers made before a plan's steps were a project's
 * tasks and to-dos, which a plain session has none of.
 */
export type ProjectOfferReason = "delegates" | "days" | "plan" | "repo" | "caw";

/** "Make this a project": offered once, on a plain session that outgrew itself. */
export interface ProjectOfferSummary {
  instanceId: string;
  /** One sentence naming why, ending in the question. */
  line: string;
  offeredAt: number;
  reason: ProjectOfferReason;
}

// What "Create project" on an offer did (hub project-offers.ts): the
// project, and the sessions moved into it. `AcceptResult` is
// the OpenAPI schema's name, which the app's client is generated from, and
// a doc comment here would become that schema's description.
export interface AcceptResult {
  /** A new project's conversation, which sets it up; none when the folder joined one, or it could not start. */
  conversation?: string;
  /** True when the session's folder joined a project that already had its repository. */
  joined: boolean;
  project: { id: string; name: string };
  /** The sessions moved into it: this one, then its delegates. */
  sessions: string[];
}

/** What "Create project" on an offer did, as the dashboard names it. */
export type ProjectOfferAccepted = AcceptResult;

interface ProjectOfferFrame {
  instanceId: string;
  /** Hub-originated: the session's standing offer, or null once it was answered. */
  kind: "project_offer";
  offer: ProjectOfferSummary | null;
}

/**
 * Hub-originated: every standing offer, whole, as `GET /api/project-offers`
 * answers it, sent once as a dashboard's socket opens (dashboard-greeting.ts
 * `shellNow`); each `project_offer` frame after moves one.
 */
interface ProjectOffersFrame {
  instanceId?: undefined;
  kind: "project_offers";
  offers: ProjectOfferSummary[];
}

interface AwayNoteFrame {
  instanceId: string;
  /** Hub-originated: the note standing over the session's composer as its session last wrote it (core away-note.ts), or null once none does. */
  kind: "away_note";
  note: AwayNote | null;
}

/**
 * Hub-originated: every note standing over a session's composer, whole,
 * sent once as a dashboard's socket opens (dashboard-greeting.ts
 * `shellNow`); each `away_note` frame after moves one.
 */
interface AwayNotesFrame {
  instanceId?: undefined;
  kind: "away_notes";
  notes: AwayNote[];
}

export interface ProjectCapFrame {
  /** Its project's cap as it stands now; null once it has none. */
  cap: import("./areas").ProjectCap | null;
  instanceId?: undefined;
  /** Hub-originated: a project's spend against its cap moved, or the cap did. */
  kind: "project.cap";
  projectId: string;
}

/**
 * Hub-originated: one session a project's forget asked to stop
 * (`POST /api/projects/:id/stop`) has stopped, as its machine confirmed, or
 * could not be stopped, with the hub's reason, or (`deferred`) its machine is
 * away: its stop is recorded and is carried out when the machine registers
 * again. Never sent `stopped` for the request itself: a session is stopped
 * only once its machine says so.
 */
export interface ProjectStopFrame {
  /** Why it could not be stopped (`failed` only). */
  error?: string;
  instanceId: string;
  kind: "project.stop";
  outcome: "stopped" | "failed" | "deferred";
  projectId: string;
}

/**
 * Hub-originated: the hub is about to restart for an update, or no longer
 * is. Sent to every dashboard the moment its own machine says it is
 * installing (binary-update.ts `#tellHub`, before the helper restarts it),
 * to each that connects while it does, and with `restart: null` when the
 * install ends without restarting it. `withinMs` is relative, so no two
 * clocks are compared: the dashboard makes it a deadline on its own, and
 * reads the hub as on its way back, not unreachable, until it passes.
 */
export interface HubRestartFrame {
  instanceId?: undefined;
  kind: "hub.restart";
  restart: {
    reason: "update";
    /** The build it restarts onto, when the machine named one. */
    version: string | null;
    /** How long from now it answers again, or the build before it does: the update's trial (UPDATE_TRIAL_MS). */
    withinMs: number;
  } | null;
}

/**
 * Hub-originated: every project, whole, as `GET /api/projects` answers it,
 * sent once as a dashboard's socket opens (dashboard-greeting.ts): the page
 * takes its projects from here and reads them again only on
 * `projects.changed`.
 */
interface ProjectsFrame {
  instanceId?: undefined;
  kind: "projects";
  projects: ProjectRow[];
}

interface ProjectsChangedFrame {
  instanceId?: undefined;
  /**
   * Hub-originated: the projects changed (one was made or forgotten, or a
   * place was added or removed: a checkout joined, a delegate's workspace
   * opened or was archived): read `/api/projects` again.
   */
  kind: "projects.changed";
}

/**
 * Hub-originated: HTTPS on the hub machine's tailnet name changed state (hub
 * tailnet-https.ts): a step came to need the person, they took it, or the
 * name began or stopped answering. Every dashboard takes it at once, so its
 * onboarding row in Needs you shows the step that stands, or ticks.
 */
interface TailnetHttpsFrame {
  instanceId?: undefined;
  kind: "tailnet.https";
  tailnet: TailnetHttps;
}

/**
 * Hub-originated: a download at the hub began (`fetching`) or landed. A fetch
 * runs after the request that asked for it has answered, so this is how
 * every dashboard learns what came of it. Exactly one of the four is set:
 * - `skill`, `plugin`: a fetch of a fleet row's files, the row whole as
 *   `/api/fleet` reads it (files, or the sentence it failed with);
 * - `marketplace`: a read of a marketplace source (its name and offers);
 * - `link`: a link of a marketplace source, linked or refused.
 */
export interface FleetFetchFrame {
  /**
   * The check of every skill's and plugin's source for what it holds now:
   * under way, or done (each row it read came as its own frame).
   */
  check?: { fetching: boolean };
  instanceId?: undefined;
  kind: "fleet.fetch";
  link?: MarketplaceLink;
  marketplace?: MarketplaceRead;
  plugin?: FleetPlugin;
  /**
   * The row was removed while it was fetched; its `error` says so. With
   * `link`: a refused link was let go, and leaves the list.
   */
  removed?: boolean;
  skill?: FleetSkillMeta;
}

interface MadeChangedFrame {
  instanceId?: undefined;
  /**
   * Hub-originated: what a work item made reads otherwise now (its landing,
   * a linked result's state on its forge; hub linked.ts), whole.
   */
  item: string;
  kind: "made.changed";
  made: MadeView;
}

interface TasksChangedFrame {
  instanceId?: undefined;
  /**
   * Hub-originated: a project's tasks changed (one was created or moved, or
   * its folder was written), by anyone: read them again.
   */
  kind: "tasks.changed";
  projectId: string;
  /**
   * The one task that changed, when the change named one (a move, a write,
   * a comment); absent, any of them (its folder was written). An open task
   * reads itself again on either: its times are whole seconds, so two
   * changes in one second (a tracker's sync beside you) show no newer time.
   */
  taskId?: string;
}

/**
 * Hub-originated: what a session's tree asked the person moved without
 * anything in Needs you moving: a session closed one of its questions
 * (`question_close`, taken or withdrawn), or a pick it parks in its
 * composer was answered where it lives (core parked.ts: a direction picked
 * on its graph, a card picked or noted on its page). A screen listing a
 * session's questions (core session-questions.ts) or its parked picks
 * reads them again.
 */
interface QuestionsMovedFrame {
  /** The artifact that asked it. */
  artifactId: string;
  instanceId?: undefined;
  kind: "questions.moved";
}

interface DecisionsChangedFrame {
  instanceId?: undefined;
  /**
   * Hub-originated: a project's decision pages changed (one was built,
   * picked on or sent, its record written, its graph edited): read them
   * again.
   */
  kind: "decisions.changed";
  projectId: string;
}

interface BlocksChangedFrame {
  instanceId?: undefined;
  /**
   * Hub-originated: a project's arrangement of blocks changed (a block
   * moved, resized, hidden or shown, a view placed or made a tab): read it
   * again.
   */
  kind: "blocks.changed";
  projectId: string;
}

interface ChangesViewedFrame {
  /** The digest it is viewed at now; null once it is marked unviewed. */
  digest: string | null;
  instanceId?: undefined;
  /**
   * Hub-originated: the person marked a file of a session's changes viewed,
   * or not, on one of their screens: every other shows it so.
   */
  kind: "changes.viewed";
  path: string;
  sessionId: string;
}

interface DelegateEventFrame {
  event: DelegateEvent;
  instanceId: string;
  /** Hub-originated: delegate traffic; `instanceId` is the delegate's. */
  kind: "delegate_event";
}

/**
 * `frames`: everything a session produces, flowing agent→hub→dashboard. The
 * `frame` kind is a neutral message; `raw` on it carries the harness's own
 * event verbatim.
 *
 * @socketFrame fromHub
 */
export type FramePayload =
  | FleetMcpFrame
  | FleetReportFrame
  | FleetConvergeFrame
  | PreviewFrame
  | MessageFrame
  | SendFrame
  | RejectedFrame
  | HeldSendFrame
  | TakenSendFrame
  | InstancesFrame
  | BoardFrame
  | PermissionRequestFrame
  | PermissionSettledFrame
  | UsageFrame
  | StoppedFrame
  | AsleepFrame
  | RecoveryUnavailableFrame
  | ControlResultFrame
  | ErrorFrame
  | SessionAddressFrame
  | ScratchWorktreeFrame
  | SessionWorkplaceFrame
  | PulseFrame
  | WorkItemFrame
  | MadeChangedFrame
  | ProjectOfferFrame
  | TasksChangedFrame
  | QuestionsMovedFrame
  | DecisionsChangedFrame
  | BlocksChangedFrame
  | ChangesViewedFrame
  | SuggestionsChangedFrame
  | ProjectsChangedFrame
  | ProjectsFrame
  | ProjectOffersFrame
  | AwayNoteFrame
  | AwayNotesFrame
  /** Hub-originated: the hub restarts for an update now, and is back within a deadline. */
  | HubRestartFrame
  | TailnetHttpsFrame
  | FleetFetchFrame
  | ProjectCapFrame
  | ActionsFrame
  | HubAuthFrame
  /** Hub-originated: every install and the draft, whole, on each change. */
  | InstallsFrame
  | ProjectStopFrame
  | DelegateEventFrame
  /** Hub-originated: every open fleet-watch notice, whole, on each change. */
  | FleetWatchNoticesFrame
  /** Hub-originated: every offer waiting on the person, whole, on each change. */
  | OffersWaitingFrame
  /** Hub-originated: every artifact waiting on the person, and their notices, whole, on each change. */
  | ArtifactNeedsFrame
  /** Hub-originated: every law the hub caught broken, whole, on each break. */
  /** Hub-originated: the person's presence and the machines that count toward it. */
  | PersonFrame
  /** Hub-originated: something that needs the person, shown on the desk tab they use. */
  | DeskAlertFrame
  /** Hub-originated: every project move, whole, on each change. */
  | MovesFrame
  /** Daemon-originated: how far a move's clone or large files are. */
  | MoveProgressFrame
  /** Daemon-originated: how far a move of a project's folder is on the machine. */
  | FolderMoveProgressFrame
  /** Daemon-originated: how far a workspace's cut is on the machine. */
  | WorkspaceCutFrame
  /** Daemon-originated: a running command's wait for a shared machine slot. */
  | CommandQueueFrame
  /** Daemon-originated: a workspace's stage changed (live components). */
  | StageFrame
  /** Daemon-originated: every stage the machine holds, whole, as it registers. */
  | StagesFrame
  /** Daemon-originated: a place's stage clone is cut and in step (live components). */
  | StageCloneFrame
  /** Daemon-originated: a borrowed sign-in near its expiry, asking for a fresh one. */
  | AccountBorrowFrame
  /** Daemon-originated: the machine's runtime and every browser on it, whole, on each change. */
  | BrowserFrame
  /** Daemon-originated: a take-over the daemon ended itself (no view for two minutes, or the browser stopped). */
  | BrowserHandedBackFrame
  /** Daemon-originated: a FIDO BLE advertisement captured on this machine, for the hub to relay. */
  | PasskeyAdvertFrame
  /** Daemon-originated: the FIDO URI of a passkey QR the daemon made for a browser's WebAuthn ceremony, which the hub broadcasts to every dashboard. */
  | PasskeyQrFrame
  /** Hub-originated: every browser of the fleet, whole, on each change. */
  | BrowserListFrame
  /** Hub-originated: every sign-in the person made for an agent, whole, on each change, to their own sockets alone. */
  | KeptSignInsFrame
  /** Passkey relay status for a browser: a daemon's word on its ceremony or its scan, and the hub's to every dashboard. */
  | PasskeyStatusFrame
  /** Daemon-originated: the stream relay on the machine, whole, on each change. */
  | RelayFrame
  /** Hub-originated: the stream relay's journey, whole, on each change. */
  | RelayJourneyFrame
  /** Hub-originated: Recent's stored transcripts, whole, on each change. */
  | StoredFrame
  /** Daemon-originated: the machine's stored transcripts moved. */
  | CatalogMovedFrame;
