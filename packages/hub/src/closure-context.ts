/**
 * What `createServer`'s closure makes and holds, apart from what the
 * sections that read it make: its services, its parameters, the functions it
 * defines, and what the sections that read none of it make. HubContext
 * (hub-context.ts) is this and those sections' own members.
 *
 * A section that reads the context and is one of HubContext's takes its own
 * Pick of this and of the other such sections' factories, never of
 * HubContext: hub-context.ts imports each of them to name their members, so
 * one importing it back would be an import cycle.
 */

import type {
  Account,
  AccountIdentity,
  AccountJoined,
  AccountKind,
  AccountMove,
  AccountProvider,
  AccountSignin,
  AccountSigninResult,
  CompactStage,
  EndedBy,
  HomeStore,
  MovableAccount,
  PendingAccountSignin,
  ProviderInfo,
  ProviderSigninChallenge,
  ProviderSigninResult,
  RebalanceNotice,
  RefusalVerdict,
} from "@cawco/core/accounts";
import type { ArchiveView } from "@cawco/core/archive";
import type { AskAnswer } from "@cawco/core/asks";
import type { BinaryUpdateState } from "@cawco/core/binary-updates";
import type { Bounded } from "@cawco/core/bounded";
import type { CommandResult } from "@cawco/core/commands/controls";
import type { FsOp } from "@cawco/core/control-replies";
import type { ControlledRow } from "@cawco/core/controller";
import type { StartingSet } from "@cawco/core/delegate-types";
import type { HubEnvelope } from "@cawco/core/envelopes";
import type {
  FleetPlugin,
  FleetSkillMeta,
  FleetSyncReport,
  MarketplaceLink,
  MarketplaceRead,
  SessionInstruction,
} from "@cawco/core/fleet";
import type { FleetItems } from "@cawco/core/fleet-items";
import type { FleetMcpServerView } from "@cawco/core/fleet-secrets";
import type { ArrivingAsk } from "@cawco/core/frames";
import type {
  HandoverCommand,
  HandoverEvent,
  Presence,
} from "@cawco/core/handover";
import type { HarnessReport } from "@cawco/core/harness";
import type { AgyAccountRecord } from "@cawco/core/harness/agy-account";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import type {
  FleetHarnessConfig,
  HarnessConfigKind,
} from "@cawco/core/harness-config";
import type { FleetHook, HookDraft } from "@cawco/core/hooks";
import type { MachineFault } from "@cawco/core/machine-names";
import type { MachinePath } from "@cawco/core/machine-path";
import type { ModelListing } from "@cawco/core/model-names";
import type { HubPreviewOrigins } from "@cawco/core/preview/hub-previews";
import type {
  BuildInfo,
  ContinuationJob,
  DelegateEvent,
  FsPayload,
  InstanceRow,
  NamedSpawn,
  SendPayload,
  SessionAddress,
  SessionCustody,
  SessionEndIntent,
  SessionPulse,
  SpawnPayload,
  TabNamed,
} from "@cawco/core/protocol";
import type { ForkStart, LastErrorKind } from "@cawco/core/relaunch";
import type { EndedTask, MoveEnded } from "@cawco/core/session/controls";
import type {
  ModeAsk,
  NeutralMessage,
  NeutralOrigin,
  NeutralResultMessage,
  PermissionResult,
  SendRecord,
  SendRefusal,
  SentMessage,
  SessionMessage,
  WorkKept,
} from "@cawco/core/session-messages";
import type { StageFrame } from "@cawco/core/stage";
import type { StartAsk, StartCheck } from "@cawco/core/start-check";
import type {
  TranscriptPage,
  TranscriptWhere,
  TranscriptWindow,
  WindowAsk,
} from "@cawco/core/transcript-types";
import type { UsageSpend } from "@cawco/core/usage/types";
import type { JevTrouble } from "@cawco/core/words/jev";
import type { RelaunchFor } from "@cawco/core/words/relaunch";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import type { problem } from "elysia";
import type { AccountProber } from "./accounts";
import type { Admission } from "./admission";
import type { createArtifactSessions } from "./artifact-session";
import type { MachineFiles } from "./artifacts/design-files";
import type { createArtifactLane } from "./artifacts/lane";
import type { Artifacts } from "./artifacts/service";
import type { AskShown } from "./ask-shown";
import type { createAsks } from "./asks";
import type { createAtLimit } from "./at-limit";
import type { AwaySends } from "./away-sends";
import type { BlockPicks } from "./block-picks";
import type { BlockStills } from "./block-stills";
import type { BoardShape } from "./board-shape";
import type { createBrowserStream } from "./browser-routes";
import type { createBrowserAsks } from "./browser-tools";
import type { createBrowsers } from "./browsers";
import type { Caw, createCaw } from "./caw";
import type { CawRunsOnOf } from "./caw-runs-on";
import type { ChangedOrigins } from "./changed-origins";
import type { Changing } from "./changing";
import type { CheckoutMocks } from "./checkout-mocks";
import type { createConnectAsks } from "./connect-asks";
import type { createConnections } from "./connections";
import type { SourceChanges } from "./continuation-words";
import type { DbShape } from "./db";
import type { LoginMove } from "./db/accounts";
import type { LimitCompaction, MovedLine } from "./db/at-limit";
import type { ContinuationRow } from "./db/continuations";
import type { DelegateTypesShape } from "./db/delegate-types";
import type { PublicInstanceRow } from "./db/instances";
import type { OwedCarry, OwedMove } from "./db/owed-moves";
import type { WorkspaceRow } from "./db/project-work";
import type { ProjectRow } from "./db/projects";
import type { SentMessageRow } from "./db/sends";
import type {
  LimitCompactionStage,
  StoredSendRefusal,
} from "./db/stored-types";
import type { Undoable } from "./db/trash";
import type { TurnChoice } from "./decide";
import type { createDecisions } from "./decisions";
import type { createDelegateWaits } from "./delegate-waits";
import type { createDesignSystem } from "./design-system";
import type { createDispatcher } from "./dispatch";
import type { createFind } from "./find";
import type { FleetMcp } from "./fleet-mcp";
import type { FleetMcpChanges, RidingChanges } from "./fleet-mcp-changes";
import type { FleetSync } from "./fleet-sync";
import type { FleetWatch } from "./fleet-watch";
import type { createFolderMoves } from "./folder-moves";
import type { GoneStores } from "./gone-stores";
import type { HarnessConfigBody } from "./harness-config-body";
import type { Caller, HubAuth } from "./hub-auth";
import type { hubRestarts } from "./hub-restart";
import type {
  AccountUse,
  AuthSocket,
  FetchedCopy,
  FolderSkillBody,
  Forwarded,
  Located,
  LoginMoveResults,
  MachineAway,
  ReportTold,
  SessionLocation,
  SettledSpawn,
  StoredRow,
  Unstored,
} from "./hub-shapes";
import type { createKeepAliveScheduler, KeepAliveRow } from "./keep-alive";
import type { KeptConversations } from "./kept-conversations";
import type { KeptSignIns } from "./kept-sign-ins";
import type { LabelledRow } from "./labels";
import type { Laws } from "./laws";
import type { HubLifetimeShape } from "./lifetime";
import type { HeldWork, Kept, Stall, TakenUpBy } from "./limit-decision";
import type {
  AwayProblem,
  CallAnswer,
  ControlResult,
  FsAnswer,
  SilentProblem,
  Unanswered,
} from "./machine-answers";
import type { MachineCalls } from "./machine-calls";
import type { createMachineContact } from "./machine-contact";
import type { MachineCredentials } from "./machine-credentials";
import type { CommandOptions, MachinePause } from "./machine-pause";
import type { MachineStages } from "./machine-stages";
import type { createMemory } from "./memory";
import type { createMoves } from "./moves";
import type { NeedsRows } from "./needs-rows";
import type { createNotifications } from "./notifications";
import type { OffersWaiting } from "./offers-waiting";
import type { OpenAsks } from "./open-asks";
import type { createOpenItems } from "./open-items";
import type { createPasskeyRelay } from "./passkey-relay";
import type { AnswerFrom, PendingShape } from "./pending";
import type { PlacementInput, TaskAccounts } from "./placement";
import type { Places } from "./places";
import type { PlanChangeCalls } from "./plan-change-calls";
import type { createPlans } from "./plans";
import type { createPreviewListeners } from "./preview";
import type { createPreviewService } from "./preview-service";
import type { PreviewUnavailableOf } from "./preview-unavailable";
import type { createCaps } from "./project-caps";
import type { ProjectDelegateTypes } from "./project-delegate-types";
import type { projectDelete } from "./project-delete";
import type { createProjectEdits } from "./project-edit";
import type { CreateOrJoinProject, NewProject } from "./project-making";
import type { MergeDeps } from "./project-merge";
import type { createProjectOffers } from "./project-offers";
import type { createProjectOut } from "./project-out";
import type { createProjectStops } from "./project-stops";
import type { ProjectTrash } from "./project-trash";
import type { createProviderRetries } from "./provider-retries";
import type { PullOwnersBackfill } from "./pull-owners-backfill";
import type { createPush } from "./push";
import type { Reach } from "./reach";
import type { ReachCalls } from "./reach-calls";
import type { RegistryShape } from "./registry";
import type { createRelayJourney } from "./relay-journey";
import type { createRoutines, Routines } from "./routines";
import type { createRuleRows } from "./rule-rows";
import type { RuleEngine } from "./rules";
import type { SessionCallsDeps } from "./session-calls";
import type { SessionIdentities } from "./session-identity";
import type { SessionItems } from "./session-items";
import type { createSessionLifecycle } from "./session-lifecycle";
import type { SettingPick } from "./setting-pick-shapes";
import type { SshTunnels } from "./ssh-tunnels";
import type { createStartModelMoves } from "./start-model-moves";
import type { OwnDefault } from "./start-models";
import type { StepWaits } from "./step-waits";
import type { createStoredRecent } from "./stored-recent";
import type { createStreamRelay } from "./stream-relay";
import type { StreamHubShape } from "./stream-shape";
import type { TailnetHttps } from "./tailnet-https";
import type { createTasks } from "./tasks";
import type { ToolCallKeys } from "./tool-call-keys";
import type { ToolFactsShape } from "./tool-facts";
import type { ToolReleases } from "./tool-releases";
import type {
  createTranscripts,
  HistoryFault,
  HistoryRead,
} from "./transcripts";
import type { createTreeStops } from "./tree-stops";
import type { Triggers } from "./triggers";
import type { turnState } from "./turn-state";
import type { turnUsageOf } from "./turn-usage";
import type { TypeProposals } from "./type-proposals";
import type { UsabilityFeedback } from "./usability-feedback";
import type { UsageCounter } from "./usage-count";
import type { WelcomeConverge } from "./welcome-converge";
import type {
  ClientPayload,
  ClientSocket,
  MachineSocket,
  SendToClient,
} from "./wire-socket";
import type { WorkItemCallsDeps } from "./work-item-calls";
import type { createWorkItems } from "./work-items";
import type { RetireSweep } from "./workspace-retire";

