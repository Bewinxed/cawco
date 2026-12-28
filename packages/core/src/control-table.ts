/**
 * THE CONTROL TABLE: every control a hub (or a client through it) calls on a
 * machine's agent or on a session's process there, by its name, with the
 * arguments it takes and what it answers. A control's name fixes both: the
 * hub's caller is typed from it, the agent's handler gets its arguments as
 * the table says them (agent session.ts `declareControl`), and the agent
 * parses them once where they arrive off the socket ({@link readControl},
 * control-args.ts). What the hub reads of each answer is parsed against its
 * reply's schema (control-replies.ts), which the table's `result` holds to.
 */

import type {
  AccountCheck,
  AccountIdentity,
  AccountJoinedOn,
  AccountKind,
  AccountProbe,
  AccountSigninAnswer,
  HomeCredential,
  HomeLogin,
  HomeLoginMoved,
  LentAccess,
  ProviderAccountReading,
  ProviderSigninChallenge,
  ProviderSigninResult,
} from "./accounts";
import type { PictureAsk, PictureTaken } from "./artifact-picture";
import type { BinaryUpdatePolicy } from "./binary-updates";
import type {
  BrowserAskedPage,
  BrowserFrame,
  BrowserHandback,
  BrowserInjectAdvertArgs,
  BrowserKeyArgs,
  BrowserListenArgs,
  BrowserListening,
  BrowserPageArgs,
  BrowserPasskeyAnswerArgs,
  BrowserRow,
  BrowserShieldArgs,
  BrowserSignInsArgs,
  BrowserStartArgs,
  BrowserViewerSession,
  BrowserViewersArgs,
  CarriedSignIn,
  PasskeyScanArgs,
} from "./browser";
import type { CanvasScreenClose, CanvasScreenOpen } from "./canvas";
import type { MachineCapabilities } from "./capabilities";
import type { CommandResult, CommandRun } from "./commands/controls";
import type { CommitMakersAnswer, CommitMakersAsk } from "./commit-makers";
import type {
  GhAccount,
  GhRepoList,
  GhRepoLookup,
  GhToken,
} from "./connections";
import type {
  ContinuationRead,
  ContinuationReadOptions,
} from "./continuation-read";
import type { ElementsFound, FindAsk } from "./element-asks";
import type {
  TranscriptAnswer,
  TranscriptLogAnswer,
  TranscriptLogAsk,
  TranscriptPlaces,
  TranscriptPlacesQuery,
  TranscriptQuery,
  TranscriptTurns,
  TranscriptTurnsQuery,
} from "./find";
import type {
  ConfigInspection,
  FleetAck,
  FleetDelta,
  MachineHookScript,
  MachineMemorySet,
  SkillFile,
} from "./fleet";
import type {
  FolderCarried,
  FolderCarryAsk,
  FolderMoveCopied,
  FolderMoveCopyAsk,
  FolderMoveDropAsk,
  FolderMovePlaceAsk,
  FolderMoveReadAsk,
  FolderMoveReading,
  FolderMoveRemoveAsk,
  FolderMoveRemoved,
  FolderMoveRenameAsk,
  FolderMoveRenamed,
  PausedForMove,
} from "./folder-move";
import type { FolderWorkRead } from "./folder-work";
import type { ForgeReadAsk, ForgeReadVerdict } from "./forge-read";
import type { ForgeToolCall, ForgeToolVerdict } from "./forge-tools";
import type { ForgeAsk, ForgeVerdict } from "./git-post";
import type { AgentBusyReport, SessionCredentialInstall } from "./harness";
import type { AgyAccountRecord } from "./harness/agy-account";
import type { EffortLevel, HarnessKind, ModelInfo } from "./harness/kinds";
import type { PermissionMode } from "./harness/modes";
import type {
  GeneratedImage,
  ImageGenerationRequest,
} from "./image-generation";
import type {
  MoveCancelled,
  MoveCloned,
  MoveCloneRequest,
  MoveInspection,
  MoveLfsRequest,
  MoveLfsResult,
  MovePrepared,
  MovePrepareRequest,
  MoveRemoteAuth,
  MoveSnapshotRequest,
  MoveSnapshotResult,
} from "./move";
import type { ChangedOrigin } from "./origin-trust";
import type { PreviewStarted, PreviewStopArgs } from "./preview/protocol";
import type { PreviewStartArgs } from "./preview/upstream";
import type { ControlPayload, UpdateAsk, UpdateReport } from "./protocol";
import type {
  CarrySessionOutcome,
  CarrySessionRequest,
  CatalogDir,
  ContextUsage,
  ConversationsKept,
  CustodyPresence,
  CustodyRow,
  FleetMcpChange,
  FleetMcpTakeAnswer,
  FolderFileSides,
  FolderFiles,
  FolderPatch,
  GitChanges,
  HearsOf,
  KeepConversationsRequest,
  MessagesAsk,
  PermissionModeSet,
  RanConversation,
  SendWithdrawal,
  SessionContextRead,
  SessionCustodyRead,
  SessionListAsk,
  SleepAnswer,
  SpinOffHeld,
  TaskOutput,
  WindowRead,
  WorkInFlight,
} from "./session/controls";
import type {
  AuthState,
  McpServerStatus,
  NeutralSessionInfo,
  PermissionResult,
  SessionMessage,
  StoredRun,
  SupportedCommands,
} from "./session-messages";
import type {
  DesignLook,
  DesignMap,
  DesignOpened,
  DesignQuery,
  RenderAsk,
  ServedPicture,
  ServeSpec,
  SheetWrite,
  StageEnsure,
  StageOpened,
  StageRendered,
  StageState,
  StageWarm,
  StageWritten,
} from "./stage";
import type {
  StageBuild,
  StageBuildAnswer,
  StageBuildDrop,
  StageBuildDropped,
  StageBuildFiles,
  StageBuildFilesAsk,
} from "./stage-build";
import type { TuneAsk, TuneTraced } from "./stage-tune";
import type {
  RelayCertified,
  RelayCertifyArgs,
  RelayFrame,
  RelayProveArgs,
  RelayRenewArgs,
  RelayRenewed,
  RelayRuntimeRead,
  RelayStartArgs,
} from "./stream-relay";
import type { ToolStatus } from "./tools";
import type { TranscriptWindow } from "./transcript-types";
import type {
  FolderLook,
  FolderLookAsk,
  FolderRemake,
  FolderRemoved,
  FolderState,
  HostScratchAsk,
  InputPiece,
  InputsAdmitted,
  InputsLanded,
  InputsPlace,
  InputsRead,
  InputsRoom,
  InputWant,
  MocksGiven,
  OutputNamed,
  OutputRead,
  OutputsCarried,
  OutputsCarryAsk,
  OutputsListed,
  OutputsWhole,
  OwnFolderPointed,
  OwnFolderRest,
  OwnFolderRetire,
  OwnFolderRetired,
  PlacePush,
  PlaceRepo,
  RemoveFolder,
  WorkspaceArchive,
  WorkspaceArchived,
  WorkspaceBundleAsk,
  WorkspaceChanges,
  WorkspaceCheckout,
  WorkspaceCommit,
  WorkspaceCut,
  WorkspaceFirstSession,
  WorkspaceFolders,
  WorkspaceLanded,
  WorkspaceRef,
  WorkspaceSaved,
  WorkspaceWorkEnd,
} from "./workspace/controls";