/** The credential a move takes, as its machine's store holds it (account-signin.ts `homeCredentialOf`). */
export interface HomeCredentialFound {
  identity: AccountIdentity;
  kind: AccountKind;
  provider: AccountProvider;
  storeProvider: string;
}

/** A credential's move refused at `Status`, in the words of why (account-signin.ts `homeCredentialOf`). */
type HomeLoginRefused<Status extends 409 | 502> = ReturnType<
  typeof problem<Status, { code: "home-login-refused"; detail: string }>
>;

/** A sign-in a machine finished, as its kind's machine answered it: Claude Code's, or a provider's (account-signin.ts `completeOn`). */
export type SigninFinished =
  | { kind: "account"; result: AccountSigninResult }
  | { kind: "provider"; result: ProviderSigninResult };

/** A session's permission mode not applied, at `Status`, in the words of what refused it (server.ts `applyPermissionMode`). */
type ModeRefused<Status extends 400 | 502> = ReturnType<
  typeof problem<Status, { code: "mode-refused"; detail: string }>
>;

export interface ClosureContext {
  /** Whether the folder of account `accountId` is not on `machineId` now, as when its disk is away (launch-accounts.ts). */
  accountAway: (
    machineId: string,
    harness: HarnessKind,
    accountId: string
  ) => boolean;
  accountKindRefusal: (
    provider: string,
    kind: AccountKind,
    agy?: AgyAccountRecord
  ) => string | undefined;
  accountLaunch: (
    machineId: string,
    row: {
      accountId?: string | null;
      harness: HarnessKind;
      id?: string;
      model?: string | null;
      projectId?: string | null;
    },
    session: string,
    use: AccountUse
  ) => { accountId?: string } | { refusal: string; cause: SendRefusal };
  accountOf: (id: string) => Account | undefined;
  accountProviderFor: (
    machineId: string,
    harness: string,
    model: string | null | undefined,
    account?: string
  ) => AccountProvider | undefined;
  accountStartRefusal: (
    machineId: string,
    row: Parameters<ClosureContext["launchAccount"]>[1],
    session: string,
    use?: AccountUse
  ) => string | undefined;
  accountsMoved: () => void;
  accountToPlace: (
    machineId: string,
    row: {
      harness: HarnessKind;
      id: string;
      model?: string | null;
      projectId?: string | null;
    }
  ) =>
    { accountId?: string; moved?: true; placed?: string } | { refusal: string };
  accountWords: (accountId: string | null | undefined) => string;
  admission: Admission["Service"];
  advanceCompaction: (instanceId: string) => void;
  advanceMove: (move: LoginMove) => Promise<void>;
  afterPausingCall: (instanceId: string, neutral: NeutralMessage) => void;
  agentProtocols: Map<string, { min: number; max: number } | undefined>;
  anchors: Map<string, string>;
  announceMcp: () => void;
  announceSkill: (name: string, source: string) => void;
  answeredFrom: (socket: ClientSocket) => AnswerFrom | undefined;
  answeringPermissions: Map<
    string,
    { answer: AskAnswer; outcome?: "answered" | "cancelled" | undefined }
  >;
  applyPermissionMode: (
    row: InstanceRow,
    mode: string
  ) => Promise<
    | ModeRefused<400>
    | AwayProblem
    | SilentProblem
    | ModeRefused<502>
    | undefined
  >;
  archiveView: () => ArchiveView;
  artifactLane: ReturnType<typeof createArtifactLane>;
  artifactSessions: ReturnType<typeof createArtifactSessions>;
  artifacts: Artifacts;
  askedMachinePath: (
    machineId: string,
    raw: string
  ) =>
    | MachinePath
    | ReturnType<
        typeof problem<400, { code: "machine-path-unfit"; detail: string }>
      >;
  askedStart: (query: {
    account?: string;
    cwd?: string;
    harness: string;
    kind?: "yours" | "delegates";
    machineId: string;
    model?: string;
    projectId?: string;
    type?: string;
  }) => Promise<
    | { asked: NamedSpawn; own: OwnDefault | undefined }
    | ReturnType<
        typeof problem<400, { code: "placement-refused"; detail: string }>
      >
    | Exclude<
        Awaited<ReturnType<ClosureContext["ownDefaultOf"]>>,
        OwnDefault | undefined
      >
  >;
  askerOf: (request: Request) => string;
  askersOf: (row: InstanceRow | undefined) => string[];
  askInOrder: (
    requestId: string,
    park: () => boolean,
    publish: () => void
  ) => boolean;
  /** The pictures and clips questions show, held by ask (ask-shown.ts). */
  askShown: AskShown;
  /** Whether ask `requestId` still waits on session `instanceId` to answer it (ask-routing.ts). */
  askStands: (requestId: string, instanceId: string) => boolean;
  /** The asks that sessions on machine `machineId` were to answer are the person's: it stayed away past its window (ask-routing.ts). */
  asksOfAway: (machineId: string) => void;
  atLimit: ReturnType<typeof createAtLimit>;
  awaitingFirstTurn: Set<string>;
  /** Sends a hub frame to every dashboard. */
  awayError: (machineId: string) => MachineAway;
  awaySends: AwaySends;
  awayWords: (machineId: string, answer: Unanswered) => string;
  binaryUpdateStates: Map<string, BinaryUpdateState>;
  /** The Picks in a session's blocks, asked as its questions (block-picks.ts). */
  blockPicks: BlockPicks;
  blockStills: BlockStills;
  /** The board: its collections, and the typed events its keepers say what moved by (board.ts). */
  board: BoardShape;
  boundProblem: ({
    projectId,
    areaId,
  }: {
    areaId?: string | null;
    projectId?: string | null;
  }) => string | undefined;
  browserAsks: ReturnType<typeof createBrowserAsks>;
  browserStream: ReturnType<typeof createBrowserStream>;
  browsers: ReturnType<typeof createBrowsers>;
  byIdNow: <E extends HubEnvelope<"control" | "send">>(envelope: E) => E;
  /** Whether `instanceId`'s prompt cache is warm now (keep-alive.ts `cacheState`): false when it is cold or unknown. */
  cacheWarm: (instanceId: string) => boolean;
  callFs: <O extends FsOp>(
    machineId: string,
    agent: MachineSocket,
    op: Omit<FsPayload, "requestId" | "op"> & { op: O }
  ) => Promise<Bounded<FsAnswer<O>>>;
  cancelContinuation: (
    id: string
  ) => { row: ContinuationRow } | { refused: 404 | 409; why: string };
  caps: ReturnType<typeof createCaps>;
  carryOn: (
    row: { id: string; machineId: string },
    carry: OwedCarry,
    quiet?: boolean
  ) => void;
  carryTo: (
    row: PublicInstanceRow,
    accountId: string,
    stopped: false | "limit" | "signin",
    compact: { line: string; move: MovedLine } | undefined,
    work: HeldWork,
    picked?: string
  ) => Promise<{ kept: Kept } | { ended?: MoveEnded | undefined }>;
  catalogFaults: Map<string, string>;
  caw: ReturnType<typeof createCaw>;
  /** What a project's Caw runs on: the harness it was given, else one that can run (caw-runs-on.ts). */
  cawRunsOn: CawRunsOnOf;
  /** The repositories the machines ask about (changed-origins.ts). */
  changedOrigins: ChangedOrigins;
  changeSend: (
    row: SentMessageRow,
    change: Parameters<DbShape["updateSend"]>[1]
  ) => SentMessageRow;
  /** The questions off the person's list while what they ask about is changed (changing.ts). */
  changing: Changing;
  /** Story files in the checkouts sessions work in (checkout-mocks.ts). */
  checkoutMocks: CheckoutMocks;
  checkRefused: (accountId: string) => Promise<RefusalVerdict>;
  checkSources: () => Promise<void>;
  /** New Session's check of a start: its press's checks run alone (server.ts `checkStarts`). */
  checkStarts: (ask: StartAsk) => Promise<StartCheck>;
  claimAccount: (
    machineId: string,
    row: Parameters<ClosureContext["accountToPlace"]>[1]
  ) => { accountId?: string } | { refusal: string };
  cloneForContinuation: SessionCallsDeps["cloneForContinuation"];
  closePreview: (instanceId: string) => { instanceId: string; state: "closed" };
  /** Whether a Codex sign-out of the account on the machine waits for its sessions (account-signin.ts `codexLeaving`). */
  codexLeaving: (accountId: string, machineId: string) => boolean;
  coldWork: WorkItemCallsDeps["coldWork"];
  completeOn: (
    account: Account,
    signinId: string,
    machineId: string,
    code: string | undefined
  ) => Promise<Bounded<CallAnswer<SigninFinished>>>;
  connectAsks: ReturnType<typeof createConnectAsks>;
  connections: ReturnType<typeof createConnections>;
  contact: ReturnType<typeof createMachineContact>;
  contextTokensOf: (
    row: KeepAliveRow | undefined,
    scopeChars: number,
    signal: AbortSignal
  ) => Promise<number>;
  contextWindowOf: (
    machineId: string,
    harness: HarnessKind,
    model: string | undefined,
    signal: AbortSignal,
    account?: string | null
  ) => Promise<number | undefined>;
  continuationJob: SessionCallsDeps["continuationJob"];
  continuationNow: (instanceId: string) => string;
  continuationRefusal: SessionCallsDeps["continuationRefusal"];
  continuationTable: () => ContinuationJob[];
  /** The account a session's conversation is on (launch-accounts.ts). */
  conversationAccount: (row: {
    accountId?: string | null;
    id?: string;
  }) => MovableAccount | undefined;
  /** What ends with a session whose conversation is gone (cut-turns.ts). */
  conversationLost: (instanceId: string, reason: string) => void;
  /** project-joining.ts `createOrJoinProject`, typed from project-making.ts, the leaf it is declared with. */
  createOrJoinProject: CreateOrJoinProject;
  credentialTurns: Set<string>;
  cutTasksWords: (
    how: string,
    cut: readonly EndedTask[],
    harness: string
  ) => string;
  cutTurn: (instanceId: string, cause: string) => void;
  db: DbShape;
  decisions: ReturnType<typeof createDecisions>;
  decisionsChanged: (projectId: string) => void;
  delegatedAttempt: WorkItemCallsDeps["delegatedAttempt"];
  delegateTypes: DelegateTypesShape;
  delegateWaits: ReturnType<typeof createDelegateWaits>;
  deletedProjects: ReturnType<typeof projectDelete>;
  designSystem: ReturnType<typeof createDesignSystem>;
  /** Whether a session directs another (reach.ts `directs`). */
  directs: Reach["directs"];
  discardAsked: WorkItemCallsDeps["discardAsked"];
  discarded: WorkItemCallsDeps["discarded"];
  dispatcher: ReturnType<typeof createDispatcher>;
  dropCompaction: (
    instanceId: string,
    plan: ReturnType<DbShape["atLimit"]["compaction"]>
  ) => void;
  dropMarketplaceLink: (source: string) => boolean;
  embedKeyOf: (id: string) => string | undefined;
  /** Ends the notices owed to a session nothing will wake (sends.ts `endOwedNotices`, owed-ends.ts). */
  /** Whether a session is over for good: stopped, its workspace archived, stranded, or gone (server.ts). */
  /** Its own end asked now, ahead of the delegates its stop waits on (tree-stops.ts `endAhead`). */
  endAhead: (instanceId: string) => void;
  endedForGood: (instanceId: string) => boolean;
  endOwedNotices: (of: { instanceId: string } | "every") => void;
  endSession: (
    instanceId: string,
    intent: SessionEndIntent,
    by: EndedBy,
    requestId?: string
  ) => void;
  escalateRoutedAsks: (recipientId: string) => void;
  everyPage: (
    instanceId: string
  ) => Promise<HistoryFault | { gone: string } | { pages: TranscriptPage[] }>;
  /** What a session filed failed was sent and has not read, failed with it or kept for its next start (sends.ts `failWithSession`). */
  failWithSession: (instanceId: string, why: string) => void;
  fanOutAgents: () => void;
  fanOutFetched: (what: string) => void;
  fetchPlugins: (ids: readonly string[]) => Promise<boolean>;
  fetchSkill: (
    name: string,
    source: string
  ) => Promise<("changed" | "failed" | "same") | undefined>;
  find: ReturnType<typeof createFind>;
  finishJoined: (
    signinId: string,
    into: Account,
    machineId: string,
    finished: SigninFinished
  ) => Promise<{ error: string } | ProviderSigninResult | AccountSigninResult>;
  firstTellingOfLeak: (
    machineId: string,
    instanceId: string,
    said: { uuid?: unknown; content?: unknown }
  ) => { row: PublicInstanceRow; uuid: string; content: string } | undefined;
  firstTurnOf: (
    transcript: unknown[],
    row: InstanceRow | undefined
  ) => string | undefined;
  fleetChanged: (why?: string) => void;
  fleetMcp: FleetMcp;
  fleetSyncs: FleetSync;
  /** Moves of a project's folder, files and all (folder-moves.ts). */
  folderMoves: ReturnType<typeof createFolderMoves>;
  followupState: SessionCallsDeps["followupState"];
  forgetInstances: (ids: readonly string[]) => void;
  /** A move of a session was asked again: the one that didn't happen is no longer said (limit-moves.ts). */
  forgetMoveRefusal: (instanceId: string) => void;
  forgetOn: (
    account: Pick<Account, "id" | "provider">,
    machineId: string,
    into?: string | null
  ) => Promise<Bounded<CallAnswer<unknown>>>;
  forgetPending: (
    instanceId: string,
    why: string,
    outlived?: boolean,
    keep?: "none" | "newer" | "all",
    refusal?: StoredSendRefusal | undefined
  ) => void;
  forgetPendingOf: (accountId: string) => void;
  forgottenProjects: ProjectTrash;
  forkedFromOf: (payload: SpawnPayload) => {
    forkedFrom?: string;
    forkStart?: { atMessage: string | null; sessionKey: string };
  };
  forkNoticeFor: (instanceId: string) => string | undefined;
  forward: (
    envelope: Forwarded,
    dashboard: ClientSocket,
    remember?: boolean
  ) => boolean;
  /** A parent's forward of the ask its delegate routed to it, to the person (ask-routing.ts `forward`). */
  forwardRouted: (parent: InstanceRow, requestId: string) => string;
  gitChangesOf: (
    where: SessionLocation,
    since: string,
    signal: AbortSignal
  ) => Promise<SourceChanges>;
  goingOn: (instanceId: string) => boolean;
  /** The deletions that wait on a store of conversations that isn't there (gone-stores.ts). */
  goneStores: GoneStores;
  /** What CawCo tells a session as it launches (delegation-mcp.ts `guidanceFor`). */
  guidanceFor: (row: InstanceRow) => SessionInstruction;
  handMoveRefusal: (row: StoredRow, account: Account) => string | undefined;
  handoffs: Map<string, { from: string; at: number }>;
  harnessConfigDelete: (
    kind: HarnessConfigKind,
    name: string
  ) =>
    | Undoable
    | ReturnType<
        typeof problem<404, { code: "no-harness-config"; detail: string }>
      >;
  harnessConfigList: (kind: HarnessConfigKind) => {
    rows: FleetHarnessConfig[];
  };
  harnessConfigPut: (
    kind: HarnessConfigKind,
    name: string,
    body: HarnessConfigBody
  ) => Promise<
    | FleetHarnessConfig
    | ReturnType<
        typeof problem<400, { code: "harness-config-unplaced"; detail: string }>
      >
    | ReturnType<
        typeof problem<400, { code: "harness-config-invalid"; detail: string }>
      >
  >;
  harnessReportOf: (
    machineId: string,
    harness: string
  ) => HarnessReport | undefined;
  /** Whether an account a start of `harness` runs on is signed in on `machineId`, or on its way in (account-signin.ts `hasAccountToRun`). */
  hasAccountToRun: (machineId: string, harness: string) => boolean;
  heldClaim: (rowId: string) => string | undefined;
  heldSessions: Map<
    string,
    { machineId: string; since: number; reason: string }
  >;
  /** Holds a session its account's sign-in lets no start of go, until an account can take it (limit-moves.ts); whether it is held. */
  holdSignedOut: (instanceId: string) => boolean;
  homeCredentialOf: (
    machineId: string,
    store: HomeStore,
    storeProvider: string | undefined,
    signal: AbortSignal
  ) => Promise<
    | HomeCredentialFound
    | AwayProblem
    | SilentProblem
    | HomeLoginRefused<409>
    | HomeLoginRefused<502>
  >;
  homeLoginMoveOf: (
    machineId: string,
    row: { accountId?: string | null; harness?: string | null }
  ) => LoginMove | undefined;
  homeMovedAccountOn: (machineId: string) => string | undefined;
  hookDraftOf: (
    current: FleetHook | undefined,
    patch: Record<string, unknown> & {
      areaId?: string | null;
      projectId?: string | null;
    }
  ) => HookDraft | string;
  hubAsks: ReturnType<typeof createAsks>;
  hubAuth: HubAuth["Service"];
  hubBuild: BuildInfo;
  hubGitOrigins: () => string[];
  hubPreviewOrigins: () => HubPreviewOrigins;
  hubRun: `${string}-${string}-${string}-${string}-${string}`;
  hubStep: (event: HandoverEvent) => HandoverCommand[];
  /** The one decision (decide.ts) on a turn a send from `origin` would start in `instanceId`, by what its words are (hub-words.ts); undefined for a session the hub has no row of. */
  hubTurn: (
    instanceId: string,
    origin: NeutralOrigin
  ) => TurnChoice | undefined;
  identities: SessionIdentities["Service"];
  inCustody: Map<string, { machineId: string; since: number; told: boolean }>;
  inFlightFor: SessionCallsDeps["inFlightFor"];
  inFlightRefusal: (instanceId: string) => string | undefined;
  inputRefusal: (
    instanceId: string,
    origin: NeutralOrigin
  ) =>
    | {
        gone?: true | undefined;
        reason: string;
        refusal?: StoredSendRefusal | undefined;
      }
    | undefined;
  installArgs: (
    toolId: string,
    ask: { newest?: string; pin?: string },
    automatic: boolean,
    startedBy: "cawco" | "person"
  ) => unknown[];
  installAsk: (toolId: string) => { newest?: string; pin?: string };
  installFromFolder: (
    name: string,
    body: FolderSkillBody
  ) => Promise<
    | FleetSkillMeta
    | ReturnType<
        typeof problem<400, { code: "skill-folder-unnamed"; detail: string }>
      >
    | ReturnType<
        typeof problem<400, { code: "skill-folder-unread"; detail: string }>
      >
    | ReturnType<
        typeof problem<409, { code: "skill-folder-changed"; detail: string }>
      >
    | undefined
  >;
  installSessionIdentity: (instanceId: string) => Promise<
    | { instanceId: string; installed: boolean; error: string }
    | {
        changedServers?:
          { name: string; before: string; after: string }[] | undefined;
        instanceId: string;
        installed: boolean;
      }
  >;
  isHubMachine: (id: string) => Promise<boolean>;
  /** Whether the session's work item ended and has not been reopened; false for one with none (artifact-events.ts). */
  itemEnded: (instance: InstanceRow) => boolean;
  jevView: () => {
    route: ("typesafe" | "openrouter") | null;
    trouble: JevTrouble | null;
    typesafe: { ends: string; setAt: number | null } | null;
    suggestWhileTyping: boolean;
  };
  joinOn: (
    fromId: string,
    existing: Account,
    machineId: string,
    identity: AccountIdentity
  ) => Promise<AccountJoined | { error: string }>;
  keepAliveScheduler: ReturnType<typeof createKeepAliveScheduler>;
  /** Takes back a Codex sign-out still waiting for its sessions (limit-moves.ts `keepCodex`); false when none waits. */
  keepCodex: (account: Account, machineId: string) => boolean;
  /**
   * A Codex sign-out of the account on the machine waits for its Codex
   * sessions there (`waits`), or is over (account-signin.ts `codexLeaving`).
   */
  keepCodexLeave: (
    accountId: string,
    machineId: string,
    waits: boolean
  ) => void;
  /** Runs the hub's tool pass for a machine, or every connected one (tool-installs.ts `keepCopiesOn`). */
  keepCopiesOn: (machineId?: string) => void;
  keepCustody: (machineId: string, custody: SessionCustody) => void;
  keepFleetReport: (
    machineId: string,
    agent: MachineSocket,
    peeked: FleetSyncReport,
    riding: RidingChanges | undefined
  ) => void;
  keepHookVersion: (hook: FleetHook) => void;
  keepPending: (
    accountId: string,
    machineId: string,
    challenge: ProviderSigninChallenge,
    codex?: boolean
  ) => void;
  keepPrompt: (parked: ArrivingAsk) => boolean;
  keepRemovedMemory: (row: {
    path?: string;
    content: string;
    hash: string;
  }) => void;
  keepReplacedDoc: (path: string, content: string) => void;
  keepReplacedMemory: (content: string) => void;
  /** account-carry.ts `keepWork`: commands a session left running go on without its process. */
  keepWork: (
    machineId: string,
    instanceId: string,
    kept: WorkKept | undefined
  ) => void;
  keptAsleep: (
    row: {
      continuedInto: string | null;
      forkStart: ForkStart | null;
      harness: string;
      id: string;
      lastErrorKind: LastErrorKind | null;
      sessionId: string | null;
      status: string;
    } & ControlledRow & { id: string }
  ) => boolean;
  /** The requests sessions opened before ownership was recorded, read once from each machine's transcripts (pull-owners-backfill.ts). */
  keptConversations: KeptConversations;
  keptNextWords: (why: Kept, toName: string) => string;
  /** The release each kept CLI's copies are kept at, by tool id (tool-releases.ts `keptReleases`). */
  keptReleases: () => Record<string, string>;
  keptSignIns: KeptSignIns;
  keptWarm: (machineId: string, ids: string[]) => string[];
  knownProviders: () => ProviderInfo[];
  lastRequestContext: Map<string, number>;
  launchAccount: (
    machineId: string,
    row: Parameters<ClosureContext["accountLaunch"]>[1],
    session: string,
    use: AccountUse
  ) =>
    | { accountId?: string; homeLoginMove?: { accountId: string } }
    | { refusal: string; cause?: SendRefusal };
  launchClaims: Map<string, { accountId: string; at: number }>;
  launches: Map<
    string,
    {
      readonly machineId: string;
      readonly generation: string;
      readonly replaces: boolean;
      readonly requestId: string | undefined;
    }
  >;
  launchInFlight: (instanceId: string) => boolean;
  /**
   * The model a launch of `row` names when its row names none (a session
   * started before every start named its model), named as a start that
   * picked none is (spawns.ts `modelFor`) and kept on its row; or why none
   * can be.
   */
  launchModel: (
    machineId: string,
    row: InstanceRow
  ) => { model: string } | { refusal: string };
  launchRefusal: (instanceId: string) => string | undefined;
  launchStarted: (instanceId: string, why: string) => void;
  laws: Laws["Service"];
  lead: Caw | undefined;
  leadRuns: Routines | undefined;
  leftoverWords: (workspaceId: string, from: string) => string;
  lfsMachineProject: (
    id: string,
    caller: Caller
  ) =>
    | { machineId: string | null; row: ProjectRow }
    | { refused: string; status: 403 | 404 };
  lifecycle: ReturnType<typeof createSessionLifecycle>;
  lifetime: HubLifetimeShape;
  limitRefused: Set<string>;
  linkMarketplace: (source: string) => MarketplaceLink;
  liveFrom: (move: LoginMove) => string[];
  livePendingSignins: () => PendingAccountSignin[];
  locateSession: (id: string) => Promise<Located>;
  losePending: (instanceId: string, runsAgain: boolean, why?: string) => void;
  MOVE_TICK_MS: number;
  /** The hub's calls to its machines, and the one way a frame goes to one (machine-calls.ts). */
  machineCalls: MachineCalls["Service"];
  machineCredentials: MachineCredentials["Service"];
  machineCustody: Map<string, SessionCustody>;
  machineFault: (
    machineId: string,
    fault: MachineFault,
    words?: { next?: boolean }
  ) => string;
  /** What reads files off a machine as a reader there reads them (artifacts/design-files.ts). */
  machineFiles: MachineFiles;
  machineFleetItems: (machineId: string) => FleetItems;
  machineName: (machineId: string) => string;
  machinePause: MachinePause;
  machinePresence: (machineId: string) => Presence;
  machineRow: SessionCallsDeps["machineRow"];
  machineStages: MachineStages;
  marketplaceLinks: Map<string, MarketplaceLink>;
  /** A fleet server as a read says it: every secret as set. */
  maskedMcp: (name: string) => FleetMcpServerView | undefined;
  mayRun: (status: string) => boolean;
  mcpChanges: FleetMcpChanges;
  mcpReady: Promise<unknown>;
  merging: MergeDeps;
  /** What `harness` lists on `machineId` (core `modelListingOn`). */
  modelListing: (machineId: string, harness: HarnessKind) => ModelListing;
  modelRefusal: (
    machineId: string,
    harness: HarnessKind,
    model: string | undefined
  ) => string | undefined;
  /** limit-moves.ts `moveAtMessage`: a message that starts a turn in a running, cold session moves it first when its account no longer holds it. */
  moveAtMessage: (
    row: ReturnType<ClosureContext["db"]["getInstancesByIds"]>[number]
  ) => boolean;
  moveByHand: (
    row: StoredRow,
    account: Account
  ) => Promise<
    | {
        accountId: string;
        state: "moved" | "pending";
        why: string;
      }
    | { refusal: string }
  >;
  movedFrom: () => Map<string, string>;
  moveKey: ({
    machineId,
    store,
    storeProvider,
  }: Pick<LoginMove, "machineId" | "store" | "storeProvider">) => string;
  moveResults: LoginMoveResults;
  moveRowsToAccount: (
    machineId: string,
    rows: readonly {
      harness: HarnessKind;
      id: string;
      sessionId?: string | null | undefined;
    }[],
    accountId: string | null,
    stop?: boolean,
    work?: HeldWork
  ) => Promise<{
    ended: Map<string, MoveEnded>;
    kept: Map<string, Kept>;
    moved: string[];
  }>;
  moves: ReturnType<typeof createMoves>;
  /** Whether a message to a session waits for its move (limit-moves.ts `moveAtMessage`). */
  movingAtMessage: (instanceId: string) => boolean;
  movingFor: (row: {
    accountId?: string | null;
    harness: HarnessKind;
    machineId: string;
    model?: string | null;
  }) => LoginMove | undefined;
  movingLogins: () => LoginMove[];
  nameFromFirstTurn: (instanceId: string, raw: string) => string;
  nameFromLiveTurn: (instanceId: string, message: unknown) => void;
  nameStoredSessions: (machineId: string) => Promise<void>;
  /** The tasks waiting on the person by themselves (needs-rows.ts). */
  needsRows: NeedsRows;
  /** project-joining.ts `newProject`, typed from project-making.ts as `createOrJoinProject` is: `POST /api/projects` and `project_create`. */
  newProject: NewProject;
  notCarried: (
    instanceId: string,
    why: string,
    riding?: Pick<ContinuationRow, "createdAt" | "request">
  ) => void;
  noteActivity: (instanceId: string) => void;
  noteAtLimit: (
    row: {
      derivedTitle?: string | null;
      harness: HarnessKind;
      id: string;
      sessionId: string | null;
      title?: string | null;
    },
    move: AccountMove,
    id?: string,
    at?: number
  ) => void;
  /** What a machine's answer to a Codex sign-in or sign-out settled (account-signin.ts `noteCodexSignin`). */
  noteCodexSignin: (
    accountId: string,
    machineId: string,
    signedIn: boolean
  ) => void;
  noteFetch: (
    row: { skill: string } | { plugin: string },
    before: FetchedCopy,
    after: FetchedCopy,
    error: string | undefined
  ) => boolean;
  noteFreshStart: (row: InstanceRow) => void;
  noteInterrupt: (instanceId: string, hold?: boolean) => void;
  noteLimitStop: (
    instanceId: string,
    neutral: {
      atLimit?: true | undefined;
      is_error?: boolean | undefined;
      limitResetsAt?: number | undefined;
      recovered?: boolean | undefined;
    }
  ) => void;
  notifications: ReturnType<typeof createNotifications>;
  /** The hub's offers waiting on the person, as Needs you lists them (offers-waiting.ts). */
  offersWaiting: OffersWaiting;
  /** Whether a machine's agent is connected. */
  online: (machineId: string) => boolean;
  onlineMachines: () => string[];
  /** The open questions to the person a session and its delegation tree asked, said with each turn, and its project's whole list (open-asks.ts). */
  openAsks: OpenAsks;
  openInstance: (row: Parameters<DbShape["openInstance"]>[0]) => void;
  openItems: ReturnType<typeof createOpenItems>;
  opensContinuation: (instanceId: string, uuid: string) => boolean;
  originKeyOf: (id: string) => string | undefined;
  outcomeOf: SessionCallsDeps["outcomeOf"];
  /**
   * Which of an account's rows on a machine ran on the store its sign-out
   * there takes away: all but its Codex sessions while its Codex home there
   * stays signed in (account-carry.ts `outOfStore`).
   */
  outOfStore: (
    accountId: string,
    machineId: string
  ) => (row: { harness: HarnessKind }) => boolean;
  oweBack: (row: SentMessageRow, machineId: string) => Promise<boolean>;
  owedAfterBoard: () => ClientPayload[];
  owedCarries: Map<string, Promise<void>>;
  owedMoves: {
    get: (instanceId: string) => OwedMove | undefined;
    has: (instanceId: string) => boolean;
    list: () => [string, OwedMove][];
    set: (instanceId: string, owed: OwedMove) => void;
    delete: (instanceId: string) => void;
  };
  owedOn: (row: StoredRow, use?: AccountUse) => StoredRow;
  owedTargets: () => Map<string, string>;
  /**
   * What a start's harness would run on by itself, asked of its machine
   * where that depends on the start's directory (pi, server.ts); undefined
   * where nothing is asked.
   */
  ownDefaultOf: (
    machineId: string,
    payload: NamedSpawn
  ) => Promise<
    | OwnDefault
    | undefined
    | SilentProblem
    | ReturnType<
        typeof problem<502, { code: "spawn-default-unnamed"; detail: string }>
      >
  >;
  ownMachineId: Promise<string>;
  ownMachineIdRead: string | undefined;
  ownsPermission: (parked: ArrivingAsk) => boolean;
  parkForPerson: (envelope: ArrivingAsk, outlivesHub?: boolean) => void;
  passkeyRelay: ReturnType<typeof createPasskeyRelay>;
  pending: PendingShape;
  /** Every Codex sign-out still waiting for its sessions (account-signin.ts `codexLeaving`). */
  pendingCodexLeaves: () => { accountId: string; machineId: string }[];
  pendingInstalls: Map<
    string,
    {
      /** Presses that came while it ran, by their own request ids: each answered with its answer (relay-control.ts). */
      joined?: {
        dashboard: ClientSocket;
        requestId: string;
        replyAsFrame: boolean;
      }[];
      machineId: string;
      newest?: string | undefined;
      toolId: string;
    }
  >;
  pendingKey: (accountId: string, machineId: string, codex?: boolean) => string;
  pendingSignins: Map<string, PendingAccountSignin>;
  /** A model picked while a session owes a move, judged against the account it lands on and carried with it (limit-moves.ts). */
  /** A setting's pick sent to a session's process and not yet answered, by its request (server.ts). */
  pickAsks: Map<string, { instanceId: string; pick: SettingPick }>;
  pickWithMove: (
    row: StoredRow,
    model: string
  ) => "carried" | { refusal: string } | undefined;
  placedOn: (machineId: string, accountId: string) => boolean;
  placementInput: (
    machineId: string,
    payload: NamedSpawn,
    task: { accounts?: string[] | null; projectId?: string | null },
    fork: { accountId: string | null } | undefined
  ) => PlacementInput | undefined;
  /** Where a handle's work is, who reaches it, and what a carried link hands (places.ts). */
  places: Places;
  placeWhere: WorkItemCallsDeps["placeWhere"];
  planChanges: PlanChangeCalls | undefined;
  plans: ReturnType<typeof createPlans>;
  pluginRow: (row: FleetPlugin) => FleetPlugin;
  prepareContinuation: SessionCallsDeps["prepareContinuation"];
  presenced: (envelope: HubEnvelope<"send">) => HubEnvelope<"send">;
  presenceSaid: (request: Request) => string | null;
  previewListeners: ReturnType<typeof createPreviewListeners>;
  previewService: ReturnType<typeof createPreviewService>;
  /** What session `from`'s panel shows is `to`'s, the session it goes on as (artifact-pages.ts). */
  previewsGoOn: (from: string, to: string) => void;
  /** What machine `machineId` serves was told again where it is shown: its presence or pause moved (server.ts `previewsMoved`). */
  previewsOnMachineMoved: (machineId: string) => void;
  /** Why the hub knows an artifact's preview can't be shown now (preview-unavailable.ts). */
  previewUnavailable: PreviewUnavailableOf;
  /** Reads an account's models and usage through its Claude Code on a machine (account-probes.ts). */
  probeAccount: AccountProber;
  processFailed: (
    instanceId: string,
    reason: string,
    kind?: LastErrorKind
  ) => void;
  processGeneration: (
    row: ReturnType<DbShape["getInstancesByIds"]>[number]
  ) => string;
  processMayRun: (row: { id: string; status: string }) => boolean;
  /** The project whose folder holds a folder on a machine (spawns.ts `projectAtFolder`). */
  projectAtFolder: (machineId: string, cwd: string) => string | undefined;
  projectEdits: ReturnType<typeof createProjectEdits>;
  projectMemory: ReturnType<typeof createMemory>;
  projectMoved: (
    projectId: string,
    machines: Iterable<string>,
    folderMoved: boolean
  ) => void;
  projectOffers: ReturnType<typeof createProjectOffers>;
  projectOut: ReturnType<typeof createProjectOut>;
  projectStops: ReturnType<typeof createProjectStops>;
  projectsChanged: () => void;
  projectTypes: ProjectDelegateTypes;
  providerRetries: ReturnType<typeof createProviderRetries>;
  publishDelegateEvent: (machineId: string, event: DelegateEvent) => void;
  publishSend: (row: SentMessageRow) => void;
  publishStalls: () => void;
  publishUsage: (machineId?: string) => void;
  pullOwnersBackfill: PullOwnersBackfill;
  pulses: Map<string, SessionPulse>;
  push: ReturnType<typeof createPush>;
  pushAgents: (machineId: string) => Promise<void>;
  /** A parent's grants of reach to its delegates, and the asks for it (reach-calls.ts). */
  reachCalls: ReachCalls;
  readMachineMedia: (
    machineId: string,
    path: string,
    range?: FsPayload["range"]
  ) => Promise<
    | { bytes: Uint8Array<ArrayBuffer>; mediaType: string; size?: number }
    | "offline"
    | "timeout"
    | { refused: string }
  >;
  readMarketplaceSource: (source: string) => Promise<MarketplaceRead>;
  rebalanceNotices: RebalanceNotice[];
  reconnectingFor: (machineId: string) => number;
  recordDelegateAnswer: (
    machineId: string,
    instanceId: string,
    requestId: string,
    result: PermissionResult,
    from: AnswerFrom
  ) => void;
  recordSessionAddress: (
    agent: MachineSocket,
    machineId: string,
    claim: SessionAddress
  ) => void;
  recordTurnUsage: (
    session: Parameters<typeof turnUsageOf>[0] & {
      harness: string;
      machineId: string;
    },
    result: NeutralResultMessage,
    keepAlive: boolean
  ) => void;
  refusedHarness: (
    machineId: string,
    harness: HarnessKind
  ) => string | undefined;
  /** A session's move that was shown waiting didn't happen: its account line says so (limit-moves.ts). */
  refuseMove: (
    row: { accountId?: string | null; id: string; machineId: string },
    to: string,
    why: string
  ) => void;
  registry: RegistryShape;
  relaunchAtRest: (
    machineId: string,
    instanceId: string,
    why: RelaunchFor,
    second?: boolean
  ) => Promise<void>;
  relaunchOnAccount: (
    instanceId: string,
    carry?: OwedCarry,
    live?: boolean
  ) => void;
  relayingPreviews: Set<string>;
  relayJourney: ReturnType<typeof createRelayJourney>;
  releaseHeld: (id: string) => void;
  releaseOne: (send: SentMessageRow) => void;
  releaseOwed: (of: { instanceId: string } | { machineId: string }) => void;
  /** ask-routing.ts `releaseParked`: every prompt a session's process waits on, kept by the hub and refused there, as the session is to start again. */
  releaseParked: (instanceId: string) => void;
  /** Reads what each harness's prompt holds again (ask-routing.ts `releaseTurns`). */
  releaseTurns: () => void;
  removalOf: (account: Account) => { moving: number; staying: number };
  removeWithSessions: (
    account: Account,
    named: string,
    leavesOn: readonly string[]
  ) => { moving: number; staying: number };
  replaceAtWake: (
    row: ReturnType<ClosureContext["db"]["getInstancesByIds"]>[number]
  ) => void;
  reportedContextOf: SessionCallsDeps["reportedContextOf"];
  reportedMachinePath: (
    machineId: string,
    raw: string
  ) => MachinePath | undefined;
  reportToParent: (
    delegate: InstanceRow,
    body: string,
    failed: boolean,
    told?: ReportTold
  ) => void;
  resolvedModel: (
    machineId: string,
    harness: string,
    model: string | null | undefined
  ) => string | null | undefined;
  restarts: ReturnType<typeof hubRestarts>;
  restore: (
    agent: MachineSocket,
    row: InstanceRow,
    reattachOnly?: boolean | "busy" | "inspect" | undefined
  ) => void;
  resumeSpawn: (
    agent: MachineSocket,
    machineId: string,
    row: PublicInstanceRow,
    relaunch?: boolean,
    paced?: boolean
  ) => void;
  retireSession: (instanceId: string) => void;
  ridingReported: (
    machineId: string,
    generation: number | null
  ) => RidingChanges | undefined;
  routines: ReturnType<typeof createRoutines>;
  rowsLeave: (
    accountId: string,
    into: string | null,
    machines?: readonly string[],
    which?: "all" | "at-rest",
    of?: (row: { harness: HarnessKind }) => boolean
  ) => void;
  ruleEngine: RuleEngine;
  ruleRowsOf: ReturnType<typeof createRuleRows>;
  runOnMachine: (
    machineId: string,
    cwd: string,
    cmd: string,
    timeoutMs?: number,
    workspace?: WorkspaceRef,
    how?: CommandOptions
  ) => Promise<CommandResult>;
  SETTLED: Set<
    | "failed"
    | "cancelled"
    | "filing"
    | "starting"
    | "waiting"
    | "started"
    | "summarising"
  >;
  saidCompactionFolded: (
    row: { id: string },
    plan: ReturnType<DbShape["atLimit"]["compaction"]>,
    to: string
  ) => void;
  sayCompaction: (
    plan: { instanceId: string; lineId: string; move: MovedLine | null },
    stage: CompactStage
  ) => void;
  sendFromHub: (
    machineId: string,
    instanceId: string,
    content: string,
    from: LabelledRow,
    uuid: string,
    extras?: Pick<SendPayload, "images" | "attachments">,
    said?: {
      origin?: SentMessage["origin"] | undefined;
      personSaid?: string[];
    }
  ) => void;
  sendLines: (
    instanceId: string | undefined,
    entries: SessionMessage[],
    newest: boolean,
    start: boolean
  ) => { record: SendRecord }[];
  sendRefusal: (
    instanceId: string,
    origin: NeutralOrigin
  ) =>
    | {
        gone?: true | undefined;
        reason: string;
        refusal?: StoredSendRefusal | undefined;
      }
    | undefined;
  /** A frame to a client's socket (wire-socket.ts). */
  sendToClient: SendToClient;
  sentFrame: (arg0: SendPayload) => SentMessage;
  sessionAsleep: (instanceId: string) => void;
  sessionIdle: (row: { id: string; machineId: string }) => Promise<boolean>;
  /** Who owns a pull request, a merge request or an issue: the session that opened it (session-items.ts). */
  sessionItems: SessionItems;
  sessionName: WorkItemCallsDeps["sessionName"];
  sessionStartOf: (
    where: SessionLocation,
    signal: AbortSignal
  ) => Promise<string>;
  sessionWorkspace: SessionCallsDeps["sessionWorkspace"];
  settledContinuation: SessionCallsDeps["settledContinuation"];
  /** What an ended session was sent and has not read, decided: failed whole, or only what its stop ends (sends.ts `settleEnded`). */
  settleEnded: (
    instanceId: string,
    why: string,
    keep: "none" | "newer",
    refusal?: StoredSendRefusal | undefined
  ) => void;
  settleMode: (
    machineId: string,
    payload: NamedSpawn,
    fallback?: string | null
  ) =>
    | { payload: SettledSpawn; permissionMode: string | null }
    | { refusal: string; ask?: ModeAsk };
  settlePending: (
    instanceId: string,
    why: string,
    unstored: Unstored,
    only?: (send: SentMessageRow) => boolean,
    decided?: () => void,
    refusal?: StoredSendRefusal
  ) => void;
  settleProviderSignin: (
    account: Account,
    machineId: string,
    result: ProviderSigninResult
  ) => Promise<ProviderSigninResult | { error: string }>;
  settleSignin: (
    account: Account,
    machineId: string,
    finished: SigninFinished
  ) =>
    | Promise<ProviderSigninResult | { error: string }>
    | Promise<AccountSigninResult | { error: string }>;
  sharedProblem: (
    name: string,
    config: Record<string, unknown>,
    bound: string | null | undefined,
    shared: boolean
  ) => string | undefined;
  /**
   * What the dashboard's shell shows from its first screen, whole, for one
   * socket (dashboard-greeting.ts): the person and this page's machine, the
   * approved actions and fleet watch's notices waiting on you, the offers
   * waiting and the standing project offers, the fleet's limits and spend,
   * HTTPS on the tailnet name and the stream relay's journey with this
   * page's domain.
   */
  shellNow: (ws: AuthSocket<ClientSocket>) => ClientPayload[];
  /**
   * The sign-ins a session in `harness` can run on: Codex's own for a
   * Codex session (account-signin.ts `signinsFor`, placement.ts
   * `harnessSignins`).
   */
  signinsFor: (harness: string) => AccountSignin[];
  /** Whether a machine has said its sign-ins for a harness yet (account-signin.ts `signinsHeard`). */
  signinsHeard: (harness: string, machineId: string) => boolean;
  /** Signs Codex alone out of an account on a machine, its Codex sessions there first (limit-moves.ts `signOutCodex`). */
  signOutCodex: (
    account: Account,
    named: string,
    machineId: string,
    leaves: boolean
  ) => { moving: number; staying: number };
  signOutEverywhere: (
    account: Account,
    machineIds: string[]
  ) => Promise<{ failed: string[]; later: string[]; silent: string[] }>;
  signOutMachine: (
    account: Account,
    named: string,
    machineId: string,
    leaves: boolean
  ) => { moving: number; staying: number };
  silentWords: (
    machineId: string,
    answer: { kind: "unanswered"; after: number; reason: "timeout" | "dead" }
  ) => string;
  skillChoices: Map<string, string[]>;
  skillRow: (row: FleetSkillMeta) => FleetSkillMeta;
  socketAddress: (ws: AuthSocket) => string | null;
  spendNow: () => UsageSpend;
  sshRecordOf: (ws: AuthSocket) => string | undefined;
  sshTunnels: SshTunnels;
  stageHeard: (machineId: string, frame: StageFrame) => void;
  stalledNow: () => string[];
  stallOf: (_instanceId: string) => Stall | undefined;
  startCompaction: (
    row: { id: string; machineId: string },
    line: string,
    move: MovedLine,
    stopped: false | "limit" | "signin",
    picked?: string
  ) => void;
  startContinuation: SessionCallsDeps["startContinuation"];
  startHold: (
    machineId: string
  ) =>
    { kind: "build" | "paused" | "update" | "away"; words: string } | undefined;
  /** What a start begins with: its delegate type's starting set, else its project's; a resume takes its conversation's. */
  startingSetOf: (
    payload: Pick<
      NamedSpawn,
      | "clean"
      | "delegateType"
      | "instanceId"
      | "projectId"
      | "resume"
      | "skills"
    >
  ) => { startingSet: StartingSet | null } | { refusal: string };
  /** A first turn refused on a model the hub chose, moved to its next pick (start-model-moves.ts). */
  startModelMoves: ReturnType<typeof createStartModelMoves>;
  startMove: (
    machineId: string,
    store: HomeStore,
    found: {
      identity: AccountIdentity;
      kind: AccountKind;
      provider: AccountProvider;
      storeProvider: string;
    }
  ) => Promise<
    | { error: string; status: 409 }
    | {
        accountId: string;
        email: string;
        provider: AccountProvider;
        store: HomeStore;
        waitingFor: number;
      }
  >;
  /** A start has gone to its machine (start-holds.ts `sendStart`): its item's held inputs go (work-items.ts `startSent`). */
  startSent: (instanceId: string) => void;
  startsFreed: (_machineId: string) => void;
  startsOnHomeLogin: (machineId: string, payload: SpawnPayload) => boolean;
  startsTurnIn: (
    row: ControlledRow & { id: string; status: string },
    {
      origin,
      shouldQuery,
    }: { origin: NeutralOrigin; shouldQuery?: boolean | undefined }
  ) => boolean;
  /** No answer came to the session's start under this request while its machine could give one: whoever waits on it hears what became of it (server.ts). */
  startUnanswered: (instanceId: string, requestId: string) => void;
  stepping: Set<string>;
  stepUuids: (plan: LimitCompaction) => string[];
  /** The waits sessions set on their plans' steps, and their wakes (step-waits.ts). */
  stepWaits: StepWaits;
  stepWords: (stage: LimitCompactionStage) => string;
  /**
   * The machine's word on the stop it was sent for the session's process
   * `processGeneration`: what the log says became of it, whether or not that
   * stop still stands on the session.
   */
  stopAnswered: (
    stop: {
      instanceId: string;
      machineId: string;
      processGeneration: string | undefined;
    },
    outcome: "failed" | "runner-gone"
  ) => void;
  /** Whether a stop given to the session waits for its delegates to end before its own end is asked (tree-stops.ts `awaited`). */
  stopAwaited: (instanceId: string) => boolean;
  /** The person's Stop of a session, or its Discard, and the machine's bounded receipt (server.ts). */
  stopByPerson: (stop: {
    discard: boolean;
    instanceId: string;
    machineId: string;
    requestId: string;
  }) => Promise<ControlResult>;
  stopCompaction: (instanceId: string) => void;
  /** What a stop marked and nothing settled is decided, its process gone and no stop standing (sends.ts `stopOver`). */
  stopOver: (instanceId: string) => void;
  stopProjectBrowsers: (projectId: string) => Promise<string | undefined>;
  /** The person stopped the session, by a Stop or an interrupt (sends.ts). */
  stoppedByPerson: (instanceId: string) => void;
  storedAnswer: (
    id: string,
    ended: boolean,
    signal: AbortSignal
  ) => Promise<string | undefined>;
  /** Recent's stored transcripts, kept off each machine's catalog (stored-recent.ts). */
  storedRecent: ReturnType<typeof createStoredRecent>;
  storedWindow: (
    where: TranscriptWhere,
    window: WindowAsk,
    signal: AbortSignal
  ) => Promise<TranscriptWindow | Extract<HistoryRead, { fault: string }>>;
  streamRelay: ReturnType<typeof createStreamRelay>;
  streams: StreamHubShape;
  summarisers: Set<string>;
  summarizerOf: (row: { accountId?: string | null }) => {
    harness: HarnessKind;
    model: string;
  };
  summaryMoveFailed: (row: ContinuationRow, reason: string) => void;
  tabNamed: (asked: string, machine: string | null) => Promise<TabNamed>;
  tailnetHttps: TailnetHttps["Service"];
  takenUpBy: (
    row: ControlledRow | undefined,
    origin: NeutralOrigin
  ) => TakenUpBy | undefined;
  takeOwedMove: (row: StoredRow) => StoredRow;
  takeUpOwedMove: (
    instanceId: string,
    carry?: OwedCarry
  ) => Promise<void> | undefined;
  taskAccounts: (
    projectId: string | null | undefined,
    taskId: string | null | undefined
  ) => TaskAccounts;
  tasks: ReturnType<typeof createTasks>;
  tellEndedByMove: (row: {
    harness: HarnessKind;
    id: string;
    machineId: string;
  }) => void;
  /** Tells the session that directs `session` what the person asked it themselves, and how it answered (ask-routing.ts). */
  tellPersonAsked: (
    session: InstanceRow,
    asked: readonly SentMessageRow[],
    answer: string
  ) => void;
  tellSession: (
    instanceId: string,
    text: string,
    arg2: {
      line?: string;
      live?: "running" | "ended";
      name: string;
      quiet?: boolean;
      uuid?: string;
    }
  ) => void;
  tickLeaves: () => void;
  tickMoves: () => void;
  toolCallKeys: ToolCallKeys["Service"];
  /** Whether each machine's tool cells are its connection's now (tool-facts.ts). */
  toolFacts: ToolFactsShape;
  /** Something a tool listing reads beside its session moved (a connection, a delegate type, an area, the fleet): every listing made again, every open list looked at (delegation-mcp.ts). */
  toolInputsChanged: () => void;
  toolReleases: ToolReleases;
  touched: Map<string, number>;
  transcripts: ReturnType<typeof createTranscripts>;
  treeStops: ReturnType<typeof createTreeStops>;
  /** The trigger router (triggers.ts), once made. */
  triggers: Triggers | undefined;
  turnFacts: SessionCallsDeps["turnFacts"];
  turnInFlight: ReturnType<typeof turnState>;
  turnOver: (instanceId: string) => void;
  turnWaiters: Map<
    string,
    { machineId: string; resolve: () => void; reject: (error: Error) => void }
  >;
  /** A project's delegate type proposals, the person's asks (type-proposals.ts). */
  typeProposals: TypeProposals;
  /** A row's delegate type as a spawn names it, with the tools that type denies. */
  typeSettingsOf: (
    row: Pick<InstanceRow, "delegateType" | "delegateTypeProject">
  ) => Pick<SpawnPayload, "delegateType" | "denyTools" | "useInstead">;
  unansweredError: (
    machineId: string,
    answer: Unanswered,
    what: string
  ) => Error;
  unansweredFault: (machineId: string, answer: Unanswered) => string;
  undoRemovedSignin: (account: Account, machineId: string) => Promise<string>;
  unlocatedWords: (id: string, machines: string[]) => string;
  unnoteAtLimit: (row: { id: string }, id: string) => void;
  unpushable: Map<string, string>;
  /** Why no start of `harness` can run on `machineId` for want of a sign-in (account-signin.ts `unsignedHarness`); undefined when one can. */
  unsignedHarness: (machineId: string, harness: string) => string | undefined;
  unstrand: (instanceId: string) => void;
  /** Update all of a tool: CawCo's copies on connected, unpaused machines; the rest left, with why (tool-installs.ts `updateAll`). */
  updateAll: (toolId: string) => {
    left: { machineId: string; why: "away" | "own" | "paused" }[];
    sent: string[];
  };
  /** Agents' usability feedback on CawCo's tools (usability-feedback.ts). */
  usabilityFeedback: UsabilityFeedback;
  usageCounter: UsageCounter;
  waitsForContinuation: (instanceId: string, uuid: string) => boolean;
  wakeForSend: (
    agent: MachineSocket,
    machineId: string,
    instanceId: string
  ) => void;
  wakesForSend: (row: {
    continuedInto: string | null;
    forkStart: ForkStart | null;
    harness: string;
    id: string;
    lastErrorKind: LastErrorKind | null;
    sessionId: string | null;
    status: string;
  }) => boolean;
  watch: FleetWatch | undefined;
  welcomeConverge: WelcomeConverge;
  withdrawOwed: (row: SentMessageRow) => boolean;
  withdrawPending: (
    row: SentMessageRow,
    machineId: string
  ) => Promise<"withdrawn" | "started">;
  /** Refuses a prompt at its process in words, its turn going on (relay-control.ts). */
  withdrawPrompt: (ask: ArrivingAsk, words: string) => Promise<void>;
  workItems: ReturnType<typeof createWorkItems>;
  workspaceArchived: (workspace: WorkspaceRow) => void;
  workspaceRetire: { sweep: () => Promise<RetireSweep> };
  /** The write door (writes.ts). */
  writes: SessionCallsDeps["writes"];
}