/**
 * What a control the hub reads answers: a value JSON carries, so never
 * `undefined`. JSON drops an `undefined` result, its reply reaches the hub
 * with none, and the reply's schema refuses it as no reply of its type
 * (control-replies.ts): `getSessionInfo` answered nothing for a session no
 * harness held, and every locate of a deleted session stood as unanswered
 * (nightly 8207). "Not here" is `null`. A result type that includes
 * `undefined`, or an optional one, fails this constraint.
 */
type WireResult = NonNullable<unknown> | null;

/** A control's entry: the arguments it is called with, in order, and what its handler answers ({@link WireResult}). */
interface Entry<Args extends unknown[], Result extends WireResult> {
  args: Args;
  result: Result;
}

/**
 * A control whose answer no caller reads but for whether the call failed
 * (control-replies.ts `UNREAD`): its handler answers what it likes, nothing
 * included.
 */
interface Unread<Args extends unknown[]> {
  args: Args;
  result: unknown;
}

/**
 * Each control by its name: the value of its `CONTROL_*` constant (or its
 * module's own name for it), which the hub and the agent call it by.
 */
interface ControlTable {
  abandon: Entry<[requestId: string], { stopped: boolean }>;
  accountLent: Unread<
    [
      requestId: string | null,
      answer: LentAccess | { error: string },
      accountId?: string | null,
    ]
  >;
  acknowledgeSessionAddress: Unread<
    [sessionId: string, generation: string, acknowledged: boolean]
  >;
  agentBusy: Entry<[], AgentBusyReport>;
  artifactFind: Entry<[ask: FindAsk], ElementsFound>;
  artifactPicture: Entry<[ask: PictureAsk], PictureTaken>;
  beginAccountLogin: Entry<
    [account: string, kind: AccountKind],
    ProviderSigninChallenge
  >;
  beginAgyLogin: Entry<
    [account: string, record: AgyAccountRecord],
    ProviderSigninChallenge
  >;
  /** `here`: for a browser on the machine, whose approval comes back to Codex by itself; absent, a device code. */
  beginCodexLogin: Entry<
    [account: string, here?: boolean],
    ProviderSigninChallenge
  >;
  beginProviderLogin: Entry<
    [account: string, provider: string],
    ProviderSigninChallenge
  >;
  borrowAccount: Entry<
    [
      account: string,
      lender: string,
      lent: LentAccess,
      store: HomeCredential["store"],
      storeProvider: string,
      expected: AccountIdentity,
    ],
    HomeLoginMoved
  >;
  "browser.handback": Entry<[ask: BrowserKeyArgs], BrowserHandback>;
  "browser.injectAdvert": Unread<[ask: BrowserInjectAdvertArgs]>;
  "browser.listen": Entry<[ask: BrowserListenArgs], BrowserListening>;
  "browser.page": Entry<[ask: BrowserPageArgs], BrowserAskedPage>;
  "browser.passkeyAnswer": Unread<[ask: BrowserPasskeyAnswerArgs]>;
  "browser.passkeyRefuse": Unread<[ask: BrowserKeyArgs]>;
  "browser.remove": Unread<[ask: BrowserKeyArgs]>;
  "browser.rows": Entry<[], BrowserFrame>;
  "browser.shield": Entry<[ask: BrowserShieldArgs], BrowserRow>;
  "browser.signInRead": Entry<[ask: BrowserKeyArgs], CarriedSignIn>;
  "browser.signIns": Entry<[ask: BrowserSignInsArgs], BrowserRow | null>;
  "browser.start": Entry<[ask: BrowserStartArgs], BrowserRow>;
  "browser.stop": Entry<[ask: BrowserKeyArgs], BrowserRow | null>;
  "browser.viewers": Unread<[ask: BrowserViewersArgs]>;
  "browser.viewerToken": Entry<[ask: BrowserKeyArgs], BrowserViewerSession>;
  cancelBinaryUpdate: Unread<[]>;
  cancelCommand: Entry<[runId: string], boolean>;
  canvasScreenClose: Unread<[close: CanvasScreenClose]>;
  canvasScreenOpen: Unread<[open: CanvasScreenOpen]>;
  carrySessions: Entry<
    [requests: CarrySessionRequest[]],
    Record<string, CarrySessionOutcome>
  >;
  checkAccount: Entry<[account: string], AccountCheck>;
  cloneHolding: Entry<[path: string], WorkspaceRef | null>;
  commitMakers: Entry<[ask: CommitMakersAsk], CommitMakersAnswer>;
  completeAccountLogin: Entry<
    [code: string | null, account: string, expected?: AccountIdentity | null],
    AccountSigninAnswer
  >;
  completeAgyLogin: Entry<
    [pasted: string, account: string],
    ProviderSigninResult
  >;
  completeCodexLogin: Entry<[account: string], ProviderSigninResult>;
  completeProviderLogin: Entry<
    [code: string | null, account: string, expected?: AccountIdentity | null],
    ProviderSigninResult
  >;
  /** `policy`, the hub's, which the machine reads again where it keeps it. */
  configureBinaryUpdates: Unread<[policy: BinaryUpdatePolicy]>;
  connectAgy: Entry<
    [
      account: string,
      record: AgyAccountRecord,
      key: string | null,
      expected?: AccountIdentity | null,
    ],
    ProviderSigninResult
  >;
  deleteSession: Unread<
    [sessionKey: string, dir?: CatalogDir, accountId?: string | null]
  >;
  fleetDelta: Entry<[delta: FleetDelta], FleetAck>;
  fleetMcpChanged: Entry<[changes: FleetMcpChange[]], FleetMcpTakeAnswer>;
  fleetMcpHeal: Entry<[names?: string[] | null], FleetMcpTakeAnswer>;
  fleetSettings: Unread<[]>;
  fleetStatus: Unread<[]>;
  folderChanged: Entry<[dir: string], boolean | null>;
  folderCommands: Entry<
    [cwd: string, account?: string | null, model?: string | null],
    SupportedCommands
  >;
  folderFileSides: Entry<
    [dir: string, base: string, path: string, from: string | null],
    FolderFileSides
  >;
  folderFiles: Entry<[dir: string], FolderFiles>;
  folderLook: Entry<[asked: FolderLookAsk], FolderLook>;
  folderMoveCopy: Entry<[ask: FolderMoveCopyAsk], FolderMoveCopied>;
  folderMoveDrop: Entry<[ask: FolderMoveDropAsk], { dropped: boolean }>;
  folderMovePlace: Entry<[ask: FolderMovePlaceAsk], { placed: true }>;
  folderMoveRead: Entry<[ask: FolderMoveReadAsk], FolderMoveReading>;
  folderMoveRemove: Entry<[ask: FolderMoveRemoveAsk], FolderMoveRemoved>;
  folderMoveRename: Entry<[ask: FolderMoveRenameAsk], FolderMoveRenamed>;
  folderPatch: Entry<[dir: string], FolderPatch>;
  folderSessionsCarry: Entry<[ask: FolderCarryAsk], FolderCarried>;
  folderState: Entry<[path: string], FolderState>;
  foldersStand: Entry<[paths: string[]], boolean[]>;
  folderWork: Entry<[dirs: string[], files: string[]], FolderWorkRead[]>;
  forgeRead: Entry<[ask: ForgeReadAsk], ForgeReadVerdict>;
  forgetAccount: Unread<[account: string, into?: string | null]>;
  forgetCodexLogin: Unread<[account: string]>;
  forgetCredentials: Entry<[ids: string[]], { forgotten: number }>;
  forgetProviderAccount: Unread<[account: string]>;
  generateImage: Entry<
    [
      instanceId: string,
      cwd: string,
      request: ImageGenerationRequest,
      bound?: WorkspaceRef | null,
      project?: string | null,
    ],
    GeneratedImage
  >;
  getContextUsage: Entry<[], ContextUsage>;
  getSessionInfo: Entry<
    [sessionKey: string, dir?: CatalogDir],
    NeutralSessionInfo | null
  >;
  getSessionMessages: Entry<
    [sessionKey: string, ask?: MessagesAsk | null],
    SessionMessage[]
  >;
  getTaskOutput: Entry<[taskId: string], TaskOutput>;
  ghAccounts: Entry<[], GhAccount[]>;
  ghRepo: Entry<[url: string], GhRepoLookup>;
  ghRepos: Entry<[], GhRepoList>;
  ghToken: Entry<[host: string, login: string], GhToken>;
  gitChanges: Entry<[dir: string, since: string], GitChanges>;
  gitPost: Entry<[ask: ForgeAsk], ForgeVerdict>;
  giveUpStore: Unread<[harness: HarnessKind, root: string]>;
  hearsOf: Entry<[ask: HearsOf], boolean>;
  hostOutputs: Entry<[asked: HostScratchAsk], OutputsListed>;
  hostScratchRemove: Unread<[asked: HostScratchAsk]>;
  inputsAdmit: Entry<
    [paths: string[], bound: WorkspaceRef | null, project: string | null],
    InputsAdmitted
  >;
  inputsClear: Unread<[place: InputsPlace, names: string[]]>;
  inputsCopy: Entry<
    [
      paths: string[],
      bound: WorkspaceRef | null,
      place: InputsPlace,
      project: string | null,
    ],
    InputsAdmitted
  >;
  inputsList: Entry<[place: InputsPlace], InputsAdmitted>;
  inputsRead: Entry<
    [bound: WorkspaceRef | null, project: string | null, wants: InputWant[]],
    InputsRead
  >;
  inputsRoom: Entry<[place: InputsPlace], InputsRoom>;
  inputsWrite: Entry<[place: InputsPlace, pieces: InputPiece[]], InputsLanded>;
  inspectConfig: Entry<[cwd?: string | null], ConfigInspection>;
  installSessionCredential: Entry<
    [credential: string, mode?: "initial" | null],
    SessionCredentialInstall
  >;
  installTool: Entry<
    [
      id: string,
      version?: string | null,
      newest?: string | null,
      automatic?: boolean | null,
      startedBy?: string | null,
    ],
    ToolStatus
  >;
  interrupt: Unread<[]>;
  joinAccountLogin: Entry<
    [from: string, into: string, expected: AccountIdentity],
    AccountJoinedOn
  >;
  joinProviderAccount: Entry<
    [from: string, into: string, expected: AccountIdentity],
    AccountJoinedOn
  >;
  judgeForgeTool: Entry<
    [workspace: WorkspaceRef, call: ForgeToolCall],
    ForgeToolVerdict
  >;
  keepConversations: Entry<
    [request: KeepConversationsRequest],
    ConversationsKept
  >;
  lendAccount: Entry<[account: string], LentAccess>;
  listSessions: Entry<[ask?: SessionListAsk | null], NeutralSessionInfo[]>;
  listTools: Entry<[], ToolStatus[]>;
  mcpServerStatus: Entry<[], McpServerStatus[]>;
  mocksPlace: Unread<[top: string, given: MocksGiven]>;
  modelCatalog: Entry<[], ModelInfo[]>;
  moveCancel: Entry<[jobId: string], MoveCancelled>;
  moveClone: Entry<[request: MoveCloneRequest], MoveCloned>;
  moveHomeCredential: Entry<
    [
      account: string,
      store: HomeCredential["store"],
      storeProvider: string,
      expected: AccountIdentity,
    ],
    HomeLoginMoved
  >;
  moveHomeLogin: Entry<
    [account: string, expected: AccountIdentity],
    HomeLoginMoved
  >;
  moveInspect: Entry<[path: string], MoveInspection>;
  moveLfs: Entry<[request: MoveLfsRequest], MoveLfsResult>;
  movePrepare: Entry<[request: MovePrepareRequest], MovePrepared>;
  moveRemoteCredential: Entry<[path: string], MoveRemoteAuth>;
  moveSnapshot: Entry<[request: MoveSnapshotRequest], MoveSnapshotResult>;
  nameConversations: Unread<[ran: RanConversation[]]>;
  outputRead: Entry<[asked: OutputNamed], OutputRead>;
  outputsCarry: Entry<[asked: OutputsCarryAsk], OutputsCarried>;
  ownFolderRest: Entry<[asked: OwnFolderRest], OwnFolderRetired>;
  ownFolderRetire: Entry<[asked: OwnFolderRetire], OwnFolderRetired>;
  ownFoldersPoint: Unread<[folders: OwnFolderPointed[]]>;
  "passkey.scanStart": Unread<[ask: PasskeyScanArgs]>;
  "passkey.scanStop": Unread<[ask: PasskeyScanArgs]>;
  pauseForMove: Entry<[], PausedForMove>;
  piDefaultModel: Entry<[cwd: string], string | null>;
  placePush: Entry<
    [path: string, projectId: string, dryRun?: boolean | null],
    PlacePush
  >;
  placeRepo: Entry<[path: string], PlaceRepo>;
  previewStart: Entry<[ask: PreviewStartArgs], PreviewStarted>;
  previewStop: Unread<[ask: PreviewStopArgs]>;
  probeAccount: Entry<[account: string], AccountProbe>;
  probeCapabilities: Entry<[], MachineCapabilities>;
  queryTranscripts: Entry<[ask: TranscriptLogAsk], TranscriptLogAnswer>;
  readAccountUsage: Entry<[account: string], ProviderAccountReading | null>;
  readContinuation: Entry<
    [sessionKey: string, options?: ContinuationReadOptions | null],
    ContinuationRead
  >;
  readHomeCredentials: Entry<[], HomeCredential[]>;
  readHomeLogin: Entry<[], HomeLogin>;
  readHookScript: Entry<[id: string], MachineHookScript | null>;
  readMemoryFile: Entry<[], MachineMemorySet | null>;
  readSessionContext: Entry<
    [sessionKey: string, dir?: string | null],
    SessionContextRead
  >;
  readSkillFiles: Entry<[name: string, cwd?: string | null], SkillFile[]>;
  readSkillFolder: Entry<[path: string], SkillFile[]>;
  readTranscriptWindow: Entry<
    [sessionKey: string, ask: WindowRead],
    TranscriptWindow
  >;
  reconnectMcpServer: Unread<[name: string]>;
  refreshCawcoTools: Unread<[]>;
  reinitialize: Unread<[]>;
  "relay.certify": Entry<[ask: RelayCertifyArgs], RelayCertified>;
  "relay.prove": Entry<[ask: RelayProveArgs], string[]>;
  "relay.remove": Unread<[]>;
  "relay.renew": Entry<[ask: RelayRenewArgs], RelayRenewed>;
  "relay.runtime": Entry<[], RelayRuntimeRead>;
  "relay.start": Entry<[ask: RelayStartArgs], RelayFrame>;
  "relay.stop": Entry<[], RelayFrame>;
  reloadPlugins: Unread<[]>;
  reloadSkills: Unread<[]>;
  removedSessionCustody: Entry<
    [rows: CustodyRow[], claimed: string[]],
    CustodyPresence[]
  >;
  removeFolder: Entry<[asked: RemoveFolder], FolderRemoved>;
  removeFolderRefusal: Entry<[asked: RemoveFolder], string | null>;
  renameSession: Unread<[sessionKey: string, title: string, dir?: CatalogDir]>;
  repoRoot: Entry<[path: string], string | null>;
  resolvePermission: Unread<
    [requestId: string, result: PermissionResult, how?: { act?: string } | null]
  >;
  restless: Entry<[ids: string[]], Record<string, string>>;
  runCommand: Entry<
    [
      cwd: string,
      command: string,
      timeoutMs?: number | null,
      workspace?: WorkspaceRef | null,
      run?: CommandRun | null,
    ],
    CommandResult
  >;
  searchTranscripts: Entry<
    [query: string, options: TranscriptQuery],
    TranscriptAnswer | null
  >;
  sessionCustody: Entry<[], SessionCustodyRead>;
  sessionServers: Entry<[instanceId: string], number>;
  setEffort: Unread<[effort: EffortLevel]>;
  setModel: Unread<[model: string]>;
  setPermissionMode: Entry<[mode: PermissionMode], PermissionModeSet>;
  setProviderKey: Entry<
    [
      account: string,
      provider: string,
      key: string,
      expected?: AccountIdentity | null,
    ],
    ProviderSigninResult
  >;
  sleep: Entry<[], SleepAnswer>;
  spinOffHeld: Entry<[instanceId: string], SpinOffHeld | null>;
  stageBuild: Entry<[ref: WorkspaceRef, ask: StageBuild], StageBuildAnswer>;
  stageBuildDrop: Entry<
    [ref: WorkspaceRef, ask: StageBuildDrop],
    StageBuildDropped
  >;
  stageBuildFiles: Entry<
    [ref: WorkspaceRef, ask: StageBuildFilesAsk],
    StageBuildFiles
  >;
  stageComponents: Entry<
    [ref: WorkspaceRef, query?: DesignQuery | null],
    DesignMap
  >;
  stageDesign: Entry<[ref: WorkspaceRef, look: DesignLook], DesignOpened>;
  stageEnsure: Entry<[ref: WorkspaceRef, file: StageEnsure], StageOpened>;
  stagePicture: Entry<[ref: WorkspaceRef, ask: ServedPicture], PictureTaken>;
  stagePins: Entry<[served: string[]], number>;
  stageRender: Entry<[ref: WorkspaceRef, ask: RenderAsk], StageRendered>;
  stageServe: Entry<[ref: WorkspaceRef, serve: ServeSpec], StageState>;
  stageServeStop: Entry<[workspace: string, port: number], boolean>;
  stageTune: Entry<[ref: WorkspaceRef, dir: string, ask: TuneAsk], TuneTraced>;
  stageUnpin: Unread<[tree: string]>;
  stageWarm: Unread<[ref: WorkspaceRef, warm: StageWarm]>;
  stageWrite: Entry<[ref: WorkspaceRef, write: SheetWrite], StageWritten>;
  storedRun: Entry<[sessionKey: string, dir?: CatalogDir], StoredRun>;
  supportedCommands: Entry<[], SupportedCommands>;
  supportedModels: Unread<[]>;
  tagSession: Unread<
    [sessionKey: string, tag: string | null, dir?: CatalogDir]
  >;
  toggleMcpServer: Unread<[name: string, enabled: boolean]>;
  transcriptPlaceWindow: Entry<
    [query: TranscriptPlacesQuery],
    TranscriptPlaces
  >;
  transcriptTurns: Entry<[query: TranscriptTurnsQuery], TranscriptTurns | null>;
  trustOrigin: Unread<[changed: ChangedOrigin]>;
  /** The machine's login keychain unlocked (macOS): answers the machine's word on Claude. */
  unlockKeychain: Entry<[password: string], AuthState | null>;
  updateCawco: Entry<[ask?: UpdateAsk | null], UpdateReport>;
  verifySessionCredential: Unread<[]>;
  withdrawPermission: Unread<[requestId: string, reason: string]>;
  withdrawSend: Entry<[uuid: string], SendWithdrawal>;
  workInFlight: Entry<[leaves?: boolean | null], WorkInFlight | null>;
  workspaceArchive: Entry<[asked: WorkspaceArchive], WorkspaceArchived>;
  workspaceAt: Unread<
    [ref: WorkspaceRef, base: string, at: WorkspaceCommit, source: string]
  >;
  workspaceBoundary: Entry<[ref: WorkspaceRef], number>;
  workspaceBundle: Entry<
    [ref: WorkspaceRef, base: string, ask?: WorkspaceBundleAsk],
    WorkspaceCommit
  >;
  workspaceChanges: Entry<[ref: WorkspaceRef], WorkspaceChanges>;
  workspaceClones: Entry<[], string[]>;
  workspaceCreate: Entry<
    [
      cwd: string,
      workspaceId: string,
      projectId?: string | null,
      account?: string | null,
      at?: WorkspaceCut | FolderRemake | null,
      first?: WorkspaceFirstSession | null,
      begins?: boolean | null,
    ],
    WorkspaceCheckout
  >;
  workspaceDiscard: Entry<[asked: WorkspaceArchive], WorkspaceArchived>;
  workspaceFolders: Entry<[], WorkspaceFolders>;
  workspaceLand: Entry<
    [
      ref: WorkspaceRef,
      replace: string[],
      heard?: string | null,
      sends?: boolean | null,
    ],
    WorkspaceLanded
  >;
  workspaceOrigin: Unread<[ref: WorkspaceRef]>;
  workspaceOutputs: Entry<[ref: WorkspaceRef], OutputsListed | OutputsWhole>;
  workspacePutAway: Entry<[asked: WorkspaceArchive], WorkspaceArchived>;
  workspaceSave: Entry<
    [ref: WorkspaceRef, named: string, png: string],
    WorkspaceSaved
  >;
  workspaceWorkEnd: Unread<[asked: WorkspaceWorkEnd]>;
}

/** A control a machine's agent answers, by its name: every one the table holds, and no other. */
export type ControlName = keyof ControlTable;

/** `K`, each of its names a control's. */
type Named<K extends ControlName> = K;

/**
 * The controls a dashboard sends a machine, the web dashboard's and the
 * iPhone app's: the only names its sender takes (dashboard hub/control.ts)
 * and the only ones the hub passes on, each with who may send it (hub
 * person-acts.ts `DASHBOARD_CONTROLS`). Every other is the hub's to send.
 */
export type DashboardControl = Named<
  | "deleteSession"
  | "folderChanged"
  | "folderFileSides"
  | "getContextUsage"
  | "getSessionInfo"
  | "ghRepo"
  | "ghRepos"
  | "installTool"
  | "interrupt"
  | "listSessions"
  | "mcpServerStatus"
  | "piDefaultModel"
  | "probeCapabilities"
  | "renameSession"
  | "resolvePermission"
  | "setEffort"
  | "setModel"
  | "setPermissionMode"
  | "spinOffHeld"
  | "storedRun"
  | "supportedCommands"
  | "tagSession"
  | "unlockKeychain"
>;

/** The arguments control `K` is called with. */
export type ControlArgs<K extends ControlName> = ControlTable[K]["args"];

/** What control `K`'s handler answers. */
export type ControlResult<K extends ControlName> = ControlTable[K]["result"];

/**
 * A control called by its name with its own arguments; over every name, the
 * union a handler narrows by `method`.
 */
export type Control<K extends ControlName = ControlName> = {
  [P in K]: { method: P; args: ControlArgs<P> };
}[K];

/**
 * A `control` envelope's payload, its name and arguments the table's: what
 * the hub sends and what a machine reads once it arrives (control-args.ts
 * `readControl`).
 */
export type AddressedControl = Omit<ControlPayload, "args" | "method"> &
  Control;
