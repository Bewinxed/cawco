import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { homedir, networkInterfaces, hostname as osHostname } from "node:os";
import { dirname, join, posix } from "node:path";
import type { EndedBy } from "@cawco/core/accounts";
import { CONTROL_PI_DEFAULT_MODEL } from "@cawco/core/accounts/controls";
import {
  type Addressed,
  addressedOf,
  binaryUpdateOf,
  envelopeFault,
  frameReads,
  readMachineEnvelope,
} from "@cawco/core/agent-frame";
import type { HeartbeatReads } from "@cawco/core/agent-reads";
import type { ArchiveView } from "@cawco/core/archive";
import { unparked } from "@cawco/core/artifact-needs";
import {
  ARTIFACT_ANSWER,
  ARTIFACT_SESSION_PATH,
  ARTIFACT_SESSION_REFUSED,
} from "@cawco/core/artifact-session";
import { type AskAnswer, PROJECT_SETTINGS } from "@cawco/core/asks";
import { isImageMediaType, type TurnImage } from "@cawco/core/attachments";
import {
  AGENT_RESTARTING,
  type BinaryUpdatePolicy,
  type BinaryUpdateState,
} from "@cawco/core/binary-updates";
import { workspaceReach } from "@cawco/core/boundary-reach";
import { type Bounded, QUIET_MS, readWithin } from "@cawco/core/bounded";
import { BROWSER_PAGE, type BrowserPageArgs } from "@cawco/core/browser";
import {
  crossSiteRefusal,
  dashboardOriginOf,
  PRESENCE_HEADER,
  PRESENCE_ID,
  pageOrigin,
} from "@cawco/core/browser-gate";
import { BROWSER_TOOL } from "@cawco/core/browser-tool";
import { CANVAS_SCREEN_CLOSE, CANVAS_SCREEN_OPEN } from "@cawco/core/canvas";
import type { NamedMachineCapabilities } from "@cawco/core/capabilities";
import type { ChoiceEntry } from "@cawco/core/choices";
import { readClientEnvelope } from "@cawco/core/client-envelope";
import { compressAnswer } from "@cawco/core/compress-answer";
import {
  CONTROL_GH_ACCOUNTS,
  CONTROL_GH_TOKEN,
  pushOnlyProvider,
} from "@cawco/core/connections";
import { CONTINUATION_CANCELLED } from "@cawco/core/continuation";
import type { ControlReply } from "@cawco/core/control-replies";
import type {
  AddressedControl,
  ControlArgs,
  ControlName,
} from "@cawco/core/control-table";
import { type ControlledRow, controllerOf } from "@cawco/core/controller";
import {
  BUILT_IN,
  DEFAULT_ROUTES,
  DONE_KIND,
  decidesFileProblems,
  doneByYou,
  type Member,
  memberOf,
} from "@cawco/core/decides";
import { type StartingSet, typeDenials } from "@cawco/core/delegate-types";
import { detach, failureOf } from "@cawco/core/detach";
import { docMeta } from "@cawco/core/doc-meta";
import { makeJoin } from "@cawco/core/effect/join";
import { askedOn } from "@cawco/core/element-asks";
import type {
  ClientEnvelope,
  ClientVerb,
  FrameEnvelope,
  HubEnvelope,
  MachineEnvelope,
  MachineVerb,
} from "@cawco/core/envelopes";
import type { ExternalRef } from "@cawco/core/external-items";
import type { FleetSyncReport } from "@cawco/core/fleet";
import { FLEET_DELTA, machinePlatform, mcpRunsOn } from "@cawco/core/fleet";
import { isFleetProject } from "@cawco/core/fleet-project";
import { maskMcpServer } from "@cawco/core/fleet-secrets";
import { pulseAtWork, pulseInCall } from "@cawco/core/fleet-watch";
import { CONTROL_FORGE_READ } from "@cawco/core/forge-read";
import { CONTROL_JUDGE_FORGE_TOOL } from "@cawco/core/forge-tools";
import type {
  ArrivingAsk,
  FramePayload,
  StoredFrame,
} from "@cawco/core/frames";
import { CONTROL_GIT_POST, type ForgeAsk } from "@cawco/core/git-post";
import type { HandoverCommand, HandoverEvent } from "@cawco/core/handover";
import type { HarnessReport, NamedHarnessReport } from "@cawco/core/harness";
import {
  BOUNDARY_RELAUNCH,
  byPerson,
  COMPACT_RELAUNCH,
  CONTROL_FORGET_CREDENTIALS,
  CONTROL_REFRESH_CAWCO_TOOLS,
  type CREDENTIAL_RELAUNCH,
  INSTALL_SESSION_CREDENTIAL,
  isQuietNote,
  LIVE_CREDENTIAL_ENROLLMENT_REFUSAL,
} from "@cawco/core/harness";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import {
  ARTIFACT_ORIGIN,
  ASK_ORIGIN,
  ASK_TOLD_ORIGIN,
  COMPACTION_ORIGIN,
  descriptorOf,
  HARNESSES,
  harnessName,
  harnessNamed,
  type ModelInfo,
  PLAN_ORIGIN,
  WORK_ITEM_ORIGIN,
} from "@cawco/core/harness/kinds";
import {
  permissionModeNamed,
  WIRE_PERMISSION_MODES,
} from "@cawco/core/harness/modes";
import { traitsOf } from "@cawco/core/harness/traits";
import {
  type FleetHarnessConfig,
  type HarnessConfigKind,
  harnessConfigProblem,
} from "@cawco/core/harness-config";
import { harnessRefusal } from "@cawco/core/harness-refusal";
import type { FleetHook, HookDraft } from "@cawco/core/hooks";
import { PAIRING_REQUIRED } from "@cawco/core/hub-auth";
import { parseDelegateWaitNotice } from "@cawco/core/injected";
import { isRecord } from "@cawco/core/is-record";
import { createLoopProfiler } from "@cawco/core/loop-profile";
import { doing, doingWithin, syncSection } from "@cawco/core/loop-watch";
import { readConfig } from "@cawco/core/machine-config";
import { machineId as hostMachineId } from "@cawco/core/machine-id";
import { readMachineKey, writeMachineKey } from "@cawco/core/machine-key";
import { machineCalled, machineLabel } from "@cawco/core/machine-names";
import { type MachinePath, MachinePathRefused } from "@cawco/core/machine-path";
import { takesStarts } from "@cawco/core/machine-starts";
import {
  listsCatalogOf,
  type ModelListing,
  modelListingOn,
  modelNameIn,
  namedModels,
  unlistedModelRefusal,
} from "@cawco/core/model-names";
import { isOneOf } from "@cawco/core/one-of";
import {
  type HubPreviewOrigins,
  isHubPreview,
  originsFor,
} from "@cawco/core/preview/hub-previews";
import { previewEnterUrl } from "@cawco/core/preview/routes";
import { startedUnderOf } from "@cawco/core/project-membership";
import { promptCacheLife } from "@cawco/core/prompt-cache-life";
import type {
  AgentRow,
  BuildInfo,
  DelegateEvent,
  EnvelopeAddress,
  InstanceRow,
  InstanceStatus,
  LaunchGrant,
  NamedSpawn,
  SessionAddress,
  SessionCustody,
  SessionEndIntent,
  SessionOrigin,
  SpawnPayload,
} from "@cawco/core/protocol";
import {
  AGENT_BUSY,
  CANCEL_BINARY_UPDATE,
  CONFIGURE_BINARY_UPDATES,
  deletesSession,
  ENDED_STATUSES,
  isGitUrl,
  OVER_STATUSES,
  resumedKey,
} from "@cawco/core/protocol";
import { artifactLink, sessionLink } from "@cawco/core/references";
import {
  type ForkStart,
  type LastErrorKind,
  relaunchOf,
  resumeOf,
  startRefused,
} from "@cawco/core/relaunch";
import {
  CONTROL_ACKNOWLEDGE_ADDRESS,
  CONTROL_COMMIT_MAKERS,
  CONTROL_FOLDER_FILES,
  CONTROL_FOLDER_WORK,
  CONTROL_INTERRUPT,
  CONTROL_LIST_SESSIONS,
  CONTROL_MCP_FLEET_HEAL,
  CONTROL_QUERY_TRANSCRIPTS,
  CONTROL_SEARCH_TRANSCRIPTS,
  CONTROL_SET_PERMISSION_MODE,
  CONTROL_TRANSCRIPT_TURNS,
  DELETE_SESSION,
} from "@cawco/core/session/controls";
import { ORCHESTRATE } from "@cawco/core/session-control";
import type {
  ModeAsk,
  NeutralMessage,
  NeutralOrigin,
  NeutralResultMessage,
  PermissionResult,
  SentMessage,
} from "@cawco/core/session-messages";
import { keyTail, shortId } from "@cawco/core/short-id";
import {
  isEmbedShape,
  STAGE_COMPONENTS,
  STAGE_DESIGN,
  STAGE_ENSURE,
  STAGE_PICTURE,
  STAGE_PINS,
  STAGE_RENDER,
  STAGE_SERVE,
  STAGE_SERVE_STOP,
  STAGE_UNPIN,
  STAGE_WARM,
  STAGE_WRITE,
  type StageFrame,
  saidKey,
  VIEWER_MOST,
} from "@cawco/core/stage";
import {
  STAGE_BUILD,
  STAGE_BUILD_DROP,
  STAGE_BUILD_FILES,
} from "@cawco/core/stage-build";
import { STAGE_TUNE, tuneAskOf } from "@cawco/core/stage-tune";
import type {
  MachineCheck,
  StartAsk,
  StartCheck,
  StartRefusal,
} from "@cawco/core/start-check";
import {
  FleetSyncReportSchema,
  HookDraftSchema,
  NamedHarnessReportSchema,
  NamedMachineCapabilitiesSchema,
  OpenCodeGoLimitsSchema,
  SentMessageSchema,
  ToolCopySchema,
  ToolWantsSchema,
} from "@cawco/core/stored-shapes";
import type { CommandAck } from "@cawco/core/stream";
import {
  BOARD_HELD_PARAM,
  readBoardHeld,
  type StreamHeartbeat,
  WIRE_PROTOCOL,
} from "@cawco/core/stream";
import type { AttemptStart } from "@cawco/core/task-views";
import { DAY_MS, HOUR_MS, MINUTE_MS, secondsOf } from "@cawco/core/time";
import { deriveTitleFromFirstMessage, namesItsReader } from "@cawco/core/title";
import type { ToolStatus } from "@cawco/core/tools";
import { toolSpec } from "@cawco/core/tools";
import type { TranscriptPage } from "@cawco/core/transcript-types";
import {
  isHubParent,
  isThingParent,
  STANDING_CONTEXT_SHARE,
} from "@cawco/core/triggers";
import { unhandled } from "@cawco/core/unhandled";
import { refreshPricing } from "@cawco/core/usage/pricing";
import {
  USAGE_HARNESSES,
  type UsageBucket,
  type UsageSpend,
} from "@cawco/core/usage/types";
import type { StageKind } from "@cawco/core/views";
import { WIRE_MESSAGE_LIMIT_BYTES } from "@cawco/core/wire";
import {
  accountMoveSentence,
  clockWords,
  rebalanceWords,
} from "@cawco/core/words/account-lines";
import { accountsWords } from "@cawco/core/words/accounts";
import { areaWords } from "@cawco/core/words/areas";
import { ARTIFACT_GONE } from "@cawco/core/words/artifact-session";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { browserAskWords } from "@cawco/core/words/browser";
import { claudeSettingsRowsWords } from "@cawco/core/words/claude-settings-rows";
import { configurePage } from "@cawco/core/words/configure";
import { connectWords } from "@cawco/core/words/connect";
import { turnCutWords } from "@cawco/core/words/cuts";
import { decidesWords } from "@cawco/core/words/decides";
import { delegateWaitWords } from "@cawco/core/words/delegates";
import { elementAskWords } from "@cawco/core/words/element-asks";
import { harnessWords } from "@cawco/core/words/harness";
import { hubFailureWords } from "@cawco/core/words/hub-failure";
import { pauseClock } from "@cawco/core/words/machine-pause";
import { noticeWords } from "@cawco/core/words/notices";
import {
  continuedInWords,
  type RelaunchFor,
  relaunchWords,
} from "@cawco/core/words/relaunch";
import {
  CONVERSATION_GONE,
  STOP_ANSWERED_UNENDED,
  stopStartedAgain,
  stopUnconfirmed,
  stopUnsent,
  stopUnsentHere,
} from "@cawco/core/words/session-ends";
import { spawnWords } from "@cawco/core/words/spawn";
import { triggerWords } from "@cawco/core/words/triggers";
import { updatesWords } from "@cawco/core/words/updates";
import { workWords } from "@cawco/core/words/work";
import {
  CONTROL_FOLDER_STATE,
  CONTROL_INPUTS_ADMIT,
  CONTROL_INPUTS_READ,
  CONTROL_REPO_ROOT,
  CONTROL_SESSION_SERVERS,
  CONTROL_WORKSPACE_BOUNDARY,
} from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { quote } from "@cawco/providers/quote";
import { Cache, Context, Effect, Exit, Result, Schedule } from "effect";
import { Elysia, ElysiaStatus, problem } from "elysia";
import { problemResponse } from "elysia/error";
import { websocket } from "elysia/websocket";
import { z } from "zod";
import { createAcceptanceCheck } from "./acceptance-check";
import { createAccountCarry } from "./account-carry";
import { createAccountProbes } from "./account-probes";
import { createAccountSignin } from "./account-signin";
import { createAccountTools } from "./account-tools";
import {
  confirmReading,
  noteProviderReading,
  sessionLimitsReader,
  usageLimits,
} from "./accounts";
import { actionRoutes, createActions } from "./actions";
import { adminCalls } from "./admin-calls";
import { adminTools } from "./admin-tools";
import { Admission } from "./admission";
import { runFrameStages } from "./agent-socket/frame-run";
import { frameStagesOf } from "./agent-socket/frame-stages";
import { runMachineReturn } from "./agent-socket/machine-return";
import { machineReturnStepsOf } from "./agent-socket/machine-return-steps";
import { machineWork } from "./agent-socket/machine-work";
import { RESTORE_HORIZON_MS, RESTORE_MAX } from "./agent-socket/wire-reads";
import { createAnswerWaits } from "./answer-waits";
import { answerersOf, workOf } from "./answerers";
import { appleDiagnosticsRoutes } from "./apple-diagnostics";
import { createAreas } from "./areas";
import { createArtifactDocuments } from "./artifact-documents";
import { createArtifactEvents } from "./artifact-events";
import { createArtifactPages } from "./artifact-pages";
import { createArtifactSessions } from "./artifact-session";
import {
  titledStoredNotice,
  titlesSaid,
  titleUntitledOnce,
} from "./artifact-titles";
import { boardOf } from "./artifacts/access";
import { createDesignFiles } from "./artifacts/design-files";
import { createArtifactDocs } from "./artifacts/docs";
import { createArtifactLane } from "./artifacts/lane";
import { notesDelta } from "./artifacts/notes-said";
import { artifactPictures, artifactSend } from "./artifacts/page-posts";
import { PageStores } from "./artifacts/page-stores";
import { artifactRoutes } from "./artifacts/routes";
import { graphBuildOf, sheetOf } from "./artifacts/served";
import { type Artifacts, createArtifacts } from "./artifacts/service";
import type { SendHeard } from "./artifacts/shapes";
import { compactStoredLogs } from "./artifacts/stored-logs";
import {
  artifactPicture,
  artifactSocket,
  storeSocket,
  takeSentWrites,
} from "./artifacts/sync";
import { artifactTaker, takesNoInput } from "./artifacts/taker";
import { AskCard, createAskPresenter } from "./ask-presentation";
import { createAskRouting } from "./ask-routing";
import { createAskShown } from "./ask-shown";
import { type ApprovedRunProblem, createAsks } from "./asks";
import { createAtLimit } from "./at-limit";
import { createAwayNotes } from "./away-notes";
import { createAwaySends } from "./away-sends";
import { mergeBeats } from "./beat-merge";
import { createBinaryUpdates } from "./binary-updates";
import { createBlockPicks } from "./block-picks";
import { createBlockStills } from "./block-stills";
import { blockRoutes, createBlocks } from "./blocks";
import { Board } from "./board";
import { bodyLimitRefusal } from "./body-limits";
import { type BootStep, portOf, runBootSteps } from "./boot";
import { answered as browserAnswered } from "./browser-answered";
import { browserPassRoutes } from "./browser-passes";
import { browserStreamRoutes, createBrowserStream } from "./browser-routes";
import { createBrowserAsks } from "./browser-tools";
import { browserRoutes, createBrowsers } from "./browsers";
import { TEMPLATE_SKILLS } from "./bundled-skills";
import { createCallKeys } from "./call-keys";
import { capabilityCalls } from "./capability-calls";
import { type Caw, cawRoutes, createCaw, stagePlaceRef } from "./caw";
import { cawAskRoutes, createCawAsk } from "./caw-ask";
import { createCawFreeWay, createCawRunsOn } from "./caw-runs-on";
import { createChangedOrigins } from "./changed-origins";
import { createChanging } from "./changing";
import { stallOffer } from "./chatgpt-offer";
import { createCheckWaits } from "./check-waits";
import { createCheckoutMocks } from "./checkout-mocks";
import { watchClaudeReleases } from "./claude-releases";
import { readOnHub } from "./claude-settings-notes";
import { addressOf, clientAddressOf } from "./client-address";
import { createClock } from "./clock";
import type { ClosureContext } from "./closure-context";
import { createCommitMakers } from "./commit-makers";
import { createCompaction } from "./compaction";
import {
  ARTIFACTS_ROOT,
  ASK_SHOWN_ROOT,
  BIND_HOST,
  DASHBOARD_PORT,
  DB_PATH,
  FEEDBACK_REPO_AT,
  GIT_ROOT,
  HUB_PORT,
  HUB_VERSION,
  LFS_ROOT,
  PREVIEW_PORTS,
} from "./config";
import { createConnectAsks, type FleetMcpTook } from "./connect-asks";
import { judgesConnectionCall } from "./connection-judge";
import { connectionRoutes, createConnections } from "./connections";
import { createContextReads } from "./context-reads";
import { createContinuations } from "./continuations";
import { type Control, createControl } from "./control";
import { createCutTurns } from "./cut-turns";
import { DamagedRecords, rulesInForce } from "./damaged-rows";
import { dashboardErrorsRoutes } from "./dashboard-errors";
import { createDashboardGreeting } from "./dashboard-greeting";
import {
  dashboardHosts,
  dashboardOrigins,
  dashboardUrl,
  delegateDashboard,
  noteTailnetDashboard,
} from "./dashboard-url";
import { Db, type DbShape } from "./db";
import type { ArtifactRow } from "./db/artifacts";
import type { PublicInstanceRow } from "./db/instances";
import { accountReportOf } from "./db/machines";
import {
  ARTIFACT_LOGS_SWEPT,
  HELD_SENDS_SAID,
  NOTICE_TITLES,
  SHEET_NOTICES,
  SPLIT_CONTINUATIONS,
  TAG_MARKERS,
} from "./db/migration-names";
import type { OwedMove } from "./db/owed-moves";
import {
  artifactOrigin,
  loadOrigin,
  originOfKey,
  projectOfOrigin,
  projectOrigin,
} from "./db/previews";
import type { WorkItemRow, WorkspaceRow } from "./db/project-work";
import type { ProjectRow } from "./db/projects";
import type { SentMessageRow } from "./db/sends";
import { componentStoredSend } from "./db/sheet-notices";
import type {
  AgentAuth,
  AttemptAsk,
  ContinuationAsker,
  ContinueRequest,
  PersonsSend,
  StoredSendRefusal,
} from "./db/stored-types";
import { tagStoredSend } from "./db/tag-markers";
import { refOf as linkRefOf, viaOf as linkViaOf } from "./db/task-links";
import { undoable } from "./db/trash";
import { githubReposOf } from "./db/watches";
import { decide, type TurnChoice, type TurnFacts } from "./decide";
import { decidesFileWith, decidesRoutes, type HarnessOffer } from "./decides";
import { DECIDES_FILE, decidesTable } from "./decides-file";
import { refiledStatements } from "./decision-program";
import {
  createDecisions,
  type DecisionsDeps,
  decidedTasks,
  decisionRoutes,
} from "./decisions";
import type { DelegateResult } from "./delegate-result";
import { delegateTypesRoutes } from "./delegate-types";
import { createDelegateWaits, waitNoticeUuid } from "./delegate-waits";
import { resolveMachine } from "./delegation-actions";
import { createDelegationMcp } from "./delegation-mcp";
import { createDelegationSends } from "./delegation-sends";
import {
  createDelegationTree,
  lineSessions,
  sessionsUnder,
} from "./delegation-tree";
import { createDesignBackfill } from "./design-backfill";
import {
  BUILD_TITLE,
  createDesignOffers,
  designOfferRoutes,
  designShaped,
} from "./design-offers";
import { createDesignRevive } from "./design-revive";
import { createDesignSystem, designSection } from "./design-system";
import { createDesignVerify } from "./design-verify";
import { createDispatcher, dispatchRoutes } from "./dispatch";
import { carryDoneRoutes } from "./done-routes-carried";
import {
  createEventRoutes,
  type EventRoutes,
  ingressRoutes,
} from "./event-routes";
import { faviconRoutes } from "./favicon";
import { createFileHistory } from "./file-history";
import { createFind } from "./find";
import { createFindTool } from "./find-tool";
import { FleetMcp } from "./fleet-mcp";
import { FleetMcpChanges, type RidingChanges } from "./fleet-mcp-changes";
import { createFleetSources, tookOf, UPDATE_CHECK_MS } from "./fleet-sources";
import { FleetSync, warmHashes } from "./fleet-sync";
import { createFleetWatch, type FleetWatch } from "./fleet-watch";
import { createFolderMoves } from "./folder-moves";
import { folderStandsOn } from "./folder-stands";
import { bareRepoPath, gitRemoteRoutes } from "./git-remote";
import {
  type ContinuationFiling,
  type ContinuedForWords,
  GOING_ON,
  type GoneOn,
} from "./gone-on";
import { createGoneStores, DeletionWaits } from "./gone-stores";
import { handMoveOf } from "./hand-move";
import { createHandedInputs } from "./handed-inputs";
import { handleId, isHandle } from "./handles";
import { HandoverState } from "./handover-state";
import type { HarnessConfigBody } from "./harness-config-body";
import { heldProcesses } from "./held-processes";
import { createHistory, custodyLine, userTurnText } from "./history";
import { askedFrom, browserName, type Caller, HubAuth } from "./hub-auth";
import { type HubContext, hubContextOf } from "./hub-context";
import { hubId } from "./hub-id";
import { HubLayer } from "./hub-layer";
import { HubRecord } from "./hub-record";
import { watchHubRequests } from "./hub-requests";
import { hubRestarts } from "./hub-restart";
import { hubHttpUrl } from "./hub-self";
import type { AccountUse, AuthSocket, Forwarded } from "./hub-shapes";
import { createHubTools, startInstalls } from "./hub-tools";
import { onOurWire } from "./hub-wire";
import { FOLDER_MOVE_ORIGIN, hubWordOf, TASK_WAITS_ORIGIN } from "./hub-words";
import { createInstalls } from "./installs";
import { instanceTimes } from "./instance-out";
import { createIntake } from "./intake";
import { jevAccess, jevTrouble } from "./jev";
import { createJevTasks, phoneRequestRoutes } from "./jev-tasks";
import { joinRoutes } from "./join";
import { streamLargeJson } from "./json-response";
import {
  cacheState,
  createKeepAliveScheduler,
  isKeepAlive,
  type KeepAliveRow,
  keepAliveState,
  opensTurn,
  provenCold,
} from "./keep-alive";
import { isBlockProgram, moveKeptBlocks, pageSourcePaths } from "./kept-blocks";
import { createKeptBothTasks } from "./kept-both-tasks";
import { createKeptConversations } from "./kept-conversations";
import { createKeptSignIns } from "./kept-sign-ins";
import { boardTitle, sessionLabel } from "./labels";
import { createLaunchAccounts } from "./launch-accounts";
import { createLaunches } from "./launches";
import { createLawTasks } from "./law-tasks";
import { Laws } from "./laws";
import { HubLifetime, type HubLifetimeShape, type HubTimer } from "./lifetime";
import {
  contextSize,
  liveWorkOf,
  type Outlook,
  type Stall,
  sessionCostsOf,
  type TakenUpBy,
} from "./limit-decision";
import { createLimitMoves } from "./limit-moves";
import { createLinked, MADE_REFRESH } from "./linked";
import { createLinks } from "./links";
import { createLoginMoves } from "./login-moves";
import {
  awayProblem,
  type CallAnswer,
  type ControlResult,
  failedProblem,
  MACHINE_DISCONNECTED,
  type MachineCall,
  MachineProblem,
  refusalCode,
  silentProblem,
  unansweredIn,
} from "./machine-answers";
import { MachineCalls } from "./machine-calls";
import { createMachineCommands } from "./machine-commands";
import { createMachineContact } from "./machine-contact";
import { basicCaller, MachineCredentials } from "./machine-credentials";
import {
  createMachinePause,
  PAUSE_ORIGIN,
  type PauseCaller,
} from "./machine-pause";
import { nameAwayMachine, reconnectingFor } from "./machine-reads";
import { MachineRuntime } from "./machine-runtime";
import { createMachineStages } from "./machine-stages";
import { MachineWords } from "./machine-words";
import { MeaningJudge } from "./meaning";
import { mediaBase64 } from "./media";
import { createMemory } from "./memory";
import { cutProjectMemory } from "./memory-cut";
import { createMoves } from "./moves";
import { createNeedsRows } from "./needs-rows";
import { createNoticesSeen } from "./notices";
import {
  artifactCollapseId,
  askCollapseId,
  createNotifications,
  notificationRoutes,
} from "./notifications";
import { createOffersWaiting, offersWaitingRoutes } from "./offers-waiting";
import { createOpenAsks } from "./open-asks";
import { createOpenItems } from "./open-items";
import { openNetworkRoutes } from "./open-network";
import { createOutsiders, outsiderRoutes } from "./outsiders";
import { createPasskeyRelay } from "./passkey-relay";
import {
  type AnswerFrom,
  answerPermission,
  askEnvelope,
  holdsTurn,
  onPermissionAnswer,
  outlivesSession,
  Pending,
  type PendingShape,
} from "./pending";
import { notPersonsOwn, PERSON_SOCKET_WORDS } from "./person-acts";
import { removePlaceCardsOnce } from "./place-cards";
import { createPlaceQuestion } from "./place-question";
import { placeRefOf } from "./place-ref";
import { createPlaceRepos } from "./place-repo";
import { createPlaces } from "./places";
import { watchPlacesBack } from "./places-back";
import type { PlanWords } from "./plan-change-calls";
import {
  createPlanChanges,
  type PlanChanges,
  type PlanTold,
  planChangeRoutes,
} from "./plan-changes";
import { createPlans, type Plans, planRoutes, waitWords } from "./plans";
import { machinesUpdatedWords } from "./presenters/hub";
import {
  createPreviewListeners,
  noteParent,
  onParents,
  type PreviewTarget,
  previewTargets,
  shownArtifact,
} from "./preview";
import { mintPictureTicket } from "./preview-access";
import { createPreviewBrowse } from "./preview-browse";
import {
  fromPreviewServer,
  PreviewLink,
  type PreviewOriginDeps,
  previewControlRoutes,
} from "./preview-control";
import { parsePattern } from "./preview-hosts";
import { hasOwnOrigin, loadsAlone, servedByMachine } from "./preview-machine";
import { previewRoutes } from "./preview-routes";
import { createPreviewService } from "./preview-service";
import { createPreviewUnavailable } from "./preview-unavailable";
import { createCaps } from "./project-caps";
import { createProjectConnect } from "./project-connect";
import { createProjectCreate } from "./project-create";
import {
  isTypeFile,
  makeProjectDelegateTypes,
  projectDelegateTypesRoutes,
} from "./project-delegate-types";
import { projectDelete } from "./project-delete";
import { createProjectEdits } from "./project-edit";
import {
  changeFolderFiles,
  YOU as FOLDER_YOU,
  filesThere,
  folderFileNames,
  folderFilePaths,
  folderHistory,
  foldersRunOn,
  guardFolderFile,
  hasProjectFolder,
  listFolder,
  onFolderCommits,
  projectFolderRoutes,
  readFolderFile,
  readFolderFileAt,
  writeFolderFile,
} from "./project-folder";
import { createProjectJoining } from "./project-joining";
import { createProjectLocate } from "./project-locate";
import { type MergeDeps, mergeSameRemote } from "./project-merge";
import { createProjectNewFolder } from "./project-new-folder";
import { createProjectOffers, projectOfferRoutes } from "./project-offers";
import { createProjectOut } from "./project-out";
import {
  foldPlaced,
  onPlacesChanged,
  placesChanged,
} from "./project-placements";
import {
  createProjectSettings,
  type ProjectSettings,
} from "./project-settings";
import {
  projectStartingSet,
  STARTING_SET_FILE,
  startingSetFileProblems,
  writeProjectStartingSet,
} from "./project-starting-set";
import { createProjectStops } from "./project-stops";
import {
  createProjectSuggestions,
  suggestionRoutes,
} from "./project-suggestions";
import { projectTrash } from "./project-trash";
import { normaliseRemote } from "./projects";
import { createProviderRetries } from "./provider-retries";
import { createPullOwnersBackfill } from "./pull-owners-backfill";
import { createPush, pushRoutes } from "./push";
import { artifactReachable, createReach } from "./reach";
import { createReachCalls } from "./reach-calls";
import { recordsProjectOf } from "./records-project";
import { type AnyProblem, isProblem } from "./refusal";
import { Registry, type RegistryShape, refusalFrame } from "./registry";
import { createRelay, type Relay, relayRoutes } from "./relay";
import { createRelayControl } from "./relay-control";
import {
  browserKey,
  createRelayJourney,
  domainOf,
  relayJourneyRoutes,
} from "./relay-journey";
import { createRepoPublish } from "./repo-publish";
import { accountHomeLoginRoutes } from "./routes/account-home-logins";
import { accountPlacementRoutes } from "./routes/account-placement";
import { accountSigninRoutes } from "./routes/account-signins";
import { accountRoutes } from "./routes/accounts";
import { agentControlRoutes, agentUpdate } from "./routes/agent-control";
import { agentListRoutes, agentMediaRoutes } from "./routes/agents";
import { awayNoteRoutes } from "./routes/away-notes";
import { continuationRoutes } from "./routes/continuations";
import { controlRoutes } from "./routes/control";
import { delegateEventRoutes } from "./routes/delegate-events";
import { delegationRoutes } from "./routes/delegation";
import { deniedToolRoutes } from "./routes/denied-tools";
import { fileRoutes } from "./routes/files";
import { findRoutes } from "./routes/find";
import { firstRunRoutes } from "./routes/first-run";
import { fleetRoutes } from "./routes/fleet";
import { fleetAgentRoutes } from "./routes/fleet-agents";
import { fleetHarnessConfigRoutes } from "./routes/fleet-harness-configs";
import { fleetHookRoutes } from "./routes/fleet-hooks";
import { fleetMarketplaceRoutes } from "./routes/fleet-marketplaces";
import { fleetMcpRoutes } from "./routes/fleet-mcp";
import { fleetMemoryRoutes } from "./routes/fleet-memory";
import { fleetPluginRoutes } from "./routes/fleet-plugins";
import { fleetSkillRoutes } from "./routes/fleet-skills";
import { fleetSyncRoutes } from "./routes/fleet-sync";
import { fleetWatchRoutes } from "./routes/fleet-watch";
import { folderMoveRoutes } from "./routes/folder-moves";
import { followupStateRoutes } from "./routes/followup-state";
import { hubInfoRoutes } from "./routes/hub-info";
import { imageSettingRoutes } from "./routes/image-settings";
import { instanceDeleteRoutes } from "./routes/instance-delete";
import { instanceEditRoutes } from "./routes/instance-edits";
import { instanceMediaRoutes } from "./routes/instance-media";
import { instancePreviewRoutes } from "./routes/instance-previews";
import { instanceTitleRenameRoutes } from "./routes/instance-title";
import { instanceTitleRoutes } from "./routes/instance-titles";
import { keptSendRoutes } from "./routes/kept-sends";
import { lfsRoutes } from "./routes/lfs";
import { machinePauseRoutes } from "./routes/machines";
import { mcpRoutes } from "./routes/mcp";
import { modelAccessRoutes } from "./routes/model-access";
import { modelWindowRoutes } from "./routes/model-windows";
import { moveRoutes } from "./routes/moves";
import { ownToolRoutes } from "./routes/own-tools";
import { pendingRoutes } from "./routes/pending";
import { personStopRoutes } from "./routes/person-stops";
import { projectFileRoutes } from "./routes/project-files";
import { projectRoutes } from "./routes/projects";
import { pulseRoutes } from "./routes/pulses";
import { ruleActivityRoutes, ruleRoutes } from "./routes/rules";
import { sessionChangesRoutes } from "./routes/session-changes";
import { sessionIdentityRoutes } from "./routes/session-identities";
import { startCheckRoutes } from "./routes/start-check";
import { toolRoutes } from "./routes/tools";
import { trashRoutes } from "./routes/trash";
import { usabilityFeedbackRoutes } from "./routes/usability-feedback";
import { usageRoutes } from "./routes/usage";
import { workItemRoutes } from "./routes/work-items";
import { workspaceRoutes } from "./routes/workspaces";
import { writtenFileRoutes } from "./routes/written-file";
import { routesOnce } from "./routes-once";
import { carryRoutines } from "./routine-carry";
import { createRoutines, type Routines, routineRoutes } from "./routines";
import { createRuleRows } from "./rule-rows";
import { RuleEngine } from "./rules";
import { createSends, UNREAD } from "./sends";
import {
  ATTACHMENT_PAGE_LIMIT,
  attachmentsOfPages,
} from "./session-attachments";
import { sessionCalls } from "./session-calls";
import { SessionIdentities } from "./session-identity";
import { createSessionItems } from "./session-items";
import { createSessionLifecycle } from "./session-lifecycle";
import { sessionLimitRoutes } from "./session-limits";
import { sessionReads } from "./session-list";
import { createSessionNotes } from "./session-notes";
import { SessionRuntime } from "./session-runtime";
import { LIMIT_ORIGIN, sessionWord } from "./session-word";
import type { SettingPick } from "./setting-pick-shapes";
import { createSettingPicks } from "./setting-picks";
import { nameSettledOnce } from "./settled-names";
import { createSettling } from "./settling";
import { createSetupPicksApply, isSetupPage, setupPicksOf } from "./setup";
import { type ShownDeps, shownRefusal } from "./shown-files";
import { FOLDER_CHANGED, folderOf, readCheckedFolder } from "./skills";
import { soon } from "./soon";
import { sourceFacts } from "./source-facts";
import {
  awaitsItsName,
  createSpawns,
  enforceRowSessionKey,
  namedSpawn,
  peekKind,
  peekParent,
} from "./spawns";
import { speaksContract } from "./speaks-contract";
import {
  createSshDoor,
  SSH_FORWARD_HEADER,
  SSH_RECORD_HEADER,
  viaSshForward,
} from "./ssh-door";
import { createSshTunnels } from "./ssh-tunnels";
import { createStageBuilds } from "./stage-builds";
import { unbuildable } from "./stage-builds-kept";
import { templateOf } from "./stages";
import { createStartHolds } from "./start-holds";
import { createStartModelMoves } from "./start-model-moves";
import { startCandidates } from "./start-models";
import { sessionStartingSet } from "./starting-set";
import { createStepWaits, type StepWaits } from "./step-waits";
import { isStoredShapeError, keptAs } from "./stored-json";
import { createStoredRecent } from "./stored-recent";
import { createStreamHub } from "./stream";
import { createStreamRelay } from "./stream-relay";
import { createTrackers, trackerRoutes } from "./sync";
import { dashboardRelay, TailnetHttps } from "./tailnet-https";
import { createTakeOver } from "./take-over";
import { createTaskApproval } from "./task-approval";
import { criteriaOf, normaliseTaskRef } from "./task-file";
import { createTaskInput } from "./task-input";
import { approvedRoutineCall } from "./task-tools";
import { makeTaskTurns } from "./task-turns";
import {
  createTasks,
  hubActor,
  isSetUp,
  sessionActor,
  type TaskStore,
  taskRoutes,
  YOU_ACTOR,
} from "./tasks";
import { ToolCallKeys } from "./tool-call-keys";
import { ToolFacts } from "./tool-facts";
import { createToolInstalls } from "./tool-installs";
import { ToolReleases } from "./tool-releases";
import { createTranscripts } from "./transcripts";
import { createTreeFiles } from "./tree-files";
import { createTreeStops } from "./tree-stops";
import { type Carried, PROJECT_ORIGIN } from "./trigger-event";
import { TriggerSettings, triggerSettingsRoutes } from "./trigger-settings";
import { createTriggers, type Triggers } from "./triggers";
import { turnState } from "./turn-state";
import { turnOrigin, turnUsageOf } from "./turn-usage";
import { createTypeProposals } from "./type-proposals";
import { unknownFieldsOf } from "./unknown-fields";
import { createUnlandedWork } from "./unlanded-work";
import { unreachable } from "./unreachable";
import { createUnsentOrigins } from "./unsent-origins";
import { createTrim } from "./unused-trim";
import { TOOL_RELEASES } from "./upstreams";
import { createUsabilityFeedback } from "./usability-feedback";
import { UsageCounter } from "./usage-count";
import { renameViewTaskTables } from "./view-task-tables";
import { createViews, viewRoutes } from "./views";
import type { Listed } from "./views/catalogs";
import { createViewsThread } from "./views/client";
import { createWaitFlags } from "./wait-flags";
import { createWaits } from "./waits";
import { WelcomeConverge } from "./welcome-converge";
import {
  type ClientPayload,
  type ClientSocket,
  clientSocket,
  closeLine,
  cutLine,
  drainLine,
  type HubSocket,
  limitLine,
  type MachineSocket,
  machineSocket,
  openLine,
  receiveFrame,
  sendToClient,
} from "./wire-socket";
import { workItemCalls } from "./work-item-calls";
import { isLive } from "./work-item-state";
import {
  blockWords,
  createWorkItems,
  type WorkItemRequest,
} from "./work-items";
import { createWorkspaceRetire } from "./workspace-retire";
import {
  isFolderOverlay,
  isHostFolder,
  outputsFolder,
  type Unlanded,
} from "./workspaces";
import { createWrites, type MachineWriteCall } from "./writes";

/** What an artifact's name keeps of a Diagram's statement name: lowercase letters, digits and dashes. */
/** A project's page source in its folder (kept-blocks.ts `pageSourcePaths`): a decision page's `decisions/<name>/page.oui` or built `index.html`, or a block's `artifacts/<name>/page.oui`; its name at 1. */
const PAGE_SOURCE =
  /^(?:decisions\/([a-z0-9][a-z0-9-]{0,62})\/(?:page\.oui|index\.html)|artifacts\/([a-z0-9][a-z0-9-]{0,62})\/page\.oui)$/u;
/** A URL's IPv6 host in its brackets, as `URL.hostname` keeps it. */
const IPV6_BRACKETS = /^\[|\]$/gu;

/** Why a machine's transcripts gave no answer to a find, as the clause after "couldn't search:". */
function searchMiss<T>(answer: Bounded<CallAnswer<T>>): string {
  switch (answer.kind) {
    case "answered":
      return answer.value.error ?? "it gave no reason";
    case "unanswered":
      return answer.reason === "dead"
        ? "it went offline"
        : `it didn't answer within ${secondsOf(answer.after)} s`;
    default:
      throw unreachable(answer);
  }
}

/** A picture's address in the media store (media.ts), its name after it. */
const MEDIA_ADDRESS = /^\/api\/media\//u;
/** A path's trailing slashes, which a checkout's recorded folder never has. */
const TRAILING_SLASHES = /(?<=.)\/+$/u;

/**
 * At most one activity write per session per minute. The daemon pulses up to
 * once a second while a session is working, and `updatedAt` is read in minutes
 * by everything that reads it at all — the rail's age column, the restore
 * horizon — so anything finer is a write nobody can observe.
 */
const ACTIVITY_TOUCH_MS = 60_000;

/**
 * At a hub start, the sends a machine was handed before the hub kept each
 * whole: kept now from their records ({@link envelopeOf}), so a process that
 * goes before reading one leaves its next one something to read.
 * Idempotent: once each has its own, none is left to keep.
 */
/**
 * Why a send failed when it failed only because a process went away, as the
 * hub said it before a send was the hub's to keep (UNREAD), or because the
 * account's limit refused the turn that read it: in both the session still
 * ought to read it. Read only by {@link foldFormerSessions}, the one-time
 * migration over the sessions hubs before 8fe4fba31 (2026-10-10) chained at
 * a limit: their failed sends carry no typed cause, only the reason those
 * hubs stored, so a reason in the limit's words is the one reading of them.
 * A live turn's limit is never read from words (`atLimit`).
 */
const FORMER_LIMIT_WORDS = /usage limit|hit your limit|rate[ _-]?limit/iu;
const failedOnlyForAProcess = (reason: string): boolean =>
  Object.values(UNREAD).some((said) => said === reason) ||
  FORMER_LIMIT_WORDS.test(reason);

/**
 * At start, before any machine is heard: each chain of sessions a hub before
 * this one made of one at its account's limit is folded into the session at
 * its end, the one that runs (db `foldFormerSessions`, once per former row).
 * Answers the sends that failed only because a process went away, pending
 * again for that session: kept whole and owed by the caller.
 */
const foldFormerSessions = (db: DbShape): string[] => {
  const folded = db.foldFormerSessions(failedOnlyForAProcess);
  for (const one of folded) {
    console.log(
      `[hub] folded ${one.formers.join(", ")} into ${one.instanceId}: one session from here${one.ending.length > 0 ? `; ${one.ending.join(", ")} ended at its machine's next register` : ""}${one.owedAgain.length > 0 ? `; ${one.owedAgain.length} send(s) a process lost owed to it again` : ""}`
    );
  }
  return folded.flatMap((one) => one.owedAgain);
};

/**
 * Once, at start, before any machine is heard: each continuation a hub
 * before the one-session rule's steps committed together left half done
 * (db `splitContinuations`: its source and its new session both running,
 * its live work moved to the new one and its conversation pointer left on
 * the source; Private office's Caw, 2026-11-05 10:13:07) is made one
 * session, nothing stopped but the one that folds.
 *
 * WHICH ONE STAYS: the one the person last wrote to since the split, as
 * its live conversation holds what they asked last; with no word of theirs
 * since, the new session, as the continuation meant it (it holds the
 * summary its move went on from, and its opening went). The other is
 * folded into it (db `foldContinued`): its delegates, items, queued starts
 * and asks, its project's conversation pointer and its sends are the
 * survivor's, its id a former id of it (so a report addressed to it
 * arrives), its conversation read before the survivor's, and its process
 * ended at its machine's next register. Nothing a process lost is owed
 * again: what failed then stays failed.
 */
const repairSplitContinuations = (db: DbShape): void => {
  if (db.dataMigrated(SPLIT_CONTINUATIONS)) {
    return;
  }
  for (const { sourceId, targetId } of db.splitContinuations()) {
    const lastWord = (id: string): number =>
      db
        .sendsIn(id, ["read", "pending", "failed"])
        .filter((send) => send.body.origin?.kind === "human")
        .at(-1)
        ?.acceptedAt.getTime() ?? 0;
    const [target] = db.getInstancesByIds([targetId]);
    const since = target?.createdAt.getTime() ?? 0;
    const toSource = lastWord(sourceId);
    const toTarget = lastWord(targetId);
    const survivor =
      toSource > since && toSource > toTarget ? sourceId : targetId;
    const former = survivor === sourceId ? targetId : sourceId;
    const folded = db.foldContinued(former, survivor);
    console.log(
      `[hub] ${sourceId} and its continuation ${targetId} were two sessions where one was meant: ${former} is folded into ${survivor}, which ${survivor === sourceId ? "the person wrote to last" : "the continuation started, the person having written to neither since"}; one session from here${folded?.ending.length ? `, ${former} ended at its machine's next register` : ""}.`
    );
  }
  db.markDataMigrated(SPLIT_CONTINUATIONS);
};

/**
 * What a hub that starts holds of the sends before it: the chains of
 * sessions a hub before this one split at an account's limit folded first
 * (migration 0128), each one session from here; every pending send kept
 * whole; and what the fold found a process lost owed again — or, with an
 * image no longer stored, failed as it can no longer be sent.
 */
const keepSendsAtStart = (db: DbShape): void => {
  // Once: the sends stored before a marker carried its tag are given theirs.
  const tagged = db.migrateSendsOnce(TAG_MARKERS, tagStoredSend);
  if (tagged !== null) {
    console.info(`[hub] ${tagged} stored send(s) given their marker's tag`);
  }
  // Once, after the tags: a notice sent while `sheet` was a kind names a component, as its artifact does (migration 0255).
  const renamed = db.migrateSendsOnce(SHEET_NOTICES, componentStoredSend);
  if (renamed !== null) {
    console.info(
      `[hub] ${renamed} stored artifact notice(s) of a sheet now name a component`
    );
  }
  const owedAgain = foldFormerSessions(db);
  keepPendingWhole(db);
  for (const uuid of owedAgain) {
    if (!db.oweAgain(uuid) && db.sendRecord(uuid)?.state === "pending") {
      db.updateSend(uuid, {
        state: "failed",
        reason:
          "An image it carried is no longer stored, so it could not be sent again.",
      });
    }
  }
};

/** Why a pending send could not be kept whole: its session gone, its body naming no sender, or an image it carried gone from the media store. */
const unkeptReason = (sessionThere: boolean, bodyRead: boolean): string => {
  if (!sessionThere) {
    return "its session is gone";
  }
  return bodyRead
    ? "an image it carried is no longer in the media store"
    : "its record names no sender";
};

const keepPendingWhole = (db: DbShape): void => {
  let keptWhole = 0;
  for (const send of db.unkeptSends()) {
    const [row] = db.getInstancesByIds([send.instanceId]);
    // A body stored before sends kept their sender (migration 0413) names none, and is no send to hand on.
    const sent = SentMessageSchema.safeParse(send.body);
    const envelope =
      row && sent.success && envelopeOf(send, sent.data, row.machineId);
    if (envelope) {
      db.keepEnvelope(send.uuid, envelope);
      keptWhole += 1;
    } else {
      console.warn(
        `[hub] send ${send.uuid} to ${send.instanceId} could not be kept whole: ${unkeptReason(!!row, sent.success)}`
      );
    }
  }
  if (keptWhole > 0) {
    console.log(`[hub] boot: kept ${keptWhole} pending send(s) whole`);
  }
};

/**
 * A pending send whole again from its record, as its machine was handed it
 * (`sentFrame`, read backwards): the images it led with, out of the media
 * store, and the rest its message — one text block back to the words it
 * was, the files and pasted text folded in as they went. `body` is the
 * record's body read as a send. Undefined when an image it carried is no
 * longer stored.
 */
const envelopeOf = (
  send: SentMessageRow,
  body: SentMessage,
  machineId: string
): HubEnvelope<"send"> | undefined => {
  const said = body.message.content;
  const blocks = typeof said === "string" ? [] : said;
  const images: TurnImage[] = [];
  let at = 0;
  for (; at < blocks.length; at += 1) {
    const block = blocks[at];
    if (block.type !== "image") {
      break;
    }
    const { source } = block;
    const data =
      source.type === "url" && source.url ? mediaBase64(source.url) : undefined;
    // A stored picture that is gone, or of a type no session takes, is
    // none it can hand on.
    const mediaType = source.type === "url" ? source.media_type : undefined;
    if (!(data && isImageMediaType(mediaType))) {
      return;
    }
    images.push({ mediaType, data, name: block.name });
  }
  const rest = blocks.slice(at);
  const only = rest.length === 1 ? rest[0] : undefined;
  let content: SentMessage["message"]["content"] = rest;
  if (typeof said === "string") {
    content = said;
  } else if (only?.type === "text") {
    content = only.text;
  }
  return {
    verb: "send",
    machineId,
    instanceId: send.instanceId,
    payload: {
      instanceId: send.instanceId,
      message: {
        ...body,
        message: { ...body.message, content },
      },
      ...(images.length > 0 ? { images } : {}),
    },
  };
};
/** The leaks told so far, by session and leak, most recent last: one an agent says again (after a restart) is told once. */
const LEAKS_KEPT = 4096;

/** The statuses of a session with no process, or one on its way out: what a send starts again. */
const WAKEABLE: ReadonlySet<string> = new Set([
  "sleeping",
  "error",
  "stopping",
  "stopped",
]);
/** Statuses whose session's parked asks survive a hub start: a process may hold them, or a move's approval waits on its `moving` row. */
const PARKS_ASKS: ReadonlySet<InstanceStatus> = new Set([
  "running",
  "starting",
  "unknown",
  "moving",
]);
/** How long after a session heard a pin's thread a task it files counts as found in that pin (tasks.ts `found_in`). */
const PIN_ASK_MS = 30 * 60_000;

/**
 * How long what a machine said of a start's folder stands for New Session's
 * check of the start, ms: the picks made after the folder read the same
 * answer, and a folder made or removed since is read again within it. The
 * press reads it fresh.
 */
const START_FOLDER_FRESH = 5000;

export interface HubServices {
  /**
   * What this hub was built from, read before it serves: the first frame every
   * dashboard receives carries it, so no socket ever meets a hub that has not
   * yet said which commit it runs.
   */
  readonly build: BuildInfo;
  readonly db: DbShape;
  /** Every timer the hub starts, and the one path that stops them all (lifetime.ts). */
  readonly lifetime: HubLifetimeShape;
  readonly pending: PendingShape;
  readonly registry: RegistryShape;
}

/** Sent back as a frame, the only verb a dashboard renders. */
const failure = (
  envelope: ClientEnvelope | HubEnvelope,
  message: string
): FrameEnvelope<"error"> => refusalFrame(envelope, message, envelope.verb);

/** The states a daemon is allowed to claim; anything else is a daemon we do not know. */
const AUTH_STATES: readonly AgentAuth[] = [
  "authenticated",
  "unauthenticated",
  "unreadable-credentials",
];

/** What is kept of a tool's status a machine reported: each stored shape it carries, as its type. */
const keptToolStatus = (tool: ToolStatus): ToolStatus => ({
  ...tool,
  ...(tool.copy
    ? {
        copy: keptAs(
          ToolCopySchema,
          tool.copy,
          "a machine's report beat (whose a tool's copy is)"
        ),
      }
    : {}),
  ...(tool.wants
    ? {
        wants: keptAs(
          ToolWantsSchema,
          tool.wants,
          "a machine's report beat (the version a tool runs at)"
        ),
      }
    : {}),
});

/** What is kept of what a machine reported it can do, in its own words (core `NamedMachineCapabilities`). */
const keptCapabilities = (
  capabilities: NamedMachineCapabilities | undefined
): NamedMachineCapabilities | undefined =>
  capabilities &&
  keptAs(
    NamedMachineCapabilitiesSchema,
    capabilities,
    "a machine's report beat (its capabilities)"
  );

/** Whether two update states say the same thing; `updatedAt` alone is not news. */
const sameBinaryUpdate = (
  a: BinaryUpdateState | undefined,
  b: BinaryUpdateState | undefined
): boolean => Bun.deepEquals({ ...a, updatedAt: 0 }, { ...b, updatedAt: 0 });

/** A partial write's field over the stored one: `null` clears it, an absent one keeps what was stored. */
const givenOver = <T>(
  given: T | null | undefined,
  stored: T | undefined
): T | undefined => (given === null ? undefined : (given ?? stored));

/** The chosen option labels an answer to a question carries, when it is one. */
const peekAnswers = (
  result: PermissionResult
): Record<string, unknown> | undefined => {
  if (result.behavior !== "allow" || !isRecord(result.updatedInput)) {
    return undefined;
  }
  const { answers } = result.updatedInput;
  return isRecord(answers) ? answers : undefined;
};

/**
 * A dashboard start the hub refused, said back on the request: with no mode
 * to start it on, the ask the page puts right itself (core `ModeAsk`).
 */
const refusedStart = (
  message: ClientEnvelope,
  settled: { refusal: string; ask?: ModeAsk }
): FrameEnvelope<"error"> => {
  const refused = failure(message, settled.refusal);
  return settled.ask
    ? { ...refused, payload: { ...refused.payload, modeAsk: settled.ask } }
    : refused;
};

/** How a hub is built: one that serves, or one built only to be read. */
export interface ServerOptions {
  /**
   * It serves: it starts the work that runs off the boot path (resumes,
   * catch-ups, pollers, first looks, repairs, the fleet's MCP discovery,
   * the stream relay's watches) and opens its preview listeners. False for
   * a hub built in a script only to be read (scripts/hub-in-process.ts,
   * which the migrations check, openapi.ts and the probes build on): none
   * of that work starts, so nothing outlives the script's
   * `lifetime.close()` to reach a closed database, and it opens no port and
   * dials nothing, so a check on a copy of the live database run beside
   * the live hub neither takes its ports nor reaches its machines and
   * servers. A timer goes through `lifetime`, which that close cancels.
   */
  serves?: boolean;
}

/** A machine's socket: one the hub may close, from an address. */
type AgentSocket = AuthSocket<MachineSocket> & { remoteAddress: string };

/**
 * Each verb of a machine's socket, handled once its envelope is parsed and
 * its connection speaks for its machine (server.ts `agentMessage`).
 */
type AgentVerbs = {
  [V in MachineVerb]: (
    ws: AgentSocket,
    message: MachineEnvelope<V>
  ) => void | Promise<void>;
};

/** A dashboard's (or the app's) socket: its upgrade's headers, from an address. */
type DashboardSocket = ClientSocket & {
  headers: Record<string, string | undefined>;
  remoteAddress: string;
};

/** Each verb of a dashboard's socket, handled once its message is parsed (server.ts `dashboardMessage`). */
type DashboardVerbs = {
  [V in ClientVerb]: (ws: DashboardSocket, message: ClientEnvelope<V>) => void;
};

/** How long one job works out finished items' changes, ms: well under the scheduler's 50 ms a turn. Ours. */
const ITEM_CHANGES_SLICE_MS = 20;

export const createServer = (
  { build: hubBuild, registry, db, pending, lifetime }: HubServices,
  { serves = true }: ServerOptions = {}
) => {
  // The hub's own CPU profiles (core loop-profile.ts), written beside its
  // database and the loop watch's record (hub-loop.ts `loopRecord`).
  const profiler = createLoopProfiler({
    who: lifetime.who,
    dir: dirname(DB_PATH),
    sleep: lifetime.sleep,
  });
  foldersRunOn(lifetime);
  // The hub's services that are layers (hub-layer.ts), made once on its
  // lifetime from the four it was handed.
  const services = lifetime.build(
    HubLayer,
    Context.make(Db, db).pipe(
      Context.add(Registry, registry),
      Context.add(Pending, pending),
      Context.add(HubLifetime, lifetime)
    )
  );
  // The machines in the hub's sentences (machine-words.ts), its handover's
  // state (handover-state.ts), its calls to machines (machine-calls.ts) and
  // its board (board.ts), started below once what it lays is made.
  const {
    awayError,
    machineFault,
    machineName,
    silentWords,
    unansweredError,
    unansweredFault,
  } = Context.get(services, MachineWords);
  const handoverState = Context.get(services, HandoverState);
  const { machinePresence } = handoverState;
  const machineCalls = Context.get(services, MachineCalls);
  const board = Context.get(services, Board);
  const {
    awaitReply,
    askMachine,
    bindFolderInstall,
    callAgent,
    keptOn,
    locations,
    logUnroutedReply,
    processEvent,
    readStoppable,
    skillFolderReader,
    sendAnswerable,
    sendToMachine,
    waiting,
    waitingForProcess,
    waitingMachines,
  } = machineCalls;
  /**
   * A read the hub itself waits on, for no asker of its own (its own
   * reading of a machine, a step of its own work): let go as the hub closes
   * (machine-calls.ts `readStoppable`).
   */
  const hubRead = <K extends ControlName>(
    machineId: string,
    method: K,
    args: ControlArgs<K>,
    caller: string,
    harness?: HarnessKind
  ) =>
    readStoppable(machineId, method, args, {
      caller,
      signal: lifetime.signal,
      ...(harness ? { harness } : {}),
    });
  // What the route families read of this closure (hub-context.ts).
  const ctx: HubContext = hubContextOf({
    linked: () => linkedResults,
    reconnectingFor: () => (machineId: string) =>
      reconnectingFor(ctx, machineId),
    advanceContinuation: () => advanceContinuation,
    afterPausingCall: () => afterPausingCall,
    allowGranted: () => allowGranted,
    answerStanding: () => answerStanding,
    commandAwayWords: () => commandAwayWords,
    interruptByPerson: () => interruptByPerson,
    answerBorrow: () => answerBorrow,
    answeredSinceCompaction: () => answeredSinceCompaction,
    askInOrder: () => askInOrder,
    askRefusal: () => askRefusal,
    itemEnded: () => itemEnded,
    browserStream: () => browserStream,
    claudeSessionsOn: () => claudeSessionsOn,
    compactionTurnEnded: () => compactionTurnEnded,
    continuationsWhole: () => continuationsWhole,
    decideCustody: () => decideCustody,
    asksOfAway: () => asksOfAway,
    askStands: () => askStands,
    delegateAskParent: () => delegateAskParent,
    processDied: () => processDied,
    effortUnasked: () => effortUnasked,
    endLeak: () => endLeak,
    keepWork: () => keepWork,
    tellWorkEnded: () => tellWorkEnded,
    endAhead: () => (instanceId) => treeStops.endAhead(instanceId),
    endPreviews: () => endPreviews,
    fileAtThreshold: () => fileAtThreshold,
    flushOwedStarts: () => flushOwedStarts,
    freshAccountReports: () => freshAccountReports,
    goneWithProcess: () => goneWithProcess,
    hearTurnsLeft: () => hearTurnsLeft,
    carryYours: () => carryYours,
    notCarried: () => notCarried,
    keptSends: () => keptSends,
    givenThere: () => givenThere,
    machineRemoved: () => machineRemoved,
    handAgain: () => handAgain,
    homeStamps: () => homeStamps,
    codexLeaving: () => codexLeaving,
    codexSignins: () => codexSignins,
    keepCodexLeave: () => keepCodexLeave,
    pendingCodexLeaves: () => pendingCodexLeaves,
    signinsFor: () => signinsFor,
    signinsHeard: () => signinsHeard,
    cawRunsOn: () => cawRunsOn,
    unsignedHarness: () => unsignedHarness,
    noteCodexSignin: () => noteCodexSignin,
    forgetCodexEverywhere: () => forgetCodexEverywhere,
    hubGitOrigins: () => hubGitOrigins,
    hubPreviewOrigins: () => hubPreviewOrigins,
    interruptedTurns: () => interruptedTurns,
    isHubMachine: () => isHubMachine,
    keepCopiesOn: () => keepCopiesOn,
    keepCustody: () => keepCustody,
    keptReleases: () => keptReleases,
    keepFleetReport: () => keepFleetReport,
    keepTasks: () => keepTasks,
    landSessionDir: () => landSessionDir,
    launchSettled: () => launchSettled,
    startsOn: () => startsOn,
    learnCheckout: () => learnCheckout,
    limitAnswerFailed: () => limitAnswerFailed,
    machineFor: () => machineFor,
    moveOwedAtRefusal: () => moveOwedAtRefusal,
    nameStoredSessions: () => nameStoredSessions,
    noteActivity: () => noteActivity,
    noteLimitStop: () => noteLimitStop,
    noteMachineLine: () => noteMachineLine,
    noteSessionSettings: () => noteSessionSettings,
    notesOnly: () => notesOnly,
    observeCompaction: () => observeCompaction,
    observeTurn: () => observeTurn,
    projectOffers: () => projectOffers,
    readAccountUsageNow: () => readAccountUsageNow,
    providerRetries: () => providerRetries,
    readLaunchDirs: () => readLaunchDirs,
    recordSessionAddress: () => recordSessionAddress,
    recordTurnUsage: () => recordTurnUsage,
    recoverCompaction: () => recoverCompaction,
    relaunchAtRest: () => relaunchAtRest,
    relayJourney: () => relayJourney,
    relayingPreviews: () => relayingPreviews,
    releaseHeld: () => releaseHeld,
    restarts: () => restarts,
    restore: () => restore,
    resumeCutTurn: () => resumeCutTurn,
    resumeUnheardTurn: () => resumeUnheardTurn,
    turnsLeft: () => turnsLeft,
    pickAsks: () => pickAsks,
    applyHeldPicks: () => applyHeldPicks,
    keepPick: () => keepPick,
    processTakes: () => processTakes,
    sessionModeRefusal: () => sessionModeRefusal,
    ridingReported: () => ridingReported,
    routines: () => routines,
    settleLaunchesOn: () => settleLaunchesOn,
    settleRefusal: () => settleRefusal,
    sleepFinished: () => sleepFinished,
    socketAddress: () => socketAddress,
    sshRecordOf: () => sshRecordOf,
    stageHeard: () => stageHeard,
    machineStages: () => machineStages,
    stopAnswered: () => stopAnswered,
    streamRelay: () => streamRelay,
    takeBack: () => takeBack,
    takeCredentialTurn: () => takeCredentialTurn,
    takeSendSignal: () => takeSendSignal,
    takeTaken: () => takeTaken,
    takeUpMovesOn: () => takeUpMovesOn,
    tellContainers: () => tellContainers,
    tellLeak: () => tellLeak,
    tellOthersFolder: () => tellOthersFolder,
    turnUnderWay: () => turnUnderWay,
    turnsWritten: () => turnsWritten,
    unknownAccountsOf: () => unknownAccountsOf,
    updateAll: () => updateAll,
    welcomeConverge: () => welcomeConverge,
    withdrawPrompt: () => withdrawPrompt,
    withdrawUnshown: () => withdrawUnshown,
    announceMcp: () => announceMcp,
    announceSkill: () => announceSkill,
    archiveView: () => archiveView,
    artifactLane: () => artifactLane,
    awayWords: () => awayWords,
    boundProblem: () => boundProblem,
    cacheWarm: () => cacheWarm,
    caw: () => caw,
    offersWaiting: () => offersWaiting,
    checkSources: () => checkSources,
    coldWork: () => coldWork,
    connections: () => connections,
    contact: () => contact,
    db: () => db,
    delegateTypes: () => delegateTypes,
    delegatedAttempt: () => delegatedAttempt,
    deliverSend: () => deliverSend,
    discardAsked: () => discardAsked,
    discarded: () => discarded,
    dropMarketplaceLink: () => dropMarketplaceLink,
    fanOutAgents: () => fanOutAgents,
    fanOutFetched: () => fanOutFetched,
    fetchPlugins: () => fetchPlugins,
    fetchSkill: () => fetchSkill,
    find: () => find,
    fleetChanged: () => fleetChanged,
    fleetMcp: () => fleetMcp,
    fleetSyncs: () => fleetSyncs,
    followupState: () => followupState,
    turnFacts: () => turnFacts,
    forgetInstances: () => forgetInstances,
    handoffs: () => handoffs,
    harnessConfigDelete: () => harnessConfigDelete,
    harnessConfigList: () => harnessConfigList,
    harnessConfigPut: () => harnessConfigPut,
    hookDraftOf: () => hookDraftOf,
    hubAuth: () => hubAuth,
    hubBuild: () => hubBuild,
    identities: () => identities,
    installFromFolder: () => installFromFolder,
    installSessionIdentity: () => installSessionIdentity,
    jevView: () => jevView,
    keepHookVersion: () => keepHookVersion,
    keepRemovedMemory: () => keepRemovedMemory,
    keepReplacedDoc: () => keepReplacedDoc,
    keepReplacedMemory: () => keepReplacedMemory,
    launchStarted: () => launchStarted,
    lfsMachineProject: () => lfsMachineProject,
    maskedMcp: () => maskedMcp,
    lifetime: () => lifetime,
    linkMarketplace: () => linkMarketplace,
    machineCalls: () => machineCalls,
    machineCredentials: () => machineCredentials,
    machineFault: () => machineFault,
    machineFleetItems: () => machineFleetItems,
    machineName: () => machineName,
    machinePause: () => machinePause,
    machineRow: () => machineRow,
    marketplaceLinks: () => marketplaceLinks,
    mcpReady: () => mcpReady,
    moves: () => moves,
    folderMoves: () => folderMoves,
    noteFetch: () => noteFetch,
    notifications: () => notifications,
    pending: () => pending,
    pluginRow: () => pluginRow,
    probeAccount: () => probeAccount,
    projectTypes: () => projectTypes,
    publishUsage: () => publishUsage,
    pushAgents: () => pushAgents,
    reachCalls: () => reachCalls,
    readMachineMedia: () => readMachineMedia,
    readMarketplaceSource: () => readMarketplaceSource,
    registry: () => registry,
    sessionName: () => sessionName,
    sharedProblem: () => sharedProblem,
    skillChoices: () => skillChoices,
    skillRow: () => skillRow,
    spendNow: () => spendNow,
    sshTunnels: () => sshTunnels,
    streams: () => streams,
    tailnetHttps: () => tailnetHttps,
    toolCallKeys: () => toolCallKeys,
    treeStops: () => treeStops,
    unpushable: () => unpushable,
    watch: () => watchPort.now(),
    workItems: () => workItems,
    workspaceArchived: () => workspaceArchived,
    workspaceRetire: () => workspaceRetire,
    askerOf: () => askerOf,
    caps: () => caps,
    createOrJoinProject: () => createOrJoinProject,
    newProject: () => newProject,
    deletedProjects: () => deletedProjects,
    forgottenProjects: () => forgottenProjects,
    presenceSaid: () => presenceSaid,
    previewListeners: () => previewListeners,
    projectEdits: () => projectEdits,
    projectMoved: () => projectMoved,
    projectOut: () => projectOut,
    projectConnect: () => projectConnect,
    projectNewFolder: () => projectNewFolder,
    projectLocate: () => projectLocate,
    projectStops: () => projectStops,
    ruleEngine: () => ruleEngine,
    ruleRowsOf: () => ruleRowsOf,
    stopProjectBrowsers: () => stopProjectBrowsers,
    tasks: () => tasks,
    pulses: () => pulses,
    online: () => (machineId) => Boolean(registry.agent(machineId)),
    accountWords: () => accountWords,
    advanceCompaction: () => advanceCompaction,
    atLimit: () => atLimit,
    credentialTurns: () => credentialTurns,
    endedForGood: () => endedForGood,
    endOwedNotices: () => endOwedNotices,
    forgetPending: () => forgetPending,
    forwardRouted: () => forwardRouted,
    forkNoticeFor: () => forkNoticeFor,
    hubStep: () => hubStep,
    hubTurn: () => hubTurn,
    inputRefusal: () => inputRefusal,
    keptAsleep: () => keptAsleep,
    laws: () => laws,
    leadRuns: () => leadRunsPort.now(),
    limitRefused: () => limitRefused,
    machinePresence: () => machinePresence,
    nameFromLiveTurn: () => nameFromLiveTurn,
    planChanges: () => planChangesPort.now(),
    machineFiles: () => machineFiles,
    placeWhere: () => placeWhere,
    places: () => places,
    plans: () => plans,
    stepWaits: () => stepWaits,
    push: () => push,
    sayCompaction: () => sayCompaction,
    sendToClient: () => sendToClient,
    sendRefusal: () => sendRefusal,
    silentWords: () => silentWords,
    startHold: () => startHold,
    startsTurnIn: () => startsTurnIn,
    stepUuids: () => stepUuids,
    stepWords: () => stepWords,
    stopAwaited: () => (instanceId) => treeStops.awaited(instanceId),
    stopOver: () => stopOver,
    stopCompaction: () => stopCompaction,
    directs: () => reach.directs,
    takenUpBy: () => takenUpBy,
    transcripts: () => transcripts,
    turnInFlight: () => turnInFlight,
    wakeForSend: () => wakeForSend,
    wakesForSend: () => wakesForSend,
    askersOf: () => askersOf,
    awayError: () => awayError,
    contextTokensOf: () => contextTokensOf,
    contextWindowOf: () => contextWindowOf,
    designSystem: () => designSystem,
    dropCompaction: () => dropCompaction,
    endSession: () => endSession,
    gitChangesOf: () => gitChangesOf,
    lifecycle: () => lifecycle,
    locateSession: () => locateSession,
    noteAtLimit: () => noteAtLimit,
    needsRows: () => needsRows,
    openAsks: () => openAsks,
    openItems: () => openItems,
    owedMoves: () => owedMoves,
    parkForPerson: () => parkForPerson,
    projectMemory: () => projectMemory,
    typeProposals: () => typeProposals,
    publishSend: () => publishSend,
    releaseOwed: () => releaseOwed,
    retireSession: () => retireSession,
    saidCompactionFolded: () => saidCompactionFolded,
    sendFromHub: () => sendFromHub,
    sessionIdle: () => sessionIdle,
    sessionStartOf: () => sessionStartOf,
    spawnFromHub: () => spawnFromHub,
    launchModel: () => launchModel,
    startModelAfter: () => startModelAfter,
    startModelMoves: () => startModelMoves,
    placementOf: () => placementOf,
    startsRead: () => startsRead,
    startingSetOf: () => startingSetOf,
    projectAtFolder: () => projectAtFolder,
    storedRecent: () => storedRecent,
    typeSettingsOf: () => typeSettingsOf,
    ownMachineIdRead: () => ownMachineIdRead,
    storedAnswer: () => storedAnswer,
    summariserRun: () => summariserRun,
    summarizerOf: () => summarizerOf,
    summaryMoveFailed: () => summaryMoveFailed,
    turnWaiters: () => turnWaiters,
    unansweredError: () => unansweredError,
    unlocatedWords: () => unlocatedWords,
    SETTLED: () => SETTLED,
    admission: () => admission,
    carryOn: () => carryOn,
    cloneForContinuation: () => cloneForContinuation,
    continuationRefusal: () => continuationRefusal,
    forgetPendingOf: () => forgetPendingOf,
    inFlightFor: () => inFlightFor,
    keptNextWords: () => keptNextWords,
    knownProviders: () => knownProviders,
    launchClaims: () => launchClaims,
    launchInFlight: () => launchInFlight,
    moveRowsToAccount: () => moveRowsToAccount,
    owedTargets: () => owedTargets,
    prepareContinuation: () => prepareContinuation,
    processMayRun: () => processMayRun,
    publishStalls: () => publishStalls,
    reportToParent: () => reportToParent,
    tellPersonAsked: () => tellPersonAsked,
    resolvedModel: () => resolvedModel,
    resumeSpawn: () => resumeSpawn,
    rowsLeave: () => rowsLeave,
    startCompaction: () => startCompaction,
    taskAccounts: () => taskAccounts,
    tickLeaves: () => tickLeaves,
    outOfStore: () => outOfStore,
    accountOf: () => accountOf,
    carryTo: () => carryTo,
    lastRequestContext: () => lastRequestContext,
    releaseOne: () => releaseOne,
    unnoteAtLimit: () => unnoteAtLimit,
    cutTasksWords: () => cutTasksWords,
    deliverToSession: () => deliverToSession,
    escalateRoutedAsks: () => escalateRoutedAsks,
    failWithSession: () => failWithSession,
    losePending: () => losePending,
    sessionAsleep: () => sessionAsleep,
    turnOver: () => turnOver,
    keptWarm: () => keptWarm,
    moveKey: () => moveKey,
    movedFrom: () => movedFrom,
    movingFor: () => movingFor,
    movingLogins: () => movingLogins,
    placedOn: () => placedOn,
    stepping: () => stepping,
    MOVE_TICK_MS: () => MOVE_TICK_MS,
    mayRun: () => mayRun,
    owedCarries: () => owedCarries,
    reportedMachinePath: () => reportedMachinePath,
    takeUpOwedMove: () => takeUpOwedMove,
    advanceMove: () => advanceMove,
    forgetOn: () => forgetOn,
    liveFrom: () => liveFrom,
    moveResults: () => moveResults,
    tickMoves: () => tickMoves,
    artifactSessions: () => artifactSessions,
    artifacts: () => artifacts,
    callFs: () => callFs,
    decisionsChanged: () => decisionsChanged,
    previewService: () => previewService,
    previewUnavailable: () => previewUnavailable,
    previewsOnMachineMoved: () => previewsOnMachineMoved,
    anchors: () => anchors,
    decisions: () => decisions,
    changing: () => changing,
    hubAsks: () => hubAsks,
    askShown: () => askShown,
    lead: () => leadPort.now(),
    triggers: () => triggersPort.now(),
    leftoverWords: () => leftoverWords,
    sentFrame: () => sentFrame,
    oweBack: () => oweBack,
    withdrawOwed: () => withdrawOwed,
    withdrawPending: () => withdrawPending,
    accountProviderFor: () => accountProviderFor,
    accountStartRefusal: () => accountStartRefusal,
    awaitingFirstTurn: () => awaitingFirstTurn,
    bounded: () => bounded,
    startFolderOf: () => startFolderOf,
    forkedFromOf: () => forkedFromOf,
    harnessReportOf: () => harnessReportOf,
    hasAccountToRun: () => hasAccountToRun,
    heldClaim: () => heldClaim,
    inFlightRefusal: () => inFlightRefusal,
    launchAccount: () => launchAccount,
    openInstance: () => openInstance,
    owedOn: () => owedOn,
    pickWithMove: () => pickWithMove,
    refuseMove: () => refuseMove,
    forgetMoveRefusal: () => forgetMoveRefusal,
    ownDefaultOf: () => ownDefaultOf,
    refusedHarness: () => refusedHarness,
    sendSpawn: () => sendSpawn,
    settleMode: () => settleMode,
    startsOnHomeLogin: () => startsOnHomeLogin,
    accountLaunch: () => accountLaunch,
    conversationAccount: () => conversationAccount,
    answeredFrom: () => answeredFrom,
    answeringPermissions: () => answeringPermissions,
    browserAsks: () => browserAsks,
    byIdNow: () => byIdNow,
    claimAccount: () => claimAccount,
    checkoutMocks: () => checkoutMocks,
    connectAsks: () => connectAsks,
    guidanceFor: () => delegationMcp.guidanceFor,
    cutTurn: () => cutTurn,
    forward: () => forward,
    installArgs: () => installArgs,
    installAsk: () => installAsk,
    noteInterrupt: () => noteInterrupt,
    stopByPerson: () => stopByPerson,
    stoppedByPerson: () => stoppedByPerson,
    ownsPermission: () => ownsPermission,
    pendingInstalls: () => pendingInstalls,
    recordDelegateAnswer: () => recordDelegateAnswer,
    relaunchOnAccount: () => relaunchOnAccount,
    accountToPlace: () => accountToPlace,
    firstTurnOf: () => firstTurnOf,
    heldSessions: () => heldSessions,
    nameFromFirstTurn: () => nameFromFirstTurn,
    sendLines: () => sendLines,
    mcpChanges: () => mcpChanges,
    toolInputsChanged: () => toolInputsChangedPort.now(),
    launchRefusal: () => launchRefusal,
    modelRefusal: () => modelRefusal,
    modelListing: () => modelListing,
    noteFreshStart: () => noteFreshStart,
    processGeneration: () => processGeneration,
    replaceAtWake: () => replaceAtWake,
    moveAtMessage: () => moveAtMessage,
    movingAtMessage: () => movingAtMessage,
    goingOn: () => goingOn,
    goOnOnce: () => goOnOnce,
    opensContinuation: () => opensContinuation,
    waitsForContinuation: () => waitsForContinuation,
    takeOwedMove: () => takeOwedMove,
    holdSignedOut: () => holdSignedOut,
    tellEndedByMove: () => tellEndedByMove,
    unstrand: () => unstrand,
    agentProtocols: () => agentProtocols,
    binaryUpdateStates: () => binaryUpdateStates,
    blockPicks: () => blockPicks,
    blockStills: () => blockStills,
    board: () => board,
    launches: () => launches,
    conversationLost: () => conversationLost,
    processFailed: () => processFailed,
    startsFreed: () => startsFreedPort.now(),
    startAnswered: () => startAnswered,
    startUnanswered: () => startUnansweredPort.now(),
    startSent: () => startSentPort.now(),
    homeMovedAccountOn: () => homeMovedAccountOn,
    placementInput: () => placementInput,
    accountsMoved: () => accountsMovedPort.now(),
    dispatcher: () => dispatcher,
    stallOf: () => stallOfPort.now(),
    stalledNow: () => stalledNowPort.now(),
    unansweredFault: () => unansweredFault,
    toolFacts: () => toolFacts,
    toolReleases: () => toolReleases,
    browsers: () => browsers,
    keptSignIns: () => keptSignIns,
    passkeyRelay: () => passkeyRelay,
    continuationTable: () => continuationTable,
    hubRun: () => hubRun,
    machineCustody: () => machineCustody,
    owedAfterBoard: () => owedAfterBoard,
    shellNow: () => shellNow,
    delegateWaits: () => delegateWaits,
    accountAway: () => accountAway,
    homeLoginMoveOf: () => homeLoginMoveOf,
    inCustody: () => inCustody,
    keepPrompt: () => keepPrompt,
    releaseParked: () => releaseParked,
    releaseTurns: () => releaseTurns,
    publishDelegateEvent: () => publishDelegateEvent,
    settleEnded: () => settleEnded,
    settlePending: () => settlePending,
    touched: () => touched,
    usageCounter: () => usageCounter,
    awaySends: () => awaySends,
    sessionItems: () => sessionItems,
    takeOver: () => takeOver,
    changedOrigins: () => changedOrigins,
    goneStores: () => goneStores,
    keptConversations: () => keptConversations,
    pullOwnersBackfill: () => pullOwnersBackfill,
    summarisers: () => summarisers,
    embedKeyOf: () => embedKeyOf,
    originKeyOf: () => originKeyOf,
    ownMachineId: () => ownMachineId,
    sessionWorkspace: () => sessionWorkspace,
    presenced: () => presenced,
    merging: () => merging,
    askedMachinePath: () => askedMachinePath,
    onlineMachines: () => onlineMachines,
    projectsChanged: () => projectsChanged,
    runOnMachine: () => runOnMachine,
    changeSend: () => changeSend,
    firstTellingOfLeak: () => firstTellingOfLeak,
    tellSession: () => tellSession,
    accountKindRefusal: () => accountKindRefusal,
    catalogFaults: () => catalogFaults,
    livePendingSignins: () => livePendingSignins,
    rebalanceNotices: () => rebalanceNotices,
    removalOf: () => removalOf,
    removeWithSessions: () => removeWithSessions,
    signOutEverywhere: () => signOutEverywhere,
    signOutCodex: () => signOutCodex,
    keepCodex: () => keepCodex,
    signOutMachine: () => signOutMachine,
    askedStart: () => askedStart,
    checkStarts: () => checkStarts,
    checkRefused: () => checkRefused,
    completeOn: () => completeOn,
    finishJoined: () => finishJoined,
    joinOn: () => joinOn,
    keepPending: () => keepPending,
    pendingKey: () => pendingKey,
    pendingSignins: () => pendingSignins,
    settleProviderSignin: () => settleProviderSignin,
    settleSignin: () => settleSignin,
    undoRemovedSignin: () => undoRemovedSignin,
    homeCredentialOf: () => homeCredentialOf,
    startMove: () => startMove,
    writes: () => writeDoor,
    usabilityFeedback: () => usabilityFeedback,
    cancelContinuation: () => cancelContinuation,
    continuationJob: () => continuationJob,
    closePreview: () => closePreview,
    previewsGoOn: () => previewsGoOn,
    outcomeOf: () => outcomeOf,
    settledContinuation: () => settledContinuation,
    handMoveRefusal: () => handMoveRefusal,
    moveByHand: () => moveByHand,
    reportedContextOf: () => reportedContextOf,
    storedWindow: () => storedWindow,
    tabNamed: () => tabNamed,
    applyPermissionMode: () => applyPermissionMode,
    continuationNow: () => continuationNow,
    everyPage: () => everyPage,
    keepAliveScheduler: () => keepAliveScheduler,
  });
  const {
    anchors,
    byIdNow,
    changeSend,
    commandAwayWords,
    continuationNow,
    decideCustody,
    deliverSend,
    deliverToSession,
    endOwedNotices,
    failWithSession,
    failOwedAway,
    failSend,
    answerClosed,
    carryYours,
    notCarried,
    keptSends,
    givenThere,
    handAgain,
    machineRemoved,
    promptsSaid,
    promptsUnsaid,
    takeBackYours,
    handoffs,
    inCustody,
    interruptedTurns,
    losePending,
    noteInterrupt,
    stoppedByPerson,
    stoppedInTurn,
    notesOnly,
    observeTurn,
    personsMessage,
    presenced,
    processUp,
    publishSend,
    reclaimUnread,
    releaseLimitHeld,
    releaseOne,
    releaseOwed,
    owedTurn,
    sendLines,
    sentFrame,
    sessionSend,
    settleBackoff,
    settleEnded,
    settlePending,
    stopGiven,
    stopOver,
    takeBack,
    takeSendSignal,
    takeTaken,
    turnOver,
    turnUnderWay,
    turnsWritten,
    unanswered,
    sendsPending,
    oweBack,
    withdrawOwed,
    withdrawPending,
  } = createSends(ctx);
  const {
    SETTLED,
    advanceContinuation,
    cancelContinuation,
    cardsGoOn,
    cloneForContinuation,
    continuationJob,
    continuationRefusal,
    continuationTable,
    continuationsWhole,
    forgetContinuationLater,
    goingOn,
    goOnOnce,
    heldJobs,
    inFlightFor,
    machineFor,
    opensContinuation,
    outcomeOf,
    prepareContinuation,
    settledContinuation,
    unreadAskersFail,
    waitsForContinuation,
  } = createContinuations(ctx);
  const {
    carryTo,
    continuingAsMove,
    handMoveRefusal,
    landSessionDir,
    limitRows,
    moveAs,
    moveByHand,
    moveOwedAtRefusal,
    owedCarries,
    owedOn,
    pickWithMove,
    refuseMove,
    moveRefusalOf,
    forgetMoveRefusal,
    relaunchOnAccount,
    removalOf,
    removeWithSessions,
    replaceAtWake,
    moveAtMessage,
    movingAtMessage,
    keepCodex,
    signOutCodex,
    signOutMachine,
    strandedStall,
    summarizerOf,
    summaryMoveFailed,
    takeCredentialTurn,
    holdSignedOut,
    takeOwedMove,
    takeUpMovesOn,
    takeUpOwedMove,
  } = createLimitMoves(ctx);
  const {
    advanceCompaction,
    answeredSinceCompaction,
    carryOn,
    compactionTurnEnded,
    dropCompaction,
    fileAtThreshold,
    filingOf,
    limitAnswerFailed,
    observeCompaction,
    recoverCompaction,
    saidCompactionFolded,
    sayCompaction,
    sayFiling,
    startCompaction,
    stepUuids,
    stepWords,
    stopCompaction,
  } = createCompaction(ctx);
  const {
    awaitsSend,
    conversationLost,
    processDied,
    goneWithProcess,
    hearTurnsLeft,
    keepTasks,
    noteFreshStart,
    noteMachineLine,
    processFailed,
    resumeCutTurn,
    resumeUnheardTurn,
    turnsLeft,
  } = createCutTurns(ctx);
  const {
    MOVE_TICK_MS,
    advanceMove,
    answerBorrow,
    carryOnMoves,
    homeMovedAccountOn,
    lendToWaiting,
    liveFrom,
    mayRun,
    moveResults,
    sleepFinished,
    tickMoves,
  } = createLoginMoves(ctx);
  const {
    accountWords,
    claudeSessionsOn,
    cutTasksWords,
    forgetOn,
    keepWork,
    keptNextWords,
    moveRowsToAccount,
    processMayRun,
    readLaunchDirs,
    outOfStore,
    rowsLeave,
    signOutEverywhere,
    tellEndedByMove,
    tickLeaves,
    unstrand,
  } = createAccountCarry(ctx);
  const {
    accountKindRefusal,
    accountOf,
    adoptHomeCredentials,
    awayWords,
    codexBeat,
    codexLeaving,
    codexSignins,
    keepCodexLeave,
    noteCodexSignin,
    pendingCodexLeaves,
    signinsFor,
    signinsHeard,
    hasAccountToRun,
    unsignedHarness,
    forgetCodexEverywhere,
    completeOn,
    finishJoined,
    homeCredentialOf,
    homeStamps,
    joinOn,
    knownProviders,
    machineProviders,
    settleProviderSignin,
    settleSignin,
    startMove,
    undoRemovedSignin,
    unknownAccountsOf,
  } = createAccountSignin(ctx);
  const {
    browserKeyOf,
    closePreview,
    dropPage,
    embedKeyOf,
    endPreviews,
    folderText,
    frameKey,
    keepPage,
    buildArtifactPage,
    openPreview,
    originKeyOf,
    pageProject,
    previewsGoOn,
    publishPreview,
    runsCode,
    sharedKeyOf,
    shownFrame,
  } = createArtifactPages(ctx);
  const {
    artifactRefusal,
    artifactsTo,
    decisionsChanged,
    deliverArtifactMarks,
    marksHeard,
    discardAsked,
    discarded,
    handArtifactUp,
    itemEnded,
    itemLive,
    onStage,
    onStandingStage,
    placeFor,
    placeWhere,
    recordFollows,
    signalResponses,
    stranded,
    takerOf,
    waitPageMoved,
    heldNow,
    needsYouNow,
  } = createArtifactEvents(ctx);
  const {
    askedStart,
    atLaunchDir,
    delegateSpawned,
    issueSpawn,
    launchModel,
    launchRefusal,
    locateSession,
    nextLaunchOn,
    openedAccount,
    owedTargets,
    placeItem,
    placeSpawn,
    placementInput,
    placementOf,
    projectOfStart,
    startsRead,
    sendFromHub,
    spawnFromHub,
    spawnSession,
    startModelAfter,
    projectAtFolder,
    tabNamed,
    taskAccounts,
    turnWaiters,
  } = createSpawns(ctx);
  const startModelMoves = createStartModelMoves(ctx);
  const {
    allowGranted,
    answerStanding,
    answerPendingPermission,
    interruptByPerson,
    relayControl,
    relaySend,
    saidInterrupt,
    withdrawPrompt,
    withdrawUnshown,
  } = createRelayControl(ctx);
  const { readHistory, readOlder, storedWindow } = createHistory(ctx);
  const {
    announceSkill,
    callFs,
    checkDue,
    checkSources,
    dropMarketplaceLink,
    fanOutAgents,
    fanOutFetched,
    fetchPlugins,
    fetchSkill,
    fleetChanged,
    installFromFolder,
    keepHookVersion,
    keepRemovedMemory,
    keepReplacedDoc,
    keepReplacedMemory,
    linkMarketplace,
    machineFleetItems,
    marketplaceLinks,
    nameMarketplacesByManifest,
    noteFetch,
    pluginRow,
    pushAgents,
    readMachineMedia,
    readMarketplaceSource,
    refreshSessions,
    reresolveFailed,
    sendMcpChanges,
    skillChoices,
    skillRow,
    unpushable,
  } = createFleetSources(ctx);
  const {
    bounded,
    effortUnasked,
    forkLineage,
    forkNoticeFor,
    forkedFromOf,
    grantLaunch,
    inFlightRefusal,
    launchInFlight,
    launchSettled,
    launchStarted,
    launches,
    startsOn,
    modeOf,
    modeRefusal,
    noteSessionSettings,
    openInstance,
    placeHolding,
    reviveMode,
    rowNamed,
    sessionModeRefusal,
    sessionWorkspace,
    settleLaunchesOn,
    settleMode,
    startAnswered,
    startFolderOf,
    underRequest,
    wakeOf,
    withHeldPicks,
  } = createLaunches(ctx);
  const { applyHeldPicks, keepPick, processTakes } = createSettingPicks(ctx);
  const {
    flushOwedStarts,
    holdingStarts,
    resumeSpawn,
    sendSpawn,
    startHeldWords,
    startHold,
    wakeForSend,
  } = createStartHolds(ctx, {
    bounded,
    inFlightRefusal,
    openInstance,
    underRequest,
    wakeOf,
    withHeldPicks,
  });
  const {
    accountAway,
    accountLaunch,
    accountProviderFor,
    accountStartRefusal,
    accountToPlace,
    claimAccount,
    conversationAccount,
    heldClaim,
    homeLoginMoveOf,
    launchAccount,
    launchClaims,
    moveKey,
    movedFrom,
    movingFor,
    movingLogins,
    placedOn,
    startsOnHomeLogin,
    stepping,
  } = createLaunchAccounts(ctx);
  const {
    REBALANCE_NOTICES_KEPT,
    REFUSAL_LOOK_MS,
    catalogFaults,
    checkDueRefusals,
    checkRefused,
    forgetPendingOf,
    freshAccountReports,
    keepPending,
    livePendingSignins,
    pendingKey,
    pendingSignins,
    probeAccount,
    publishStalls,
    publishUsage,
    readAccountUsageNow,
    rebalanceNotices,
    syncAccounts,
  } = createAccountProbes(ctx);
  const greetDashboard = createDashboardGreeting(ctx);

  /**
   * Recent's stored transcripts (stored-recent.ts): the views thread keeps
   * the list off each machine's catalog (views/stored.ts) and says here
   * when it changed; the sessions wrapping them the board no longer lists
   * are laid as the board's, and every dashboard is told what moved.
   */
  const storedRecent = createStoredRecent({
    rows: (candidates) => board.storedRows(candidates),
    settle: () => board.settle(),
    publish: (moved) =>
      registry.broadcast({
        verb: "frames",
        machineId: "hub",
        payload: {
          kind: "stored",
          whole: false,
          ...moved,
        } satisfies StoredFrame,
      }),
  });
  const {
    askAgain,
    askParent,
    askRefusal,
    asksOfAway,
    asksReturn,
    askStands,
    endItemAsks,
    delegateAskParent,
    deliverDelegateAsk,
    escalateRoutedAsks,
    forward: forwardRouted,
    forgetPending,
    ownsPermission,
    processGeneration,
    releaseParked,
    releaseTurns,
    reportHeard,
    reportHeld,
    reportToParent,
    settleRefusal,
    reporteesHear,
    tellLiveReportees,
    tellParentOfWait,
    tellPersonAsked,
  } = createAskRouting(ctx);
  const {
    askersOf,
    contextTokensOf,
    contextWindowOf,
    gitChangesOf,
    reportedContextOf,
    sessionStartOf,
    storedAnswer,
    summariserRun,
    unlocatedWords,
  } = createContextReads(ctx);
  const { browseAt, findOn, keepPicture, openDiagramAsCanvas, pictureOf } =
    createPreviewBrowse(ctx);
  const {
    endLeak,
    leaksTold,
    noteAtLimit,
    noteConcluded,
    noteMovedHere,
    noteProject,
    noteWatch,
    tellContainers,
    tellLeak,
    tellOthersFolder,
    tellWorkEnded,
    unnoteAtLimit,
  } = createSessionNotes(ctx);
  const {
    awaitingFirstTurn,
    credentialTurns,
    heldSessions,
    lastRequestContext,
    pulses,
    touched,
    forget: forgetSessionRuntime,
  } = Context.get(services, SessionRuntime);
  const {
    agentProtocols,
    binaryUpdateStates,
    damagedRules,
    heardBinaryUpdate,
    machineCustody,
    forget: forgetMachineRuntime,
  } = Context.get(services, MachineRuntime);
  const { createOrJoinProject, leadHome, newProject, workPlaces } =
    createProjectJoining(ctx);
  /** Whether a start of `harness` on `machineId` has an account to run on there, its CLI taking starts. */
  const signedInToRun = (machineId: string, harness: HarnessKind): boolean =>
    harnessReportOf(machineId, harness) !== undefined &&
    refusedHarness(machineId, harness) === undefined &&
    hasAccountToRun(machineId, harness);
  // What a project's Caw runs on: the harness it was given, else one that
  // can run on the machine he would start on, by who is signed in there and
  // what each harness reports of itself (caw-runs-on.ts).
  const cawRunsOn = createCawRunsOn({
    machineOf: (project) => {
      const place = workPlaces.now(project);
      return place.kind === "folder"
        ? place.machineId
        : leadHome.machine(project.id);
    },
    signedIn: signedInToRun,
  });
  // OpenCode's keyless tier (its `opencode` provider), where OpenCode says
  // nobody is signed in to it: then all it lists of that provider is free.
  const cawFreeWay = createCawFreeWay({
    signedIn: signedInToRun,
    freeModel: (machineId) => {
      const report = harnessReportOf(machineId, "opencode");
      if (
        report?.auth !== "unauthenticated" ||
        refusedHarness(machineId, "opencode") !== undefined
      ) {
        return;
      }
      const { models } = startCandidates(
        modelListing(machineId, "opencode"),
        undefined
      );
      return models.find((model) => model.startsWith("opencode/"));
    },
  });
  const { learnCheckout, runOnMachine, stopCommands } =
    createMachineCommands(ctx);
  const {
    installArgs,
    installAsk,
    keepCopiesOn,
    readyHarnesses,
    releases: keptReleases,
    updateAll,
  } = createToolInstalls(ctx);

  // Honest ground, before anything is served. A fresh process holds no agent
  // sockets, so every row still claiming `online` is a leftover from a hub that
  // was killed before its close handlers could run. The board's machine
  // status (board.ts `statusOf`) already makes the API tell the truth regardless —
  // this is for every *other* reader of the stored rows: a migration, a script,
  // a `sqlite3` session at 3am. A column nobody has to remember to distrust is
  // worth one write at startup.
  db.markAllAgentsOffline();

  /**
   * The Ledger Protocol's hub half: per-session sequence, replay ring, and
   * command acknowledgement. It borrows the relays below rather than reaching
   * past them. Made first, before anything this server builds can publish or
   * ask who follows a session (the board's first publish reads it, through
   * preview.ts `holds`): every port is a function the hub's later parts
   * answer, called only once a message arrives, never while this is made.
   */
  const streams = createStreamHub({
    lifetime,
    marks: db.streamMarks,
    // A follower's plan whole (plans.ts), built below with the tasks it reads.
    planSnapshot: (instanceId, send) => {
      plans.snapshotTo(instanceId, send);
    },
    // A screen that follows a session uses its panel's preview: one that
    // stands on no port now (its session slept and gave it up) takes one,
    // told on the session's stream and the board.
    followed: (instanceId) => {
      const target = previewTargets.get(instanceId);
      const key = target && frameKey(instanceId, target);
      if (target && !(key && previewListeners.bound(key))) {
        publishPreview(instanceId, "open", target);
      }
    },
    withdrawSend: async (machineId, instanceId, sendId) => {
      const row = db.sendRecord(sendId);
      const [instance] = db.getInstancesByIds([instanceId]);
      if (
        !row ||
        row.instanceId !== instanceId ||
        instance?.machineId !== machineId
      ) {
        throw new Error("That send does not belong to this session.");
      }
      if (row.state === "cancelled") {
        return "withdrawn";
      }
      // A failed send the person removes (its row's Remove, or Edit taking
      // its words back to the composer): no harness holds it, so the record
      // alone says it is gone, and no screen draws it again.
      if (row.state === "failed") {
        changeSend(row, { state: "cancelled" });
        return "withdrawn";
      }
      const handed = row;
      if (row.state !== "pending" || !handed) {
        return "started";
      }
      return await takeBackYours(handed, machineId);
    },
    isMachineConnected: (machineId) => registry.agent(machineId) !== undefined,
    machineAwayWords: (machineId) => commandAwayWords(machineId),
    relaySend: (message) => relaySend(message),
    relayControl: (envelope, dashboard) =>
      relayControl(envelope, dashboard, false),
  });

  /**
   * This hub's run, one value per start: the streams number each session
   * from 1 again in every run, so a newest transcript page and every board
   * snapshot name it (`TranscriptPage.hubRun`, `InstancesFrame.hubRun`), and
   * a dashboard resumes a stream from a page's `seq` only on a socket of the
   * same run.
   */
  const hubRun = crypto.randomUUID();

  /**
   * The system's laws, at the hub (laws.ts): a broken one fails its frame or
   * request, is logged by name, and opens a defect task for agents once the
   * tasks exist (law-tasks.ts, filled below).
   */
  const laws = Context.get(services, Laws);
  // A statement on the hub's connection that reads a large table whole is a
  // broken law, logged and filed (db/statement-plans.ts); it still runs.
  db.statementPlans.hear((scan) => {
    laws.holds(
      false,
      "control-reads-keyed",
      () =>
        `A statement reads ${scan.table} whole (${scan.detail}): ${quote(scan.sql)}`
    );
  });

  /**
   * An update about to restart this hub, told to every dashboard before it
   * goes (hub-restart.ts): heard on its own machine's update state.
   */
  const restarts = hubRestarts(
    (payload) =>
      registry.broadcast({
        verb: "frames",
        machineId: "hub",
        payload,
      } satisfies HubEnvelope<"frames">),
    HUB_VERSION
  );

  /**
   * What a dashboard is owed after its board: an update about to restart
   * this hub (one that connects in its last moments hears it as the rest
   * did).
   */
  const owedAfterBoard = (): ClientPayload[] => {
    const restart = restarts.frame();
    return restart ? [restart] : [];
  };

  /**
   * The work a serving hub starts off the boot path (resumes, catch-ups,
   * pollers, first looks, repairs), each where what it needs is made, all
   * started once at the end and only by a hub that `serves` (ServerOptions).
   */

  /**
   * `raw` as a path on `machineId` (db `machinePathOn`, core `machinePath`):
   * how every path a person, a client or a session names for a machine
   * enters the hub. A path that is none on that machine is the problem its
   * sentence says: a 400 at a route, a tool's error at a tool.
   */
  const askedMachinePath = (machineId: string, raw: string) => {
    const path = db.machinePathOn(machineId, raw);
    if (path instanceof MachinePathRefused) {
      return problem(400, {
        code: "machine-path-unfit",
        detail: path.message,
      });
    }
    return path;
  };

  /**
   * A path a machine's daemon reported about itself (a session's launch
   * directory, a clone it cut), as a {@link MachinePath}. A daemon reports
   * absolute paths; one that is not is said in the log and stored as
   * nothing known, never as the string it sent.
   */
  const reportedMachinePath = (
    machineId: string,
    raw: string
  ): MachinePath | undefined => {
    const path = db.machinePathOn(machineId, raw);
    if (path instanceof MachinePathRefused) {
      console.warn(`[hub] ${machineId} reported ${path.message}`);
      return undefined;
    }
    return path;
  };

  /**
   * THE HUB'S HALF OF THE HANDOVER (core handover.ts): each machine's
   * presence, read from one deadline, and the order an ask is parked and
   * shown in. This hub only turns its sockets and timers into the reducer's
   * events and runs the commands that come back, in order: a window's end
   * settles what was held for its machine (sends.ts `failOwedAway`), a register
   * hands it over. A send to
   * a machine inside its window is held for it ({@link deliverSend}), and a
   * read of one says when to ask again ({@link reconnectingFor}).
   */
  const hubStep = (event: HandoverEvent): HandoverCommand[] => {
    const commands = handoverState.step(event);
    for (const command of commands) {
      if (command.kind === "wake") {
        const { at } = command;
        lifetime.after("hub step wake", Math.max(0, at - Date.now()), () =>
          hubStep({ kind: "tick", now: Math.max(Date.now(), at) })
        );
      } else if (command.kind === "fail-owed") {
        console.warn(
          `[hub] ${command.machineId} did not come back within its reconnecting window: what a session can send again fails, and the rest waits for it`
        );
        failOwedAway(command.machineId);
        // Its reconnecting window is over: its status says offline now.
        board.machineStatusMoved(command.machineId);
      } else if (command.kind === "release-owed") {
        releaseOwed({ machineId: command.machineId });
      }
    }
    return commands;
  };
  /**
   * An ask parked, then shown, in the order the handover says: what a screen
   * is shown is on the pending ledger first, so a hub restart keeps it.
   * Whether it was parked (`park` says no to a replay it already holds).
   */
  const askInOrder = (
    requestId: string,
    park: () => boolean,
    publish: () => void
  ): boolean => {
    for (const command of hubStep({ kind: "ask", requestId })) {
      if (command.kind === "park" && !park()) {
        return false;
      }
      if (command.kind === "publish") {
        publish();
      }
    }
    return true;
  };

  // An ask that leaves the hub's pending list is over on every screen: one
  // frame, whichever path settled it (an answer from any device or a
  // parent session; a harness settling it itself; a timeout; its
  // process ending). Without it every other client kept a card nobody could
  // answer until it reconnected. An answer in flight carries what it says and
  // where it came from, which that frame tells every screen, whichever path
  // happens to settle the ask first (the machine's echo usually beats its
  // reply to the answer).
  const answeringPermissions = new Map<
    string,
    { answer: AskAnswer; outcome?: "answered" | "cancelled" }
  >();
  // The one gate every notification about a session goes through, and the
  // ledger of the ones that are over (notifications.ts): dropped when a
  // client had the session in front since it landed, cleared on every device
  // once it is over.
  const notifications = createNotifications({
    db,
    // Read when a browser asks which machine it is on, long after it is set.
    hubMachineId: () => ownMachineIdRead ?? null,
    lifetime,
    registry,
  });
  /** How many commands a session left running only serve, as its machine reads them; its machine away or not answering, none, so every background task counts as work. */
  const serving = ({
    id,
    machineId,
  }: Pick<InstanceRow, "id" | "machineId">): Promise<number> =>
    callMachine(machineId, CONTROL_SESSION_SERVERS, [id]).catch(
      (error: unknown) => {
        console.warn(
          `[hub] ${id}: its servers were not read, so its background work counts as work: ${error instanceof Error ? error.message : String(error)}`
        );
        return 0;
      }
    );
  // Pushes to the iOS app when something newly needs you (push.ts).
  const push = createPush({
    // Still in Needs you, and not looked at since it was raised.
    artifactWaiting: (id, raisedAt) =>
      unparked(artifactLane.now().needs).some(
        (need) => need.artifactId === id && need.raisedAt === raisedAt
      ) && !artifacts.lookedSince(id, raisedAt),
    db,
    desk: (frame) =>
      registry.broadcast({ verb: "frames", machineId: "hub", payload: frame }),
    lifetime,
    notifications,
    serving: (row) => serving(row),
    // A task the folder does not read is none to push about.
    task: async (projectId, id) => {
      const task = await tasks.get(projectId, id);
      return task instanceof ElysiaStatus ? undefined : task;
    },
  });
  /**
   * The card of the ask parked under `requestId`, as it leaves the hub
   * (ask-presentation.ts `AskCard`): made from the ledger's copy, which
   * `pending.remember` read the envelope into before anything shows it. One
   * not parked is a fault in the path that reached here.
   */
  const parkedCard = (requestId: string | undefined): AskCard => {
    const parked = requestId ? pending.get(requestId) : undefined;
    if (!parked) {
      throw new Error(
        `Ask ${requestId ?? "(no id)"} left the hub without being parked.`
      );
    }
    return AskCard.of(parked);
  };
  /**
   * Its parent knows while a delegate waits on an ask, whatever door the ask
   * came in by, and hears how it ended (delegate-waits.ts): every door below
   * tells it, as each ask starts waiting and as it leaves the ledger.
   */
  const delegateWaits = createDelegateWaits({
    // A parent read `unknown` (its machine not yet registered since a hub's
    // start, or away within its window) hears too: the send path keeps a
    // send for it as owed (`sent_messages`) and hands it over as its
    // machine registers ({@link deliverToSession}, `away`). It answers
    // nothing meanwhile, so asks are not routed to it.
    parentOf: (asker) => delegateAskParent(asker, { unknown: true }),
    instance: (id) => db.getInstancesByIds([id])[0],
    owned: (requestId) => db.asks.get(requestId)?.asked,
    handed: (requestId) => db.delegateAsk(requestId) !== undefined,
    hand: (asker, parent, ask) =>
      deliverDelegateAsk(asker, parent, parkedCard(ask.requestId)),
    tell: ({ asker, depth, parent, requestId, mark, what }, line, body) =>
      tellParentOfWait(
        parent,
        waitNoticeUuid(requestId, mark, depth > 0 ? parent.id : undefined),
        line,
        body,
        {
          delegate: asker.id,
          request: requestId,
          what,
        }
      ),
    title: (row) => boardTitle(row),
    link: (row) => {
      const link = sessionLink(row.id, boardTitle(row));
      const work = workOf(db, row);
      return work.id === row.id
        ? link
        : delegateWaitWords.onWorkOf(
            link,
            sessionLink(work.id, boardTitle(work))
          );
    },
    answererName: (row) => sessionName(row),
  });
  /**
   * An ask the hub itself raises for the person — an admin write — parked like a session's own: on the pending ledger, to every
   * dashboard, and to push the first time. A delegate's parent is told of
   * it the first time too.
   */
  const parkForPerson = (envelope: ArrivingAsk, outlivesHub = false): void => {
    if (!envelope.requestId) {
      throw new Error("An ask for the person has no request id.");
    }
    const { requestId } = envelope;
    const existed = pending.get(requestId);
    const parked = askInOrder(
      requestId,
      () => pending.remember(requestId, envelope, outlivesHub),
      () => {
        registry.broadcast(parkedCard(requestId));
        // A question on an artifact's elements is read by that artifact's tabs.
        if (askedOn(envelope.payload.input.on)) {
          artifactSessions.moved({ kind: "shown" });
        }
        // A browser ask is read by its session's artifact tabs too.
        if (envelope.payload.browserAsk) {
          artifactSessions.moved({
            kind: "shown",
            instanceId: envelope.instanceId,
          });
        }
        if (!existed && envelope.payload.routedTo !== "parent") {
          push.onAsk(envelope);
        }
      }
    );
    if (parked && !existed) {
      delegateWaits.asked(envelope);
      // A question put to a parent that reads nothing now is the person's.
      releaseTurns();
    }
  };
  // The relay (relay.ts), made further down with ingress; an approved
  // `relay_create` kept across a restart reaches it through this.
  const relayPort = portOf<Relay | undefined>("relay", undefined);
  // Who directs each session (control.ts), made further down; an approved
  // `orchestrate` reaches it through this.
  const controlPort = portOf<Control | undefined>("control", undefined);
  // A session's questions (`ask`) and admin writes from any door are the
  // person's asks (asks.ts): each a row, answered at once, an approved write
  // run by the hub. Made before the settlement listener below, which hears
  // their ends with every other ask's.
  /** Whether a session is over for good: stopped, its workspace archived, stranded, or gone. */
  const endedForGood = (instanceId: string): boolean => {
    const [row] = db.getInstancesByIds([instanceId]);
    return !row || ENDED_STATUSES.has(row.status) || stranded(row);
  };
  /**
   * The approved asks the hub runs by a path of its own, by tool, rather
   * than as an admin tool's call (asks.ts `run`).
   */
  const ownApprovedRuns: Record<
    string,
    (
      input: Record<string, unknown>,
      asker: InstanceRow
    ) => Promise<string | ApprovedRunProblem>
  > = {
    // A relay's opening asks as an admin write does (relay.ts).
    relay_create: async (input) => {
      const relay = relayPort.now();
      if (!relay) {
        throw new Error("The hub's relay isn't made yet.");
      }
      return await relay.runApproved(input);
    },
    // Caw's project setting he asked about (project-settings.ts).
    [PROJECT_SETTINGS]: async (input, asker) => {
      const projectSettings = projectSettingsPort.now();
      if (!projectSettings) {
        throw new Error("The hub's project settings aren't made yet.");
      }
      return await projectSettings.runApproved(asker, input);
    },
    // A discard the session asked him to decide while what its workspace
    // serves waits on him (`discardAsked`): approved, it goes anyway.
    discard_workspace: async (input, asker) =>
      await discarded(asker.id, String(input.workspace ?? ""), {
        approved: true,
      }),
    // A routine's check the person approved making or changing
    // (routines.ts), as the task_create or task_update call that asked.
    task_create: async (input, asker) => {
      const made = leadRunsPort.now();
      if (!made) {
        throw new Error("The hub's routines aren't made yet.");
      }
      const asked = approvedRoutineCall.create(input);
      if (typeof asked === "string") {
        return problem(400, {
          code: "routine-approved-unread",
          detail: `The approved task_create call does not read as this hub's task_create takes it, so nothing was made: ${asked}`,
        });
      }
      if (asked instanceof ElysiaStatus) {
        return asked;
      }
      const done = await made.createApproved(asked, asker);
      return done instanceof ElysiaStatus
        ? done
        : `Made ${done.task.id}, “${done.task.title}”: a routine whose command the owner approved.`;
    },
    task_update: async (input, asker) => {
      const made = leadRunsPort.now();
      if (!made) {
        throw new Error("The hub's routines aren't made yet.");
      }
      const asked = approvedRoutineCall.update(input);
      if (typeof asked === "string") {
        return problem(400, {
          code: "routine-approved-unread",
          detail: `The approved task_update call does not read as this hub's task_update takes it, so nothing was changed: ${asked}`,
        });
      }
      if (asked instanceof ElysiaStatus) {
        return asked;
      }
      const projectId = recordsProjectOf(db, asker);
      const routine = made.byTask(
        projectId,
        normaliseTaskRef(asked.id) ?? asked.id
      );
      if (!routine) {
        return problem(404, {
          code: "routine-unknown",
          detail: `${asked.id} is no routine of the asking session's project.`,
        });
      }
      const done = await made.update(routine.id, asked.patch, asker);
      return done instanceof ElysiaStatus
        ? done
        : `Changed ${routine.taskId ?? asked.id}: its command, as the owner approved it.`;
    },
    // Sessions another session directs, taken charge of (control.ts).
    [ORCHESTRATE]: async (input, asker) => {
      const control = controlPort.now();
      if (!control) {
        throw new Error("The hub's control of sessions isn't made yet.");
      }
      return await control.runApproved(input, asker);
    },
    // An install the hub asked about while it requires paired devices (hub-tools.ts).
    update_machines: async (input) => {
      const machines = Array.isArray(input.machines)
        ? input.machines.filter((one): one is string => typeof one === "string")
        : [];
      const built = await startInstalls(buildCalls, machines);
      return built instanceof ElysiaStatus
        ? built.response.detail
        : machinesUpdatedWords(built);
    },
  };
  /** The pictures and clips questions show, held as each is asked. */
  const askShown = createAskShown({
    root: ASK_SHOWN_ROOT,
    artifactNamed: (instanceId, asked) => artifacts.named(instanceId, asked),
    ask: (id) => db.asks.get(id),
    instance: (instanceId) => db.getInstancesByIds([instanceId])[0],
    lifetime,
    readMachineMedia,
  });
  const hubAsks = createAsks({
    answerClosed: (uuid) => answerClosed(uuid),
    answerKept: (uuid) => {
      const send = db.sendRecord(uuid);
      return send?.state === "pending" && send.owedHeld;
    },
    answerRead: (uuid) => db.sendRecord(uuid)?.state === "read",
    shown: {
      designs: askShown.designs,
      unread: askShown.unread,
      hold: (ask) => detach(askShown.hold(ask), `ask ${ask.id}'s pictures`),
    },
    asks: db.asks,
    atomically: db.atomically,
    alsoOff: (ask) => changing.alsoOff(ask.instanceId, ask),
    ended: endedForGood,
    instance: (instanceId) => db.getInstancesByIds([instanceId])[0],
    itemEnded: (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      return !!row && itemEnded(row);
    },
    declined: (name, input, asker) => {
      if (name === PROJECT_SETTINGS) {
        projectSettingsPort.now()?.runDeclined(asker, input);
      }
      // A trim run's proposal rejected: its items stay listed (unused-trim.ts).
      trim.declined(name, input, asker);
    },
    // Not kept with the session asks: its row is (pending.ts `askEnvelope`).
    // A delegate's question reaches its parent too, which may answer it.
    park: (envelope) => parkForPerson(envelope),
    settle: (id, outcome) => {
      changing.ended(id);
      if ("cut" in outcome) {
        pending.resolve(id, "cancelled", { closed: outcome.cut });
      } else if ("answer" in outcome) {
        pending.resolve(id, "answered", { answer: outcome.answer });
      } else {
        // The person's own act past the card: no answer of a card's to name.
        pending.resolve(id);
      }
    },
    bind: (actor, name, input) =>
      bindFolderInstall(actor, name, input, lifetime.signal),
    stale: async ({ asked }) => {
      if (asked.kind !== "approve") {
        return;
      }
      const { source } = asked.input;
      const folder =
        asked.tool === "admin_skills_write" &&
        asked.input.action === "install" &&
        typeof source === "string"
          ? folderOf(source)
          : undefined;
      if (!folder) {
        return;
      }
      try {
        const { hash } = await readCheckedFolder(
          folder.machine,
          folder.path,
          skillFolderReader(lifetime.signal)
        );
        return hash === asked.input.contentHash ? undefined : FOLDER_CHANGED;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    },
    sourceFacts: (name, input) =>
      sourceFacts(
        name,
        input,
        () => db.fleetConfig().marketplaces,
        skillFolderReader(lifetime.signal)
      ),
    // The hub runs an approved ask itself, as the session that asked.
    run: async (name, input, asker) => {
      const own = ownApprovedRuns[name];
      if (own) {
        return await own(input, asker);
      }
      const entry = adminTools().find((tool) => tool.name === name);
      if (!entry) {
        throw new Error(`No admin tool ${name} in this build.`);
      }
      const result = await entry.call(input, adminCallsMade);
      return (result.content ?? [])
        .map((part) => (part.type === "text" ? (part.text ?? "") : ""))
        .join("\n")
        .trim();
    },
    tell: (instanceId, text, said) =>
      tellSession(instanceId, text, { name: ASK_ORIGIN, ...said }),
    word: (instanceId, text, line) => tellOfAsk(instanceId, text, { line }),
    note: (instanceId, text, line) =>
      tellOfAsk(instanceId, text, { line, quiet: true }),
    // A delegate's question goes to its parent, as its prompts do.
    parentFor: (asker) => delegateAskParent(asker),
    askedAt: (asker) => {
      const item = asker.workItemId ? db.workItem(asker.workItemId) : undefined;
      const step = plans.stepAt(asker.id);
      return {
        ...(item?.taskId ? { task: item.taskId } : {}),
        ...(step ? { step } : {}),
      };
    },
    // A notice's line, written again on its record and to every screen.
    reline: (uuid, line) => {
      const record = db.sendRecord(uuid);
      const origin = record?.body.origin;
      if (record && origin?.kind === "system") {
        changeSend(record, {
          body: { ...record.body, origin: { ...origin, line } },
        });
      }
    },
  });
  /**
   * The questions off the person's list while what they ask about is
   * changed, and back on it as the change ends (changing.ts).
   */
  const changing = createChanging({
    artifacts: () => artifacts,
    awaitsSend: (instanceId) => awaitsSend(instanceId),
    db,
    ended: endedForGood,
    lifetime,
    line: (instance) => lineSessions(db, instance),
    // Needs you carries them; its screens read their own lists again.
    listMoved: (artifactId) => {
      artifactLane.moved();
      if (artifactId) {
        questionsTold(artifactId);
      }
    },
    park: (ask) => {
      const [asker] = db.getInstancesByIds([ask.instanceId]);
      if (asker) {
        parkForPerson(askEnvelope(ask, asker));
      }
    },
    putAway: (askId) => {
      const parked = pending.get(askId);
      if (!(parked?.instanceId && pending.putAway(askId))) {
        return;
      }
      // Off every device; back, it is told as one newly asked.
      push.onSettled(askId);
      db.askPushes.drop(askId);
      notifications.clear([askCollapseId(askId)], "settled");
      tabsLetGo(parked, parked.instanceId);
      registry.broadcast({
        verb: "frames",
        machineId: parked.machineId,
        instanceId: parked.instanceId,
        requestId: askId,
        payload: {
          kind: "permission_settled",
          instanceId: parked.instanceId,
          requestId: askId,
          outcome: "cancelled",
          changing: true,
        },
      });
    },
    restsOnAnswer: (instanceId) => waitsOnAnswer(instanceId) !== undefined,
    serving: (instance) => serving(instance),
    title: (instance) => boardTitle(instance),
    waitStates: (projectId, handles) => tasks.waitStates(projectId, handles),
    waitWords: (handle) => waitWords(db, handle),
  });
  /** The Picks in a session's blocks, asked as its own questions; the words each ask answers reach it as a quiet note. */
  const blockPicks = createBlockPicks({
    asks: hubAsks,
    changing: (askId) => db.changing.get(askId) !== undefined,
    designNamed: (instanceId, name) => {
      const id = artifacts.named(instanceId, name);
      return typeof id === "string" ? id : undefined;
    },
    db: db.asks,
    instance: (instanceId) => db.getInstancesByIds([instanceId])[0],
    note: (instanceId, text) => tellOfAsk(instanceId, text, { quiet: true }),
    tell: (instanceId, text, line) => tellOfAsk(instanceId, text, { line }),
  });
  /** The stills a session's blocks keep of the designs they show, drawn by the stage as each reply lands. */
  const blockStills = createBlockStills({
    keep: (instanceId, shown) => artifacts.keepBlockStills(instanceId, shown),
  });
  /**
   * A harness's permission prompt or form that no longer holds its turn (the
   * person is not on its session's chat, ask-routing.ts `releaseTurns`; or its
   * process went), kept as the hub's own ask (asks.ts `keep`) while its
   * session may run: the same card stays, and the session goes on (the
   * owner's picks: "The hub keeps it", cold-wakes, 2026-11-23, and on
   * 2026-12-23, that what waits on them holds the one call alone). The
   * person's answer reaches the session as their act, which wakes it;
   * nothing wakes it to ask again. False for anything else parked: an ask
   * the hub raised, one an answer is already in flight for.
   */
  const keepPrompt = (parked: ArrivingAsk): boolean => {
    const { payload } = parked;
    if (
      payload.processGeneration === undefined ||
      outlivesSession(parked) ||
      answeringPermissions.has(parked.requestId ?? "")
    ) {
      return false;
    }
    const [row] = db.getInstancesByIds([parked.instanceId ?? ""]);
    return !!row && hubAsks.keep(parked, row);
  };
  /**
   * Says something to a session, as the hub: `name` is the notice's kind,
   * `line` what the person's transcript says of it in one line (core
   * words/notices.ts; its kind's line when unset), `live` whether what it
   * tells of still runs (a leak's processes), `uuid` its send's own when it
   * must be found again (a leak's, to end it), `quiet` a note its next turn
   * reads, which starts none. The agent reads `text` alone.
   */
  const tellSession = (
    instanceId: string,
    text: string,
    {
      name,
      line,
      live,
      carried,
      personSaid,
      uuid = crypto.randomUUID(),
      quiet = false,
    }: {
      /** What goes with the words: the pictures and files the person attached to them. */
      carried?: Carried;
      line?: string;
      live?: "running" | "ended";
      name: string;
      /** What the person wrote of `text` (core `NeutralUserMessage.personSaid`). */
      personSaid?: string[];
      quiet?: boolean;
      uuid?: string;
    }
  ) => {
    const [row] = db.getInstancesByIds([instanceId]);
    if (!row) {
      return;
    }
    const sent = deliverSend({
      verb: "send",
      machineId: row.machineId,
      instanceId: row.id,
      payload: {
        ...carried,
        instanceId: row.id,
        message: {
          type: "user",
          uuid,
          message: { role: "user", content: text },
          parent_tool_use_id: null,
          origin: {
            kind: "system",
            name,
            ...(line ? { line } : {}),
            ...(live ? { live } : {}),
          },
          ...(personSaid?.length ? { personSaid } : {}),
          ...(quiet ? { shouldQuery: false } : {}),
        },
      },
    });
    if (sent instanceof ElysiaStatus) {
      console.warn(`[hub] a note was not sent: ${sent.response.detail}`);
    }
  };
  /**
   * CawCo's own word to a session about one of its asks (core
   * `ASK_TOLD_ORIGIN`), never an answer. It ends a wait of the session's, so
   * it starts its turn; one whose work item is over has it as a note its
   * next turn reads, and its item stays over.
   */
  const tellOfAsk = (
    instanceId: string,
    text: string,
    {
      line,
      personSaid,
      quiet = false,
    }: { line?: string; personSaid?: string[]; quiet?: boolean }
  ) => {
    const [row] = db.getInstancesByIds([instanceId]);
    const item = row?.workItemId ? db.workItem(row.workItemId) : undefined;
    tellSession(instanceId, text, {
      name: ASK_TOLD_ORIGIN,
      ...(line ? { line } : {}),
      ...(personSaid ? { personSaid } : {}),
      quiet: quiet || (item !== undefined && !isLive(item.state)),
    });
  };
  // The fleet's browsers and the browser asks that wait on the person
  // (browsers.ts, browser-tools.ts). Made before the settlement listener
  // below, which withdraws the asks of sessions that ended.
  const browsers = createBrowsers({
    asks: () => browserAsks,
    call: callAgent,
    db: { artifacts: db.artifacts, browsers: db.browsers },
    instance: (id) => db.getInstancesByIds([id])[0],
    keptSignIns: () => keptSignIns,
    // The panel that shows it follows its row's new browser, on the show it
    // is on; a panel that shows another artifact, or none, stays as it is.
    moved: (artifact) => {
      if (
        previewTargets.get(artifact.instanceId)?.artifact.id === artifact.id
      ) {
        detach(
          openPreview(artifact.instanceId, artifact, true),
          "a panel's browser followed"
        );
      }
    },
    itemEnded: (row) => itemEnded(row),
    machineName: (machineId) => machineName(machineId),
    mint: (userId, ttlMs) => streamRelay.mint(userId, ttlMs),
    open: async (artifact) => {
      const opened = await openPreview(artifact.instanceId, artifact);
      return opened.ok ? { ok: true } : { ok: false, error: opened.error };
    },
    // Every dashboard (the app's included) follows the fleet's browsers, and
    // so does a browser artifact's own tab (its frame's `browser`). Called
    // only once the hub serves, so `artifactSessions` is made by then.
    publish: (frame) => {
      registry.broadcast({ verb: "frames", machineId: "hub", payload: frame });
      artifactSessions.moved({ kind: "shown" });
    },
    sessionsOf: (machineId, door) =>
      db
        .liveInstancesOn(machineId)
        .filter((row) => (sessionWorkspace(row)?.id ?? row.id) === door),
    // The gate id its browser door is (agent door.ts): its workspace's,
    // else the session's own.
    workspaceOf: (row) => sessionWorkspace(row)?.id ?? row.id,
  });
  // The sign-ins the person gave one agent alone or every project
  // (kept-sign-ins.ts): the hub's record of each, and each browser's part.
  const keptSignIns = createKeptSignIns({
    asked: (requestId) => {
      const ask = db.asks.get(requestId);
      return ask?.asked.kind === "browser"
        ? { instanceId: ask.instanceId, site: ask.asked.browser.site }
        : undefined;
    },
    call: callAgent,
    connected: (machineId) => registry.agent(machineId) !== undefined,
    db: { browsers: db.browsers, keptSignIns: db.keptSignIns },
    instance: (id) => db.getInstancesByIds([id])[0],
    keeps: (machineId) => browsers.keepsSignIns(machineId),
    machineName: (machineId) => machineName(machineId),
    publish: (frame) =>
      registry.broadcast({ verb: "frames", machineId: "hub", payload: frame }),
    said: (machineId, key, row) => browsers.said(machineId, key, row),
    title: (row) => boardTitle(row),
  });
  // Passkey relay: the cascade that picks which machines scan for BLE
  // passkey adverts when a browser needs one (passkey-relay.ts).
  const passkeyRelay = createPasskeyRelay({
    call: askMachine,
    lifetime,
    onlineMachines: () =>
      db
        .machineFacts()
        .map((machine) => machine.machineId)
        .filter((machineId) => registry.agent(machineId) !== undefined),
    hasBle: (machineId) => browsers.relayCapability(machineId)?.hasBle ?? false,
    machineName: (machineId) => machineName(machineId),
    personAt: () => {
      const { inUse } = notifications.person();
      return inUse && !inUse.handheld ? inUse.machineId : null;
    },
    personMachines: () => db.presence.counted(),
    broadcast: (frame) =>
      registry.broadcast({ verb: "frames", machineId: "hub", payload: frame }),
  });
  // The person's view of a browser, on the hub's own origin
  // (browser-routes.ts): relayed to its machine's browser listener.
  const browserStream = createBrowserStream({
    lifetime,
    artifact: (id) => db.artifacts.get(id),
    ask: askMachine,
    call: callAgent,
    callerOf: (request) => hubAuth.callerOf(request, null),
    classify: (header, method, path, address) =>
      hubAuth.classify(header, method, path, address),
    holdSocket: (...held) => hubAuth.holdSocket(...held),
    releaseSocket: (id) => hubAuth.releaseSocket(id),
    keysOf: (machineId) =>
      db.browsers
        .list()
        .filter((row) => row.machineId === machineId)
        .map((row) => row.key),
    machineName: (machineId) => machineName(machineId),
    mint: (userId, ttlMs) => streamRelay.mint(userId, ttlMs),
    // As a preview's listener is reached (preview-service.ts `startListener`): at the address
    // its agent connected from, or carried over its SSH connection.
    reach: async (machineId, port) => {
      const address = registry.address(machineId);
      if (!address) {
        return awayProblem(
          machineId,
          `${machineName(machineId)} is not connected, so its browser could not be reached. Try again once it is back.`
        );
      }
      return sshTunnels.holds(machineId)
        ? {
            address: "127.0.0.1",
            port: await sshTunnels.carry(machineId, port),
          }
        : { address, port };
    },
  });
  /** Whether sessions of `projectId` on `machineId` are given the fleet's browser tool. */
  const givesBrowserTool = (
    machineId: string,
    projectId: string | null
  ): boolean => {
    const browser = db.getMcpServer(BROWSER_TOOL);
    const machine = db.machineFactsOf(machineId);
    return (
      browser?.enabled === true &&
      (browser.projectId === null || browser.projectId === projectId) &&
      mcpRunsOn(browser, machine ? machinePlatform(machine) : undefined)
    );
  };
  const browserAsks = createBrowserAsks({
    asks: hubAsks,
    browserFor: (actor) => {
      const browser = browsers.browserFor(actor);
      if (!givesBrowserTool(browser.machineId, actor.projectId ?? null)) {
        throw new Error(browserAskWords.turnedOff(configurePage("browsers")));
      }
      return browser;
    },
    // The asking door's page on the asked origin, on the browser's machine
    // (agent shield.ts `askedPage`), its browser woken first if it sleeps,
    // so it waits as long as a start does; its problem is the agent's
    // sentence.
    pageOf: async (actor, key, machineId, origin) => {
      const page: BrowserPageArgs = {
        key,
        origin,
        workspaceId: sessionWorkspace(actor)?.id ?? actor.id,
      };
      const asked = browserAnswered(
        await callAgent(machineId, BROWSER_PAGE, [page]),
        machineId,
        machineName(machineId),
        `say which page of yours is open on ${origin}`
      );
      if (asked instanceof ElysiaStatus) {
        return asked;
      }
      return asked.targetId;
    },
    handedBack: (instanceId, requestId, ask, origin) => {
      delegateWaits.handedBack(instanceId, requestId, ask.reason, origin);
    },
  });
  // A session's ask that the person sign the hub in to a fleet MCP server
  // (connect-asks.ts), answered by the hub's own sign-in landing.
  const connectAsks = createConnectAsks({
    asks: hubAsks,
    // The fleet baseline and the type's denials, as a wake or restore
    // re-spawns the session with them (`typeSettingsOf`).
    denials: (actor) => {
      const { delegateType, denyTools } = typeSettingsOf(actor);
      return {
        fleet: db.getSupervisorConfig().deniedTools,
        ...(delegateType && denyTools
          ? { type: { name: delegateType.name, denyTools } }
          : {}),
      };
    },
    facts: (server) => fleetMcp.askFacts(server),
    instance: (instanceId) => db.getInstancesByIds([instanceId])[0],
    signedIn: (server) => Boolean(db.getMcpOauth(server)?.tokens),
    waits: (server) =>
      db.getMcpServer(server)?.enabled === true &&
      !db.getMcpOauth(server)?.tokens,
    synced: (machineId, server) =>
      fleetSyncs.isReady(machineId) && !mcpChanges.waits(machineId, server),
    wakes: (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      return row !== undefined && wakesForSend(row);
    },
    // Its session's own reading of the server, taken again if broken.
    heal: (actor, server) =>
      callAgent(
        actor.machineId,
        CONTROL_MCP_FLEET_HEAL,
        [[server]],
        undefined,
        actor.id
      ).then(tookOf, (): FleetMcpTook => ({ kind: "unanswered" })),
    // A project's own server reaches that project's sessions alone, an
    // area's the sessions of the projects in it.
    servers: (actor) => {
      const areaId = actor.projectId
        ? db.project(actor.projectId)?.areaId
        : undefined;
      return db
        .fleetConfig()
        .mcp.filter(
          (row) =>
            row.auth?.mode === "oauth" &&
            (row.projectId
              ? row.projectId === actor.projectId
              : !row.areaId || row.areaId === areaId)
        )
        .map((row) => row.name);
    },
  });
  /** One forge write made on `machineId` with its own sign-in there (agent forges/forge.ts). */
  const forgeCall = Effect.fnUntraced(function* (
    machineId: string,
    ask: ForgeAsk
  ): Effect.fn.Return<MachineWriteCall> {
    const answer = yield* askMachine(machineId, CONTROL_GIT_POST, [ask]);
    if (answer.kind === "unanswered") {
      return answer.reason === "dead"
        ? {
            kind: "failed",
            why: `${machineName(machineId)} is not connected, so nothing was posted.`,
          }
        : {
            kind: "unsure",
            why: `${machineName(machineId)} did not say how the post went in time, so it may have been made. Look on ${ask.repo} before you post it again.`,
          };
    }
    return answer.value.ok
      ? { kind: "answered", verdict: answer.value.result }
      : {
          kind: "failed",
          why: answer.value.error ?? "The machine refused the post.",
        };
  });
  // The write door (writes.ts): every write CawCo makes to an outside
  // service, recorded, so its own come back known; a session's on its
  // machine with the machine's own sign-in, the hub's with a connection.
  const writeDoor = createWrites({
    clients: {
      github: (connection) => connections.githubClient(connection),
      linear: (connection) => connections.linearClient(connection),
    },
    db,
    machine: forgeCall,
    watch: (id) => db.ingress.polledWatch(id),
  });
  // An agent's usability feedback on a CawCo tool (usability-feedback.ts),
  // filed through a machine's GitHub sign-in while the person allows it.
  const usabilityFeedback = createUsabilityFeedback({
    lifetime,
    repo: FEEDBACK_REPO_AT,
    consent: () => db.usabilityFeedback(),
    keepConsent: (on) => db.setUsabilityFeedback(on),
    changed: (on) => {
      // Every session's tools listed again, and every machine's gate told.
      toolInputsChangedPort.now()();
      // Fleet watch's drafts of CawCo's bugs post now.
      if (on) {
        watchPort.now()?.feedbackOn();
      }
      fleetChanged(`usability feedback turned ${on ? "on" : "off"}`);
    },
    writes: writeDoor,
    online: () => onlineMachines(),
    ghHosts: async (machineId) => {
      const answer = await hubRead(
        machineId,
        CONTROL_GH_ACCOUNTS,
        [],
        "the hub's read of a machine's gh"
      );
      return answer.kind === "answered" &&
        answer.value.ok &&
        Array.isArray(answer.value.result)
        ? answer.value.result.map((account) => account.host)
        : undefined;
    },
    privateKnown: (actor) => {
      const machines = db.machineFacts();
      const previews = db.previews.settings();
      const pattern =
        previews.mode === "host" ? parsePattern(previews.pattern ?? "") : null;
      return {
        repository: actor.startedIn,
        homes: [
          homedir(),
          ...machines.flatMap((machine) =>
            machine.home ? [machine.home] : []
          ),
        ],
        hostnames: [
          osHostname(),
          ...machines.map((machine) => machine.hostname),
        ],
        hosts: [
          ...dashboardHosts(registry),
          ...(pattern && !(pattern instanceof ElysiaStatus)
            ? [pattern.domain]
            : []),
        ],
        emails: db.accounts
          .list()
          .flatMap((account) => (account.email ? [account.email] : [])),
        projects: db.listProjects().map((project) => ({
          name: project.name,
          paths: project.places.map((place) => place.path),
        })),
      };
    },
  });
  // Each project's Caw (caw.ts), made further down once its services are; the
  // settlement, answer and process-end paths above it reach it through this.
  const leadPort = portOf<Caw | undefined>("lead", undefined);
  const triggersPort = portOf<Triggers | undefined>("triggers", undefined);
  // Caw's own project settings (project-settings.ts), made with connections.
  const projectSettingsPort = portOf<ProjectSettings | undefined>(
    "projectSettings",
    undefined
  );
  // The routines (routines.ts), likewise: a send record moves before they are made.
  const leadRunsPort = portOf<Routines | undefined>("leadRuns", undefined);
  /** A settled ask its artifact tabs read leaves them: a question on an artifact's elements, every tab of it; a browser ask, its session's. */
  const tabsLetGo = (parked: ArrivingAsk, instanceId: string): void => {
    if (askedOn(parked.payload.input.on)) {
      artifactSessions.moved({ kind: "shown" });
    }
    if (parked.payload.browserAsk) {
      artifactSessions.moved({ kind: "shown", instanceId });
    }
  };
  pending.onSettled((parked, outcome, said) => {
    if (!(parked.requestId && parked.instanceId)) {
      return;
    }
    tabsLetGo(parked, parked.instanceId);
    const answering = answeringPermissions.get(parked.requestId);
    if (answering) {
      answering.outcome = outcome;
    }
    const why = said?.why;
    // What won and where: the answer in flight, else what the path that
    // settled it could say (the harness, answering in its own interface).
    const answer =
      outcome === "answered" ? (answering?.answer ?? said?.answer) : undefined;
    push.onSettled(parked.requestId);
    // The person's wait is over, its mark with it.
    db.askPushes.drop(parked.requestId);
    // Over on every device: its push taken down.
    notifications.clear([askCollapseId(parked.requestId)], "settled");
    // An ask that left unanswered (withdrawn, its session ended) never
    // runs, and its record with the parent it was routed to says so.
    if (outcome === "cancelled") {
      const routed = db.withdrawDelegateAsk(parked.requestId);
      if (routed) {
        publishDelegateEvent(parked.machineId, routed);
      }
    }
    // A delegate's parent hears how its ask ended; of one no screen was
    // shown, nobody was told.
    delegateWaits.ended(
      parked,
      outcome,
      answer,
      why === undefined && !said?.closed?.untold,
      said?.closed
    );
    registry.broadcast({
      verb: "frames",
      machineId: parked.machineId,
      instanceId: parked.instanceId,
      requestId: parked.requestId,
      payload: {
        kind: "permission_settled",
        instanceId: parked.instanceId,
        requestId: parked.requestId,
        outcome,
        ...(answer ? { answer } : {}),
        // An ask no screen was shown: the transcript's only word of it.
        ...(why ? { reason: why, toolName: parked.payload.toolName } : {}),
      },
    });
  });

  // And the same honesty for the sessions those machines were carrying. A hub
  // that just started holds no daemon sockets, so it has no basis for any row
  // claiming `running` or `starting`.
  const swept = db.sweepBootStatuses();
  /** Asks this start drops with the process that parked them: kept as the hub's own ({@link keepPrompt}) once asks can be presented, or gone. */
  const droppedAtStart: ArrivingAsk[] = [];
  for (const parked of pending.list()) {
    const [row] = db.getInstancesByIds([parked.instanceId ?? ""]);
    // A move's approval is kept on its `moving` row, which no process holds;
    // the move settles one no job waits on (moves.ts `resume`).
    if (!(outlivesSession(parked) || (row && PARKS_ASKS.has(row.status)))) {
      droppedAtStart.push(parked);
    }
  }
  if (swept) {
    console.log(`[hub] boot sweep: ${swept} session(s) → unknown`);
  }
  repairSplitContinuations(db);
  keepSendsAtStart(db);
  /**
   * What the hub knows for `archiveRefusal` (core archive.ts): a session's
   * live pulse (a turn, or an ask on the owner), and what was started
   * under it (core `startedUnderOf`): its delegates, and the runs the hub
   * started about it. Never a session it only directs, which is the
   * person's own and goes on.
   */
  const archiveView = (): ArchiveView => {
    const rows = db.listInstances();
    const delegates = db.runningDelegateCounts();
    const children = new Map<string, string[]>();
    for (const row of rows) {
      const parent = startedUnderOf(row);
      if (parent) {
        children.set(parent, [...(children.get(parent) ?? []), row.id]);
      }
    }
    const starting = new Set(
      rows.filter((row) => row.status === "starting").map((row) => row.id)
    );
    return {
      childrenOf: (id) => children.get(id) ?? [],
      doing: (id) =>
        starting.has(id) || (delegates.get(id) ?? 0) > 0
          ? "working"
          : (pulses.get(id)?.activity ?? "idle"),
    };
  };
  /**
   * A session no longer held in custody: its notice is taken back out of its
   * transcript, on every screen ({@link custodyLine}).
   */
  const releaseHeld = (id: string): void => {
    if (heldSessions.delete(id)) {
      transcripts.removeLine(id, `custody-held-${id}`);
    }
  };
  /**
   * A machine's custody as it read it now. A reading that decides what was
   * undecided (the first since it came back, or since it could not read it)
   * lets its work items follow their sessions again: one held by the custody
   * wait fails or goes on by what the machine said (work-items
   * `custodyPending`).
   */
  const keepCustody = (machineId: string, custody: SessionCustody): void => {
    const was = machineCustody.get(machineId)?.state;
    machineCustody.set(machineId, custody);
    if (custody.state === "available" && was !== "available") {
      soon(() => workItems.followSessions());
    }
  };
  const recordSessionAddress = (
    agent: MachineSocket,
    machineId: string,
    claim: SessionAddress
  ): void => {
    const row = db.ownedInstance(claim.instanceId, machineId);
    const acknowledged =
      row &&
      (!claim.processGeneration ||
        claim.processGeneration === processGeneration(row)) &&
      traitsOf(row.harness).custody === "server" &&
      !row.endConfirmedAt &&
      !(row.endIntent && !row.sessionId);
    if (acknowledged) {
      db.noteInstanceSession(row.id, claim.sessionId);
      if (db.ownedInstance(row.id, machineId)?.sessionId !== claim.sessionId) {
        return;
      }
      if (row.endIntent && row.sessionId !== claim.sessionId) {
        // A new address for a session whose end is queued: the end goes to it.
        lifecycle.deliveryFailed(row.id);
      }
    }
    sendToMachine(agent, {
      verb: "control",
      machineId,
      instanceId: claim.instanceId,
      payload: {
        instanceId: claim.instanceId,
        requestId: crypto.randomUUID(),
        method: CONTROL_ACKNOWLEDGE_ADDRESS,
        args: [
          claim.sessionId,
          claim.processGeneration ?? (row ? processGeneration(row) : ""),
          !!acknowledged && !row?.endIntent,
        ],
      } satisfies AddressedControl,
    });
    if (acknowledged && row.endIntent && row.sessionId !== claim.sessionId) {
      lifecycle.reconcile(machineId);
    }
  };

  /**
   * The session said something. `updatedAt` is the only per-session timestamp
   * anywhere in the fleet, and until this existed nothing wrote it for the one
   * reason a reader cares about: every value in it was a status change, so a
   * rail asking "which of these did I touch last" got the moment the hub
   * settled or promoted the row — the same moment for all of them.
   */
  const noteActivity = (instanceId: string): void => {
    const last = touched.get(instanceId) ?? 0;
    const now = Date.now();
    if (now - last < ACTIVITY_TOUCH_MS) {
      return;
    }
    touched.set(instanceId, now);
    db.touchInstanceActivity(instanceId);
  };

  /** Each machine's damaged records, laid over the rows they belong to. */
  const damagedRecords = Context.get(services, DamagedRecords);

  /**
   * Machines the owner paused until a time (machine-pause.ts). As a pause
   * begins every turn in flight there is cut, without the hold an interrupt
   * puts on delegated work ({@link pauseBegan}); as it ends, what was kept
   * for the machine goes, in order ({@link pauseEnded}). Its timers are armed
   * once the hub's send path is up (`machinePause.start`, beside
   * `resumeWaits`).
   */
  const machinePause = createMachinePause({
    db,
    lifetime,
    paused: (machineId, until, caller) => pauseBegan(machineId, until, caller),
    resumed: (machineId) => pauseEnded(machineId),
  });

  /**
   * The SSH connection the hub holds to each machine it added over SSH
   * (ssh-tunnels.ts): the machine's agent reaches the hub through it, at
   * the door that holds every caller to a proof of what it is
   * (ssh-door.ts), its loopback reaches the hub's dashboard and preview
   * listeners there too, and the hub reaches its preview listeners the
   * same way.
   * Every joined machine's connection opens once the hub serves, each
   * forwarded to the door's listener for its record.
   */
  const sshTunnels = createSshTunnels({
    db: db.sshMachines,
    lifetime,
    // Read at each request: the preview listeners are made further on.
    door: createSshDoor(lifetime, (port) => previewListeners.servedAt(port)),
  });

  /** What a start no answer came to says to the dashboard that asked for it. Bound where dashboards' starts are taken ({@link sendDashboardStart}). */
  const startUnansweredPort = portOf<
    (instanceId: string, requestId: string) => void
  >(
    "startUnanswered",
    (_instanceId: string, _requestId: string): void => undefined
  );
  /**
   * The hub's own work that waits for a machine's held starts to end (a
   * continuation, {@link StartsHeld}) goes on: bound once that work exists
   * below. {@link flushOwedStarts} is the one place a hold is seen to end.
   */
  const startsFreedPort = portOf<(_machineId: string) => void>(
    "startsFreed",
    (_machineId: string): void => undefined
  );
  /**
   * A start has gone (start-holds.ts `sendStart`): its item's
   * held inputs, then its brief, go (work-items.ts `startSent`). Bound once
   * the work items exist below.
   */
  const startSentPort = portOf<(instanceId: string) => void>(
    "startSent",
    (_instanceId: string): void => undefined
  );
  /** An item's brief, which waited for its inputs, has gone, or never will: what the person wrote on its task meanwhile goes. Bound once that is kept below. */
  const briefSettledPort = portOf<
    (item: Pick<WorkItemRow, "projectId" | "taskId">) => void
  >("briefSettled", (_item): void => undefined);
  /** The stops' look (tree-stops.ts `look`), for the work items' sweep. Bound once the stops exist below. */
  const stopsLookPort = portOf<() => void>("stopsLook", (): void => undefined);
  /** Provider retries' look at the tries that are due (provider-retries.ts). Set once it is made. */
  const providersLookPort = portOf<() => void>(
    "providersLook",
    (): void => undefined
  );

  /**
   * Standing instructions, enforced on the frame stream this server already
   * carries. Constructed here so it shares the request's `db` and reaches
   * machines through the same registry every other injection uses.
   */
  /** Meaning rules' one Jev call per turn, shared by both engines below. */
  const meaningJudge = new MeaningJudge(db);
  /** Counts skill, tool and MCP server uses for suggestion ranking. */
  const usageCounter = new UsageCounter(db);
  /** What a session's own call wrote on an outside service, by its answer's parts, recorded as its own (writes.ts): for its project and its attempt's task. Answers whether it recorded one. */
  const recordWritten = (
    actor: InstanceRow,
    answer: readonly string[],
    tool: string,
    input?: unknown
  ): boolean => {
    const projectId = actor.projectId ?? null;
    const item = actor.workItemId ? db.workItem(actor.workItemId) : undefined;
    return writeDoor.recordAnswer({
      projectId,
      sessionId: actor.id,
      taskId: item?.projectId === projectId ? (item?.taskId ?? null) : null,
      answer,
      tool,
      input,
    });
  };
  const sessionItems = createSessionItems({
    db,
    commented: (row, url) => {
      recordWritten(row, [url], "shell");
    },
  });
  /**
   * The fleet's real spend ({@link UsageSpend}): opencode's recorded cost
   * since local midnight, since this Monday and in all, its days reckoned in
   * the hub's own zone, the calendar the hub's usage counts already keep
   * (usage-count `dayOf`). Every "today" CawCo shows is this.
   */
  const spendNow = (): UsageSpend => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const week = new Date(today);
    week.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const todayStart = today.getTime();
    const weekStart = week.getTime();
    return {
      ...db.usageSpend({ harness: "opencode", todayStart, weekStart }),
      todayStart,
      weekStart,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  };
  /**
   * The machine this hub runs on, by the id every agent registers under. The
   * id is a function of the host alone (core/machine-id.ts), and the hub and
   * its agent run as the same user's services there (cli/service.ts), so an
   * agent registered under it shares the hub's disk: a path on the hub, the
   * projects' folders and a hub-directory marketplace, is a path on that
   * machine. Every install type registers it, and no question is asked, so
   * there is no answer to wait for and none to time out into a wrong one.
   */
  const ownMachineId = hostMachineId();
  const isHubMachine = async (id: string): Promise<boolean> =>
    id === (await ownMachineId);
  /**
   * {@link ownMachineId} once read, for a check that cannot wait on it: a
   * register's, before its socket is bound ({@link takeFormerId}). Read as
   * the hub starts, before any machine can register.
   */
  let ownMachineIdRead: string | undefined;
  detach(
    ownMachineId.then((id) => {
      ownMachineIdRead = id;
      // Its machine's facts say the hub runs there.
      if (id) {
        board.machineFactsMoved(id);
      }
    }),
    "own machine id"
  );
  /**
   * Whether a machine answers now (machine-contact.ts): one gone quiet has
   * its connection ended here, so `registry.agent` is the answer everywhere;
   * one silent past `MACHINE_LOST_MS` with sessions on it is the one
   * person-facing "didn't answer", Needs you's item and one push.
   */
  const contact = createMachineContact({
    lifetime,
    linked: (machineId) => registry.agent(machineId) !== undefined,
    cut: (machineId) => {
      const socket = registry.agent(machineId);
      if (socket) {
        cutLine(socket);
      }
    },
    name: machineName,
    lost: (machineId, since) => {
      push.machineLost({
        machineId,
        name: machineName(machineId),
        hub: machineId === ownMachineIdRead,
        minutes: Math.round((Date.now() - since) / 60_000),
        still: () => contact.lostAt(machineId) !== null,
      });
      board.machineStatusMoved(machineId);
    },
    back: (machineId) => {
      push.machineBack(machineId);
      board.machineStatusMoved(machineId);
    },
  });
  /** A session as a sentence names it. */
  const sessionName = (row: {
    derivedTitle?: string | null;
    id: string;
    title?: string | null;
  }): string => row.title || row.derivedTitle || shortId(row.id);
  /**
   * A session a send wakes: its process is gone, or ended and on its way out
   * (`stopping`), its conversation on record. A stopping one is woken as a
   * stopped one is: the resume spawn replaces its process (the machine
   * settles the old one first) and takes the end back, and the old
   * generation's late confirmation no longer matches the row.
   * Never one a move holds: the move's start is its first launch. Never one
   * whose launch is on its way ({@link launches}): the send goes behind it.
   */
  const wakesForSend = (row: {
    continuedInto: string | null;
    forkStart: ForkStart | null;
    harness: string;
    id: string;
    lastErrorKind: LastErrorKind | null;
    sessionId: string | null;
    status: string;
  }): boolean =>
    relaunchOf(row).kind !== "refused" &&
    moves.holds(row.id) === undefined &&
    !launchInFlight(row.id) &&
    WAKEABLE.has(row.status);
  /**
   * Whether `origin` is a person's word (core `byPerson`) or the word of the
   * session that directs `row` (core `controllerOf`): the two that wake any
   * session, and the only ones that carry on a stale hold at its limit
   * (at-limit.ts `goneStale`).
   */
  const fromItsOwn = (row: ControlledRow, origin: NeutralOrigin): boolean => {
    const controller = controllerOf(row);
    return (
      byPerson(origin) ||
      (origin.kind === "peer" &&
        controller !== null &&
        origin.fromSession === controller)
    );
  };
  /**
   * Who of those that carry on a stale hold at its limit `origin` is
   * (at-limit.ts `TakenUpBy`): a person or the session that directs `row`, or a Continue's
   * filing turn; undefined for anyone else.
   */
  const takenUpBy = (
    row: ControlledRow | undefined,
    origin: NeutralOrigin
  ): TakenUpBy | undefined => {
    if (row && fromItsOwn(row, origin)) {
      return "word";
    }
    return origin.kind === "system" && origin.name === COMPACTION_ORIGIN
      ? "continue"
      : undefined;
  };
  /**
   * Whether a send from `origin` may start a turn in `row` when its process
   * is gone ({@link wakesForSend}), by what its words are (hub-words.ts
   * `hubWordOf`). A stopped or stopping session, ended by its person, its
   * parent or the hub, is woken only by the person's act (their words,
   * their Send on one of its artifacts, their answer to its ask, core
   * `byPerson`; their Continue's filing turn) or by its own parent: a delegate's report,
   * another session's hand-off and every word of the hub's wait for one of
   * them. A sleeping or failed one is woken by another session's word and
   * by the hub's words that finish what was set going in it (its work
   * item, a turn a limit, a pause or a restart cut, a trigger on its own
   * thing, its looping delegate, a process of its leaking); by a word it
   * only needs to know only while its cache is warm (the one decision,
   * {@link hubTurn}); and never by a word warm by construction, which no
   * process took. Nothing the hub does on its own starts a turn in a
   * session that is not warm unless it finishes work set going there
   * (decided by the owner 2026-11-23, cockpit#8eabb628; 2026-10-23, 157
   * September sessions on build-box woken by browser and leak notices).
   * A send that may not wake its session is kept at the hub, owed, and goes
   * to it in order when a send that may wake it arrives
   * ({@link deliverSend}, {@link releaseOwed}).
   *
   * CawCo's quiet note (a `system` send with `shouldQuery: false`: a
   * take-over's word, a fork's or a plan's note, an undelivered notice, a
   * word the one decision kept as a note) never wakes one, whosever act it
   * tells of: a live session at rest stores it and reads it with its next
   * turn (core `isQuietNote`), and one with no process has it kept
   * at the hub the same way, its next send's wake carrying it.
   */
  const startsTurnIn = (
    row: ControlledRow & { id: string; status: string },
    { origin, shouldQuery }: { origin: NeutralOrigin; shouldQuery?: boolean }
  ): boolean => {
    if (isQuietNote({ origin, shouldQuery })) {
      return false;
    }
    const word = hubWordOf(origin);
    if (fromItsOwn(row, origin) || word.kind === "person") {
      return true;
    }
    if (row.status === "stopping" || row.status === "stopped") {
      return false;
    }
    switch (word.kind) {
      case "finish":
        return true;
      case "know":
        return hubTurn(row.id, origin)?.kind === "run";
      case "warm":
        return false;
      default:
        return unhandled("hub word", word);
    }
  };
  /** Whether the sends owed to `instanceId` include one that may wake it ({@link startsTurnIn}). */
  const owedWakes = (
    row: ControlledRow & { id: string; status: string }
  ): boolean =>
    db
      .owedSends({ instanceId: row.id })
      .some(
        (send) =>
          send.envelope !== null &&
          !send.endedByStop &&
          startsTurnIn(row, send.envelope.payload.message)
      );
  /**
   * Whether `row` has no process and what is owed to it is only what may not
   * wake it: those sends stay kept until something that may wake it writes.
   */
  const keptAsleep = (
    row: Parameters<typeof wakesForSend>[0] & ControlledRow & { id: string }
  ): boolean => wakesForSend(row) && !owedWakes(row);
  /**
   * The provider whose account a session on `machineId` runs on, if any:
   * Claude Code's always Claude's; a pi or OpenCode model's provider
   * ({@link accountProvidersOf}: OpenCode's `openai` is ChatGPT's, else an
   * OpenAI key's), the first of them with an account signed in on that
   * machine. A model of no such provider runs from the machine's own stores,
   * as it always has.
   */
  /** What a machine last reported of each harness, kept until its next report. */
  const capabilityReports = new Map<string, HarnessReport[]>();
  /** Whether each machine's tool cells are its connection's now: set at its register, heard at its tools report. */
  const toolFacts = Context.get(services, ToolFacts);
  registry.onAgentLeft((machineId, socketId) =>
    toolFacts.left(machineId, socketId)
  );
  const harnessReportOf = (
    machineId: string,
    harness: string
  ): HarnessReport | undefined => {
    let reports = capabilityReports.get(machineId);
    if (!reports) {
      reports = db.agentHarnesses(machineId);
      if (reports) {
        capabilityReports.set(machineId, reports);
      }
    }
    return reports?.find((report) => report.harness === harness);
  };
  /**
   * Why `machineId` refuses every start of `harness`'s CLI, in the words its
   * row says (core harness-refusal.ts `harnessRefusal`, read off its report
   * and its tool cell); undefined when it runs it or has not reported it.
   */
  const refusedHarness = (
    machineId: string,
    harness: HarnessKind
  ): string | undefined => {
    const report = harnessReportOf(machineId, harness);
    return report
      ? harnessRefusal(
          report,
          machineName(machineId),
          db.agentTools(machineId)[descriptorOf(harness).tool]
        )?.why
      : undefined;
  };
  /**
   * A pi session's model as pi itself resolves it on `machineId`: a bare id
   * becomes `provider/id` by the machine's report of pi's own resolution
   * ({@link HarnessReport.modelNames}). A start that picks none is named a
   * model before placement (spawns.ts `placeSpawn`). Any other harness's,
   * and a name pi does not resolve, as it is.
   */
  const resolvedModel = (
    machineId: string,
    harness: string,
    model: string | null | undefined
  ): string | null | undefined => {
    const bare = harnessNamed(harness);
    if (
      !(bare && traitsOf(bare).resolvesModelNames && model) ||
      model.includes("/")
    ) {
      return model;
    }
    return harnessReportOf(machineId, bare)?.modelNames?.[model] ?? model;
  };
  /**
   * What a new pi session that picks no model (or `default`) would run on by
   * itself in its directory, asked of its machine, which merges pi's global
   * settings with `<cwd>/.pi/settings.json` as pi does: the first model the
   * hub tries for it (start-models.ts `startCandidates`), `model` null when
   * pi can use no provider there. Undefined when nothing
   * is asked: a picked model, a resumed session, any harness's but pi's,
   * whose own default its listing names. A machine that cannot say refuses
   * the start: silent, or its failure (502 spawn-default-unnamed).
   */
  const ownDefaultOf = async (machineId: string, payload: NamedSpawn) => {
    if (!asksPiDefault(payload)) {
      return;
    }
    const answer = await hubRead(
      machineId,
      CONTROL_PI_DEFAULT_MODEL,
      [payload.cwd],
      "a start's pi default model",
      "pi"
    );
    switch (answer.kind) {
      case "unanswered":
        if (answer.reason === "dead") {
          return;
        }
        return silentProblem(
          `${machineName(machineId)} could not say which model pi starts on in ${payload.cwd}: it did not answer within ${secondsOf(answer.after)} s. Nothing was started.`
        );
      case "answered": {
        if (!answer.value.ok) {
          return problem(502, {
            code: "spawn-default-unnamed",
            detail: `${machineName(machineId)} could not say which model pi starts on in ${payload.cwd}: ${answer.value.error ?? "it gave no reason"}. Nothing was started.`,
          });
        }
        return { model: answer.value.result || null };
      }
      default:
        throw unreachable(answer);
    }
  };
  /**
   * What `harness` lists on `machineId` (core `modelListingOn`): the
   * catalogs read of the Claude accounts signed in there, with the faults
   * of those not read, and the machine's report of OpenCode or pi.
   */
  const modelListing = (
    machineId: string,
    harness: HarnessKind
  ): ModelListing => {
    // The accounts signed in there whose catalog the harness lists (core
    // `listsCatalogOf`): a Claude start reads its Claude accounts', an
    // Antigravity start its Antigravity accounts'.
    const signedIn = db.accounts
      .signins()
      .filter(
        (signin) =>
          signin.state === "signed-in" &&
          signin.machineId === machineId &&
          listsCatalogOf(
            harness,
            db.accounts.get(signin.accountId)?.provider ?? ""
          )
      )
      .map((signin) => signin.accountId);
    return modelListingOn(harness, {
      report: db
        .agentHarnesses(machineId)
        ?.find((one) => one.harness === harness),
      catalogs: db.accounts
        .catalogs()
        .filter((catalog) => signedIn.includes(catalog.accountId))
        .map((catalog) => catalog.models),
      faults: signedIn.flatMap((account) => catalogFaults.get(account) ?? []),
    });
  };
  /**
   * Why `harness`, which runs on `machineId`, has no sign-in there to start
   * on (account-signin.ts `unsignedHarness`); undefined when it has one, and
   * where the machine refuses its CLI, or has yet to say whether it runs it
   * or who is signed in to it, each its own refusal.
   */
  const signedOutHarness = (
    machineId: string,
    harness: HarnessKind
  ): string | undefined =>
    harnessReportOf(machineId, harness) &&
    signinsHeard(harness, machineId) &&
    refusedHarness(machineId, harness) === undefined
      ? unsignedHarness(machineId, harness)
      : undefined;
  /**
   * Why a `harness` session on `machineId` may not start on `model`: one the
   * harness does not take there, judged by core `unlistedModelRefusal`
   * against what it lists ({@link modelListing}) and Claude Code's aliases
   * and full model names, so a model the harness never offers (a harness's
   * name asked as a model, Claude Code started on "pi" 2026-11-02; a model
   * OpenCode's catalog dropped, `opencode-go/deepseek-v4-flash` 2026-10-14;
   * a model asked of a machine whose OpenCode had not listed its models
   * yet, `opencode/deepseek-v4.1-flash` on edge-runner 2026-11-06) is
   * refused before its session is made rather than at its first turn. It
   * names the ids the harness lists, those from the asked id's provider and
   * sharing its first word first. A harness the machine refuses to run (not
   * installed, a version CawCo doesn't run) is refused for that
   * ({@link refusedHarness}), and one signed out there for that ({@link
   * signedOutHarness}), each with its way forward: neither lists any until
   * it is put right.
   * Undefined when it lists it, and for no model named.
   */
  const modelRefusal = (
    machineId: string,
    harness: HarnessKind,
    model: string | undefined
  ): string | undefined => {
    const unlisted =
      model &&
      unlistedModelRefusal(
        harness,
        machineName(machineId),
        model,
        modelListing(machineId, harness)
      );
    return unlisted
      ? (refusedHarness(machineId, harness) ??
          signedOutHarness(machineId, harness) ??
          unlisted)
      : undefined;
  };
  /** A new pi session that names no model, so pi's pick in its directory is asked first. */
  const asksPiDefault = (payload: SpawnPayload): boolean =>
    traitsOf(payload.harness).resolvesModelNames &&
    (!payload.model || payload.model === "default") &&
    !payload.resume &&
    Boolean(payload.cwd);
  /** Every screen's limits and spend, said again after a reading or a sign-in moved. */
  /**
   * What the at-limit controller makes of the accounts as they stand now
   * (its `accountsChanged`), and the projects' held triggers with it: every
   * hold decided again, and an account newly
   * signed in, or back from its bench, says on the Accounts page what that
   * did. Set once the controller exists.
   */
  const accountsMovedPort = portOf<() => void>(
    "accountsMoved",
    (): void => undefined
  );
  /**
   * A session stopped at its account's limit, in words (the at-limit
   * controller's `stall`), for its tray chip and `delegate_list`. Set once
   * the controller exists.
   */
  const stallOfPort = portOf<(_instanceId: string) => Stall | undefined>(
    "stallOf",
    (_instanceId: string): Stall | undefined => undefined
  );
  /** Every session the controller has stopped at its limit now. Set once it exists. */
  const stalledNowPort = portOf<() => string[]>(
    "stalledNow",
    (): string[] => []
  );
  /** What the router would do with a session now (at-limit.ts `outlook`), for `account_read`. Set once the controller exists. */
  const outlookPort = portOf<(_instanceId: string) => Outlook | undefined>(
    "outlook",
    (_instanceId: string): Outlook | undefined => undefined
  );

  /**
   * What Settings shows of Jev: the route it takes now (jev.ts `jevAccess`;
   * null is off), the TypeSafe key's last four characters and when it was
   * set while one is held, the suggestions switch, and what the route's API
   * last refused that the person fixes here (jev.ts `jevTrouble`). Never the
   * key.
   */
  const jevView = () => {
    const settings = db.getJevSettings();
    const access = jevAccess(db);
    return {
      route: access?.route ?? null,
      trouble: jevTrouble(access),
      typesafe: settings.typesafeKey
        ? {
            ends: keyTail(settings.typesafeKey),
            setAt: settings.typesafeKeySetAt?.getTime() ?? null,
          }
        : null,
      suggestWhileTyping: settings.suggestWhileTyping,
    };
  };
  /**
   * Why a session takes no input from `origin` now, or nothing when it does
   * ({@link WorkItems.refusal}). A question, never an act: it writes nothing
   * and places no account (a wake's account is only asked of,
   * {@link wakeOf} `ask`), so a reader may ask it of a thousand sessions.
   * A send that goes asks {@link sendRefusal}, which records what it acts on.
   * `row`: its row, handed over by a caller that has just read it.
   */
  const inputRefusal = (
    instanceId: string,
    origin: NeutralOrigin,
    row: PublicInstanceRow | undefined = db.getInstancesByIds([instanceId])[0]
  ):
    | { gone?: true; reason: string; refusal?: StoredSendRefusal }
    | undefined => {
    // A person's words to a session a continuation took the work item of
    // are refused, in the words its page says in its composer's place: they
    // never go on to the new session unseen (`toContinuation`).
    if (row?.continuedInto && origin.kind === "human") {
      const [now] = db.getInstancesByIds([continuationNow(row.id)]);
      return {
        reason: continuedInWords(
          now ? sessionName(now) : shortId(row.continuedInto)
        ),
      };
    }
    // One with no process that never starts again (core `relaunchOf`): its
    // conversation is gone, or the point it was forked at can't be told.
    if (row && !row.continuedInto && WAKEABLE.has(row.status)) {
      const plan = relaunchOf(row);
      if (plan.kind === "refused") {
        return { reason: plan.reason, gone: true };
      }
    }
    // A send to a session whose process is gone wakes it ({@link wakeForSend}),
    // fresh when its harness never began a conversation (core `relaunchOf`);
    // one that can't be woken is refused before it is taken, saying why
    // ({@link wakeOf}, the one rule every wake asks). A work item's session
    // whose type, machine or account is missing is no refusal: its item is
    // blocked, and the send waits for it (work-items.ts `blockIfMissing`).
    if (row && wakesForSend(row) && !workItems.missingNow(row)) {
      const wake = wakeOf(row.machineId, row, false, "ask");
      if ("refused" in wake) {
        return wake.refused;
      }
    }
    return row
      ? workItems.refusal(row, origin)
      : { reason: "This session is gone." };
  };
  /**
   * {@link inputRefusal} for a send that goes now ({@link deliverSend}, an
   * owed send handed over): a work item's session that would wake with its
   * type, machine or account missing has its item's block recorded first
   * (work-items.ts `blockIfMissing`), so the send waits for it. Its account
   * is claimed by the wake itself ({@link resumeSpawn}).
   */
  const sendRefusal = (
    instanceId: string,
    origin: NeutralOrigin
  ): ReturnType<typeof inputRefusal> => {
    const [row] = db.getInstancesByIds([instanceId]);
    if (row && wakesForSend(row)) {
      workItems.blockIfMissing(row);
    }
    return inputRefusal(instanceId, origin);
  };
  /**
   * A session's standing instructions reach it through the one send path,
   * while its machine is connected and the session takes cawco's own word:
   * never finished work. A rule's reply with no route is not sent and not
   * counted.
   */
  const sendRoute = (machineId: string, instanceId: string) =>
    registry.agent(machineId) && !inputRefusal(instanceId, { kind: "system" })
      ? { send: deliverSend }
      : undefined;
  const ruleEngine = new RuleEngine({
    db,
    meaning: meaningJudge,
    agent: sendRoute,
  });
  /**
   * Fleet watch (fleet-watch.ts): reads the same frames the rule engine does,
   * and its sessions' pulses. Made once Caw is, whose wake its nudges take.
   */
  const watchPort = portOf<FleetWatch | undefined>("watch", undefined);

  /**
   * A spawn for a session that runs a work item, bounded to its workspace:
   * every spawn that reaches a machine for such a session — its restore after
   * an agent restart, a revive for a send, a relaunch from a dashboard or a
   * relay — carries the workspace, so the machine runs its shell commands
   * inside the boundary or refuses to start it. Any other spawn passes as is.
   */
  const identities = Context.get(services, SessionIdentities);
  // Who may call the hub: the mode, the person's devices, machines' keys
  // (hub-auth.ts). Its hooks are set once the sockets they reach exist.
  const recordHubEvent = Context.get(services, HubRecord);
  const hubAuth = Context.get(services, HubAuth);
  /**
   * Whether each machine's welcome has converged (welcome-converge.ts): what
   * an add's sync step waits on.
   */
  const welcomeConverge = new WelcomeConverge();
  /**
   * Every install of a machine, kept from its start to the person's act on
   * its outcome (installs.ts): any dashboard reads them, a reload finds them,
   * and a restart finds a running one again as lost.
   */
  const installs = createInstalls({
    dbPath: DB_PATH,
    lifetime,
    tunnels: sshTunnels,
    fleet: () =>
      db.namedMachines().map((row) => ({
        machineId: row.machineId,
        hostname: row.hostname,
        online: Boolean(registry.agent(row.machineId)),
      })),
    admit: (machineId) => {
      hubAuth.admit(machineId);
    },
    changed: (frame) =>
      registry.broadcast({
        verb: "frames",
        machineId: "hub",
        payload: frame,
      } satisfies HubEnvelope<"frames">),
    outcome: (install) => push.install(install),
    settled: (id) => push.installSettled(id),
    synced: (machineId, signal) => welcomeConverge.settled(machineId, signal),
    // Stands further down, beside the installs a tool policy sends.
    readyHarnesses: (machineId, say) => readyHarnesses(machineId, say),
    // Read when an add asks, once the hub has started: both stand further down.
    offered: () => binaryUpdates.offered(),
    heard: (record) => {
      const said = sshAddHeard.get(record);
      sshAddHeard.delete(record);
      return said;
    },
  });

  /**
   * The one ledger every move onto an account is charged against
   * (admission.ts): at-limit, a move at a turn's end, at a message and at a
   * cold wake. A recorded turn
   * and a sleep tell it ({@link recordTurnUsage}, {@link sessionAsleep}).
   */
  const admission = Context.get(services, Admission);
  // The usage summary every account decision reads, filled once from the
  // readings and turns kept before it existed (db usage-periods.ts `fill`).
  const periodsFilled = db.usagePeriods.fill();
  if (periodsFilled > 0) {
    console.info(
      `[accounts] the usage summary was filled from the readings and turns kept before it: ${periodsFilled} window periods.`
    );
  }

  /**
   * A session's process went away with nothing failed: its machine put it to
   * sleep at rest, or the process ended on its own (`asleep`, see
   * `SessionSupervisor.sleep` and its `closed` in the agent). The row is filed
   * `sleeping`, which every screen already draws, and the next send wakes it
   * through {@link wakeForSend} like any sleeping session.
   *
   * Nothing it was sent is failed. A send still pending here is one its
   * process never read, or one that crossed the sleep on its way: its machine
   * hands each back ({@link takeBack}), and the process the wake starts reads
   * it. What was already owed wakes it now.
   */
  const sessionAsleep = (instanceId: string): void => {
    db.accounts.removeMovedFrom(instanceId);
    if (!db.sleepInstance(instanceId)) {
      return;
    }
    console.log(
      `[hub] ${instanceId} is asleep: its machine stopped it at rest`
    );
    // Asleep where it was moved with no turn there, its move costs nothing more.
    admission.asleep(instanceId);
    losePending(instanceId, true);
    // Asks its delegates had routed to it and it never answered are the
    // reader's from here, as when any parent's process goes.
    escalateRoutedAsks(instanceId);
    processEvent(instanceId);
    releaseOwed({ instanceId });
    // Asleep, it holds its finished item's workspace no longer.
    workItems.settleFor(instanceId);
  };

  /**
   * The sessions among `ids` whose prompt cache this hub is keeping warm
   * (`tickKeepAlive`): keep-alive is on and has a cache to ping for, or
   * is waiting out a usage limit to. A ping needs the session's process and is
   * never sent to a sleeping one, so its machine keeps these awake
   * (`HeartbeatAckPayload.keepAwake`). One whose cache has gone cold, or whose
   * keep-alive reached its cap, sleeps like any other, and so does one whose
   * process runs from a credential that has since moved ({@link movedFrom}).
   */
  const keptWarm = (machineId: string, ids: string[]): string[] => {
    if (ids.length === 0) {
      return [];
    }
    const now = Date.now();
    const limits = sessionLimitsReader(db, now);
    const moved = movedFrom();
    return db
      .getInstancesByIds(ids)
      .filter((row) => {
        if (moved.has(row.id)) {
          return false;
        }
        const { state } = keepAliveState(row, limits(row), now);
        return (
          row.machineId === machineId &&
          (state === "waiting" || state === "paused-usage")
        );
      })
      .map((row) => row.id);
  };
  carryOnMoves();

  /**
   * The person's changes to the plans a session hears of (plan-changes.ts),
   * set once the plans are; until then nothing is owed.
   */
  const planChangesPort = portOf<PlanChanges | undefined>(
    "planChanges",
    undefined
  );
  // What the person sent that waits for a machine that is away, said on the
  // page or the task they wrote it on (away-sends.ts).
  const awaySends = createAwaySends({
    artifactWaits: (id, held, of) => artifacts.awaiting(id, held, of),
    db,
    machineName,
    online: (machineId) => registry.agent(machineId) !== undefined,
    taskMoved: (projectId, taskId) => tasks.heldMoved(projectId, taskId),
    withdraw: (send) => withdrawOwed(send),
  });
  // The note each session that talks with the person wrote them while they
  // were away, the card over its composer (away-notes.ts).
  const awayNotes = createAwayNotes({
    db,
    stretch: () => notifications.lastStretch(),
    tell: (instanceId, note) => {
      const [row] = db.getInstancesByIds([instanceId]);
      registry.broadcast({
        verb: "frames",
        machineId: row?.machineId ?? "",
        instanceId,
        payload: { kind: "away_note", instanceId, note } satisfies FramePayload,
      });
    },
  });
  // A hub that just started has heard no machine yet: each gets the window a
  // machine that is updating gets (core handover.ts `hub-start`), since a
  // hub's start is most often its own machine's update, which restarts that
  // machine's agent too, so a send to any of them waits for its register.
  hubStep({
    kind: "hub-start",
    machines: db.namedMachines().map((machine) => machine.machineId),
    now: Date.now(),
  });
  /**
   * What the hub keeps as it starts, read back from the records
   * (`keepHold`): each owed send, its session, and why it waits as
   * the hub that kept it wrote, so nothing kept is silent across a restart.
   * Each goes as its hold's release says, its machine's register the first
   * look.
   */
  const sayKeptAtStart = (): void => {
    for (const machine of db.namedMachines()) {
      for (const send of db.owedSends({ machineId: machine.machineId })) {
        console.log(
          `[hub] kept at start: send ${send.uuid} to ${send.instanceId}, accepted ${send.acceptedAt.toISOString()}, held for ${send.hold ?? "a reason no hub wrote"}`
        );
      }
    }
  };
  sayKeptAtStart();
  /** What each session's turn in flight has said and done ({@link turnState}). */
  const turnInFlight = turnState(db.turnsOpen("every"));
  /**
   * Sessions whose turn in flight their account's limit refused: Claude Code
   * said `rejected` with no extra usage to fall back on, or ended the turn on
   * its `rate_limit` error. Its end is the at-limit controller's to answer,
   * not a failed turn to hand back.
   */
  const limitRefused = new Set<string>();
  /**
   * A turn's end, as `list_sessions` reads a session stopped at its limit
   * (schema `limitStops`): one a usage limit ended is kept, on any harness
   * and account, the machine's own sign-in included and whatever the
   * at-limit controller does with it next; any other end takes that away. A
   * turn its credential ended is no limit's, and one an interrupt cut is the
   * cut's.
   */
  const noteLimitStop = (
    instanceId: string,
    neutral: {
      atLimit?: true;
      is_error?: boolean;
      limitResetsAt?: number;
      recovered?: boolean;
    }
  ): void => {
    const limited =
      !(credentialTurns.has(instanceId) || interruptedTurns.has(instanceId)) &&
      (limitRefused.has(instanceId) ||
        (neutral.is_error === true && neutral.atLimit === true));
    if (!limited) {
      db.atLimit.dropStop(instanceId);
      if (!(
        neutral.is_error ||
        neutral.recovered ||
        interruptedTurns.has(instanceId)
      )) {
        atLimit.wentOn(instanceId);
      }
      return;
    }
    const [row] = db.getInstancesByIds([instanceId]);
    const again = db.atLimit.stop(instanceId) !== undefined;
    db.atLimit.putStop({
      instanceId,
      accountId: row?.accountId ?? null,
      at: Date.now(),
      resetsAt: neutral.limitResetsAt ?? null,
    });
    // No reset to hold it until: its transcript says so, and its turn ends
    // as a failed one.
    if (!atLimit.carries(instanceId, neutral.limitResetsAt)) {
      atLimit.resetUnnamed(instanceId, again);
    }
  };
  /**
   * Installs somebody is waiting on, by `requestId`: what keeps a machine from
   * being sent the same install twice while the first is still running, and
   * what tells a `control_result` that it is carrying a tool's status.
   * `newest`: the release an install of a tool CawCo keeps current was sent
   * to reach (tool-releases.ts), which its answer settles for that machine.
   */
  const pendingInstalls: HubContext["pendingInstalls"] = new Map();
  /**
   * Transcript deletes somebody is waiting on, by `requestId`: when the
   * machine says the transcript is gone, the rows that named it go too —
   * otherwise a sleeping row points at a conversation that no longer exists.
   */
  /**
   * The fleet's config to each machine as acknowledged deltas, and what
   * became of each (fleet-sync.ts): what tells a `control_result` that it
   * answers a delta rather than whoever asked.
   */
  const fleetSyncs = new FleetSync({
    lifetime,
    name: (machineId) => machineName(machineId),
    desired: (machineId) => machineFleetItems(machineId),
    generation: (machineId) => db.agentFleetGeneration(machineId),
    keepGeneration: (machineId, generation, fingerprint) =>
      db.setAgentFleetGeneration(machineId, generation, fingerprint),
    send: (machineId, requestId, delta) => {
      const agent = registry.agent(machineId);
      if (!agent) {
        return false;
      }
      // The fleet MCP changes this delta carries, for the sessions there
      // once the machine's converge reports (`keepFleetReport`).
      const riding = mcpChanges.ride(machineId);
      if (riding.size > 0) {
        const sent = fleetMcpRiding.get(machineId) ?? new Map();
        sent.set(delta.generation, riding);
        fleetMcpRiding.set(machineId, sent);
      }
      sendToMachine(agent, {
        verb: "control",
        machineId,
        payload: {
          requestId,
          method: FLEET_DELTA,
          args: [delta],
        } satisfies AddressedControl,
      } satisfies HubEnvelope<"control">);
      welcomeConverge.sent(machineId, delta);
      return true;
    },
    // Online once it answered its welcome: its status is laid again.
    // A sign-in its sessions were yet to answer for as the hub went is read
    // off them now.
    ready: (machineId) => {
      db.markAgentReady(machineId);
      board.machineStatusMoved(machineId);
      connectAsks.look(machineId);
    },
    keep: (machineId, outcome) => {
      db.setAgentFleetSync(machineId, outcome);
    },
    keptItems: (machineId) => db.agentFleetItems(machineId),
    keepItems: (machineId, items) => {
      db.setAgentFleetItems(machineId, items);
    },
  });
  /**
   * The fleet MCP changes each delta to a machine carried, by machine and the
   * delta's generation, until a converge that reached that generation
   * reports (fleet-mcp-changes.ts): two deltas each keep their own, so a
   * report of the first never hands the sessions the second's changes ahead
   * of the files that hold them.
   */
  const fleetMcpRiding = new Map<string, Map<number, RidingChanges>>();
  /**
   * The changes a machine's fleet report lands: the ride of the generation
   * its converge reached, and every earlier ride let go (what they carried
   * that still waits rides the later one). A report read unasked lands none.
   */
  const ridingReported = (
    machineId: string,
    generation: number | null
  ): RidingChanges | undefined => {
    const sent = fleetMcpRiding.get(machineId);
    if (!sent || generation === null) {
      return;
    }
    const reached = generation;
    const riding = sent.get(reached);
    for (const at of [...sent.keys()]) {
      if (at <= reached) {
        sent.delete(at);
      }
    }
    if (sent.size === 0) {
      fleetMcpRiding.delete(machineId);
    }
    return riding;
  };
  /**
   * A socket stopped being its machine's (registry `onAgentLeft`: a newer
   * register replaced it, or it closed): every call waiting on it is held,
   * not failed. It is sent again, under the same id, on the machine's next
   * register (machine-calls.ts `resendHeld`), and the machine runs an id once however
   * often it comes (agent request-record.ts), so a create, an archive, an
   * inputs write or a landing's command that ran answers with what it did.
   * Only a call whose own deadline passes with its machine still away fails,
   * with MACHINE_DISCONNECTED ({@link awaitReply}). A reply that comes on the
   * old socket later is refused, as any frame from it is.
   *
   * Why: every call on a link that dropped failed at once as "Completion is
   * unknown", whatever had ended the link (a network blip, an agent or hub
   * restart), and its caller (a delegate's create, a finish_item's landing)
   * failed with it (2026-10-19).
   */
  registry.onAgentLeft((machineId, socketId) => {
    for (const call of waitingMachines.values()) {
      if (call.socketId === socketId && call.machineId === machineId) {
        call.socketId = undefined;
      }
    }
  });
  db.onCredentialsRevoked((hashes) => {
    for (const machineId of registry.machineIds()) {
      lifetime.fork(
        "revoked credentials",
        askMachine(machineId, CONTROL_FORGET_CREDENTIALS, [hashes]).pipe(
          Effect.tap((answer) =>
            Effect.sync(() => {
              if (answer.kind === "unanswered") {
                console.warn(
                  `[session-identity] ${silentWords(machineId, answer)}, so it did not hear of ${hashes.length} revoked credential(s); it asks again as it registers`
                );
              } else if (!answer.value.ok) {
                console.warn(
                  `[session-identity] ${machineName(machineId)} refused ${hashes.length} revoked credential(s): ${answer.value.error ?? "no reason given"}`
                );
              }
            })
          )
        )
      );
    }
  });
  // The sign-outs that waited for their sessions when the hub went.
  tickLeaves();

  /** A PATCH changes the live harness first; its receipt files the stored mode. Why it did not, as the PATCH answers it. */
  const applyPermissionMode = async (row: InstanceRow, mode: string) => {
    const unfit = sessionModeRefusal(row.id, mode);
    if (unfit) {
      return problem(400, { code: "mode-refused", detail: unfit });
    }
    if (!isOneOf(WIRE_PERMISSION_MODES, mode)) {
      return problem(400, {
        code: "mode-refused",
        detail: spawnWords.modeUnknown(mode),
      });
    }
    const asked = await callAgent(
      row.machineId,
      CONTROL_SET_PERMISSION_MODE,
      [mode],
      undefined,
      row.id
    );
    switch (asked.kind) {
      case "unanswered":
        return asked.reason === "dead"
          ? awayProblem(row.machineId, "Machine is not connected")
          : silentProblem(
              `Machine did not answer within ${secondsOf(asked.after)} s; whether it applied the permission mode is not known`
            );
      case "answered":
        break;
      default:
        throw unreachable(asked);
    }
    const answer = asked.value;
    if (!answer.ok) {
      return problem(502, {
        code: "mode-refused",
        detail: answer.error ?? "Permission mode was refused",
      });
    }
    if (answer.result?.permissionMode !== mode) {
      return problem(502, {
        code: "mode-refused",
        detail: "Harness did not acknowledge the permission mode",
      });
    }
  };

  /**
   * The fleet's stream relay (stream-relay.ts): coturn on a machine with a
   * public address, its secret kept here, its health asked every minute.
   */
  const relayMachines = () =>
    db.namedMachines().map((agent) => {
      // Its capabilities alone: the whole inventory (its fleet, its fleet's
      // items, every harness report) was read and decoded for each machine
      // on every look of the relay's journey, every 2 s, 4.7 s of a 25 s
      // start on a copy of the live database (2026-12-10).
      const capabilities = db.machineCapabilities(agent.machineId);
      // A machine the hub reaches through its own SSH forward is seen at no
      // address of its own: its agent's connection comes from this hub's
      // loopback, and what the registry names it by is the SSH target the
      // person typed, not where the internet reaches a relay on it.
      const seen = sshTunnels.holds(agent.machineId)
        ? undefined
        : registry.address(agent.machineId);
      return {
        machineId: agent.machineId,
        name: machineName(agent.machineId),
        online: registry.agent(agent.machineId) !== undefined,
        ...(capabilities ? { capabilities } : {}),
        ...(seen ? { seen } : {}),
      };
    });
  const streamRelay = createStreamRelay({
    db: db.streamRelay,
    ask: askMachine,
    call: callAgent,
    lifetime,
    machines: relayMachines,
    changed: () => relayJourney.changed(),
    cloudflareToken: () => relayJourney.token(),
    renewed: (expiresAt) =>
      db.streamRelay.journeyUpdate({ certificateEndsAt: expiresAt }),
  });
  /**
   * The stream relay's guided journey (relay-journey.ts): every step
   * computed from its record, the fleet and the relay, and pushed to every
   * dashboard on each change (`stream_relay.journey`). Its tick starts once
   * the hub's own machine is read (below).
   */
  const relayJourney = createRelayJourney({
    db: db.streamRelay,
    relay: streamRelay,
    call: callAgent,
    machines: relayMachines,
    hubMachineId: () => ownMachineIdRead ?? null,
    lifetime,
    publish: (journey) =>
      registry.broadcast({
        verb: "frames",
        machineId: "hub",
        payload: { kind: "stream_relay.journey", journey },
      }),
  });
  /** The names and addresses the hub's own machine answers by: a page on one of them came in by no domain. */
  const hubOwnNames = (): string[] => {
    const host = osHostname().toLowerCase();
    const tailnet = tailnetHttps.state().name?.toLowerCase();
    return [
      "localhost",
      host,
      `${host}.local`,
      ...(tailnet ? [tailnet, tailnet.split(".")[0] ?? tailnet] : []),
      ...Object.values(networkInterfaces())
        .flatMap((addresses) => addresses ?? [])
        .map((one) => one.address.toLowerCase()),
    ];
  };
  /**
   * Every origin this hub's git remote answers at, one per name it answers
   * by ({@link hubOwnNames}, a link-local address with its zone left out),
   * on its own port (RegisterAckPayload.gitOrigins).
   */
  const hubGitOrigins = (): string[] => [
    ...new Set(
      hubOwnNames()
        .filter((name) => !name.includes("%"))
        .map(
          (name) =>
            `http://${name.includes(":") ? `[${name}]` : name}:${HUB_PORT}`
        )
    ),
  ];
  /**
   * This hub's own preview origins (core hub-previews.ts,
   * RegisterAckPayload.previewOrigins): every name it answers by
   * ({@link hubOwnNames}) and the host its dashboard's links name, on its
   * preview range, and host mode's domain. A workspace's relay dials these
   * from its host, past the boundary's refusal of the owner's network.
   */
  /** The machines whose agent's last register said its workspaces' relays reach {@link hubPreviewOrigins}. */
  const relayingPreviews = new Set<string>();
  const hubPreviewOrigins = (): HubPreviewOrigins => ({
    names: [
      ...new Set(
        [
          ...hubOwnNames(),
          new URL(dashboardUrl(registry)).hostname.replace(IPV6_BRACKETS, ""),
        ]
          .filter((name) => !name.includes("%"))
          .map((name) => name.toLowerCase())
      ),
    ],
    ports: PREVIEW_PORTS,
    domain: previewListeners.domain(),
  });
  /** Who asks of the relay's journey: the paired device (a browser's own key on a trusted hub), where from, and through what domain. */
  const relayAsker = (request: Request, socket: string | null) => {
    const caller = hubAuth.callerOf(request, socket);
    const agent = request.headers.get("user-agent");
    const domain = domainOf(request.headers, hubOwnNames());
    return {
      device:
        caller.kind === "owner" && caller.device
          ? caller.device
          : { id: browserKey(agent), name: browserName(agent) },
      address: clientAddressOf((name) => request.headers.get(name), socket),
      domain,
    };
  };

  // Artifacts (Projects spec §5.10): one Yjs doc each, synced on the preview
  // listener; the person's Send tells the session to read their picks, and
  // carries their marks to it (artifacts/).
  /**
   * Needs you's artifacts (artifacts/lane.ts): every dashboard hears them as
   * an `artifact.needs` frame, and one that leaves the lane takes its push
   * down.
   */
  const artifactLane = createArtifactLane({
    changing: () => changing.list(),
    lifetime,
    read: () => artifacts.needs(),
    sessionMoved: (id, was) => artifacts.readsOtherwise(id, was),
    artifactMoved: (id, last) => artifacts.laneMoved(id, last),
    broadcast: (frame) => {
      registry.broadcast({ verb: "frames", machineId: "hub", payload: frame });
    },
    left: (id) => {
      notifications.clear([artifactCollapseId(id)], "settled");
    },
  });
  // The lane holds its read until something it is read from moves: an
  // artifact's row is one of them, whoever writes it.
  db.onArtifactsWritten(() => artifactLane.moved());
  // Each turn's word of the project's open questions to the person.
  const openAsks = createOpenAsks({
    answerWait: (instanceId) => waitsOnAnswer(instanceId),
    changing: changing.ofAsker,
    db,
    needs: () => artifactLane.now().needs,
    parkedOn: () => pending.list().flatMap((ask) => ask.instanceId ?? []),
  });
  // The tasks waiting on the person by themselves (needs-rows.ts).
  const needsRows = createNeedsRows({
    db,
    // The project's tasks are made further down; read when asked.
    tasks: {
      listAsking: (projectId, field, asks) =>
        tasks.listAsking(projectId, field, asks),
    },
  });
  const artifactDocs = createArtifactDocs({
    db: db.artifacts,
    lifetime,
    wroteLast: (id) => artifacts.wroteLast(id),
    // What waits on the person in it may have moved: Needs you reads it
    // again when its item or notice reads otherwise (lane.ts).
    // The person's own change: what of it the session hasn't heard goes once quiet.
    updated: (id, by) => {
      artifactLane.artifactMoved(id);
      if (by === "person") {
        artifacts.personMarked(id);
        // His reply on a pin that asked him answers it; his resolve dismisses it.
        artifacts.pinThreadsMoved(id);
      }
      // Every question answered, what he wrote goes by itself.
      artifacts.answersMoved(id, by);
      // A task or a plan step waiting on a card or pin of it may settle now.
      waitPageMoved(id);
    },
    // A pick or a note on a project's page moves its Decisions tab, and,
    // once quiet, its record when the page is decided. A card he picks
    // himself is taken back from the member in Decision rules it went to
    // (settling.ts `personWrote`).
    changed: (id, keys, by) => {
      if (by === "person") {
        settling.personWrote(id, keys);
      }
      const row = db.artifacts.get(id);
      if (row && isDecisionPage(row) && row.projectId) {
        decisionsChanged(row.projectId);
        recordFollows(row.projectId, row.name);
      }
      // A direction picked on a design graph, or a card picked or noted on
      // a decision page, answers what its session parks in its composer
      // (core parked.ts): every screen listing its questions and picks reads
      // them again, so the composer folds and the transcript's record stands
      // wherever it was picked.
      if (
        row &&
        ((row.kind === "component" && keys.includes("picked")) ||
          isDecisionPage(row))
      ) {
        questionsTold(id);
      }
    },
  });
  /**
   * Every screen listing a session's questions and parked picks reads them
   * again (core `QuestionsMovedFrame`) once artifact `artifactId`'s picks
   * moved: a burst of writes (a note typed) is told once per
   * {@link QUESTIONS_TOLD_MS}.
   */
  const QUESTIONS_TOLD_MS = 400;
  const questionsTelling = new Set<string>();
  function questionsTold(artifactId: string): void {
    if (questionsTelling.has(artifactId)) {
      return;
    }
    questionsTelling.add(artifactId);
    lifetime.after("questions told", QUESTIONS_TOLD_MS, () => {
      questionsTelling.delete(artifactId);
      registry.broadcast({
        verb: "frames",
        machineId: "hub",
        payload: { kind: "questions.moved", artifactId },
      });
    });
  }
  // Pages' own stores (artifacts/page-stores.ts), joined on their origins.
  const pageStores = Context.get(services, PageStores);

  /**
   * What `discard_workspace` answers past its carry: the artifacts the
   * workspace's sessions still hold in their panels, each by its link and
   * id, and who removes them now. Empty when they hold none.
   */
  const leftoverWords = (workspaceId: string, from: string): string => {
    const sessions = db
      .getInstancesByIds([
        ...new Set(
          db
            .workItemsIn(workspaceId)
            .flatMap((item) =>
              item.instanceId && item.instanceId !== from
                ? [item.instanceId]
                : []
            )
        ),
      ])
      .flatMap((session) =>
        db.artifacts.ofInstance(session.id).map((row) => ({ row, session }))
      );
    if (sessions.length === 0) {
      return "";
    }
    const listed = sessions
      .map(
        ({ row }) =>
          `${artifactLink(row.id, row.title)} (${row.kind} ${shortId(row.id)})`
      )
      .join(", ");
    const now = sessions.every(
      ({ session }) => itemEnded(session) || stranded(session)
    );
    return ` Its delegates left ${sessions.length === 1 ? "this artifact" : `these ${sessions.length} artifacts`} in the person's panel: ${listed}. ${now ? artifactToolWords.leftoverEnded : artifactToolWords.leftoverLive}`;
  };
  /** The machines online now, as the hub's registry holds them (Decision rules). */
  const machinesOnline = () =>
    db.namedMachines().filter((machine) => registry.agent(machine.machineId));
  /**
   * The models `harness` offers on `machineIds`, as the dashboard's picker
   * reads them (models.svelte.ts): Claude's and Antigravity's from the
   * catalog of each account of theirs signed in there (their machines report
   * none: the catalog is each account's, HarnessReport.models), every other
   * harness's from the machines' own reports.
   */
  const harnessModels = (
    harness: HarnessKind,
    machineIds: ReadonlySet<string>
  ): ModelInfo[] => {
    if (traitsOf(harness).modelCatalog !== "account") {
      return [...db.harnessesOn([...machineIds]).values()]
        .flat()
        .filter((report) => report.harness === harness)
        .flatMap((report) => report.models ?? []);
    }
    const signedIn = new Set(
      db.accounts
        .signins()
        .filter(
          (signin) =>
            signin.state === "signed-in" &&
            machineIds.has(signin.machineId) &&
            listsCatalogOf(
              harness,
              db.accounts.get(signin.accountId)?.provider ?? ""
            )
        )
        .map((signin) => signin.accountId)
    );
    return db.accounts
      .catalogs()
      .filter((catalog) => signedIn.has(catalog.accountId))
      .flatMap((catalog) => catalog.models);
  };
  /** Each harness on an online machine where a start of it can run (installed, and signed in where each account signs it in itself), with the models it offers there (Decision rules' setup). */
  const harnessOffers = (): HarnessOffer[] => {
    const fleet = db.namedMachines();
    const online = machinesOnline();
    const reported = db.harnessesOn(online.map((machine) => machine.machineId));
    return HARNESSES.map((harness) => {
      const reports = online.flatMap((machine) =>
        (reported.get(machine.machineId) ?? [])
          .filter(
            (report) =>
              report.harness === harness &&
              report.installed &&
              !unsignedHarness(machine.machineId, harness)
          )
          .map((report) => ({ machine, report }))
      );
      const models = namedModels(
        harnessModels(
          harness,
          new Set(reports.map(({ machine }) => machine.machineId))
        )
      ).map(({ row, name }) => ({
        id: row.value,
        name,
        default: row.value === "default",
      }));
      return {
        id: harness,
        name: harnessName(harness),
        machines: [
          ...new Set(
            reports.map(({ machine }) =>
              machineCalled(machine.machineId, fleet)
            )
          ),
        ],
        models,
      };
    });
  };
  /** A model's name as the hub names it in its harness's list on any machine (@cawco/core/model-names); its id when none lists or runs it. */
  const modelNamed = (named: string, model: string): string => {
    const harness = harnessNamed(named);
    const offered = harness
      ? harnessModels(
          harness,
          new Set(db.namedMachines().map((machine) => machine.machineId))
        )
      : [];
    return modelNameIn(offered, model) ?? model;
  };
  /** A harness's name as a decider's "can't run" line says it; its id when it names none. */
  const deciderHarnessName = (harness: string): string => {
    const named = harnessNamed(harness);
    return named ? harnessName(named) : harness;
  };
  /** Whether a harness is installed and signed in on a machine that is online: a decider on it can run. */
  const deciderHarnessOnline = (harness: string): boolean =>
    [
      ...db
        .harnessesOn(machinesOnline().map((machine) => machine.machineId))
        .entries(),
    ].some(([machineId, reports]) =>
      reports.some(
        (report) =>
          report.harness === harness &&
          report.installed &&
          !unsignedHarness(machineId, harness)
      )
    );
  // Decision rules (settling.ts): each card sent to its member and said to its
  // writer: a run started under it the way dispatch starts an attempt, or a
  // warm session of the member handed the cards, or Caw's conversation; a
  // card whose member can't be reached comes to the person, signed.
  const settling = createSettling({
    db: db.decides,
    instance: (id) => db.getInstancesByIds([id])[0],
    start: (request) => workItems.start(request),
    // An ended item runs again once its session reads what it was handed.
    live: (id) => {
      const item = db.workItem(id);
      return !!item && (isLive(item.state) || awaitsSend(item.instanceId));
    },
    delegateType: (name) => db.delegateTypes.get(name),
    harnessName: deciderHarnessName,
    harnessOnline: deciderHarnessOnline,
    modelName: modelNamed,
    handoff: (from, to, message) => delegationMcp.handoffAs(from, to, message),
    warm: (id) => {
      const [row] = db.getInstancesByIds([id]);
      if (!row || row.status === "discarded") {
        return false;
      }
      const state = followupState(row);
      return !provenCold(row, state);
    },
    pageCards: (artifactId, cards) => artifacts.pageCards(artifactId, cards),
    project: (id) => {
      const project = db.project(id);
      if (!project) {
        return;
      }
      const { harness, model } = cawRunsOn(project);
      return { ...project, cawHarness: harness, cawModel: model };
    },
    trigger: (projectId, event) => triggers.route(projectId, event),
    heard: (decided) => push.decided(decided),
    seen: (artifactId, card) => push.decidedSeen(artifactId, card),
    // Finished work takes it ({@link tellOfAsk}): a member handed new cards
    // has its item over until it reads them.
    note: (id, text, line) => tellOfAsk(id, text, { line, quiet: true }),
    stop: (id, why) => {
      treeStops.stop(id, { kind: "hub", why });
    },
  });
  /** Which stages each machine holds now, as it said (machine-stages.ts). */
  const machineStages = createMachineStages({
    connected: (machineId) => !!registry.agent(machineId),
    lifetime,
    settle: (tree) => artifacts.stagesOver(tree),
    trees: db.stageTrees,
  });
  /**
   * Whether a session is over for good: discarded, stranded, or refused any
   * input for good (its conversation gone, its item closed or superseded,
   * its workspace archived); never a machine away or a sign-in to make.
   * The input is the person's Send on its page, which finished work still
   * takes, unless `name` says whose word of the hub's it is.
   * Its asks leave Needs you (artifacts deps `finished`, rule 4), and the
   * held work it started goes to a carry (workspaces.ts `starterGone`).
   */
  const overForGood = (
    instance: InstanceRow,
    name: string = ARTIFACT_ORIGIN
  ): boolean => {
    if (instance.status === "discarded" || stranded(instance)) {
      return true;
    }
    const refused = inputRefusal(instance.id, {
      kind: "system",
      name,
    });
    const kind = refused?.refusal?.kind;
    return (
      !!refused?.gone ||
      kind === "item-closed" ||
      kind === "item-superseded" ||
      kind === "workspace-archived"
    );
  };
  /** Cold as handoff's check finds it: what it left, its project takes up. */
  const coldNow = (instance: InstanceRow): boolean => {
    const [row] = db.getInstancesByIds([instance.id]);
    if (!row) {
      return false;
    }
    const state = followupState(row);
    return provenCold(row, state);
  };
  /**
   * The projects a session leads: Caw answers the pins of his project's
   * sessions whose writer ended, and reads every page and all the work of
   * his project (decisions.ts, reach.ts).
   */
  const ledProjects = (instance: InstanceRow): string[] => [
    ...db
      .listProjects()
      .filter((project) => project.conversationInstanceId === instance.id)
      .map((project) => project.id),
    // A fresh session for a trigger (triggers.ts) reads its project's
    // pages; an attempt under its task is no such session.
    ...(instance.projectId &&
    instance.workItemId &&
    isThingParent(instance.parentInstanceId) &&
    !db.workItem(instance.workItemId)?.taskId
      ? [instance.projectId]
      : []),
  ];
  // Who may reach what another session works on (reach.ts), and where a
  // handle's work is (places.ts).
  const reach = createReach({
    above: (instance) => answerersOf(db, instance),
    cold: coldNow,
    grants: db.reachGrants,
    instance: (id) => db.getInstancesByIds([id])[0],
    instances: (ids) => db.getInstancesByIds(ids),
    itemEnded,
    ledProjects,
    stranded,
    under: (instance) => sessionsUnder(db, instance.id),
  });
  /**
   * The sessions working in tree `tree` now, whom a write the hub made
   * there is owed to (work-items.ts `writtenFor`): a clone workspace's
   * items' sessions; a place's, each session not ended that works in its
   * folder outside any workspace; none in a design folder, which the hub
   * alone writes.
   */
  const workersAt = (tree: string): InstanceRow[] => {
    switch (workspaceIdKindOf(tree)) {
      case "clone":
        return db.getInstancesByIds(
          db.workItemsIn(tree).map((item) => item.instanceId)
        );
      case "place":
        return db
          .listInstances()
          .filter(
            (one) =>
              !ENDED_STATUSES.has(one.status) &&
              stagePlaceRef(one).id === tree &&
              !workItems.workspaceOf(one)
          );
      case "design":
      case undefined:
        return [];
    }
  };
  // What reads files off a machine as a reader there reads them (design-files.ts).
  const machineFiles = createDesignFiles({
    call: (machineId, method, args) => callMachine(machineId, method, args),
    workspaceOf: (row) => workItems.workspaceOf(row),
  });
  const places = createPlaces({
    artifact: (id) => db.artifacts.get(id),
    artifactsNamed: (idOrPrefix) => db.artifacts.named(idOrPrefix),
    grants: db.reachGrants,
    instance: (id) => db.getInstancesByIds([id])[0],
    instancesByPrefix: (prefix) =>
      db.getInstancesByIds(db.find.idsByPrefix(prefix)),
    machines: () => db.namedMachines(),
    nameable: (caller) => artifacts.nameable(caller),
    hostPlaceOf: (workspace) =>
      isHostFolder(workspace)
        ? placeRefOf(workspace.machineId, workspace.path).id
        : undefined,
    openedIn: (workspace) => workItems.openedIn(workspace),
    ownWorkspace: (session) => workItems.workspaceOf(session)?.id,
    placeIdOf: (session) => stagePlaceRef(session).id,
    placeSession: (id) => {
      const kept = db.stagePlaces.get(id);
      const named = kept && db.getInstancesByIds([kept.namedBy])[0];
      return (
        named ??
        db
          .listInstances()
          .find(
            (one) => stagePlaceRef(one).id === id && !workItems.workspaceOf(one)
          )
      );
    },
    reach,
    workItemsIn: (workspaceId) => db.workItemsIn(workspaceId),
    workItemsNamed: (idOrPrefix) => db.workItemsNamed(idOrPrefix),
    workspacesNamed: (idOrPrefix) => db.workspacesNamed(idOrPrefix),
  });
  // A parent's grants of reach to its delegates, their asks for it, and
  // who may message whom (reach-calls.ts).
  const reachCalls = createReachCalls({
    askParent,
    itemEnded,
    db,
    deliverSend: (envelope) => deliverSend(envelope),
    parentOf: (delegate) => delegateAskParent(delegate, { unknown: true }),
    places,
    publishDelegateEvent: (machineId, event) =>
      publishDelegateEvent(machineId, event),
    reach,
    takenBack: (grantee, things) => {
      for (const { artifactId, id } of db.previewPasses.ofSession(grantee.id)) {
        const row =
          artifactId === null ? undefined : db.artifacts.get(artifactId);
        if (
          row &&
          artifactReachable(row).keys.some((key) => things.has(key)) &&
          !artifacts.reads(grantee.id, row.id)
        ) {
          db.previewPasses.revoke({ id });
        }
      }
    },
    under: (session) => sessionsUnder(db, session.id),
  });
  // Design graphs built for the views that only show them, kept by the hub and served by its preview server (stage-builds.ts).
  const stageBuilds = createStageBuilds({
    // A look never brings a retired workspace back: its last build stands, as for a machine away. Nor is one kept for a walk between a build's stories, which nobody waits on.
    build: async (at, ask) => {
      const asked = () => onStandingStage(at, STAGE_BUILD, (ref) => [ref, ask]);
      const staged = await (ask.look || ask.steady
        ? asked()
        : workItems.whileBuilt(at, asked));
      if (staged === "gone") {
        return { gone: "Its workspace retired." };
      }
      return staged instanceof ElysiaStatus
        ? { refused: staged.response.detail }
        : staged.result;
    },
    files: async (at, ask) => {
      const staged = await onStandingStage(at, STAGE_BUILD_FILES, (ref) => [
        ref,
        ask,
      ]);
      if (staged === "gone") {
        return { refused: "Its workspace retired." };
      }
      return staged instanceof ElysiaStatus
        ? { refused: staged.response.detail }
        : staged.result;
    },
    drop: async (at, ask) => {
      const staged = await onStandingStage(at, STAGE_BUILD_DROP, (ref) => [
        ref,
        ask,
      ]);
      if (staged === "gone") {
        return { dropped: false };
      }
      return staged instanceof ElysiaStatus
        ? { refused: staged.response.detail }
        : staged.result;
    },
    failing: (id, why) => artifacts.designFailing(id, why),
    threw: (report) => artifacts.pageFault(report),
    stands: (id, files, edited) => artifacts.designStands(id, files, edited),
    graphed: (id, key) => {
      artifacts.designGraphed(id, key);
      // Each panel that shows it says the build it opens on, as its doc does.
      for (const [instanceId, target] of previewTargets) {
        if (target.artifact.id === id) {
          publishPreview(instanceId, "open", target);
        }
      }
      // As does each tab of its own.
      artifactSessions.moved({ kind: "shown" });
    },
    lifetime,
    // Its build moved: the decision pages showing it take their media again.
    moved: (id) => {
      const row = db.artifacts.get(id);
      if (row) {
        artifacts.versionMoved(row);
        artifacts.designBuilt(id);
      }
    },
    row: (id) => db.artifacts.get(id),
    shown: () => artifacts.builtShown(),
  });
  /** Session's send `uuid` has the person's Send of `artifact`: a setup page's is the approval of the delegate types that session writes from it (caw.ts `setupSent`). */
  const setupRead = (artifact: ArtifactRow, uuid: string): void => {
    if (artifact.projectId && isSetupPage(artifact)) {
      caw.setupSent(artifact.projectId, uuid);
    }
  };
  const artifacts: Artifacts = createArtifacts({
    decides: {
      routed: (asker, row, page) => settling.routed(asker, row, page),
      withdrawn: (artifactId, card, withdrawal) =>
        settling.withdrawn(artifactId, card, withdrawal),
      pageDeleted: (page, by) => settling.pageDeleted(page, by),
      gonePages: () => db.decides.gonePages(),
      settler: (settler, row, card, reading) =>
        settling.settler(settler, row, card, reading),
      settled: (row, card, member, answer) =>
        settling.settled(row, card, member, answer),
      cited: (row, card) => settling.personWrote(row.id, [card.id]),
      routedOff: (artifactId) =>
        new Set(
          db.decides
            .settlings(artifactId)
            .filter((one) => one.route !== BUILT_IN.you.id)
            .map((one) => one.card)
        ),
    },
    personSaidBy: (ref) => db.personSaidBy(ref),
    // The panel closes at once; what it showed is still served on its own
    // origin, for its tab and its decision cards.
    close: (instanceId) => {
      closePreview(instanceId);
    },
    db: db.artifacts,
    docs: artifactDocs,
    lifetime,
    root: ARTIFACTS_ROOT,
    // Your picks on a session's own page reach that session as the page's
    // word for its tools to read (artifact_read), never as your message:
    // A session's decision page is its own to read, never a transcript line.
    // A page whose session has ended is a trigger on it (triggers.ts),
    // told it is its now.
    signal: async (to, artifact, responses) => {
      let heard: SendHeard;
      if ("session" in to) {
        const told = await signalResponses(to.session, artifact, responses);
        if (!told.ok) {
          return problem(409, { code: "page-unheard", detail: told.reason });
        }
        setupRead(artifact, told.send);
        heard = told.held ? { held: "machine" } : { by: to.session.id };
      } else {
        const routed = await triggers.route(to.route.projectId, {
          ...notesDelta(to.route.text, responses.notes(responses.since)),
          kind: "person-request",
          thing: {
            kind: "artifact",
            id: artifact.id,
            name: `the ${artifact.kind} ${artifactLink(artifact.id, artifact.title || artifact.name)}`,
          },
          what: to.route.what,
          who: "you",
          ...(artifact.instanceId
            ? {
                own: {
                  kind: "answers",
                  since: responses.since,
                  to: artifact.instanceId,
                },
              }
            : {}),
        });
        if (routed.to === "lost" || routed.to === "kept") {
          return problem(409, { code: "page-unheard", detail: routed.why });
        }
        heard =
          routed.to === "held"
            ? { held: routed.cause }
            : { by: routed.instanceId };
      }
      return heard;
    },
    // Your pins, replies, resolves and ink go on your Send, with your note.
    // The person's answers the hub sends itself go where his marks go.
    answersTo: (writer, artifact) => {
      const taker = takerOf(writer, artifact);
      switch (taker.to) {
        case "writer":
          return { session: taker.session };
        case "route":
          return {
            route: {
              projectId: taker.projectId,
              text: noticeWords.answeredPageYours(
                artifact.title,
                artifact.id,
                writer ? sessionName(writer) : null,
                taker.why
              ),
              what: noticeWords.answeredPageTrigger,
            },
          };
        case "none":
          return { nobody: noticeWords.pageNobody(taker.why) };
        default:
          return unhandled("artifact taker", taker);
      }
    },
    deletedWaiting: (instanceId, id, standing) =>
      awaySends.deleted(instanceId, id, standing),
    deliverMarks: (instance, artifact, delivery) =>
      deliverArtifactMarks(instance, artifact, delivery),
    // A session's artifacts go to the session it reports to, unopened.
    artifactsTo,
    // A delegate's artifact handed to its parent unopened: the parent hears it once.
    handedUp: (parent, maker, artifact, next) =>
      handArtifactUp(parent, maker, artifact, next),
    instance: (id) => db.getInstancesByIds([id])[0],
    instances: (ids) => db.getInstancesByIds(ids),
    // The taker's own rule (artifacts/taker.ts): ended, or a send refused.
    ended: (instance) => !!takesNoInput(instance, artifactRefusal),
    finished: (instance) => overForGood(instance),
    acknowledged: () => noticesSeen.ids(),
    changing,
    needsMoved: () => artifactLane.moved(),
    previewsMoved: (ids) => previewsMoved(ids),
    unavailable: (row) => previewUnavailable(row),
    questionsMoved: (artifactId) =>
      registry.broadcast({
        verb: "frames",
        machineId: "hub",
        payload: { kind: "questions.moved", artifactId },
      }),
    // A reply on a pin that needs his choice is its session's question.
    pinQuestion: (asker, asked) => hubAsks.pinQuestion(asker, asked),
    questionUnread: (asker, questions) => askShown.unread(asker, questions),
    // A question on elements of an artifact's screen is the person's alone.
    elementQuestion: (asker, asked) => hubAsks.elementQuestion(asker, asked),
    pinAnswered: (askId, by) => hubAsks.pinAnswered(askId, by),
    // A look at the artifact takes its push down.
    looked: (id) => {
      notifications.clear([artifactCollapseId(id)], "look");
    },
    steps: (instanceId) => plans.steps(instanceId),
    setUp: (projectId) => isSetUp(db.project(projectId)),
    stepAt: (instanceId, thing, kept) => plans.stepAt(instanceId, thing, kept),
    stranded,
    itemEnded,
    itemLive,
    cold: coldNow,
    ledProjects,
    // A line of sessions reads its sessions' artifacts (delegation-tree.ts).
    line: (instance) => lineSessions(db, instance),
    under: (instance) => sessionsUnder(db, instance.id),
    reach,
    places,
    placeWhere,
    writtenFor: (tree, file, by, holder) =>
      workItems.writtenFor(workersAt(tree), file, by, holder),
    machines: () => db.namedMachines(),
    machineHome: (machineId) => db.machineHome(machineId),
    hubMachine: () => ownMachineIdRead,
    // A page is the hub's: its target names no machine.
    open: async (artifact, panel = artifact.instanceId, again = false) => {
      if (panel === null) {
        return {
          ok: false,
          error: `No session holds ${artifact.name} now: it is its project's page.`,
          stop: { kind: "closed" },
        };
      }
      const opened = await openPreview(panel, artifact, again);
      if (!opened.ok) {
        return opened;
      }
      return { ok: true, revision: opened.frame.revision };
    },
    page: buildArtifactPage,
    afterLinks: (projectId, name, cards) =>
      decisions.linksOf(projectId, name, cards),
    keepPage,
    dropPage,
    sending: async (to, artifact, page) => {
      // A step of the session's plan that waited on a card of this page
      // ends with its Send, which carries the news (step-waits.ts).
      if ("session" in to) {
        stepWaitsPort.now()?.pageSent(to.session.id, artifact.id);
      }
      const { projectId } = artifact;
      if (!projectId) {
        return;
      }
      // His Send of a project's decision page decides it: its record and log are written from these picks.
      if (isDecisionPage(artifact)) {
        const decided = await decisions.decide(
          projectId,
          artifact.name,
          artifact.id
        );
        if (decided) {
          return decided;
        }
      }
      // A project's setup page: its picks applied before whoever hears it
      // reads them (setup.ts `setupPicksOf`).
      return await applySetupPicks(projectId, setupPicksOf(artifact, page));
    },
    showing: (instanceId) => previewTargets.get(instanceId)?.artifact.id,
    followed: (instanceId) => streams.followerCount(instanceId) > 0,
    unfollowed: (instanceId, then) => streams.unfollowed(instanceId, then),
    listing: (instance) => browsers.listed(instance),
    // The same open, its list without what went: no pane reloads.
    relist: (instanceId) => {
      const target = previewTargets.get(instanceId);
      if (target) {
        // Its ask as the row holds it now: an artifact_update may have changed it.
        const row = db.artifacts.get(target.artifact.id);
        const now = row ? { ...target, artifact: shownArtifact(row) } : target;
        previewTargets.set(instanceId, now);
        publishPreview(instanceId, "open", now);
      }
    },
    browse: (instance, row, handed) => browseAt(instance, row, handed),
    picture: (instance, row, drawn, signal) =>
      pictureOf(instance, row, drawn, signal),
    findOn: (instance, row, elements, signal) =>
      findOn(instance, row, elements, signal),
    keepPicture: (instance, path, png) => keepPicture(instance, path, png),
    // A Linux workspace dials out through srt, which refuses the owner's own
    // network and its machine's own addresses (core boundary-reach.ts),
    // but for this hub's own preview origins, which its relay dials from the
    // host when its agent says so (agent proxy-relay.ts); a Mac's Seatbelt
    // boundary dials as its host does.
    workspaceReach: async (url, machineId) => {
      const machine = db.machineFactsOf(machineId);
      if (!machine?.os.startsWith("linux")) {
        return null;
      }
      const at = new URL(url);
      const port = Number(at.port) || (at.protocol === "https:" ? 443 : 80);
      if (
        relayingPreviews.has(machineId) &&
        isHubPreview(
          originsFor(hubPreviewOrigins(), await isHubMachine(machineId)),
          at.hostname,
          port
        )
      ) {
        return null;
      }
      return await workspaceReach(
        url,
        db
          .machineInventory(machineId)
          ?.machineCapabilities?.items.find(
            (item) => item.id === "public-address"
          )?.addresses ?? []
      );
    },
    previewAddress: (instanceId) => previewListeners.address(instanceId),
    ownWorkspace: (instance) => workItems.workspaceOf(instance)?.id,
    placeFor,
    workspaces: (needle) => db.workspacesNamed(needle),
    // A sheet runs on its workspace's stage, on that workspace's machine.
    stage: async (at, file, files, opening) => {
      await checkoutMocks.beforeStage(at);
      const staged = await onStage(at, STAGE_ENSURE, (ref) => [
        ref,
        files ? { file, files, opening } : file,
      ]);
      if (staged instanceof ElysiaStatus) {
        return staged;
      }
      const { machineId, workspace, result } = staged;
      return { machineId, workspace, opened: result };
    },
    // A design system round asked of a design graph in a chat; its verdict reaches the asker.
    verify: (requester, artifact) => designVerify.ask(requester, artifact),
    // A design folder runs on the hub's machine, over its folder under the artifacts root.
    design: async (tree, files, moved) => {
      const staged = await onStage(tree, STAGE_DESIGN, (ref) => [
        ref,
        moved ? { files, moved } : { files },
      ]);
      return staged instanceof ElysiaStatus
        ? staged
        : { machineId: staged.machineId, opened: staged.result };
    },
    dropDesign: (tree) => {
      const machineId = ownMachineIdRead;
      // Its stage ends with it and says nothing more: forgotten here now.
      machineStages.forget(tree);
      if (machineId) {
        lifetime.fork(
          "design let go",
          askMachine(machineId, STAGE_UNPIN, [tree])
        );
      }
    },
    folderFiles: machineFiles.folder,
    // A design graph drawn by its workspace's daemon in the machine's own Chromium.
    stageRender: async (at, ask, signal) => {
      const staged = await onStage(at, STAGE_RENDER, (ref) => [ref, ask], {
        caller: "a design graph's render",
        signal,
      });
      return staged instanceof ElysiaStatus ? staged : staged.result;
    },
    stageWrite: async (at, write) => {
      const staged = await onStage(at, STAGE_WRITE, (ref) => [ref, write]);
      return staged instanceof ElysiaStatus ? staged : staged.result;
    },
    // A clicked element traced for Tune by its workspace's stage.
    stageTune: async (at, dir, ask) => {
      const staged = await onStage(at, STAGE_TUNE, (ref) => [ref, dir, ask]);
      return staged instanceof ElysiaStatus ? staged : staged.result;
    },
    // A served preview's page as its author has it, drawn on its workspace's own server.
    servedPicture: async (at, ask, signal) => {
      const staged = await onStage(at, STAGE_PICTURE, (ref) => [ref, ask], {
        caller: "a served preview's picture",
        signal,
      });
      return staged instanceof ElysiaStatus ? staged : staged.result;
    },
    ensureBuild: (id, why) => {
      lifetime.fork(
        "stage build made current",
        Effect.promise(() => stageBuilds.changed(id, why))
      );
    },
    turnedBuild: (id, wanted) => {
      lifetime.fork(
        "a turn's designs built",
        Effect.promise(() =>
          stageBuilds.turned(id, "its session's turn ended", wanted)
        )
      );
    },
    builtForOpen: (id) => builtForOpen(id),
    builtMedia: (id) => stageBuilds.media(id),
    builtSheets: (id) => stageBuilds.sheets(id),
    buildStanding: (id, why, view) => stageBuilds.standing(id, why, view),
    buildShows: (id, view) => stageBuilds.shows(id, view),
    removeBuild: (row) => stageBuilds.remove(row),
    removed: () => soon(() => artifactSessions.moved({ kind: "shown" })),
    lookBuild: (id, why) => stageBuilds.looked(id, why),
    // A waiting design graph's stage kept up; the machine answers before the warm-up runs.
    warmStage: async (at, warm) => {
      const staged = await onStage(at, STAGE_WARM, (ref) => [ref, warm]);
      return staged instanceof ElysiaStatus ? staged : undefined;
    },
    stageLive: machineStages.live,
    stageHeld: machineStages.holds,
    stageComponents: async (at, ask) => {
      const staged = await onStage(at, STAGE_COMPONENTS, (ref) => [ref, ask]);
      return staged instanceof ElysiaStatus ? staged : staged.result;
    },
    unlandedOn: createUnlandedWork({
      db,
      machineName,
      read: (machineId, dirs, files, signal) =>
        machineCalls.readStoppable(
          machineId,
          CONTROL_FOLDER_WORK,
          [dirs, files],
          {
            caller: "the unlanded work on a component",
            signal,
            whileAway: "answer",
          }
        ),
    }),
    // A preview handed up, loaded once on its own origin as its parent will
    // open it: its listener is the one that origin keeps.
    reachable: (row) => previewService.reachable(row),
    // A canvas no person's screen shows, drawn headless by the hub machine's
    // daemon on the canvas's own origin, which answers there on loopback,
    // entered with a ticket of its own (`mintPictureTicket`), as every port is
    // locked and its session may have ended.
    screen: async (artifact, sync) => {
      const machineId = await ownMachineId;
      if (!registry.agent(machineId)) {
        return awayProblem(
          machineId,
          `The canvas ${artifact.name} wasn't drawn: no CawCo daemon runs on the hub's machine to open it unseen. Start one there, then call again.`
        );
      }
      const owner = artifact.instanceId;
      const local = previewListeners.local(owner);
      if (local instanceof ElysiaStatus) {
        return local;
      }
      const token = crypto.randomUUID();
      const place = `/__cawco/canvas/${artifact.id}/`;
      const entry = mintPictureTicket(owner, place, [owner]);
      const open = {
        canvas: { id: artifact.id, name: artifact.name, sync },
        token,
        url: previewEnterUrl(local, entry.ticket, place),
      };
      const passGone = () => db.previewPasses.revoke({ id: entry.pass });
      const asked = await callAgent(machineId, CANVAS_SCREEN_OPEN, [open]);
      if (asked.kind === "unanswered" || !asked.value.ok) {
        passGone();
      }
      switch (asked.kind) {
        case "unanswered":
          if (asked.reason !== "dead") {
            // It may still open after this gave up: told to close.
            lifetime.fork(
              "late canvas screen close",
              askMachine(machineId, CANVAS_SCREEN_CLOSE, [{ token }])
            );
          }
          return asked.reason === "dead"
            ? awayProblem(
                machineId,
                `The canvas ${artifact.name} wasn't drawn: the hub's machine didn't open it (its daemon isn't connected).`
              )
            : silentProblem(
                `The canvas ${artifact.name} wasn't drawn: the hub's machine didn't open it within ${secondsOf(asked.after)} s.`
              );
        case "answered":
          break;
        default:
          throw unreachable(asked);
      }
      if (!asked.value.ok) {
        return problem(502, {
          code: "artifact-screen-unopened",
          detail: `The canvas ${artifact.name} wasn't drawn: ${asked.value.error ?? "the hub's machine couldn't open it."}`,
        });
      }
      return {
        // The same open again holds the page on (agent canvas-screen.ts).
        hold: () => {
          lifetime.fork(
            "canvas screen hold",
            askMachine(machineId, CANVAS_SCREEN_OPEN, [open])
          );
        },
        release: () => {
          lifetime.fork(
            "canvas screen close",
            askMachine(machineId, CANVAS_SCREEN_CLOSE, [{ token }])
          );
          passGone();
        },
      };
    },
    // A preview's server, run and kept up in its workspace or place on that tree's machine: the one the person is served.
    serve: async (at, serve) => {
      const staged = await onStage(at, STAGE_SERVE, (ref) => [ref, serve]);
      return staged instanceof ElysiaStatus ? staged : staged.result;
    },
    stopServed: async (machineId, { port, workspace }) => {
      // It ends and says nothing more: forgotten here now, so it holds its tree no longer.
      machineStages.forgetServer(workspace, port);
      const asked = await callAgent(machineId, STAGE_SERVE_STOP, [
        workspace,
        port,
      ]);
      return asked.kind === "answered" && asked.value.ok
        ? asked.value.result
        : undefined;
    },
    keepPins: (machineId, pins) => {
      lifetime.fork(
        "pins kept",
        askMachine(machineId, STAGE_PINS, [pins]).pipe(
          Effect.tap((asked) =>
            Effect.sync(() => {
              if (
                asked.kind === "answered" &&
                asked.value.ok &&
                asked.value.result > 0
              ) {
                console.info(
                  `[artifacts] ${machineId}: ${asked.value.result} pin(s) whose files the hub keeps let go`
                );
              }
            })
          )
        )
      );
    },
  });
  /** Whether `row` is a decision page: a page, but not a kept block (kept-blocks.ts), which asks nothing. */
  const isDecisionPage = (row: ArtifactRow): boolean =>
    row.kind === "page" && !isBlockProgram(artifacts.programOf(row));
  /**
   * A browser session's item ended: its browser artifact goes from every
   * list (artifacts/service.ts `dropBrowser`), made again if the item is
   * taken up again and asks (browsers.ts `browserFor`). Its pages are its
   * door's, and live as long as the door does: they close as the
   * workspace's boundary ends (agent boundary/stop.ts `stopNow`; a session's own
   * door with its process, door.ts `closeBrowserDoor`), each one's address
   * kept, and open again as the door comes back (agent gate.ts `restore`),
   * so a delegate whose item a handoff reopens (work-items.ts `reopen`), in
   * the clone or one cut again, asks about the page it had (shield.ts
   * `askedPage`). Closed at the item's end and never opened again, a
   * reopened delegate asked about a page it no longer had, and the person
   * was shown another tab (2026-11-06).
   */
  const endBrowserOf = (item: WorkItemRow): void => {
    artifacts.dropBrowser(item.instanceId);
  };
  // The table can't be broken from CawCo: every write of a project's
  // decides.md (the dashboard's, a session's folder_write, the hub's own)
  // names only kinds and members the fleet has (core decidesFileProblems).
  guardFolderFile(DECIDES_FILE, (text) =>
    decidesFileProblems(text, db.decides.fleet())
  );
  // A project's starting set reads on every write of it, so a session's
  // start never meets one that does not (project-starting-set.ts).
  guardFolderFile(STARTING_SET_FILE, startingSetFileProblems);
  // Picks settled before Decision rules had members are named once, in their
  // pages' docs (settled-names.ts).
  const settledNamed = nameSettledOnce({
    dataMigrated: (name) => db.dataMigrated(name),
    markDataMigrated: (name) => db.markDataMigrated(name),
    pages: () => db.artifacts.picked(),
    state: (id) =>
      Object.fromEntries(
        artifactDocs.doc(id).getMap<ChoiceEntry>("state").entries()
      ),
    write: (id, entries) =>
      artifactDocs.transact(id, "hub", (doc) => {
        const state = doc.getMap("state");
        for (const [key, entry] of Object.entries(entries)) {
          state.set(key, entry);
        }
      }),
  });
  if (settledNamed !== null) {
    console.info(`[hub] ${settledNamed} settled pick(s) named by their member`);
  }
  // Cards he picked himself while they waited on a member, before his pick
  // took them back, are taken back once (settling.ts `takeBackPickedOnce`).
  const pickedTaken = settling.takeBackPickedOnce({
    dataMigrated: (name) => db.dataMigrated(name),
    markDataMigrated: (name) => db.markDataMigrated(name),
  });
  if (pickedTaken !== null) {
    console.info(
      `[hub] ${pickedTaken} card(s) he picked taken back from their member`
    );
  }
  // Cards their writer withdrew before a withdrawal released its member
  // are released once (settling.ts `releaseWithdrawnOnce`).
  settling.releaseWithdrawnOnce({
    dataMigrated: (name) => db.dataMigrated(name),
    markDataMigrated: (name) => db.markDataMigrated(name),
  });
  // A setup page's card asking where the project's work runs leaves it once:
  // the person alone is asked that, off the page (place-cards.ts).
  detach(
    removePlaceCardsOnce({
      dataMigrated: (name) => db.dataMigrated(name),
      markDataMigrated: (name) => db.markDataMigrated(name),
      pages: () => db.artifacts.pages(),
      program: (id) => artifacts.program(id),
      revise: async (owner, id, statements) => {
        const asIs = docMeta(artifactDocs.doc(id));
        const revisedAt = asIs.get("revisedAt");
        const asked = asIs.get("asked");
        const revised = await artifacts.revise(owner, id, statements);
        // A card taken off asks nothing new: a page decided before stays
        // decided, and a later Send applies none of its draft again
        // (setup.ts `setupPicksOf`).
        artifactDocs.transact(id, "hub", (doc) => {
          const meta = docMeta(doc);
          if (revisedAt === undefined) {
            meta.delete("revisedAt");
          } else {
            meta.set("revisedAt", revisedAt);
          }
          if (asked === undefined) {
            meta.delete("asked");
          } else {
            meta.set("asked", asked);
          }
        });
        return revised;
      },
      withdrawn: (id, card, at) => db.decides.markWithdrawn(id, card, at),
    }),
    "setup pages' place cards"
  );
  // Artifacts made before titles take their agent's words once (artifact-titles.ts).
  const titled = titleUntitledOnce({
    dataMigrated: (name) => db.dataMigrated(name),
    markDataMigrated: (name) => db.markDataMigrated(name),
    program: (row) => artifacts.program(row.id),
    untitled: () => db.artifacts.untitled(),
    write: (id, title) => {
      db.artifacts.update(id, { title });
    },
  });
  if (titled !== null) {
    console.info(`[hub] ${titlesSaid(titled)}`);
  }
  // Then the notices sent before titles were kept take their artifact's title once.
  const noticesTitled = db.migrateSendsOnce(
    NOTICE_TITLES,
    titledStoredNotice((id) => db.artifacts.get(id)?.title)
  );
  if (noticesTitled !== null) {
    console.info(
      `[hub] ${noticesTitled} stored artifact notice(s) given their artifact's title`
    );
  }
  /**
   * A project's page lives as long as its source in the project's folder:
   * a commit that takes its source out (kept-blocks.ts `pageSourcePaths`:
   * `decisions/<name>/`'s page.oui or index.html, a block's
   * `artifacts/<name>/page.oui`) and leaves none there (a person's delete, folder_write's, a move away,
   * artifact_delete's own) takes the page with it (artifacts/service.ts
   * `sourceGone`). Keeping a program drops the built page, and the page
   * stays.
   */
  onFolderCommits((projectId, { deleted }) => {
    const names = new Set(
      deleted.flatMap((path) => {
        const found = PAGE_SOURCE.exec(path);
        const name = found?.[1] ?? found?.[2];
        return name ? [name] : [];
      })
    );
    for (const name of names) {
      detach(
        (async () => {
          const left = await filesThere(projectId, pageSourcePaths(name));
          if (left instanceof ElysiaStatus) {
            console.warn(
              `[a project page whose source left its folder] failed: ${left.response.detail}`
            );
            return;
          }
          if (left.length === 0) {
            artifacts.sourceGone(projectId, name);
            decisionsChanged(projectId);
          }
        })(),
        "a project page whose source left its folder"
      );
    }
  });
  /**
   * What every panel showed when this hub last ran, kept in the database
   * (openPreview): served again from here on, each machine preview's
   * listener pointed at again by its machine's next register when it is
   * still for what the row names, else started by its first request. A
   * project's setup page an earlier hub kept as shown is shown no more: its
   * board draws it, never a panel (service `boardOf`).
   */
  const restoreShownPreviews = (): void => {
    for (const {
      instanceId,
      artifact,
      revision,
      show,
    } of db.artifacts.shown()) {
      if (boardOf(artifact)) {
        db.artifacts.unshow(instanceId);
        continue;
      }
      // The show's own revision, so a panel open across the restart keeps
      // its page (and a press in it) rather than loading it again; and its
      // own show, so a tab that closed it stays closed.
      const kept = revision ?? crypto.randomUUID();
      const keptShow = show ?? kept;
      if (revision === null || show === null) {
        db.artifacts.show(instanceId, artifact.id, kept, keptShow);
      }
      previewTargets.set(instanceId, {
        artifact: shownArtifact(artifact),
        revision: kept,
        show: keptShow,
      });
    }
  };
  restoreShownPreviews();

  /** What only the hub answers on a preview origin, relayed by the preview server (preview-control.ts). */
  const artifactListener: PreviewOriginDeps = {
    servedOn: (artifactId, key) => {
      // A machine's preview's own origin serves its doc's socket and
      // actions, which the page's overlay joins there; the own origin of a
      // page that runs code is the one that serves it (artifact-pages.ts
      // `runsCode`), and each load's own origin of it (db/previews.ts
      // `loadOrigin`), which serve what the page's pieces show too.
      const origin = originOfKey(key);
      const own = origin === null ? undefined : db.artifacts.byOrigin(origin);
      if (
        originKeyOf(artifactId) === key ||
        embedKeyOf(artifactId) === key ||
        own?.id === artifactId ||
        (own && artifacts.pageShows(own.id, artifactId))
      ) {
        return true;
      }
      // An HTML page nowhere else. A decision page that shows a design still
      // is on the origins every other one stands on: a view of it opened
      // there before it had its own (by an earlier hub, or before it showed
      // the design) goes on writing there, on its write key, for as long as
      // that origin and the view's pass stand. No document of it is served
      // there (preview-server/store.ts `servedOn`): a tab that loads that
      // address goes on to the artifact's own (preview-stale.ts).
      if (artifacts.program(artifactId) === undefined && runsCode(artifactId)) {
        return false;
      }
      if (sharedKeyOf(artifactId) === key) {
        return true;
      }
      // Another session's artifact its delegation tree's session shows in
      // its own panel, or as a Canvas or Preview piece of a decision page of
      // its own: served on that panel's origin while it shows it. A
      // project's page keeps to its project's origin.
      if (
        !pageProject(artifactId) &&
        (previewTargets.get(key)?.artifact.id === artifactId ||
          db.artifacts
            .ofInstance(key)
            .some(
              (page) =>
                page.kind === "page" && artifacts.pageShows(page.id, artifactId)
            ))
      ) {
        return true;
      }
      // A project's canvas, which its pages' Canvas pieces show inside them.
      const row = db.artifacts.get(artifactId);
      if (
        row?.kind === "canvas" &&
        row.projectId !== null &&
        key === projectOrigin(row.projectId)
      ) {
        return true;
      }
      // Any artifact a page of the project shows as a Canvas or Preview
      // piece, drawn on the project's origin, where the page stands.
      const project = projectOfOrigin(key);
      return (
        project !== null &&
        db.artifacts
          .ofProject(project)
          .some(
            (page) =>
              page.kind === "page" && artifacts.pageShows(page.id, artifactId)
          )
      );
    },
    ownerOf: (artifactId: string) =>
      db.artifacts.get(artifactId)?.instanceId ?? undefined,
    kindOf: (artifactId: string) => db.artifacts.get(artifactId)?.kind,
    sessionLive: (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      return !!row && !ENDED_STATUSES.has(row.status);
    },
    sessionReads: (instanceId, artifactId) =>
      artifacts.reads(instanceId, artifactId),
    pageFault: (report) => artifacts.pageFault(report),
    picture: artifactPicture(ARTIFACTS_ROOT, artifactDocs),
    pictures: artifactPictures(artifacts.pictures),
    send: artifactSend(artifacts.send, artifactDocs),
    socket: artifactSocket(artifactDocs),
    // A page joins its own artifact's store, or its project's: the artifact
    // whose own origin it is on (a held next version's, the artifact's it
    // is held for), never one it names.
    storeOf: (key, scope) => {
      const origin = originOfKey(key);
      const row = origin === null ? undefined : db.artifacts.byOrigin(origin);
      const own = row?.heldFor ? db.artifacts.get(row.heldFor) : row;
      if (!own) {
        return "A store is a design's: this origin serves none.";
      }
      if (scope === "artifact") {
        return { scope, id: own.id };
      }
      if (scope === "project" && own.projectId !== null) {
        return { scope, id: own.projectId };
      }
      return scope === "project"
        ? "This design is in no project, so it has no project's store."
        : `No store of scope ${JSON.stringify(scope)}: artifact or project.`;
    },
    stores: storeSocket(pageStores),
    canvasFrom: (request, instanceId, artifactId) =>
      openDiagramAsCanvas(request, instanceId, artifactId),
    // A page's Tune: its clicked element traced by the stage its artifact is served from.
    tune: async (artifactId, request) => {
      if (request.method !== "POST") {
        return problemResponse(
          { status: 405, code: "tune-post", detail: "A trace is a POST." },
          { allow: "POST" }
        );
      }
      const ask = tuneAskOf(await request.json().catch(() => null));
      if (!ask) {
        return problemResponse({
          status: 400,
          code: "tune-ask",
          detail: "A trace is a TuneAsk (core stage-tune.ts).",
        });
      }
      const traced = await artifacts.tuneTrace(artifactId, ask);
      return traced instanceof ElysiaStatus
        ? problemResponse({
            status: traced.status,
            code: traced.response.code,
            detail: traced.response.detail,
          })
        : Response.json(traced);
    },
    // A decision page's Preview heard a canvas of its media say its shape, or a whole screen tell its least words: kept for the next Preview of it.
    keepShape: async (request, pageId) => {
      if (request.method !== "POST") {
        return problemResponse(
          {
            status: 405,
            code: "tell-shape-post",
            detail: "Tell a shape with a POST.",
          },
          { allow: "POST" }
        );
      }
      const sent: unknown = await request.json().catch(() => null);
      const told = isRecord(sent) ? sent : {};
      const shape = { h: told.h, w: told.w ?? null };
      const canvas = typeof told.artifact === "string" ? told.artifact : "";
      const width = told.width ?? null;
      const { built, by, stories } = told;
      if (!(
        canvas &&
        (width === null || (typeof width === "number" && width > 0)) &&
        Array.isArray(stories) &&
        stories.every((one): one is string => typeof one === "string") &&
        typeof built === "string" &&
        typeof by === "string" &&
        by.length > 0 &&
        by.length <= VIEWER_MOST &&
        isEmbedShape(shape)
      )) {
        return problemResponse({
          status: 400,
          code: "shape-artifact-id-stories",
          detail:
            "A shape is { artifact: id, stories: string[], width: the Preview's px or null, args?: the direction's args, by: who drew it, built: its stories' keys in the build, h: px, w: px or null }.",
        });
      }
      if (!artifacts.pageShows(pageId, canvas)) {
        return problemResponse({
          status: 404,
          code: "page-shows-such-canvas",
          detail: "This page shows no such canvas.",
        });
      }
      // The args a direction sets over its stories, which may draw them at another size.
      const args = isRecord(told.args) ? told.args : undefined;
      return artifacts.keepSaidShape(
        canvas,
        saidKey(by, stories, width, args),
        { ...shape, built, by }
      )
        ? new Response(null, { status: 204 })
        : problemResponse({
            status: 404,
            code: "design-graph-id",
            detail: "No design graph of that id.",
          });
    },
  };
  /**
   * Each page's and canvas's document as the hub's state makes it, built as
   * that state moves (artifact-documents.ts): the preview server composes a
   * page from it without asking the hub.
   */
  const artifactDocuments = createArtifactDocuments({
    after: lifetime.after,
    documents: db.documents,
    lifetime,
    embedOf: (row) => {
      // A page shown in a decision page stands on its own origin too, never
      // the decision page's: its script reaches none of the page's answers.
      if (!(hasOwnOrigin(row) || row.kind === "page")) {
        return;
      }
      return { key: artifactOrigin(row.origin) };
    },
    originOf: originKeyOf,
    unavailable: (row) => previewUnavailable(row),
    program: (id) => artifacts.programServed(id),
    row: (id) => db.artifacts.get(id),
    seed: artifactDocs.seed,
  });
  db.onArtifactsWritten((ids) => artifactDocuments.moved(ids));
  /**
   * HTTPS on the machine's tailnet name (tailnet-https.ts): the dashboard's
   * port first, relayed to the dashboard on loopback, then every preview
   * listener's twin. `tailnet.start()` once the hub listens (index.ts). A
   * change names the https dashboard as the one the hub hands out and lets
   * it frame previews from the start, tells every dashboard (its onboarding
   * row), and sends each shown preview's address again, its tailnet origin
   * come or gone.
   */
  const tailnetHttps = Context.get(services, TailnetHttps);
  tailnetHttps.beside(DASHBOARD_PORT, dashboardRelay(DASHBOARD_PORT));
  tailnetHttps.onChange((tailnet) => {
    noteTailnetDashboard(tailnetHttps.dashboard());
    noteParent(tailnet.dashboard);
    registry.broadcast({
      verb: "frames",
      machineId: "hub",
      payload: { kind: "tailnet.https", tailnet },
    });
    previewLink.say({ type: "tailnet", serving: tailnetHttps.live() });
    for (const [instanceId, target] of previewTargets) {
      publishPreview(instanceId, "open", target);
    }
  });
  /**
   * The hub's end of its preview server's link (preview-control.ts): what it
   * is told (the dashboards that may frame a preview, the tailnet's
   * certificate, that the port rows moved), and what its stands answered.
   */
  const previewLink = Context.get(services, PreviewLink);
  onParents(previewLink.framedBy);
  // Said once the write that ended them has committed: the server reads the rows.
  db.onPassesEnded(() => soon(() => previewLink.say({ type: "passes" })));
  /** The origins whose pages kept the person's words before the update core unsent-words.ts names (unsent-origins.ts). */
  const unsentOrigins = createUnsentOrigins({
    db: db.previews,
    keeps: serves,
    // A session's origin served whatever its panel may show, which its panel has moved on from since.
    served: (id, key) =>
      artifactListener.servedOn(id, key) ||
      (!runsCode(id) && artifacts.panelSees(key, id)),
  });
  /**
   * Every preview origin's port and the fleet's mode (preview.ts), which the
   * preview server binds: `previews.start()` once the hub listens
   * (index.ts). A hub built only to be read takes none: every ask for an
   * origin's address is refused, and told as none.
   */
  const previewListeners = createPreviewListeners(
    BIND_HOST,
    {
      followed: (instanceId) => streams.followerCount(instanceId) > 0,
      // Told again without their old address, once what let them go is done:
      // a screen holding that port would load another origin there.
      letGo: (keys) => {
        const gone = new Set(keys);
        soon(() => {
          for (const [instanceId, target] of previewTargets) {
            const key = frameKey(instanceId, target);
            if (key !== undefined && gone.has(key)) {
              publishPreview(instanceId, "open", target);
            }
          }
        });
      },
      artifactAt: (key) => {
        const origin = originOfKey(key);
        return origin === null ? undefined : db.artifacts.byOrigin(origin)?.id;
      },
    },
    db.previews,
    tailnetHttps,
    { listens: serves, server: previewLink.hand }
  );
  /** Each machine preview origin's upstream, following its artifact's row (preview-service.ts). */
  const previewService = createPreviewService({
    lifetime,
    address: (machineId) => registry.address(machineId),
    ask: askMachine,
    call: callAgent,
    carry: (machineId, port) => sshTunnels.carry(machineId, port),
    carried: (machineId) => sshTunnels.holds(machineId),
    connected: (machineId) => !!registry.agent(machineId),
    inUse: (key) => previewListeners.inUse(key),
    letGoMoved: (id, before) => artifacts.letGoMoved(id, before),
    offline: (machineId) => machineFault(machineId, "offline", { next: false }),
    paused: (machineId) => machinePause.words(machineId) ?? undefined,
    // An artifact's origin goes with every load's own origin of it.
    release: (key) => {
      previewListeners.release(key);
      for (const held of db.previews.ports()) {
        if (held.key !== key && originOfKey(held.key) === originOfKey(key)) {
          previewListeners.release(held.key);
        }
      }
    },
    row: (id) => db.artifacts.get(id),
    rowAt: (origin) => db.artifacts.byOrigin(origin),
    say: previewLink.say,
  });
  /**
   * Why the hub knows an artifact's preview can't be shown now, from its
   * own records (preview-unavailable.ts): every record a surface frames a
   * preview from carries it.
   */
  const previewUnavailable = createPreviewUnavailable({
    connected: (machineId) => !!registry.agent(machineId),
    folder: (id) => artifacts.folderFiles(id),
    machineName: (machineId) => machineName(machineId),
    offline: (machineId) => machineFault(machineId, "offline", { next: false }),
    paused: (machineId) => machinePause.words(machineId) ?? undefined,
    retired: (id) => db.workspacesNamed(id)[0]?.state === "archived",
    wontComeBack: (id) => workItems.wontComeBack(id),
  });
  /**
   * Whether artifacts `ids` can be shown may have moved (their machine came
   * or went, their workspace retired or came back, their files moved in or
   * were lost): every session's panel showing one is published again at
   * its revision, and every decision page showing one takes its media again
   * (artifacts service `versionMoved`, which tells a page only when what it
   * draws moved). The one way a surface hears it; nothing polls.
   */
  const previewsMoved = (ids: readonly string[]): void => {
    const moved = new Set(ids);
    if (moved.size === 0) {
      return;
    }
    for (const [instanceId, target] of previewTargets) {
      if (moved.has(target.artifact.id)) {
        publishPreview(instanceId, "open", target);
      }
    }
    artifacts.versionsMoved(
      [...moved].flatMap((id) => db.artifacts.get(id) ?? [])
    );
    stageBuilds.reachable(moved);
    artifacts.designsAsked(moved);
  };
  /** What machine `machineId` serves (its previews and folder previews), told again ({@link previewsMoved}): it came, went, or its pause moved. */
  const previewsOnMachineMoved = (machineId: string): void => {
    previewsMoved(db.artifacts.previewsOn(machineId));
  };
  /**
   * What workspace `workspace` serves, told again ({@link previewsMoved}):
   * it retired, or came back. What a workspace it was cut from served is
   * told too, while that one is retired: a version whose work went on here
   * comes back here (workspaces.ts `openedIn`).
   */
  const previewsOfWorkspaceMoved = (workspace: WorkspaceRow): void => {
    const seen = new Set<string>();
    let at: WorkspaceRow | undefined = workspace;
    while (at && !seen.has(at.id)) {
      seen.add(at.id);
      const from: string | null = at.cutFromWorkspace;
      at = from === null ? undefined : db.workspacesNamed(from)[0];
      if (at?.state !== "archived") {
        at = undefined;
      }
    }
    previewsMoved(
      [...seen].flatMap((id) =>
        db.artifacts.previewing(id).map((row) => row.id)
      )
    );
  };
  /** A design opened after its workspace went, brought back (design-revive.ts). */
  const reviveServed = createDesignRevive({
    moveServed: (id, to) => artifacts.moveServed(id, to),
    revive: (id, toBuild) => workItems.revive(id, toBuild),
    // A design folder's tree recorded on the hub's machine again, its stage started there.
    design: async (tree, files) => {
      const staged = await onStage(tree, STAGE_DESIGN, (ref) => [
        ref,
        { files },
      ]);
      return staged instanceof ElysiaStatus
        ? String(staged.response.detail)
        : undefined;
    },
  });
  /** Whether the workspace design `row` is built in retired. */
  const designRetired = (row: ArtifactRow): boolean => {
    const workspace = sheetOf(row)?.workspace;
    return (
      workspace !== undefined &&
      workspaceIdKindOf(workspace) === "clone" &&
      db.workspacesNamed(workspace)[0]?.state === "archived"
    );
  };
  /** Each design's first build an open waits on ({@link builtForOpen}): one, however many opened it. */
  const firstBuilds = makeJoin<string, void>();
  /**
   * Design `id` built for whoever opens it, or is about to, where the hub
   * holds no graph of it: at once, its workspace brought back for as long as
   * that takes. Settled once it is built or can't be; its stage draws it
   * then, its workspace held for that as for any open's (workspaces.ts
   * `revive`).
   */
  const builtForOpen = async (id: string): Promise<void> => {
    const row = db.artifacts.get(id);
    const workspace = row && sheetOf(row)?.workspace;
    if (!workspace || graphBuildOf(row) !== null || unbuildable(id) !== null) {
      return;
    }
    await firstBuilds.runPromise(id, () =>
      workItems.whileBuilt(workspace, async () => {
        const back = designRetired(row) ? await reviveServed(row, true) : null;
        if (back?.ok === false) {
          return;
        }
        await stageBuilds.first(id);
        if (
          graphBuildOf(row) === null &&
          workspaceIdKindOf(workspace) === "clone"
        ) {
          await workItems.revive(workspace);
        }
      })
    );
  };
  // The designs the hub holds no graph of yet, built before anyone opens them.
  createDesignBackfill({
    build: (id, waited) => stageBuilds.held(id, waited),
    connected: (machineId) => !!registry.agent(machineId),
    inUse: (row) => {
      const workspace = sheetOf(row)?.workspace;
      return (
        workspace !== undefined &&
        row.machineId !== null &&
        machineStages.hold(workspace, row.machineId) !== undefined
      );
    },
    lifetime,
    retired: designRetired,
    revive: (row) => reviveServed(row, true),
    row: (id) => db.artifacts.get(id),
    waiting: () => artifacts.unbuiltDesigns(),
    while: (row, work) => {
      const workspace = sheetOf(row)?.workspace;
      return workspace ? workItems.whileBuilt(workspace, work) : work();
    },
  });
  // Every way an artifact row goes ends its own origin.
  db.onArtifactsGone((gone) => {
    for (const { id, origin } of gone) {
      previewService.end(origin);
      pageStores.drop({ scope: "artifact", id });
    }
    artifacts.artifactsGone(gone);
  });
  /**
   * Session `instanceId`'s panel loads what it shows again: its target at a
   * new revision, which names its frame (dashboard preview-frame.svelte.ts
   * `frameKey`), its show kept, so a tab that closed it stays closed.
   */
  const loadAgain = (instanceId: string, target: PreviewTarget) => {
    const moved = { ...target, revision: crypto.randomUUID() };
    previewTargets.set(instanceId, moved);
    db.artifacts.show(
      instanceId,
      target.artifact.id,
      moved.revision,
      moved.show
    );
    publishPreview(instanceId, "open", moved);
  };
  /** Each panel showing artifact `id` loads it again (`loadAgain`), and every artifact tab reads its target again. */
  const loadShownAgain = (id: string): void => {
    for (const [instanceId, target] of previewTargets) {
      if (target.artifact.id === id) {
        loadAgain(instanceId, target);
      }
    }
    soon(() => artifactSessions.moved({ kind: "shown" }));
  };
  // Every move of an artifact's source moves the upstream of the origin it
  // stands on, and every frame showing it loads what it serves now. A
  // frame's address is its origin's, which a move keeps, so only a new
  // revision loads it again: published at the revision it had, a panel kept
  // the page it loaded from the server the row moved off (an author's
  // hand-up of a folder, its copy cut, never reached the person's open
  // panel). So each panel showing it loads again
  // (`loadAgain`), and every artifact tab reads its target again once the
  // move's writer has written the row's revision beside it (`tabTarget`).
  db.onSourceMoved((move) => {
    loadShownAgain(move.id);
    detach(previewService.moved(move), "preview source move");
  });

  /**
   * Every summariser session this hub has started, its rows' kind: internal
   * workers no rule, fleet watch, usage count or hand-back hears, and
   * no board lists. Seeded from the rows, so a hub restart still knows them.
   */
  const summarisers = new Set(
    db
      .listInstances()
      .filter((row) => row.kind === "summariser")
      .map((row) => row.id)
  );

  /** A dashboard message's kind, as the loop's watch names it: its type, verb or kind. */
  const frameKind = (message: unknown): string => {
    const raw = isRecord(message) ? message : {};
    return (
      [raw.type, raw.verb, raw.kind]
        .filter((part): part is string => typeof part === "string")
        .join(" ") || "message"
    );
  };
  const refreshingCustody = new Set<string>();
  /**
   * A dashboard's (or an artifact tab's) socket opened by `open`, closed
   * when that throws (1011, "an unexpected condition", RFC 6455 §7.4.1),
   * which its client answers by connecting again, and said in the journal.
   * Elysia sends an open's throw as a frame and leaves the socket open
   * (elysia/dist/ws/route.mjs `sendErrorFrame`): it answered heartbeats and
   * was never sent its board, so its page sat on it cut off from the hub.
   */
  const guardedOpen =
    <
      S extends HubSocket & {
        close: (code: number, reason: string) => unknown;
      },
    >(
      open: (handed: S) => void
    ) =>
    (handed: S): void => {
      try {
        open(handed);
      } catch (error) {
        console.error("[hub] a page's socket failed to open:", error);
        handed.close(1011, "The hub failed to open this socket");
      }
    };
  const guardedDashboardMessage =
    <
      S extends HubSocket & {
        headers: Record<string, string | undefined>;
        remoteAddress: string;
      },
    >(
      handle: (ws: S & ClientSocket, message: unknown) => void
    ) =>
    (handed: S, incoming: unknown): void => {
      const ws = clientSocket(handed);
      // A message too long for one frame arrives as parts, read in order
      // through the socket's inbox (`wire-socket.ts`).
      receiveFrame(ws, incoming, (message) => {
        doing(`a dashboard's ${frameKind(message)}`);
        try {
          handle(ws, message);
        } catch (error) {
          dashboardThrew(ws, message, error);
        }
      });
    };
  /**
   * NO DASHBOARD MESSAGE THAT THROWS VANISHES. A message off a dashboard (or
   * the app) whose handling threw, synchronously or later, is answered so its
   * sender's surface says it failed and why, and logged once, by its kind:
   *
   * - a Ledger `command` (`send`, `send.withdraw`, `permission.answer`,
   *   `interrupt`, `set-model`, `set-permission-mode`, `set-effort`): a
   *   `failed` ack under its own `commandId`, which the web (stream.ts
   *   `noteCommandAck`, `noteFailure`) and the app (Ledger.swift) draw on the
   *   command's row: a send's row reads unreached, with why;
   * - an envelope (`spawn`, `stop`, `control`, `fs`): its error frame, keyed
   *   to its request id (`failure`);
   * - any other stream message (`heartbeat`, `stream.subscribe`,
   *   `stream.unsubscribe`, `plan.follow`, `plan.resync`): a refusal naming
   *   its type, as a malformed one gets.
   *
   * A stream command used to be dropped silently here: only an envelope was
   * answered, so a send whose relay threw got no ack and no log line.
   */
  const dashboardThrew = (
    ws: ClientSocket,
    message: unknown,
    error: unknown
  ): void => {
    const reason = error instanceof Error ? error.message : String(error);
    const raw = isRecord(message) ? message : undefined;
    if (
      raw?.type === "command" &&
      typeof raw.commandId === "string" &&
      raw.commandId.length > 0
    ) {
      console.error(
        `[hub] dashboard command ${String(raw.kind)} ${raw.commandId}${typeof raw.sessionId === "string" ? ` for ${raw.sessionId}` : ""} failed: ${reason}`
      );
      sendToClient(ws, {
        type: "command.ack",
        commandId: raw.commandId,
        stage: "failed",
        reason,
      } satisfies CommandAck);
      return;
    }
    const addressed = addressedOf(message);
    const read = addressed && readClientEnvelope(addressed);
    if (read && "envelope" in read) {
      const { envelope } = read;
      console.error(
        `[hub] dashboard ${envelope.verb}${envelope.instanceId ? ` for ${envelope.instanceId}` : ""} failed: ${reason}`
      );
      sendToClient(ws, failure(envelope, reason));
      return;
    }
    const kind = typeof raw?.type === "string" ? raw.type : "message";
    console.error(`[hub] dashboard ${kind} failed: ${reason}`);
    sendToClient(ws, refusalFrame(message, `${kind} failed: ${reason}`));
  };
  /**
   * Whether a failed agent frame carried session custody its machine waits
   * to hear acknowledged: a register, a session's address, a heartbeat
   * replaying addresses. Its machine is told to reconnect and retry.
   */
  const carriesCustody = (message: MachineEnvelope): boolean =>
    message.verb === "register" ||
    (message.verb === "frames" && message.payload.kind === "session_address") ||
    (message.verb === "heartbeat" &&
      message.payload.sessionAddresses.length > 0);
  /**
   * A failed request's answer, `ok: false` with `reason`: to the hub's own
   * wait on `requestId`, its dashboard command, and the socket that asked;
   * logged as unrouted when none of them waits.
   */
  const requestFailed = (
    message: EnvelopeAddress,
    requestId: string,
    reason: string
  ): void => {
    const frame: ControlResult = {
      kind: "control_result",
      requestId,
      ok: false,
      error: reason,
    };
    const waitingReply = waiting.get(requestId);
    if (waitingReply) {
      waitingReply(frame);
    }
    const commandAnswered = streams.settleCommand(requestId, frame);
    const requester = registry.takeRequester(requestId);
    machineCalls.sentAnswered(requestId);
    if (requester) {
      sendToClient(requester, {
        ...message,
        verb: "frames",
        requestId,
        payload: frame,
      });
    } else if (!(waitingReply || commandAnswered)) {
      logUnroutedReply({ ...message, verb: "frames", payload: frame });
    }
  };
  /**
   * THE ONE SOCKET ERROR POLICY for an agent frame whose handling threw,
   * each failure logged naming its machine, its verb and frame kind, and the
   * stored field a refused write named: one that carried custody closes its
   * socket, so its machine reconnects and retries custody
   * ({@link carriesCustody}); a correlated request is answered failed
   * ({@link requestFailed}); any other is refused back to its machine with
   * the reason, which its daemon logs (agent daemon.ts `refusedByHub`).
   */
  const agentFrameFailed = (
    ws: MachineSocket & { close: (code?: number, reason?: string) => unknown },
    message: unknown,
    error: unknown
  ): void => {
    const reason = error instanceof Error ? error.message : String(error);
    const field = isStoredShapeError(error)
      ? ` field=${error.table}.${error.column}`
      : "";
    const addressed = addressedOf(message);
    const read = addressed && readMachineEnvelope(addressed);
    if (!(read && "envelope" in read)) {
      console.error(`[hub] malformed agent frame failed${field}: ${reason}`);
      sendToMachine(ws, refusalFrame(message, reason));
      return;
    }
    const { envelope } = read;
    const kind = envelope.verb === "frames" ? ` ${envelope.payload.kind}` : "";
    console.error(
      `[hub] ${envelope.verb}${kind} from machine ${envelope.machineId} for ${envelope.instanceId ?? "the machine"} failed${field}: ${reason}`
    );
    if (carriesCustody(envelope)) {
      ws.close(
        1011,
        "Session acknowledgement failed. Reconnect to retry custody."
      );
      return;
    }
    const requestId =
      envelope.requestId ??
      (envelope.verb === "frames"
        ? frameReads(envelope.payload).requestId
        : undefined);
    if (requestId) {
      requestFailed(envelope, requestId, reason);
      return;
    }
    sendToMachine(ws, refusalFrame(envelope, reason, envelope.verb));
  };
  const guardedAgentMessage =
    <
      S extends HubSocket & {
        remoteAddress: string;
        close: (code?: number, reason?: string) => unknown;
      },
    >(
      handle: (ws: S & MachineSocket, message: unknown) => Promise<void>
    ) =>
    (handed: S, incoming: unknown): void => {
      const ws = machineSocket(handed);
      // Word from its machine as it arrives, however long the inbox holds
      // it (machine-contact.ts).
      wordFrom(ws);
      // A transcript read, tens of MB, arrives as parts, read in order
      // through the socket's inbox (`wire-socket.ts`).
      receiveFrame(ws, incoming, (message) => {
        // A failure is answered by the policy below; nothing awaits a frame.
        detach(
          handle(ws, message).catch((error: unknown) =>
            agentFrameFailed(ws, message, error)
          ),
          "agent frame"
        );
      });
    };
  const recoveringRemoved = new Set<string>();
  /**
   * What a machine answered of its removed sessions' custody, each complete
   * result settled while its row is still removed: present, it is kept as an
   * unattached session; gone, it is forgotten. An unknown one stays removed.
   */
  const settleRemovedCustody = (
    machineId: string,
    results: { id: string; present: boolean | null }[]
  ): void => {
    for (const { id, present } of results) {
      if (
        present === null ||
        !db.ownedInstance(id, machineId)?.machineRemoved
      ) {
        continue;
      }
      db.settleRemovedSession(id, present);
      if (present) {
        lifecycle.preserveUnattached(id);
      } else {
        forgetInstances([id]);
      }
    }
  };
  const stopDispatches = new Map<
    string,
    {
      instanceId: string;
      machineId: string;
      /** The process it is to end, as its machine names it in its answer. */
      processGeneration: string | undefined;
      requestId: string | undefined;
      at: number;
      timer: HubTimer;
    }
  >();
  const finishStopDispatch = (key: string, outcome: string): void => {
    const sent = stopDispatches.get(key);
    if (!sent) {
      return;
    }
    lifetime.cancel(sent.timer);
    stopDispatches.delete(key);
    console.info(
      `[hub] stop session=${sent.instanceId} request=${sent.requestId ?? "none"} machine=${sent.machineId} outcome=${outcome} elapsedMs=${Date.now() - sent.at}`
    );
  };
  /** Each stop sent for the process its machine answers for is over: one a start took back since, too. */
  const stopAnswered: HubContext["stopAnswered"] = (stop, outcome) => {
    for (const [key, sent] of stopDispatches) {
      if (
        sent.instanceId === stop.instanceId &&
        sent.machineId === stop.machineId &&
        sent.processGeneration === stop.processGeneration
      ) {
        finishStopDispatch(key, outcome);
      }
    }
  };
  /**
   * The session `instanceId` goes on as, when its continuation runs on
   * `machineId` too and has not ended: what it left running there is that
   * session's (agent session.ts `#leaveTo`), never ended with it.
   */
  const goesOnHereAs = (
    machineId: string,
    instanceId: string
  ): string | undefined => {
    const now = continuationNow(instanceId);
    const [row] = now === instanceId ? [] : db.getInstancesByIds([now]);
    return row?.machineId === machineId && !endedForGood(row.id)
      ? row.id
      : undefined;
  };
  /**
   * A session's stop is over: what it was sent since goes, starting it again
   * where its sender may. Once whatever heard the end is done with it: a
   * reconcile still reads the rows it took.
   */
  const stopEnded = (instanceId: string): void =>
    soon(() => {
      processEvent(instanceId);
      releaseOwed({ instanceId });
    });
  const lifecycle = createSessionLifecycle({
    db,
    confirmed: (row, ended) => {
      const { id, machineId } = row;
      launchSettled(id, "it was stopped");
      stopAnswered(
        { instanceId: id, machineId, processGeneration: ended },
        "runner-gone"
      );
      turnWaiters
        .get(id)
        ?.reject(
          new Error("the summariser session stopped before it answered")
        );
      // A forget waiting on this session's end hears it now, not at the ask.
      projectStops.confirmed(row.id);
      // Its held item takes its final state, and a stop walking its tree
      // moves on to the session above it (tree-stops.ts).
      treeStops.confirmed(row);
      // Ended, it holds its finished item's workspace no longer.
      workItems.settleFor(row.id);
      releaseHeld(id);
      endPreviews(id);
      // Its live work took its final state above, naming who stopped it when
      // the hub heard. What it was sent before a stop and had not read did
      // not go, unless it wrote some of it down as it stopped; what it was
      // sent since is its next process's (sends.ts `stopGiven`).
      forgetPending(
        id,
        UNREAD.stopped,
        false,
        row.endIntent === "stop" ? "newer" : "none"
      );
      escalateRoutedAsks(id);
      stopEnded(id);
    },
    // From the rows the reconcile read: each reconcile read the machine's
    // every row three times over, at each heartbeat (hub-restart-load).
    // Every conversation the machine's rows claim is read only when there
    // is a removed session to recover.
    recoverRemoved: (machineId, owned) => {
      if (recoveringRemoved.has(machineId) || !registry.agent(machineId)) {
        return;
      }
      const connection = registry.agent(machineId);
      const rows = owned.filter(
        (row) =>
          row.machineRemoved && traitsOf(row.harness).custody === "server"
      );
      if (rows.length === 0) {
        return;
      }
      recoveringRemoved.add(machineId);
      const claimed = db
        .sessionOwnership(machineId)
        .flatMap((row) => (row.sessionId ? [row.sessionId] : []));
      lifetime.fork(
        "removed-machine custody",
        askMachine(machineId, "removedSessionCustody", [
          rows.map((row) => ({
            id: row.id,
            sessionId: row.sessionId,
            cwd: row.cwd,
          })),
          claimed,
        ]).pipe(
          Effect.tap((answer) =>
            Effect.sync(() => {
              // Each result is read against the connection that was asked.
              if (registry.agent(machineId) !== connection) {
                return;
              }
              // Unanswered or refused: custody stays unknown, asked again later.
              switch (answer.kind) {
                case "unanswered":
                  console.warn(
                    `[hub] removed-machine custody remains unknown: ${silentWords(machineId, answer)}`
                  );
                  return;
                case "answered":
                  if (!answer.value.ok) {
                    return;
                  }
                  break;
                default:
                  throw unreachable(answer);
              }
              settleRemovedCustody(machineId, answer.value.result);
            })
          ),
          Effect.catchDefect((error) =>
            Effect.sync(() =>
              console.warn(
                `[hub] removed-machine custody remains unknown: ${String(error)}`
              )
            )
          ),
          Effect.ensuring(
            Effect.sync(() => recoveringRemoved.delete(machineId))
          )
        )
      );
    },
    send: (machineId, payload) => {
      const agent = registry.agent(machineId);
      if (!agent) {
        return false;
      }
      const goesOnAs = goesOnHereAs(machineId, payload.instanceId);
      sendToMachine(agent, {
        verb: "stop",
        machineId,
        instanceId: payload.instanceId,
        ...(payload.requestId ? { requestId: payload.requestId } : {}),
        payload: { ...payload, ...(goesOnAs ? { goesOnAs } : {}) },
      });
      const key =
        payload.requestId ?? `${payload.instanceId}:${payload.stopSequence}`;
      finishStopDispatch(key, "redelivered");
      const at = Date.now();
      console.info(
        `[hub] stop session=${payload.instanceId} request=${payload.requestId ?? "none"} machine=${machineId} outcome=dispatched elapsedMs=0`
      );
      stopDispatches.set(key, {
        instanceId: payload.instanceId,
        machineId,
        processGeneration: payload.processGeneration,
        requestId: payload.requestId,
        at,
        timer: lifetime.after("stop dispatch timed out", QUIET_MS, () =>
          finishStopDispatch(key, "timed-out")
        ),
      });
      return true;
    },
    restore: (row) => {
      const agent = registry.agent(row.machineId);
      if (agent) {
        restore(agent, row, true);
      }
    },
    changed: (machineId, removed) => {
      if (removed) {
        forgetInstances([removed]);
        keptConversations.rowGone(machineId);
      }
    },
    deleteFailing: (row, error, attempts) =>
      goneStores.failing(row, error, attempts),
    deleteDone: () => watchPort.now()?.deletionDone(),
    deleteBegun: (id) => forgetConversation(id),
    // Each conversation of it asked of its machine by its own id, whatever a
    // listing says of it: its harness deletes every file it has of it, or
    // throws why it can't yet, and it is asked again (session-lifecycle.ts).
    deleteTranscript: async (row) => {
      for (const one of db.keptConversations.ofSession(row.id)) {
        const result = await callAgent(
          row.machineId,
          DELETE_SESSION,
          [one.sessionId, row.cwd, one.accountId],
          one.harness
        );
        switch (result.kind) {
          case "unanswered":
            throw new Error(
              `Transcript deletion got no answer: ${silentWords(row.machineId, result)}.`
            );
          case "answered": {
            if (result.value.ok) {
              break;
            }
            const said = result.value.error ?? "Transcript deletion failed.";
            const { refusal } = result.value;
            if (refusal?.kind !== "store-unread") {
              throw new Error(said);
            }
            // Nobody wrote in it, so its harness never stored it: a store
            // with nothing in it can't say so, and nothing waits on that.
            if (relaunchOf(row).kind === "fresh") {
              break;
            }
            throw new DeletionWaits(said, refusal.store);
          }
          default:
            throw unreachable(result);
        }
      }
    },
    refresh: (machineId) => {
      if (refreshingCustody.has(machineId) || !registry.agent(machineId)) {
        return;
      }
      refreshingCustody.add(machineId);
      lifetime.fork(
        "custody refresh",
        askMachine(machineId, "sessionCustody", []).pipe(
          Effect.tap((answer) =>
            Effect.sync(() => {
              // Unanswered: custody keeps what the hub last knew.
              switch (answer.kind) {
                case "unanswered":
                  console.warn(
                    `[hub] custody refresh: ${silentWords(machineId, answer)}; custody kept as last known`
                  );
                  return;
                case "answered":
                  if (answer.value.ok && answer.value.result) {
                    const snapshot = answer.value.result;
                    lifecycle.reconcile(machineId, snapshot);
                  }
                  return;
                default:
                  throw unreachable(answer);
              }
            })
          ),
          Effect.ensuring(
            Effect.sync(() => refreshingCustody.delete(machineId))
          )
        )
      );
    },
  });
  /**
   * Ends a session as `intent` says, for `by`. A stop writes its own line in
   * the session's transcript, who stopped it and what starts it again, so
   * its process going is never read as a failure.
   */
  const endSession = (
    instanceId: string,
    intent: SessionEndIntent,
    by: EndedBy,
    requestId?: string
  ): void =>
    stopGiven([instanceId], () => askEnd(instanceId, intent, by, requestId));
  /** {@link endSession}'s end asked of its machine: for a stop given already, asked once its delegates have ended (tree-stops.ts). */
  const askEnd = (
    instanceId: string,
    intent: SessionEndIntent,
    by: EndedBy,
    requestId?: string
  ): void => {
    const row = db.ownedInstance(instanceId);
    lifecycle.endSession(instanceId, intent, requestId);
    // An ended process finishes no compaction: it goes on whole when started again.
    stopCompaction(instanceId);
    if (row) {
      sessionEnding(row, by);
    }
    // Once per stop: a session already ending says nothing new.
    const [stored] = db.getInstancesByIds([instanceId]);
    if (intent === "stop" && stored && !row?.endIntent) {
      noteAtLimit(stored, { kind: "ended", by });
    }
  };
  /**
   * What a session's work leaves behind as its end is decided. Its live
   * item is held until its machine confirms the end (work-items.ts
   * `stopping`, tree-stops.ts `confirmed`). What it was sent and has not
   * read is settled when its machine says it `stopped`, not now: its process
   * runs until then, and may take its queue up as the stop cuts its turn
   * (Claude Code does), which its transcript then holds.
   */
  const sessionEnding = (
    row: { id: string } & Parameters<typeof workItems.stopping>[0],
    by: EndedBy
  ) => {
    workItems.stopping(row, by);
    forgetPending(row.id, UNREAD.stopped, false, "all");
    endPreviews(row.id);
  };
  /**
   * A stop stored without asking the machine first: its reconcile sends it
   * whenever the machine is there to take it. For a machine that is away,
   * and for a session with no process to wait on. `by` stopped it.
   */
  const oweStop = (instanceId: string, by: EndedBy): void => {
    const row = db.ownedInstance(instanceId);
    stopGiven([instanceId], () => {
      lifecycle.oweEndSession(instanceId, "stop");
      if (row) {
        sessionEnding(row, by);
      }
    });
  };
  /** Who stops a project's sessions: the hub, as the project goes or Caw is turned off. */
  const PROJECT_STOP: EndedBy = {
    kind: "hub",
    why: "its project's sessions were stopped (the project is being forgotten, or Caw was turned off)",
  };
  // A project's running sessions, stopped before it is forgotten, each
  // reported to the dashboard as its machine confirms the end (project-stops.ts).
  const projectStops = createProjectStops({
    db,
    lifetime,
    pulse: (id) => pulses.get(id),
    stop: (id) => endSession(id, "stop", PROJECT_STOP),
    // A machine that is away: the stop is stored, and its next register's
    // reconcile sends it (session-lifecycle `reconcile`).
    owe: (id) => oweStop(id, PROJECT_STOP),
    online: (machineId) => !!registry.agent(machineId),
    publish: (payload) =>
      registry.broadcast({ verb: "frames", machineId: "hub", payload }),
    timeoutMs: QUIET_MS,
  });
  // Locate folder: a project's checkout pointed at where its folder is now
  // (project-locate.ts); `merging` is read as a fold runs, once it is made.
  const projectLocate = createProjectLocate(ctx);
  watchPlacesBack({
    db,
    lifetime,
    machineCalls,
    nextStart: (machineId, instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      // On the machine's own login until that has moved into its account.
      const own = row && homeLoginMoveOf(machineId, row) !== undefined;
      return {
        accountId: own
          ? null
          : (nextLaunchOn(machineId, instanceId) ?? row?.accountId ?? null),
        sessionId:
          (row && resumeOf(relaunchOf(row)).resume?.sessionKey) ?? null,
      };
    },
    owedTurn: (...asked) => owedTurn(...asked),
    registry,
    wakeForSend: (...asked) => wakeForSend(...asked),
  });
  // Connect existing folder: another folder of a project's, two projects
  // made one only with the person's yes (project-connect.ts).
  const projectConnect = createProjectConnect(ctx);
  /** A new folder of a project's, made on a machine the person names (project-new-folder.ts). */
  const projectNewFolder = createProjectNewFolder({
    askedMachinePath: (...asked) => ctx.askedMachinePath(...asked),
    db,
    machineName,
    moves: {
      estimate: (...asked) => moves.estimate(...asked),
      folderAt: (...asked) => moves.folderAt(...asked),
      savedCopyOf: (project) => moves.savedCopyOf(project),
      start: (...asked) => moves.start(...asked),
      startSaved: (...asked) => moves.startSaved(...asked),
    },
    online: (machineId) => registry.agent(machineId) !== undefined,
    runOnMachine,
  });
  /**
   * The stop sent under `requestId` for `instanceId`, waited on while its
   * machine holds it (agent request-record.ts `holdNamed`, named on every
   * beat): done once its machine answered with the session's end
   * confirmed. Its machine not connected, a stop it was never sent as it
   * cannot read its custody, its beats no longer naming the stop, or its
   * answer with the end unconfirmed rejects in words; the stop stays stored
   * each time, delivered again at each reconcile. So does a session that runs
   * again on what was sent after the stop.
   */
  const stopHeard = async (
    instanceId: string,
    machineId: string,
    requestId: string
  ): Promise<void> => {
    const ended = () => {
      const row = db.ownedInstance(instanceId);
      return !row || !!row.endConfirmedAt;
    };
    const away =
      !registry.agent(machineId) &&
      machinePresence(machineId).kind !== "reconnecting";
    const heard: Bounded<void> = away
      ? { kind: "unanswered", reason: "dead", after: 0 }
      : await machineCalls.untilAnswered(machineId, requestId);
    if (ended()) {
      return;
    }
    // Nobody waits on it from here: sent again, or first, it asks no answer
    // of its own, and the machine's word on the process says how it went.
    lifecycle.answered(requestId, false);
    if (heard.kind === "answered") {
      finishStopDispatch(requestId, "failed");
    }
    if (!db.ownedInstance(instanceId)?.endIntent) {
      throw new Error(stopStartedAgain(instanceId));
    }
    if (registry.agent(machineId) && lifecycle.unsent(instanceId)) {
      throw new Error(stopUnsent(instanceId, machineName(machineId)));
    }
    throw new Error(
      stopUnconfirmed(
        instanceId,
        heard.kind === "unanswered"
          ? silentWords(machineId, heard)
          : STOP_ANSWERED_UNENDED
      )
    );
  };

  /**
   * The person's Stop of a session (or Discard): the operator's decision,
   * filed here the moment it is made rather than when the machine confirms
   * it. Waiting for the machine lost it: a Stop sent while the agent was
   * restarting reached no agent (or one already detaching), the process lived
   * on under sessiond, and the register after the restart restored it as a
   * session the user had left running. Filed `stopped`, the row is no orphan
   * to restore, no beat promotes it, and each beat whose custody still lists a
   * process for it sends that process its stop again until a fresh reading
   * finds it gone (session-lifecycle.ts `reconcile`, from {@link
   * beatReconciled}). Only a send brings it back (`wakeForSend`). Then it cuts
   * the turn it lands in, as an interrupt does, and what it cut says it was
   * the person's Stop; the session is marked stopped by the person, so no turn
   * of the hub's own starts it until they write to it again (decide.ts
   * `personStopped`).
   *
   * Resolves to the receipt, bounded, however it was asked (a page's request,
   * the app's socket): the machine's teardown, or the hub's own word on the
   * stop (confirmed already, machine away, refused here). Persisting intent is
   * not proof that the runner has ended.
   */
  const stopByPerson: ClosureContext["stopByPerson"] = ({
    discard,
    instanceId,
    machineId,
    requestId,
  }) => {
    const at = Date.now();
    const receiptOf = (
      frame: ControlResult,
      outcome: string
    ): ControlResult => {
      waiting.delete(requestId);
      // Not ok, answered or not: the stop is delivered again at the next
      // reconcile (session-lifecycle `answered`).
      lifecycle.answered(requestId, frame.ok);
      if (!frame.ok) {
        if (stopDispatches.has(requestId)) {
          finishStopDispatch(requestId, outcome);
        } else {
          console.info(
            `[hub] stop session=${instanceId} request=${requestId} machine=${machineId} outcome=${outcome} elapsedMs=${Date.now() - at}`
          );
        }
      }
      return frame;
    };
    let settle: (receipt: {
      frame: ControlResult;
      outcome?: string;
    }) => void = () => undefined;
    const receipt = readWithin(
      QUIET_MS,
      (signal) =>
        new Promise<{ frame: ControlResult; outcome?: string }>((resolve) => {
          settle = resolve;
          signal.addEventListener("abort", () => waiting.delete(requestId), {
            once: true,
          });
        })
    ).then((settled) => {
      switch (settled.kind) {
        case "answered":
          return receiptOf(
            settled.value.frame,
            settled.value.outcome ?? "failed"
          );
        case "unanswered":
          // A not-ok frame in words that say no answer came, never that the
          // stop was refused.
          return receiptOf(
            {
              kind: "control_result",
              requestId,
              ok: false,
              error:
                registry.agent(machineId) && lifecycle.unsent(instanceId)
                  ? stopUnsentHere(machineName(machineId))
                  : `Stop got no answer within ${secondsOf(settled.after)} s. The machine may be offline. Check the machine, then retry.`,
            },
            "timed-out"
          );
        default:
          throw unreachable(settled);
      }
    });
    waiting.set(requestId, (frame) => settle({ frame }));
    try {
      // A Stop walks the session's tree (tree-stops.ts): its delegates end
      // first, so its own end is asked later, and the receipt is the
      // stop's being filed. A session with none under it ends now, its
      // machine's answer the receipt.
      const under = discard
        ? 0
        : treeStops.stop(instanceId, { kind: "person" }, requestId).under;
      if (discard) {
        endSession(instanceId, "discard", { kind: "person" }, requestId);
      }
      if (under > 0) {
        settle({ frame: { kind: "control_result", requestId, ok: true } });
      } else if (db.ownedInstance(instanceId)?.endConfirmedAt) {
        settle({ frame: { kind: "control_result", requestId, ok: true } });
      } else if (!registry.agent(machineId)) {
        settle({
          frame: {
            kind: "control_result",
            requestId,
            ok: false,
            error:
              "Stop is recorded, but the machine is offline. Check the machine, then retry.",
          },
          outcome: "offline",
        });
      }
    } catch (error) {
      settle({
        frame: {
          kind: "control_result",
          requestId,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        },
        outcome: "refused",
      });
    }
    stoppedByPerson(instanceId);
    cutTurn(instanceId, turnCutWords.stop);
    return receipt;
  };

  /**
   * A session a continuation started and is done with (its summariser, or a
   * new session it was cancelled under): stopped on its machine, and
   * recorded stopped here whether or not the machine still held it — one a
   * restarted agent had already lost would otherwise sit `sleeping` forever.
   */
  const retireSession = (instanceId: string): void => {
    lifecycle.oweEndSession(instanceId, "stop");
    forgetPending(instanceId, UNREAD.stopped);
  };
  startsFreedPort.fill((machineId) => {
    for (const [id, on] of heldJobs) {
      if (on === machineId) {
        heldJobs.delete(id);
        detach(advanceContinuation(id), "continuation");
      }
    }
  });

  // Jobs that settled before this hub started are kept out their time, then go.
  for (const row of continuationsWhole(true)) {
    forgetContinuationLater(row);
  }

  /** Registers a socket's correlation before dispatch; Ledger commands own their ack route. */
  const forward = (
    envelope: Forwarded,
    dashboard: ClientSocket,
    remember = true
  ): boolean => {
    let outgoing = envelope;
    const agent = registry.agent(envelope.machineId);
    if (!agent) {
      sendToClient(
        dashboard,
        failure(envelope, commandAwayWords(envelope.machineId))
      );
      return false;
    }
    if (envelope.verb === "stop" && envelope.instanceId) {
      const [row] = db.getInstancesByIds([envelope.instanceId]);
      if (row) {
        outgoing = {
          ...envelope,
          payload: {
            ...envelope.payload,
            processGeneration: processGeneration(row),
          },
        };
      }
    }
    const requestId = envelope.requestId ?? outgoing.payload.requestId;
    if (requestId) {
      outgoing = { ...outgoing, requestId };
      if (remember) {
        registry.rememberRequester(requestId, dashboard);
      }
      // Answered whatever happens: the machine's answer as it comes, or,
      // once its beats stop naming it, that none came, to the socket that
      // asked or the stream command that waits on it (stream.ts
      // `settleCommand`).
      machineCalls.watchSent(envelope.machineId, requestId, (missed) => {
        const frame: ControlResult = {
          kind: "control_result",
          requestId,
          ok: false,
          error: unansweredError(envelope.machineId, missed, envelope.verb)
            .message,
          lapsed: { after: missed.after, reason: missed.reason },
        };
        streams.settleCommand(requestId, frame);
        const asker = registry.takeRequester(requestId);
        if (asker) {
          sendToClient(asker, {
            verb: "frames",
            machineId: envelope.machineId,
            requestId,
            payload: frame,
          });
        }
      });
    }
    sendToMachine(agent, outgoing);
    return true;
  };

  /**
   * Every row, to every dashboard, after any one of them moves — a session
   * opening, failing, settling or being discarded is fleet news, and a rail
   * that only learns it by re-fetching is a rail that lies until you reload.
   * The whole table because it is small and a snapshot cannot drift.
   */
  /**
   * Starts a settled session again on the daemon that just registered.
   *
   * Deliberately not a revive-on-demand: a session the user left running was
   * left running on purpose, and a restart they did not ask for should not be
   * something they have to repair one row at a time. Bounded at the call site
   * (see {@link RESTORE_HORIZON_MS} / {@link RESTORE_MAX}) — this function does
   * one session and asks no questions about how many came before it.
   *
   * The row it writes is `starting`, never `running`: this sends a spawn and
   * returns, and a spawn in flight is not a process. The daemon's next word —
   * the session's `init` frame, or the heartbeat listing the id — is what
   * promotes it. That single distinction is most of the difference between a
   * board that reports 178 live sessions and one that reports 42.
   */
  const restore = (
    agent: MachineSocket,
    row: InstanceRow,
    reattachOnly: SpawnPayload["reattachOnly"] = false
  ): void => {
    if (
      !registry.agent(row.machineId) ||
      db.ownedInstance(row.id, row.machineId)?.machineRemoved ||
      db.ownedInstance(row.id, row.machineId)?.endIntent ||
      (!reattachOnly && relaunchOf(row).kind === "refused")
    ) {
      return;
    }
    // `row` is the register's snapshot, read before its machine was asked for
    // the launch directories of rows from before they were pinned. A row whose
    // conversation its machine has no record of is not restored.
    // A process its machine still holds from before a rewind it never made
    // has the turns taken away in its memory: it is started again, on the
    // rewind, in place of taken back.
    const rewound =
      reattachOnly === true && db.rewinds.of(row.id) !== undefined;
    const taken = rewound ? false : reattachOnly;
    const launched = atLaunchDir(row.id, restoredSpawn(row, taken));
    if ("refusal" in launched) {
      console.warn(`[hub] not restored: ${launched.refusal}`);
      return;
    }
    if (taken) {
      reattach(agent, row, launched.payload, taken);
      return;
    }
    if (rewound) {
      launchSettled(row.id, "its agent restarted before it made the rewind");
    }
    relaunch(agent, row, launched.payload);
  };

  /** The spawn a restore of `row` asks for, built from the stored row in one place. */
  const restoredSpawn = (
    row: InstanceRow,
    reattachOnly: SpawnPayload["reattachOnly"]
  ): NamedSpawn => {
    const storedMode = WIRE_PERMISSION_MODES.find(
      (mode) => mode === row.permissionMode
    );
    return {
      instanceId: row.id,
      cwd: row.cwd,
      ...(reattachOnly ? { reattachOnly } : {}),
      ...(reattachOnly
        ? row.sessionId && { resume: { sessionKey: row.sessionId } }
        : resumeOf(relaunchOf(row))),
      harness: row.harness,
      ...(row.model ? { model: row.model } : {}),
      ...(storedMode ? { permissionMode: storedMode } : {}),
      ...(row.projectId ? { projectId: row.projectId } : {}),
      // A leaf stays a leaf across a restart: the daemon builds the toolset
      // from the payload, and a restore that dropped this would hand a leaf
      // delegate the spawning tools back.
      mayStart: row.mayStart,
      ...typeSettingsOf(row),
    };
  };

  /**
   * A restore that reattaches the process its machine still holds: the
   * stored mode adopted without revalidating a new launch, custody never
   * skipped. Marked restoring, then attaching, before its spawn goes.
   */
  const reattach = (
    agent: MachineSocket,
    row: InstanceRow,
    asked: NamedSpawn,
    reattachOnly: NonNullable<SpawnPayload["reattachOnly"]>
  ): void => {
    lifecycle.restoring(row.id);
    // A process sessiond holds is alive while its attach is on the way:
    // filed asleep or failed, the asks its attach replays were refused at
    // admission, and its CLI waited on a question nobody was shown.
    if (
      reattachOnly === true &&
      heldProcesses(machineCustody.get(row.machineId)).includes(row.id)
    ) {
      db.markInstanceAttaching(row.id);
    }
    // A reattach launches nothing, so no account refuses it (`bounded`).
    const bound = bounded(asked, row);
    if (bound instanceof ElysiaStatus) {
      console.warn(
        `[hub] reattach of ${row.id} refused: ${bound.response.detail}`
      );
      return;
    }
    sendToMachine(agent, {
      verb: "spawn",
      machineId: row.machineId,
      instanceId: row.id,
      payload: {
        ...bound,
        ingested: streams.ingestedFor([row.id])[row.id],
        ...(db.turnsOpen([row.id]).length > 0 ? { turnOpen: true } : {}),
        parkedAsks: pending.ofProcesses([row.id])[row.id],
      },
    });
  };

  /**
   * A restore that starts the session again as a new launch: none beside
   * one already on its way, none for a blocked work item, failed in its
   * words when its account or mode refuse it; its row opened before its
   * spawn goes.
   */
  const relaunch = (
    agent: MachineSocket,
    row: InstanceRow,
    asked: NamedSpawn
  ): void => {
    // A launch already on its way is this restore: nothing goes beside it.
    const inFlight = inFlightRefusal(row.id);
    if (inFlight) {
      console.info(`[hub] not restoring ${row.id}: ${inFlight}`);
      return;
    }
    // A work item's session restored after a restart is started again: one
    // whose type, machine or account is missing is blocked, not failed
    // (work-items.ts `blockIfMissing`).
    const block = workItems.blockIfMissing(row);
    if (block) {
      console.warn(
        `[hub] not restoring ${row.id}, its work item is blocked: ${blockWords(block)}`
      );
      return;
    }
    const failRestore = (why: string): void => {
      // Custody also inspects failed OpenCode handles. A row the hub already
      // refused to start stays failed until its account or settings can run,
      // rather than failing each boot.
      if (startRefused(row)) {
        return;
      }
      db.failInstance(row.id, why, "start-refused");
      forgetPending(row.id, why);
      console.warn(`[hub] not restoring ${row.id}: ${why}`);
    };
    // On the account it moves to, when its own is signed out here.
    const [stored] = db.getInstancesByIds([row.id]);
    const unsigned = accountStartRefusal(
      row.machineId,
      stored ? owedOn(stored) : row,
      sessionName(row)
    );
    if (unsigned) {
      if (!holdSignedOut(row.id)) {
        failRestore(unsigned);
      }
      return;
    }
    const settled = settleMode(row.machineId, asked, reviveMode(row));
    if ("refusal" in settled) {
      failRestore(settled.refusal);
      return;
    }
    const { payload } = settled;
    openInstance({
      id: row.id,
      machineId: row.machineId,
      cwd: payload.cwd,
      sessionId: resumedKey(payload),
      harness: row.harness,
      // A restore opens no row: the one it has keeps its origin.
      origin: row.origin ?? "person",
      projectId: row.projectId ?? undefined,
      kind: row.kind === "scratch" ? "scratch" : "mainline",
      permissionMode: settled.permissionMode,
      model: row.model ?? undefined,
      mayStart: row.mayStart,
      startingSet: row.startingSet,
      // The turn its last launch had open is handed back once this one is up.
      keepTurn: true,
    });
    // Kept on its row while its machine takes no start ({@link startHold}).
    // A restore is the hub's own launch: a boot's go one at a time.
    const sent = sendSpawn(
      agent,
      row.machineId,
      { verb: "spawn", machineId: row.machineId, instanceId: row.id, payload },
      true
    );
    if (sent instanceof ElysiaStatus) {
      console.warn(`[hub] not restored: ${sent.response.detail}`);
    }
  };

  /**
   * Presence is the registry's; history is the database's.
   *
   * The `agents.status` column is a *log* of presence transitions, not a
   * statement of the present: it is written `'online'` at register and
   * `'offline'` only from the socket close handler. Nothing writes it when this
   * process was not the one holding the socket — a hub restart, a crash, a
   * daemon killed while the hub was down — so a row can sit at `'online'` for
   * days while no socket for that machine exists anywhere. That is precisely
   * the window in which the board showed three green machines and every send
   * came back `machine <id> is not connected`, because routing has always asked
   * the registry (`registry.agent(machineId)`) and only the *display* asked the
   * column. Two sources of truth for one fact, and the operator was shown the
   * wrong one.
   *
   * So the read is derived, not stored: `status` is answered from the live
   * socket registry at the moment of the read, and everything else on the row —
   * `lastSeenAt`, `build`, `harnesses`, `fleet`, `auth` — is passed through from
   * the database untouched. After this, "online" means exactly one thing, and it
   * is the same thing routing means: *the hub is holding a socket for it right
   * now*. A machine that is merely recently-seen reads `offline` and says so, and
   * a script polling `/api/agents` can discover an unreachable machine instead of
   * being told a comfortable lie.
   *
   * Laid on the board's machine status (board.ts `statusOf`), which the
   * `/api/agents` route and every dashboard read; every other reader of a
   * machine reads the columns it needs by key.
   */
  /**
   * One machine's row as `GET /api/agents` answers it; undefined when the hub
   * knows none. The board's own entries for it, put together: an update's
   * trial asks it every second (cli binary-health.ts), so it costs one
   * machine's entries and one keyed read, never the fleet's.
   */
  const machineRow = (machineId: string): AgentRow | undefined =>
    board.machine(machineId);

  /** The notices a person acknowledged; each change goes out on the board. */
  const noticesSeen = createNoticesSeen({
    dbPath: DB_PATH,
    changed: () => {
      board.listMoved("noticesSeen");
      board.listMoved("noticesDamaged");
      // A Not now or a notice's ✕: Needs you's artifacts read it.
      artifactLane.moved();
    },
  });

  /** What each fleet machine proves itself with to the git remote (machine-credentials.ts). */
  const machineCredentials = Context.get(services, MachineCredentials);

  // ── Who may connect (hub-auth.ts) ──────────────────────────────────────
  /** Each machine socket's nonce, sent on open, answered by its register. */
  const machineNonces = new Map<string, string>();
  /** The machine each socket registered as: it speaks for that one alone. */
  const socketMachines = new Map<string, string>();
  /**
   * Word from a machine as its socket takes it (machine-contact.ts): a frame
   * before the socket's inbox works it, or its agent's ping. Only the
   * machine's registered connection speaks for it; on the one a quiet machine
   * is held on, a word says whether it is back, and it connects again.
   */
  const wordFrom = (
    ws: MachineSocket & { close: (code: number, reason: string) => unknown }
  ): void => {
    const machineId = socketMachines.get(ws.id);
    if (machineId === undefined) {
      return;
    }
    if (registry.agent(machineId)?.id === ws.id) {
      contact.heard(machineId);
    } else if (contact.backBy(machineId, ws.id)) {
      ws.close(4000, "answering again after its silence: connect again");
    }
  };
  /** Sockets held waiting for the person, by the machine they claim. */
  const waitingSockets = new Map<string, string>();
  /**
   * Why the hub did not take the last register through each SSH add's
   * forward, in words, by its record (ssh-door.ts): what that add's failure
   * says (join.ts `settle`). A register it takes clears its record's.
   */
  const sshAddHeard = new Map<string, string>();
  /**
   * Where a machine's socket came from, as the hub names it: through an SSH
   * add's forward, the address the person gave that add, else the socket's
   * own (client-address.ts `clientAddressOf`).
   */
  const socketAddress = (ws: AuthSocket): string | null =>
    clientAddressOf((name) => ws.headers?.[name], ws.remoteAddress ?? null);
  /**
   * Each dashboard or artifact tab socket a project's browser an agent
   * drives opened, by its id (hub-auth.ts, a `browser` caller): an agent of
   * its project, sent and heard all but the person's own (person-acts.ts).
   */
  const browserSockets = new Set<string>();
  /**
   * Each artifact tab's socket the hub admitted (`ARTIFACT_SESSION_PATH`),
   * by its id, and the tab's artifact: the questions on its elements are the
   * ones it answers.
   */
  const artifactTabs = new Map<string, string>();
  /**
   * Closes an artifact tab's socket for it to open again as what its device
   * is now, as a dashboard's does: its open admits it, or refuses it with
   * `ARTIFACT_SESSION_REFUSED.unpaired`, which the tab says. Not refused
   * here: the browser that turned pairing on is paired by the time it opens
   * again, and a hub that trusts its network admits a removed device's.
   * 1012, the protocol's "service restart": a close the tab opens again after.
   */
  const reopenArtifactTab = (socket: AuthSocket): void =>
    socket.close(1012, "Its device's standing changed.");
  /** What each dashboard socket is, by its id, as an answer it gives is said to every other screen (hub-auth.ts `askedFrom`). */
  const dashboardClients = new Map<string, AnswerFrom>();
  /** `page`: the origin it sent, if any; `device`: the paired device it came as. */
  const noteDashboardClient = (
    socket: ClientSocket,
    page: string | undefined | null,
    device: { name: string } | null | undefined,
    userAgent: string | undefined
  ): void => {
    dashboardClients.set(socket.id, askedFrom(page, device, userAgent));
  };
  /** Where the person answered from: their dashboard `socket`; undefined for a socket that is not the person's (an agent's browser's). */
  /** The open questions agents ask on artifact `artifactId`'s elements (`artifact_ask`), as their asks park: what its tabs draw. */
  const questionsOn = (artifactId: string) =>
    pending.list().flatMap((envelope) => {
      const { input } = envelope.payload;
      const on = askedOn(input?.on);
      return on?.artifact === artifactId &&
        envelope.requestId &&
        envelope.instanceId &&
        input
        ? [
            {
              requestId: envelope.requestId,
              instanceId: envelope.instanceId,
              input,
              ...(envelope.payload.raisedAt === undefined
                ? {}
                : { raisedAt: envelope.payload.raisedAt }),
            },
          ]
        : [];
    });

  /**
   * The person's answer, from an artifact's own tab, to a question on that
   * artifact's elements (core artifact-session.ts `ARTIFACT_ANSWER`): his
   * picks by each question's text, taken as his answer from a page, as the
   * dashboard's socket takes one. Anything else is refused on the socket.
   */
  const answerFromTab = (
    ws: ClientSocket,
    artifact: string | undefined,
    message: Record<string, unknown>
  ): void => {
    const { requestId, answers } = message;
    const parked =
      typeof requestId === "string" ? pending.get(requestId) : undefined;
    const input = parked?.payload.input;
    const picks = z.record(z.string(), z.string()).safeParse(answers);
    if (!(
      typeof requestId === "string" &&
      parked?.instanceId &&
      input &&
      askedOn(input.on)?.artifact === artifact &&
      picks.success
    )) {
      sendToClient(ws, refusalFrame(message, elementAskWords.tabRefused));
      return;
    }
    answerPermission(
      pending,
      parked.instanceId,
      requestId,
      {
        behavior: "allow",
        updatedInput: { ...input, answers: picks.data },
      },
      { via: "page" }
    ).then(
      (refused) => {
        if (refused) {
          sendToClient(ws, refusalFrame(message, refused.response.detail));
        }
      },
      (error: unknown) =>
        sendToClient(
          ws,
          refusalFrame(
            message,
            error instanceof Error ? error.message : String(error)
          )
        )
    );
  };

  const answeredFrom = (socket: ClientSocket): AnswerFrom | undefined =>
    dashboardClients.get(socket.id);

  /** The SSH add record whose forward `ws` came through (ssh-door.ts), if it came through one. */
  const sshRecordOf = (ws: AuthSocket): string | undefined =>
    viaSshForward(ws.headers?.[SSH_FORWARD_HEADER])
      ? ws.headers?.[SSH_RECORD_HEADER]
      : undefined;

  /**
   * Why a register through an SSH add's forward was not taken, said to the
   * person by that add: what happened, why, and the fix. `keyed`: it
   * answered the nonce with some key, which no key the hub holds checks.
   */
  const unprovenWords = (
    message: MachineEnvelope<"register">,
    keyed: boolean
  ): string => {
    const said = message.payload;
    const host = said.hostname ?? message.machineId;
    const version = said.build?.version ?? "of an unknown version";
    return keyed
      ? `${host}'s agent connected through this add's SSH connection with a key this hub does not hold: neither the one this add wrote to the machine nor one admitted before. Its agent reads its key from another file than the add wrote ($XDG_CONFIG_HOME/cawco/machine-key in the add's SSH session). Make its service read that file, then Retry.`
      : `${host}'s agent, CawCo ${version}, connected through this add's SSH connection and proved no key, which this hub requires of every machine while it requires paired devices. Either that build predates machine keys (choose a channel in ${connectWords.updatesPlace} whose newest build is newer), or its agent found no key where the add wrote one ($XDG_CONFIG_HOME/cawco/machine-key in the add's SSH session: make its service read that file). Then Retry.`;
  };

  /** A register through an SSH add's forward, kept for that add (join.ts `settle`): taken clears its record's words, else they say why not. */
  const noteSshAdd = (
    ws: AuthSocket,
    message: MachineEnvelope<"register">,
    taken: boolean,
    keyed: boolean
  ): void => {
    const record = sshRecordOf(ws);
    if (record === undefined) {
      return;
    }
    if (taken) {
      sshAddHeard.delete(record);
    } else {
      sshAddHeard.set(record, unprovenWords(message, keyed));
    }
  };

  /**
   * Whether `message`, a register, may stand: in trusted mode always; in
   * pairing mode when it answers this socket's nonce with its machine's key.
   * A machine admitted with a key that did not prove it is refused and its
   * connection closed (a forged register by a known id); a machine never
   * admitted is held, told it waits, and listed for the person to Admit.
   * Neither touches the machine's real connection.
   */
  const registerProven = (
    ws: AuthSocket<MachineSocket>,
    message: MachineEnvelope<"register">
  ): boolean => {
    const bound = socketMachines.get(ws.id) ?? waitingSockets.get(ws.id);
    if (bound && bound !== message.machineId) {
      const fault = `register refused: this connection registered as machine ${bound}, not ${message.machineId}`;
      console.warn(`[hub-auth] ${fault}`);
      sendToMachine(ws, refusalFrame(message, fault));
      return false;
    }
    const nonce = machineNonces.get(ws.id);
    const { proof } = message.payload;
    const verdict = nonce
      ? hubAuth.proveSocket(
          message.machineId,
          nonce,
          typeof proof === "string" ? proof : undefined,
          ws.id
        )
      : "unknown";
    const taken = verdict === "proven" || hubAuth.mode() === "trusted";
    noteSshAdd(ws, message, taken, typeof proof === "string");
    if (taken) {
      unhold(ws, message.machineId);
      socketMachines.set(ws.id, message.machineId);
      return true;
    }
    const unproven = () => refuseOrHold(ws, message, verdict);
    if (
      message.machineId === ownMachineIdRead &&
      !hubAuth.refusalOf(message.machineId)
    ) {
      detach(keyOwnAgain(ws, unproven), "own machine's register");
    } else {
      unproven();
    }
    return false;
  };

  /**
   * A register by this hub's own machine's id that proved nothing. When this
   * computer's agent is this hub's and lacks its key (it was joined to
   * another hub until now), the key goes where the agent reads it, and it
   * connects again: no click, as at this hub's start. Else the file holds the
   * key, or the agent is another hub's, and what registered is no agent of
   * this hub's: it goes on as `unproven`.
   */
  const keyOwnAgain = async (
    ws: AuthSocket<MachineSocket>,
    unproven: () => void
  ): Promise<void> => {
    const written = await keyOwnMachine().catch((error: unknown) => {
      console.warn(`[own machine key] failed: ${failureOf(error)}`);
      return false;
    });
    if (!machineNonces.has(ws.id)) {
      // It closed meanwhile.
      return;
    }
    if (written) {
      console.info(
        "[own machine key] this computer's agent came back to this hub without its key: written, and it connects again"
      );
      ws.close(4000, "this machine's key was written: connect again with it");
      return;
    }
    unproven();
  };

  /** A register that proved nothing: refused where the hub knows the machine by a key or the person refused it, else held for the person. */
  const refuseOrHold = (
    ws: AuthSocket<MachineSocket>,
    message: MachineEnvelope<"register">,
    verdict: "unknown" | "wrong"
  ): void => {
    if (verdict === "wrong") {
      const fault = connectWords.keyNotProven(
        message.payload.hostname ?? "This computer"
      );
      console.warn(
        `[hub-auth] register refused: machine ${message.machineId} (${message.payload.hostname ?? "no hostname"}) did not prove the key it was admitted with (from ${socketAddress(ws)})`
      );
      // Its verb says it is the machine that is refused, which its install,
      // waiting to join, ends on (agent daemon.ts `refusedByHub`).
      sendToMachine(ws, refusalFrame(message, fault, "register"));
      ws.close(4403, "machine key not proven");
      return;
    }
    // One the person refused is refused again at once, in the same words,
    // never held for them a second time (hub-auth.ts `refusals`).
    const refused = hubAuth.refusalOf(message.machineId);
    if (refused) {
      console.warn(
        `[hub-auth] register refused: the person refused machine ${message.machineId} (from ${socketAddress(ws)})`
      );
      refuseSocket(ws, message.machineId, refused);
      return;
    }
    if (waitingSockets.get(ws.id) !== message.machineId) {
      holdWaiting(ws, message);
    }
  };

  /**
   * A held connection that registers again proving the key (its register
   * lapsed and went again once the key was there) is held no more.
   */
  const unhold = (ws: AuthSocket<MachineSocket>, machineId: string): void => {
    if (waitingSockets.get(ws.id) === machineId) {
      waitingSockets.delete(ws.id);
      hubAuth.released(machineId, ws.id);
    }
  };

  /** The person's refusal, said on `ws` before the hub closes it, so the machine's install ends with it. */
  const refuseSocket = (
    ws: AuthSocket<MachineSocket>,
    machineId: string,
    reason: string
  ): void => {
    sendToMachine(ws, {
      verb: "admission",
      machineId,
      payload: { kind: "refused", message: reason },
    } satisfies HubEnvelope<"admission">);
    ws.close(4403, reason);
  };

  /** A connection that proved no key, from a machine never admitted: held, told it waits, listed for the person. */
  const holdWaiting = (
    ws: AuthSocket<MachineSocket>,
    message: MachineEnvelope<"register">
  ): void => {
    const identity = message.payload;
    waitingSockets.set(ws.id, message.machineId);
    // Through an SSH add's forward while that add's key is still unproven,
    // the connection is the machine the add is joining: held for the add, not
    // the person (hub-auth.ts `Waiting.quiet`). The add's own key proof, the
    // agent's next register or the install's check over HTTP, ends the wait.
    const record = sshRecordOf(ws);
    const quiet =
      record !== undefined && Boolean(db.sshMachines.get(record)?.pendingKey);
    hubAuth.hold({
      quiet,
      machineId: message.machineId,
      hostname: identity.hostname ?? null,
      platform: identity.os ?? null,
      address: socketAddress(ws),
      since: Date.now(),
      socket: ws.id,
      // The key, then the connection closed: the admitted connection is
      // never the machine's registered one, its next connection is, proving
      // the key. An agent that missed its `waiting` (nightly 4839 dropped it
      // while setting up) never closed its own, and heartbeated into "register
      // first" refusals on it until its register lapsed.
      admit: (key) => {
        sendToMachine(ws, {
          verb: "admission",
          machineId: message.machineId,
          payload: { kind: "admitted", key },
        } satisfies HubEnvelope<"admission">);
        ws.close(4000, "admitted: connect again with this machine's key");
      },
      close: (reason) => ws.close(4403, reason),
      turnAway: (reason) => refuseSocket(ws, message.machineId, reason),
    });
    sendToMachine(ws, {
      verb: "admission",
      machineId: message.machineId,
      payload: {
        kind: "waiting",
        message: quiet
          ? "This machine's SSH add is proving the key it gave it: it connects again once it has."
          : "This hub requires paired devices: this machine waits until the person admits it on the dashboard's Machines list.",
      },
    } satisfies HubEnvelope<"admission">);
  };

  /**
   * A register that names the id its machine last registered as with this
   * hub (agent `registeredAs`): its id follows its hostname (core
   * machine-id.ts), so a renamed machine re-joins under a new one. When the
   * hub can tell it is that machine, every row that named the old id names
   * this one ({@link DbShape.rekeyMachine}), its key among them, before the
   * register is proven. It can tell when the old machine is on the fleet and
   * not connected, and the register proves it: in pairing mode with the old
   * id's key, or as the hub's own machine with the key the hub wrote it; a
   * hub that trusts its network takes the register's word, as it takes its id.
   * Synchronous: a register's socket is bound before its next frame is read.
   */
  const takeFormerId = (
    ws: AuthSocket<MachineSocket>,
    message: MachineEnvelope<"register">
  ): void => {
    const former = message.payload.formerMachineId;
    if (!former || former === message.machineId) {
      return;
    }
    const known = db.machineFactsOf(former);
    if (!known || registry.agent(former)) {
      return;
    }
    if (hubAuth.mode() === "pairing") {
      const nonce = machineNonces.get(ws.id) ?? "";
      const { proof } = message.payload;
      const proven =
        hubAuth.provesFormer(former, message.machineId, nonce, proof) ||
        (hubAuth.proveSocket(message.machineId, nonce, proof, ws.id) ===
          "proven" &&
          message.machineId === ownMachineIdRead);
      if (!proven) {
        console.warn(
          `[hub-auth] machine ${message.machineId} says it was ${known.hostname} (${former}) and did not prove it with that machine's key: it registers as itself`
        );
        return;
      }
    }
    const moved = db.rekeyMachine(former, message.machineId);
    // What the hub held for the old id in memory goes with it: its agent is
    // gone, and this register says the rest again.
    machineCredentials.forget(former);
    forgetMachineRuntime(former);
    homeStamps.delete(former);
    ruleEngine.reload();
    ruleEngine.forgetFacts();
    console.info(
      `[hub] machine ${known.hostname} (${former}) re-joined as ${message.machineId}; moved: ${
        Object.entries(moved)
          .map(([table, count]) => `${table} ${count}`)
          .join(", ") || "nothing"
      }`
    );
  };

  /** Whether this machine's key file holds `key`: one that can't be read holds none, and the log says why it is written again. */
  const keyFileHolds = (key: string): boolean => {
    try {
      return readMachineKey() === key;
    } catch (error) {
      console.warn(
        `[own machine key] written again, the file could not be read: ${failureOf(error)}`
      );
      return false;
    }
  };
  /**
   * Whether this computer's agent is pointed at this hub, by the id of the
   * hub it last connected to or was told to join, whether or not that one
   * took it (agent hub-proof.ts `recordJoinedHub`, cli joined-hub.ts). By its
   * id, so any name or address this computer has for its hub counts. None on
   * record (a first install, before its hub is up; a record that can't be
   * read) is this hub's.
   */
  const agentIsOurs = async (): Promise<boolean> => {
    const joined = (await readConfig())?.hubId;
    return joined === undefined || joined === hubId();
  };
  /**
   * This hub's own machine's key where its agent reads it: no click for the
   * hub's own machine. The key it has stays, from start to start, as any
   * machine's does; the file is written when it doesn't hold it, and only
   * while the agent is this hub's: joined to another, the file holds the key
   * that hub gave it. Answers whether it was written.
   */
  const keyOwnMachine = async (): Promise<boolean> => {
    if (!(await agentIsOurs())) {
      return false;
    }
    const key = hubAuth.machineKeyFor(await ownMachineId);
    if (keyFileHolds(key)) {
      return false;
    }
    await writeMachineKey(key);
    return true;
  };

  hubAuth.setHooks({
    // A pairing waiting on the person pushes to the app; settled, its push comes down.
    asked: (request) => push.pairing(request),
    settled: (userCode) => push.pairingSettled(userCode),
    installCode: (code, machineId) => {
      installs.heard(code, machineId);
    },
    changed: (frame) =>
      registry.broadcast({
        verb: "frames",
        machineId: "hub",
        payload: frame,
      } satisfies HubEnvelope<"frames">),
    pairingOn: () => {
      // Every machine connected now is admitted: handed its key on its own
      // socket, kept connected. The hub's own machine's key is written for
      // its agent too, connected or not.
      detach(
        (async () => {
          await keyOwnMachine();
          const own = await ownMachineId;
          for (const id of registry.machineIds()) {
            const socket = registry.agent(id);
            if (!socket || id === own) {
              continue;
            }
            sendToMachine(socket, {
              verb: "admission",
              machineId: id,
              payload: { kind: "admitted", key: hubAuth.mintMachineKey(id) },
            } satisfies HubEnvelope<"admission">);
          }
          console.log(
            `[hub-auth] admitted the ${registry.machineIds().length} machine(s) connected as pairing turned on`
          );
        })(),
        "pairing on: admit connected machines"
      );
    },
  });
  /**
   * A hub that requires paired devices sees at every start that its own
   * machine has its key, so its agent never waits for a click. Settled before
   * the hub listens (index.ts): an agent that waits for its hub registers
   * within milliseconds, and one that read the file before the hub wrote it
   * was refused as a machine that lost its key (2026-12-26, three of eight
   * restarts). Failed, it is said and the hub listens all the same: the
   * person can admit its machine. A hub built only to be read never calls
   * this: it has no machine of its own, and the key would go to the live hub's.
   */
  const keyAtStart = async (): Promise<void> => {
    if (hubAuth.mode() !== "pairing") {
      return;
    }
    try {
      await keyOwnMachine();
    } catch (error) {
      console.warn(`[own machine key] failed: ${failureOf(error)}`);
    }
  };

  /**
   * A machine's control for a job's step (moves.ts, folder-moves.ts), of a
   * session when `session` names one: {@link awayError} when the machine is
   * not here or went while it answered, so the job waits for its register;
   * else silent or the machine's own failure, by its cause.
   */
  const stepCall = async <K extends ControlName>(
    machineId: string,
    method: K,
    args: ControlArgs<K>,
    session?: { harness: HarnessKind; instanceId: string }
  ): Promise<ControlReply<K>> => {
    const asked = await callAgent(
      machineId,
      method,
      args,
      session?.harness,
      session?.instanceId
    );
    switch (asked.kind) {
      case "unanswered":
        throw asked.reason === "dead"
          ? awayError(machineId)
          : new MachineProblem(
              silentProblem(`${silentWords(machineId, asked)}.`)
            );
      case "answered":
        break;
      default:
        throw unreachable(asked);
    }
    const answer = asked.value;
    if (!answer.ok) {
      throw answer.error === MACHINE_DISCONNECTED ||
        answer.error === AGENT_RESTARTING
        ? awayError(machineId)
        : new MachineProblem(
            failedProblem(
              answer,
              "machine-call-failed",
              `${machineName(machineId)} gave no answer.`
            )
          );
    }
    return answer.result;
  };

  /**
   * Project moves (moves.ts): a machine's control throws {@link awayError}
   * when the machine is not here or went while it answered, so the job
   * waits for its register; else silent or the machine's own failure, by
   * its cause.
   */
  const moves = createMoves({
    db,
    lifetime,
    gitRoot: GIT_ROOT,
    run: (...asked) => runOnMachine(...asked),
    call: (machineId, method, args) => stepCall(machineId, method, args),
    online: (machineId) => registry.agent(machineId) !== undefined,
    machineName,
    // A move starts a new session: its mode is the one its request names.
    modeRefusal: (machineId, harness, mode) => {
      const settled = modeOf(machineId, harness, mode);
      return "refusal" in settled ? settled.refusal : undefined;
    },
    movedHere: (instanceId, line) => noteMovedHere(instanceId, line),
    asks: () => pending.list(),
    park: (envelope) => parkForPerson(envelope, true),
    parked: (requestId) => pending.get(requestId) !== undefined,
    settle: (requestId, outcome) => {
      pending.resolve(requestId, outcome);
    },
    publish: (frame) =>
      registry.broadcast({ verb: "frames", machineId: "hub", payload: frame }),
    placesChanged,
    // The place-repo steps, made further down; no move is planned before the hub is up.
    settled: (machineId, path) => placeRepos.settled(machineId, path),
    // A move is a New session the person started on another place: its mode
    // is the one the form chose.
    spawn: (machineId, payload) => {
      const chosen = permissionModeNamed(payload.permissionMode);
      if (chosen) {
        db.chooseMode(machineId, payload.harness ?? "claude", chosen);
      }
      return spawnSession(machineId, payload, "person");
    },
    send: (envelope) => {
      const sent = deliverSend(envelope);
      if (sent instanceof ElysiaStatus) {
        console.warn(
          `[moves] its first message was not sent: ${sent.response.detail}`
        );
      }
    },
  });

  /**
   * Moves of a project's folder, files and all (folder-moves.ts): each
   * machine's step through the same call a project's copy takes, a paused
   * session's start through the wake every session takes, and a summary's
   * continuation through the person's own, its asker the folder's move.
   */
  const folderMoves = createFolderMoves({
    db,
    lifetime,
    call: stepCall,
    online: (machineId) => registry.agent(machineId) !== undefined,
    machineName,
    sessionName: (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      return row ? sessionName(row) : shortId(instanceId);
    },
    projectMoved: (projectId, machines, folderMoved) =>
      projectMoved(projectId, machines, folderMoved),
    release: (instanceIds) => {
      for (const instanceId of instanceIds) {
        releaseOwed({ instanceId });
      }
    },
    resume: (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      if (!row) {
        return "its session is gone";
      }
      const agent = registry.agent(row.machineId);
      if (!agent) {
        return `${machineName(row.machineId)} is offline`;
      }
      resumeSpawn(agent, row.machineId, row, true);
    },
    interrupt: async (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      if (!row) {
        return;
      }
      stoppedByPerson(instanceId);
      cutTurn(instanceId, turnCutWords.stop);
      await callAgent(
        row.machineId,
        CONTROL_INTERRUPT,
        [],
        row.harness,
        instanceId
      );
    },
    tell: (instanceId, words) => {
      const [row] = db.getInstancesByIds([instanceId]);
      if (!row) {
        return;
      }
      const sent = deliverSend(
        sessionWord(
          row,
          words,
          { kind: "system", name: FOLDER_MOVE_ORIGIN },
          { shouldQuery: false }
        )
      );
      if (sent instanceof ElysiaStatus) {
        console.warn(
          `[folder-moves] ${instanceId} wasn't told where its folder went: ${sent.response.detail}`
        );
      }
    },
    continueFromSummary: async (instanceId, target, moveId) => {
      const asker = { kind: "folder" as const, id: moveId };
      const went = await goOnOnce<string>(instanceId, asker, async () => {
        const prepared = await prepareContinuation(instanceId);
        if (prepared instanceof ElysiaStatus) {
          return prepared.response.detail;
        }
        const [row] = db.getInstancesByIds([instanceId]);
        const request = {
          target: {
            harness: target.harness,
            machineId: target.machineId,
            cwd: target.cwd,
            // Its own model, on its own harness: named by nobody, it would
            // start on the default.
            ...(row?.model && row.harness === target.harness
              ? { model: row.model }
              : {}),
            ...(row?.projectId ? { projectId: row.projectId } : {}),
          },
        };
        return (
          (await continuationRefusal(prepared, request, asker)) ?? {
            prepared,
            request,
          }
        );
      });
      switch (went.kind) {
        case "filed":
          return { job: went.job.id };
        case "going-on":
          return { why: GOING_ON };
        case "refused":
          return { why: went.why };
        default:
          throw unreachable(went);
      }
    },
  });

  /**
   * What a presented artifact's stage shows outside its session's panel (a
   * task's review, artifact-session.ts): its artifact as it stands, whatever
   * its session's panel shows, opens, shows again or closes. It outlives
   * the page it was opened from (the owner, 2026-11-10: "if i open a session
   * in an external tab, then close the sheet in the original page, the
   * external page stops working"): it once took the panel's own target
   * while the panel showed its artifact, so the panel's Close moved the
   * tab's revision and its frame loaded again, dropping whatever the person
   * had done there. Its revision moves only with what its frame loads: the
   * fleet's preview mode, whose switch moves every origin (a decision
   * page's embeds are named in the page as it was served, so the tab loads
   * it again; the panel's own target moves then too, `republish`), and a
   * machine's artifact's own revision, which moves with its source (made
   * again on another server or folder). What the hub serves (a page, a
   * canvas, a browser) follows its doc in place: new HTML morphs into every
   * open view of it (artifacts service `pageChanged`), so it never reloads
   * the tab. Null once it is gone.
   */
  const tabTarget = (artifactId: string): PreviewTarget | null => {
    const row = db.artifacts.get(artifactId);
    if (!row) {
      return null;
    }
    const settings = previewListeners.settings();
    const mode = settings.mode === "host" ? settings.pattern : settings.mode;
    const served = "page" in row.source ? "" : `:${row.revision}`;
    return {
      artifact: shownArtifact(row),
      revision: `${row.id}${served}:${mode}`,
      show: row.id,
    };
  };

  /**
   * The session a tab on artifact `artifactId` follows: the one that made it;
   * for a project's page that outlived its session (the hub deleted it), the
   * project's conversation, or with none any session of the project, so its
   * comments still have where to go. Undefined for an artifact with none.
   */
  const tabSessionOf = (artifactId: string): string | undefined => {
    const row = db.artifacts.get(artifactId);
    if (!row) {
      return;
    }
    if (row.instanceId !== null || row.projectId === null) {
      return row.instanceId ?? undefined;
    }
    return (
      db.conversationOf(row.projectId) ??
      db.projectOwnership(row.projectId)[0]?.id
    );
  };

  /** An address of one load's own for `row`'s page (db/previews.ts `loadOrigin`), its listener standing, or why none opens. */
  const loadAddress = async (row: ArtifactRow) => {
    // The files' key before the page is asked for: files that move after it move the key too.
    const folderKey = await artifacts.folderKey(row.id);
    const key = loadOrigin(row.origin, crypto.randomUUID());
    const named = await previewListeners.ready(key);
    return isProblem(named)
      ? named
      : {
          key,
          address: {
            ...named,
            once: true as const,
            ...(folderKey === null ? {} : { folderKey }),
          },
        };
  };

  /**
   * The origin artifact `id`'s newest version is served on (a next one held
   * for its owner's panel included), as artifact_browse and a decision
   * page's Preview take it: the version the owner's panel opened last may
   * be older. A page and a
   * folder preview, on an origin of this load's own (db/previews.ts `loadOrigin`):
   * another frame of the same page, or its own tab, is another origin, and
   * reaches nothing of this one. Named once its listener stands there
   * (preview.ts `ready`): a frame or a tab sent to it at once finds it
   * open. Undefined when no session or project holds it.
   */
  const artifactAddress = async (id: string) => {
    const row = artifacts.newest(id);
    const owner = row && originKeyOf(row.id);
    if (!(row && owner)) {
      return;
    }
    if (loadsAlone(row)) {
      return await loadAddress(row);
    }
    const target = { artifact: shownArtifact(row), revision: "", show: "" };
    const key = frameKey(row.instanceId ?? owner, target);
    if (key === undefined) {
      return;
    }
    const address = await previewListeners.ready(key);
    return isProblem(address) ? address : { address, key };
  };

  /**
   * Presented artifacts' stages, each showing its own artifact (`tabTarget`) and
   * following the one session that made it (artifact-session.ts): its
   * row's name and place, whether it works, the machines. Read as the board
   * reads them, for one row.
   */
  const artifactSessions = createArtifactSessions({
    shown: (instanceId, artifactId) => {
      const target = tabTarget(artifactId);
      const row = db.artifacts.get(artifactId);
      const key = target ? browserKeyOf(target) : null;
      // The session's open browser ask for that browser: by its artifact or its key.
      const asked = key
        ? pending.list().find((envelope) => {
            const named = envelope.payload.browserAsk;
            return (
              envelope.instanceId === instanceId &&
              !!named &&
              (named.artifactId === target?.artifact.id || named.key === key)
            );
          })
        : undefined;
      const browserAsk = asked?.payload.browserAsk;
      const machineId = key
        ? db.listedInstancesByIds([instanceId])[0]?.machineId
        : undefined;
      return {
        ask:
          asked?.requestId && browserAsk
            ? { requestId: asked.requestId, browserAsk }
            : null,
        browser:
          key && machineId
            ? (browsers
                .list()
                .find(
                  (one) => one.key === key && one.machineId === machineId
                ) ?? null)
            : null,
        // A port opened for one its tab never loads from is taken from the page on its way.
        preview:
          target && row
            ? shownFrame(instanceId, target, !loadsAlone(row))
            : null,
        questions: questionsOn(artifactId),
      };
    },
    session: (instanceId) => {
      const [row] = db.listedBoardInstancesByIds([instanceId]);
      return row
        ? {
            id: row.id,
            title: row.title ?? null,
            cwd: row.cwd,
            machineId: row.machineId,
            projectId: row.projectId ?? null,
          }
        : null;
    },
    machines: () =>
      db.machineFacts().map((agent) => ({
        machineId: agent.machineId,
        hostname: agent.hostname,
        os: agent.os,
        online: registry.agent(agent.machineId) !== undefined,
      })),
    // As a dashboard reads a session it follows no stream of: its pulse,
    // a project move it waits on, a delegate it parents still running.
    working: (instanceId) =>
      pulses.get(instanceId)?.activity === "working" ||
      db.getInstancesByIds([instanceId])[0]?.status === "moving" ||
      board.runningDelegates(instanceId) > 0,
    holds: (instanceId, artifactId) => tabSessionOf(artifactId) === instanceId,
  });

  // The board read whole, once everything it lays its rows from is made;
  // from here on each keeper's word and each write moves only its entries.
  // What it is handed of a keeper made below is read when it publishes.
  /** Every session's plan, made further down: the board says which sessions moved from its start. */
  const plansPort = portOf<Plans | undefined>("plans", undefined);
  board.start({
    rows: {
      queuedSends: (instanceId) => sendsPending.count(instanceId),
      moveRefusal: (row) => moveRefusalOf(row),
      stall: (instanceId) => stallOfPort.now()(instanceId),
      stalledNow: () => stalledNowPort.now()(),
    },
    machines: {
      fleetReady: (machineId) => fleetSyncs.isReady(machineId),
      lostAt: (machineId) => contact.lostAt(machineId),
      ownMachineId: () => ownMachineIdRead,
    },
    lists: {
      handoffs: () => Object.fromEntries(handoffs),
      continuations: () => continuationTable(),
      noticesSeen: {
        damaged: () => noticesSeen.damaged(),
        ids: () => noticesSeen.ids(),
      },
      previewSettings: () => previewListeners.settings(),
      shownFrame: (instanceId, target, open) =>
        shownFrame(instanceId, target, open),
    },
    followers: {
      viewsHear: (changes) => viewsThread.hear(changes),
      followSessions: (ids) => workItems.followSessions(ids),
      // What waited for a session to run, or can't now (triggers.ts, artifacts/service.ts).
      statusesMoved: (ids) => {
        for (const id of ids) {
          const looked = triggersPort.now()?.statusMoved(id);
          if (looked) {
            detach(looked, "held sends as a session moved");
          }
          artifacts.statusMoved(id);
        }
      },
      processesUp: (ids) => {
        for (const id of ids) {
          processUp(id);
        }
      },
      toolInputsChanged: () => toolInputsChangedPort.now()(),
      toolsMoved: (ids) => toolsMovedPort.now()(ids),
      ruleFactsMoved: () => ruleEngine.forgetFacts(),
      laneSessionsMoved: (ids) => artifactLane.sessionsMoved(ids),
      planSessionsMoved: (ids) => plansPort.now()?.sessionsMoved(ids),
      storedRowsMoved: (ids, machines) => storedRecent.rowsMoved(ids, machines),
      tabMoved: (move) => artifactSessions.moved(move),
    },
  });
  // Each machine's update state, kept as it moves (db `keepBinaryUpdate`):
  // what the update list and its row say once it is offline, and through
  // this hub's restart. Its socket's close forgets the live one alone.
  binaryUpdateStates.hear((machineId) => {
    const state = binaryUpdateStates.get(machineId);
    if (state) {
      db.keepBinaryUpdate(machineId, state);
    }
  });
  handoffs.hear(() => board.listMoved("handoffs"));
  /**
   * Sessions an input of whose own tool list moved (db board-log.ts
   * `tools`): their open lists looked at, once the MCP server exists below.
   */
  const toolsMovedPort = portOf<(ids: readonly string[]) => void>(
    "toolsMoved",
    (): void => undefined
  );
  /** A connection's tools, a delegate type, an area or the fleet moved: every listing made again, once the MCP server exists below. */
  const toolInputsChangedPort = portOf<() => void>(
    "toolInputsChanged",
    (): void => undefined
  );

  /**
   * Whether a fork has yet to be written to: its first turn names it
   * ({@link nameFromLiveTurn}), and the history it copied opens with its
   * origin's first words, which name the origin.
   */
  const awaitsOwnWords = (instanceId: string): boolean =>
    awaitingFirstTurn.has(instanceId) &&
    !!db.getInstancesByIds([instanceId])[0]?.forkedFrom;

  /**
   * Names an unnamed row after what its session was first asked to do, using
   * core's cleaning so the string is identical to the one the dashboard derives
   * from the transcript. Write-once and never over a given title, so this can
   * be called from every path that might see the first message first; a fork
   * still waiting for its own is not named here ({@link awaitsOwnWords}).
   */
  const nameFromFirstTurn = (instanceId: string, raw: string): string => {
    if (awaitsOwnWords(instanceId)) {
      return "";
    }
    const derived = deriveTitleFromFirstMessage(raw);
    if (derived) {
      db.noteDerivedTitle(instanceId, derived);
    }
    return derived;
  };

  /**
   * A live turn for a session the hub started: if it is the first thing said,
   * it is the session's name. Consumed either way — the second turn is not a
   * first message, and a turn with no text of its own never was.
   */
  /**
   * The words a stored transcript opens with: its oldest user turn that names
   * a session, never one CawCo wrote whole (its word to a fork), nor one of
   * another session than those `row`'s work is for (core `namesItsReader`):
   * with no row, its transcript is all that says who that is. A transcript
   * starts with the reader's own ask, so this is what the conversation is
   * called — and it is the same entry the dashboard's folding layer picks
   * when it names a session client-side.
   */
  const firstTurnOf = (
    transcript: unknown[],
    row: InstanceRow | undefined
  ): string | undefined => {
    const askers = row && askersOf(row);
    for (const entry of transcript) {
      const text = userTurnText(entry);
      if (
        text &&
        (!askers || namesItsReader(text, askers)) &&
        deriveTitleFromFirstMessage(text)
      ) {
        return text;
      }
    }
    return undefined;
  };

  /**
   * Names the machine's stored conversations that nothing has ever named, off
   * its catalog as find last read it (find.ts) — a
   * catalog entry carries the session's first prompt, so this costs no
   * transcript reads.
   *
   * Run as a daemon registers, after that read, and free in the steady
   * state: the query for unnamed rows comes back empty. Only the same
   * `firstPrompt` the dashboard would name a stored session by is used — a
   * harness summary is a different string, and a row named with one would
   * disagree with the strip it is meant to agree with.
   */
  const nameStoredSessions = async (machineId: string): Promise<void> => {
    const unnamed = db.unnamedSessions(machineId);
    if (unnamed.length === 0) {
      return;
    }

    // Name from whatever the catalog carries, in the SAME precedence the
    // dashboard resolves a stored session by (`sessionTitle`): a given title
    // (customTitle / summary) first, then the first prompt. claude reports
    // `firstPrompt`; opencode and pi report a real `customTitle` and NO prompt,
    // so reading only `firstPrompt` left every opencode/pi row unnamed at rest.
    // The row's stored title wins in `resolveSessionTitle` either way, so naming
    // from the given title is not a mismatch with what the client would show.
    // Only these sessions' entries of the catalog, asked of the views thread
    // that keeps it (views/catalogs.ts).
    const listed = await find.catalogSessions(
      machineId,
      unnamed.flatMap((row) => (row.sessionId ? [row.sessionId] : []))
    );
    const names = new Map(
      listed.map((info) => {
        const source =
          (info.customTitle || info.summary)?.trim() || info.firstPrompt;
        return [info.sessionId, source ?? ""] as const;
      })
    );

    for (const row of unnamed) {
      const source = row.sessionId ? names.get(row.sessionId) : undefined;
      const name =
        source && namesItsReader(source, askersOf(row))
          ? deriveTitleFromFirstMessage(source)
          : "";
      if (name && !awaitsOwnWords(row.id)) {
        db.noteDerivedTitle(row.id, name);
      }
    }
  };

  /** Whether a send is the person's, or of a session whose work `row`'s is; a harness's echo, which says no origin, is told by its words alone ({@link namesItsReader}). */
  const fromAsker = (message: unknown, row: InstanceRow): boolean => {
    const origin =
      isRecord(message) && isRecord(message.origin) ? message.origin : null;
    if (origin === null || origin.kind === "human") {
      return true;
    }
    return (
      origin.kind === "peer" &&
      typeof origin.fromSession === "string" &&
      askersOf(row).includes(shortId(origin.fromSession))
    );
  };

  const nameFromLiveTurn = (instanceId: string, message: unknown): void => {
    if (!awaitingFirstTurn.has(instanceId)) {
      return;
    }
    // Everything that is not a reader speaking — an init frame, a tool result
    // coming back on the same channel — leaves the session still unnamed and
    // still waiting: the first *words* are the name, whenever they arrive,
    // and CawCo's own (its word to a fork) are none, nor another session's
    // unless this one's work is for it.
    const text = userTurnText(message);
    const [row] = db.getInstancesByIds([instanceId]);
    if (!(
      text &&
      row &&
      deriveTitleFromFirstMessage(text) &&
      namesItsReader(text, askersOf(row)) &&
      fromAsker(message, row)
    )) {
      return;
    }
    awaitingFirstTurn.delete(instanceId);
    nameFromFirstTurn(instanceId, text);
  };

  /**
   * One line of the hub's record of a delegate's traffic, to every dashboard,
   * the moment it is written — the same reason the instance rows are pushed:
   * a reader watching either session should see the ask, the answer and the
   * report as they happen rather than on their next re-fetch.
   */
  const publishDelegateEvent = (
    machineId: string,
    event: DelegateEvent
  ): void => {
    registry.broadcast({
      verb: "frames",
      machineId,
      instanceId: event.instanceId,
      payload: {
        kind: "delegate_event",
        instanceId: event.instanceId,
        event,
      } satisfies FramePayload,
    });
    checkMoved(event.instanceId);
  };

  /**
   * Files an answer to a delegate's ask, whichever way it arrived — the parent's
   * `answer_delegate`, the relay route, or a reader clicking it in the dashboard
   * once it escalated — and closes the ask it settles. An answer to anything
   * else (an ask never routed to a parent: an ordinary session's own, or one
   * a session another session started) is nobody's record.
   */
  const recordDelegateAnswer = (
    machineId: string,
    instanceId: string,
    requestId: string,
    result: PermissionResult,
    from: AnswerFrom
  ): void => {
    const parentInstanceId = db.delegateAsk(requestId)?.parentInstanceId;
    if (!parentInstanceId) {
      return;
    }

    const { behavior } = result;
    const answers = peekAnswers(result);
    publishDelegateEvent(
      machineId,
      db.recordDelegateEvent({
        instanceId,
        parentInstanceId,
        kind: "answer",
        requestId,
        payload: {
          behavior,
          ...(answers ? { answers } : {}),
          ...(from.via === "fullSend"
            ? {}
            : { by: from.via === "session" ? "session" : "person" }),
        },
      })
    );
    db.settleDelegateAsk(
      requestId,
      behavior === "deny" ? "denied" : "answered"
    );
  };

  /**
   * The newest release of each CLI CawCo keeps current on every machine
   * (core `ToolSpec.release`: Claude Code), read as the hub starts and every
   * 30 minutes (tool-releases.ts); after each read, every online machine is
   * sent what it is owed (tool-installs.ts `keepCopiesOn`).
   */
  const toolReleases = new ToolReleases({
    urls: TOOL_RELEASES,
    lifetime,
    name: (toolId) => toolSpec(toolId)?.name ?? toolId,
    read: () => keepCopiesOn(),
  });

  /**
   * A machine's report naming a copy CawCo took into its care once, as the
   * copy CawCo was already keeping current (agent tools.ts `takeOverKept`),
   * said in the hub's log the first time its cell says so.
   */
  const sayTakenOver = (machineId: string, tools: ToolStatus[]): void => {
    const before = db.agentTools(machineId);
    for (const tool of tools) {
      const copy = tool.copy?.by === "cawco" ? tool.copy : undefined;
      const was = before[tool.id]?.copy;
      if (copy?.takenOver && !(was?.by === "cawco" && was.takenOver)) {
        console.info(
          `[hub] ${toolSpec(tool.id)?.name ?? tool.id} ${tool.version ?? "(no version said)"} on ${machineName(machineId)} is CawCo's from now on: CawCo was keeping it current before its machine kept a record of CawCo's installs`
        );
      }
    }
  };

  /** Every known machine's fleet items hashed, before the hub listens (fleet-sync.ts `warmHashes`). */
  const warmFleetHashes = (): void => {
    for (const { machineId } of db.namedMachines()) {
      warmHashes(machineFleetItems(machineId));
    }
  };

  const versioned = db.versionStoredOnce();
  if (versioned) {
    console.log(
      `[hub] versions read off the stored files: ${versioned.skills.versioned} of ${versioned.skills.of} skill(s), ${versioned.plugins.versioned} of ${versioned.plugins.of} plugin(s)`
    );
  }
  lifetime.every("update check", UPDATE_CHECK_MS, () => {
    detach(checkSources(), "update check");
  });

  /**
   * A machine's own account of what it has of the fleet, kept as its
   * `agents.fleet`: a sync's answer or a status read's, whoever asked, or
   * one it sent unasked when a reading moved with no fleet change
   * (`fleet_report`). What the sync carried rides with it (`riding`).
   */
  const keepFleetReport = (
    machineId: string,
    agent: MachineSocket,
    peeked: FleetSyncReport,
    riding: RidingChanges | undefined
  ): void => {
    // A project's rows are placed at each of its places on the machine,
    // which says each place's state; the hub keeps one state per row, the
    // worst of its places.
    const report = keptAs(
      FleetSyncReportSchema,
      foldPlaced(peeked),
      "a machine's fleet report"
    );
    // Compare the machine's persisted content before overwriting its report;
    // timestamps and insertion order cannot cause a reload.
    const previous = db.agentFleet(machineId);
    /** The names whose content hash moved: added, removed or changed. */
    const moved = (
      before: Record<string, string> = {},
      after: Record<string, string> = {}
    ): Set<string> =>
      new Set(
        [...Object.keys(before), ...Object.keys(after)].filter(
          (key) => before[key] !== after[key]
        )
      );
    const pluginsChanged =
      moved(previous?.have?.plugins, report.have?.plugins).size > 0;
    const hooksChanged = !Bun.deepEquals(
      previous?.hooks ?? {},
      report.hooks ?? {}
    );
    db.setAgentFleet(machineId, report);
    refreshSessions(machineId, agent, {
      skills: moved(previous?.have?.skills, report.have?.skills),
      plugins: pluginsChanged,
      hooks: hooksChanged,
    });
    sendMcpChanges(machineId, riding);
    connectAsks.look(machineId);
  };

  /** Why a fleet row cannot be bound to `projectId`, or nothing when it can (null and left out always can). */
  /**
   * A fleet row merged over what is stored, with the binding the write
   * asked: a project asked lets go of a stored area, an area asked of a
   * stored project, and neither asked keeps what was stored.
   */
  const boundAsAsked = <Row extends { areaId?: unknown; projectId?: unknown }>(
    merged: Row,
    asked: { areaId?: string | null; projectId?: string | null }
  ): Omit<Row, "areaId" | "projectId"> &
    Partial<Pick<Row, "areaId" | "projectId">> => {
    const { projectId, areaId, ...rest } = merged;
    if (asked.areaId) {
      return { ...rest, areaId };
    }
    if (asked.projectId) {
      return { ...rest, projectId };
    }
    return {
      ...rest,
      ...(projectId === undefined ? {} : { projectId }),
      ...(areaId === undefined ? {} : { areaId }),
    };
  };

  /**
   * A hook as a partial write leaves it: each given field over what is
   * stored, `null` clearing one, its binding as asked ({@link boundAsAsked}),
   * read as a hook by its stored shape (core `HookDraft`); or what is wrong
   * with it, when it does not read as one.
   */
  const hookDraftOf = (
    current: FleetHook | undefined,
    patch: Record<string, unknown> & {
      areaId?: string | null;
      projectId?: string | null;
    }
  ): HookDraft | string => {
    const merged: Record<string, unknown> = {};
    if (current) {
      const { id: _id, hash: _hash, ...stored } = current;
      Object.assign(merged, stored);
    }
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) {
        delete merged[key];
      } else if (value !== undefined) {
        merged[key] = value;
      }
    }
    const read = HookDraftSchema.safeParse(boundAsAsked(merged, patch));
    return read.success ? read.data : z.prettifyError(read.error);
  };

  const boundProblem = ({
    projectId,
    areaId,
  }: {
    areaId?: string | null;
    projectId?: string | null;
  }): string | undefined => {
    if (projectId && areaId) {
      return areaWords.boundTwice;
    }
    if (projectId && !db.project(projectId)) {
      return `There is no project ${projectId} on this hub.`;
    }
    return areaId && !db.areas.get(areaId)
      ? areaWords.scopeNoArea(areaId)
      : undefined;
  };

  /**
   * Why a fleet row cannot be shared, or nothing when it can: a shared server
   * is one each machine's agent starts once for every session, so it is a
   * command, and the whole fleet's (a project's runs in each of its places).
   */
  const sharedProblem = (
    name: string,
    config: Record<string, unknown>,
    /** The project or area it is bound to; none for every machine's. */
    bound: string | null | undefined,
    shared: boolean
  ): string | undefined => {
    if (!shared) {
      return;
    }
    if (typeof config.command !== "string") {
      return "Only a server CawCo starts from a command can be shared; a server reached by URL is one instance already.";
    }
    // Each session's browser tool reaches its own browser door (the agent's
    // browser/door.ts), its page state its own.
    if (name === BROWSER_TOOL) {
      return "chrome-devtools reaches each session's own browser door, so it cannot be shared.";
    }
    return bound
      ? "A project's or an area's server runs in each of its places, so it cannot be shared. Share it as a fleet server, or keep it per session."
      : undefined;
  };

  /** Tells every dashboard the projects changed: each reads them again. */
  const projectsChanged = (): void => {
    registry.broadcast({
      verb: "frames",
      machineId: "hub",
      payload: { kind: "projects.changed" },
    });
  };

  // A checkout added or removed: every dashboard reads the projects again,
  // and its machine is sent what moved there: the project's rows with the
  // checkout named among them, which the machine places there or takes
  // away. A checkout of a project with no rows moves nothing, and nothing
  // is sent.
  onPlacesChanged((machineId, projectId) => {
    projectsChanged();
    fleetSyncs.changed("a place changed", { machineId });
    if (projectId) {
      workPlacesMoved(projectId);
    }
  });

  /**
   * A project's folders moved, or what its work asks of them: everything of
   * it that waits for a folder is looked at again (a task's start, a held
   * trigger, a routine's run, a queued delegate), and the person's question
   * says what still waits (place-question.ts).
   */
  const workPlacesMoved = (projectId: string): void => {
    dispatcher.placesMoved(projectId);
    detach(triggers.rerunHeld(projectId), "triggers held for a folder");
    routines.placesMoved(projectId);
    workItems.resumeQueued();
    offersWaiting.changed();
  };

  /**
   * A project's folder was moved away (its delete, a merge): every machine's
   * agent checks each workspace boundary there for an access its policy no
   * longer grants (agent boundary/looks.ts `recheckNarrowed`): a workspace of that
   * project read the folder, and its boundary must not go on reading it.
   */
  const projectFolderMoved = (): void => {
    fleetSyncs.changed("a project folder moved", { recheck: true });
  };

  /** Forgotten projects, set aside in the trash and brought back (project-trash.ts). */
  const forgottenProjects = projectTrash(db);

  /** Projects deleted for good, live or forgotten (project-delete.ts). */
  const deletedProjects = projectDelete({
    call: (machineId, method, args) => callMachine(machineId, method, args),
    db,
    endSession: (instanceId, intent) =>
      endSession(instanceId, intent, {
        kind: "hub",
        why: "its project was deleted for good",
      }),
    machineName: (machineId) => machineName(machineId),
    online: (machineId) => !!registry.agent(machineId),
    removeBrowser: (key, machineId) => browsers.remove(key, machineId),
    stillRunning: (projectId) => projectStops.stillRunning(projectId),
  });

  /**
   * The presence id a request's tab sent (core `PRESENCE_HEADER`), when it is
   * one: the journal names who asked by it.
   */
  const presenceSaid = (request: Request): string | null => {
    const said = request.headers.get(PRESENCE_HEADER);
    return said && PRESENCE_ID.test(said) ? said : null;
  };

  /** Who asked, as a journal line names them: the tab's presence and the caller the gate read. */
  const askerOf = (request: Request): string => {
    const caller = hubAuth.callerOf(request, null);
    return `presence=${presenceSaid(request) ?? "none"} caller=${callerWords(caller)}`;
  };

  /**
   * A project forgotten or brought back: every dashboard hears of the
   * projects again, each machine it has or had a place on takes its places
   * (and their hooks) again, and a folder that moved has every boundary that
   * read it checked.
   */
  const projectMoved = (
    projectId: string,
    machines: Iterable<string>,
    folderMoved: boolean
  ): void => {
    projectsChanged();
    // Its store's rows went with it, or came back: read again at the next join.
    pageStores.drop({ scope: "project", id: projectId });
    for (const machineId of new Set(machines)) {
      placesChanged(machineId, projectId);
    }
    if (folderMoved) {
      projectFolderMoved();
    }
  };

  /**
   * A project's browsers stopped as it is forgotten, their profiles (its
   * sign-ins) kept on their machines for its restore: undefined once they
   * are, else what kept one running, in the hub's words, and the project
   * is kept.
   */
  const stopProjectBrowsers = async (
    projectId: string
  ): Promise<string | undefined> => {
    const kept = await browsers.forgetProject(projectId);
    return kept?.response.detail;
  };

  /** A caller as a journal line names it: its kind, and its device, session or machine. */
  const callerWords = (caller: Caller): string => {
    switch (caller.kind) {
      case "owner":
        return caller.device
          ? `owner:${JSON.stringify(caller.device.name)}`
          : "owner";
      case "reader":
        return `reader:${JSON.stringify(caller.device.name)}`;
      case "session":
        return `session:${caller.instanceId ?? "unknown"}`;
      case "machine":
        return `machine:${caller.machineId}`;
      case "browser":
        return caller.pass
          ? `browser:${caller.pass.machineId}/${caller.pass.key}`
          : "browser:unverified";
      case "anonymous":
        return caller.kind;
      default:
        throw unreachable(caller);
    }
  };

  const mcpChanges = new FleetMcpChanges(db.fleetConfig().mcp);
  /**
   * Every change of the fleet's MCP servers passes here: a write, a removal, a
   * sign-in, a sign-out (a refused refresh, an upstream 401), a re-probe that
   * moved a server's auth. Each machine is synced, and once its sync has
   * written the change, its live sessions take it in place ({@link sendMcpChanges}).
   */
  const announceMcp = (): void => {
    const servers = db.fleetConfig().mcp;
    mcpChanges.note(
      servers,
      db.namedMachines().map((row) => row.machineId)
    );
    registry.broadcast({
      verb: "frames",
      machineId: "",
      // What a screen is told says every secret as set (core fleet-secrets.ts);
      // the machines are sent the real values by the sync above.
      payload: { kind: "fleet_mcp", servers: servers.map(maskMcpServer) },
    } satisfies HubEnvelope<"frames">);
    fleetChanged();
  };
  /** A fleet server as a read says it (core fleet-secrets.ts): every secret as set. */
  const maskedMcp = (name: string) => {
    const row = db.fleetConfig().mcp.find((one) => one.name === name);
    return row && maskMcpServer(row);
  };
  // A sign-in that ended without the person is pushed, routed by presence;
  // the next sign-in takes that push down.
  const fleetMcp = new FleetMcp(db, announceMcp, lifetime, {
    ended: (ended) => push.mcpSignInEnded(ended),
    hubMachine: () =>
      ownMachineIdRead ? machineName(ownMachineIdRead) : osHostname(),
    signedIn: (name) => {
      push.mcpSignedIn(name);
      // Every connect ask for it leaves the screens, its session told once it has taken the sign-in.
      connectAsks.signedIn(name);
    },
  });
  /**
   * What each finished item changed, worked out for those still owed it (db
   * item-changes.ts): a report from before its rows were kept, or one taken
   * over from an undone update as the database opened. A slice a job, wanted again while
   * more are owed, so the loop is the hub's between them.
   */
  const keepItemChanges = (): void => {
    lifetime.jobs.want({
      key: "finished items' changes",
      name: "finished items' changes",
      priority: "background",
      run: () => {
        if (db.keepOwedChanges(ITEM_CHANGES_SLICE_MS)) {
          keepItemChanges();
        }
      },
    });
  };
  /**
   * The fleet's URL servers settled by a serving hub's startup discovery:
   * what the fleet's reads wait on. Its discovery begins once the hub
   * listens (`startWork`), so a register heard before then waits for it; a
   * hub built only to be read settles it at once.
   */
  const mcpDiscovered = Promise.withResolvers<unknown>();
  const mcpReady: Promise<unknown> = mcpDiscovered.promise;
  onPermissionAnswer(pending, answerPendingPermission);

  /**
   * Sessions whose account changes at their next launch: each relaunches
   * when its turn ends, or is carried as its machine registers
   * ({@link takeUpMovesOn}). A model that crossed an account provider has
   * already put its account on the row (`to` absent). A person's move has
   * not: a row names the account its running process reads, so its
   * account's readings and sign-in stay that process's until it is
   * replaced; the next launch of the row takes `to` and writes `move`
   * ({@link takeOwedMove}).
   *
   * The database's record (db `owedMoves`, table `owed_moves`) is the one
   * source: a hub restart, as every nightly install makes, carries out what
   * it holds. Each change goes out on the board, whose rows say the move a
   * session owes (InstanceRow `owedMove`), so a dashboard loaded before it
   * is carried says it waits.
   */
  const owedMoves = {
    get: db.owedMoves.get,
    has: db.owedMoves.has,
    list: db.owedMoves.list,
    set: (instanceId: string, owed: OwedMove): void => {
      // A move asked again: the one that didn't happen is no longer news.
      forgetMoveRefusal(instanceId);
      db.owedMoves.set(instanceId, owed);
    },
    delete: (instanceId: string): void => {
      db.owedMoves.delete(instanceId);
    },
  };

  /** Every session's blocks, built here once, whether or not anyone watches. */
  const transcripts = createTranscripts({
    lifetime,
    laws,
    readHistory,
    readOlder,
    anchor: (instanceId, lineId, after) =>
      db.anchorLine(instanceId, lineId, after),
    build: (machineId) => db.machineFactsOf(machineId)?.build?.commit,
    cutStream: (instanceId) => streams.cut(instanceId),
    instanceOf: (machineId, harness, sessionKey) => {
      const row = db.instanceBySessionId(sessionKey);
      return row?.machineId === machineId && row.harness === harness
        ? row.id
        : undefined;
    },
    reset: (instanceId) => streams.resetFollowers(instanceId),
    sequence: (instanceId, frame) => {
      streams.sequence(instanceId, frame);
    },
    head: (instanceId) => streams.head(instanceId),
    hubRun,
    followed: (instanceId) => streams.followerCount(instanceId) > 0,
    live: (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      return row?.status === "running";
    },
    commands: (instanceId) => db.instanceCommands(instanceId) ?? undefined,
    cuts: (instanceId) => db.turnCuts.of(instanceId),
    denied: (instanceId, toolId) => db.asks.denied(instanceId, toolId),
    deleting: (instanceId) => deletesSession(db.endIntentOf(instanceId)),
    tooling: (instanceId) => db.instanceTooling(instanceId) ?? undefined,
    inCall: (instanceId) => {
      const pulse = pulses.get(instanceId);
      return pulse !== undefined && pulseInCall(pulse);
    },
    rewinding: (instanceId) => db.rewinds.of(instanceId) !== undefined,
  });

  /**
   * A setting's pick on its way to a session's process, by its request: the
   * session's row takes it once the process says it applied it, and keeps
   * it for its next launch when no process was there to take it (agent-
   * socket control-replies.ts), never one it refused.
   */
  const pickAsks = new Map<string, { instanceId: string; pick: SettingPick }>();

  /**
   * What a dashboard's spawn does to a transcript. A rewind (`atMessage`)
   * cuts it back to its turn, as the process it starts reads it, and is the
   * hub's until its machine has made it (db rewinds.ts); a start refused
   * puts the transcript back whole. A fork's reads its history from the
   * conversation it branches (history.ts `historyWhere`).
   */
  const noteRewind = (
    instanceId: string,
    { resume }: Pick<SpawnPayload, "resume">
  ): void => {
    if (resume?.atMessage && !resume.fork) {
      db.rewinds.ask(instanceId, resume.atMessage);
      // The last thing it said is the message it is back at, which the read
      // below says: a send that fails is placed after that one.
      anchors.delete(instanceId);
      unanswered.delete(instanceId);
      transcripts.reread(instanceId, resume.atMessage);
    }
  };

  // Delegate types (fleet-wide `delegate` presets): a standalone table on the
  // hub's connection (delegate-types.ts) and a route group, mounted rather
  // than folded into the routes below.
  const { delegateTypes } = db;
  // The unused skills and servers routine's findings, proposals and kept
  // items (unused-trim.ts): its proposals asked through each set's own write.
  const trim = createTrim({
    calls: (asked) => capabilityCalls(db, asked),
    db,
    projectSet: (projectId) => projectStartingSet(projectId).set ?? null,
    types: delegateTypes,
    askAdmin: (actor, name, input, toolUseId) =>
      hubAsks.ask(actor, name, input, toolUseId),
    askProjectSet: async (actor, set, reason, toolUseId) => {
      const projectSettings = projectSettingsPort.now();
      if (!projectSettings) {
        throw new Error("The hub's project settings aren't made yet.");
      }
      const result = await projectSettings.tool(actor, toolUseId).call({
        changes: [{ kind: "set_starting_set", starting_set: set }],
        reason,
        ask: true,
      });
      return (result.content ?? [])
        .map((part) => (part.type === "text" ? (part.text ?? "") : ""))
        .join("\n");
    },
  });
  // Filled below, once the connections are made: the asks held across a
  // restart are stamped here first, their tools' word kept on each.
  const toolDestroysPort = portOf<(tool: string) => boolean>(
    "toolDestroys",
    () => false
  );
  // What each ask says on every surface, read as it parks (ask-presentation.ts).
  pending.presentWith(
    createAskPresenter(
      db,
      delegateTypes,
      (owner, projectId) => trim.standing(owner, projectId),
      (tool) => toolDestroysPort.now()(tool)
    )
  );
  // A project's own types (`delegates/*.md` in its folder) shadow the fleet's.
  const projectTypes = makeProjectDelegateTypes(
    delegateTypes,
    (projectId) => db.project(projectId)?.areaId ?? null
  );
  /**
   * What the delegate type on a row adds to a session brought back (a wake,
   * a restore): the same denials its first spawn had, read from the type as
   * it stands now.
   */
  function typeSettingsOf(
    row: Pick<InstanceRow, "delegateType" | "delegateTypeProject">
  ): Pick<SpawnPayload, "delegateType" | "denyTools" | "useInstead"> {
    if (!row.delegateType) {
      return {};
    }
    const type = projectTypes.resolveTypeFor(
      row.delegateTypeProject,
      row.delegateType
    );
    return {
      delegateType: {
        name: row.delegateType,
        ...(row.delegateTypeProject
          ? { projectId: row.delegateTypeProject }
          : {}),
      },
      ...typeDenials(type),
    };
  }
  /**
   * What a start begins with (starting-set.ts): its delegate type's set,
   * else its project's (project-starting-set.ts), read as they stand now:
   * every harness enforces one. A start that resumes a conversation
   * (a fork, a stored transcript) takes the set that conversation's row
   * began with, or none: its tools stay what its conversation began with.
   * Asked as the row first opens: the row keeps it (`db.openInstance`) and
   * every later spawn of it carries that ({@link bounded}), never the set as
   * it stands then, so a row that spawned before answers its own. A project
   * file that does not read, where the session would start with it, is the
   * start's refusal, in words naming the file: it never starts with
   * everything because a file did not read, as a stages.md that does not
   * read refuses a dispatch (dispatch.ts).
   */
  function startingSetOf(
    payload: Pick<
      NamedSpawn,
      | "clean"
      | "delegateType"
      | "instanceId"
      | "projectId"
      | "resume"
      | "skills"
    >
  ): { startingSet: StartingSet | null } | { refusal: string } {
    const opened = db.ownedInstance(payload.instanceId);
    if (opened?.spawnedAt) {
      return { startingSet: opened.startingSet };
    }
    if (payload.resume) {
      const began = db.instanceBySessionId(
        payload.resume.sessionKey
      )?.startingSet;
      // A conversation no row began: everything installed, as it started.
      return { startingSet: began ?? null };
    }
    const named = payload.delegateType;
    const project = payload.projectId
      ? db.project(payload.projectId)
      : undefined;
    const own = project ? projectStartingSet(project.id) : {};
    const type = named
      ? projectTypes.resolveTypeFor(named.projectId, named.name)?.startingSet
      : undefined;
    // The file is what it would start with: its type names no set, and a
    // clean start loads none.
    if (project && own.problems && !type && payload.clean !== true) {
      return {
        refusal: spawnWords.startingSetUnread(
          project.name,
          STARTING_SET_FILE,
          own.problems
        ),
      };
    }
    const set = sessionStartingSet({
      type,
      project: own.set,
      starters: project?.template ? TEMPLATE_SKILLS[project.template] : [],
      named: payload.skills,
    });
    // No set of its type's or its project's: everything installed.
    return { startingSet: set ?? null };
  }

  /** The machines connected now, in the order the hub keeps them. */
  const onlineMachines = (): string[] =>
    db
      .namedMachines()
      .map((agent) => agent.machineId)
      .filter((machineId) => registry.agent(machineId));

  const projectOut = createProjectOut(db, cawRunsOn);

  // Each project's spend cap: what holds its attempts and its Caw back (project-caps.ts).
  const caps = createCaps({
    db,
    // The cap no longer quiets the project: what it held while quiet goes
    // to one fresh session (triggers.ts `rerunHeld`). The router is made
    // further down, before any cap can move.
    freed: (projectId) =>
      detach(triggers.rerunHeld(projectId), "triggers held past the spend cap"),
    lifetime,
    publish: (payload) =>
      registry.broadcast({ verb: "frames", machineId: "hub", payload }),
  });
  /**
   * A machine-scoped daemon function, answered, or thrown as its cause
   * (`MachineProblem`): its machine away, silent, or its failure in the
   * machine's own words (502 machine-call-failed).
   */
  const callMachine: MachineCall = async (machineId, method, args) => {
    // A delegate's inputs admitted or read only look at its parent's files,
    // and a folder's checkout is only read (machine-calls.ts `asRead`); every other
    // method here changes the machine.
    const answer =
      method === CONTROL_INPUTS_ADMIT ||
      method === CONTROL_INPUTS_READ ||
      method === CONTROL_REPO_ROOT ||
      method === CONTROL_SESSION_SERVERS
        ? await hubRead(machineId, method, args, `the hub's ${method}`)
        : await callAgent(machineId, method, args);
    switch (answer.kind) {
      case "unanswered":
        throw new MachineProblem(
          unansweredIn(machineId, answer, {
            away: machineFault(machineId, "offline"),
            silent: `${machineName(machineId)} didn't answer ${method} within ${secondsOf(answer.after)} s. Try again in a moment.`,
          })
        );
      case "answered":
        if (!answer.value.ok) {
          // A cut again's commit gone from origin, and a folder that is away,
          // keep their kind as their code: whether the cut is asked again is
          // decided by it (workspaces.ts `cutStop`).
          throw new MachineProblem(
            failedProblem(
              answer.value,
              refusalCode(answer.value.refusal),
              `${method} failed on ${machineName(machineId)}`
            )
          );
        }
        return answer.value.result;
      default:
        throw unreachable(answer);
    }
  };
  /** Who stops a work item's session once the item is over or its workspace closed: the hub. */
  const ITEM_OVER: EndedBy = {
    kind: "hub",
    why: "its work item is over, or its workspace was closed",
  };
  // The hub's offers waiting on the person (offers-waiting.ts): Needs you
  // lists them, never the project's Caw chat. A design offer's sources are
  // read from design-offers.ts, made further down, once one is listed.
  const offersWaiting = createOffersWaiting({
    broadcast: (frame) =>
      registry.broadcast({ verb: "frames", machineId: "hub", payload: frame }),
    db,
    outsiders: () => outsiders.held(),
    places: () => placeQuestion.open(),
    sources: (projectId) => designOffers.sources(projectId),
  });
  /** Where a project's work runs, asked of the person while some of it waits for a folder (place-question.ts). */
  const placeQuestion = createPlaceQuestion({
    db,
    placesMoved: workPlacesMoved,
    tasks: { update: (...asked) => tasks.update(...asked) },
    workItems: () => workItems,
    workPlaces,
  });
  // A plain folder made a git repository when it is first needed as one.
  const placeRepos = createPlaceRepos({ call: callMachine, lifetime });
  /**
   * A stage frame of machine `machineId` kept, a place's sheet stage's or
   * any workspace's preview server's or sheet's alike: one that fell asleep
   * settles the clone it ran in (work-items.ts `settleStagesOf`), as nothing
   * runs there now.
   */
  const stageHeard = (machineId: string, frame: StageFrame): void => {
    machineStages.heard(machineId, frame);
    if (frame.state.status === "asleep") {
      workItems.settleStagesOf(frame.workspace);
    }
  };
  /** The open questions a session waits on, whoever is to answer them (answer-waits.ts). */
  const waitsOnAnswer = createAnswerWaits({
    changing: changing.ofAsker,
    db,
    made: (instanceId) => artifacts.madeWaiting(instanceId),
    needs: () => artifactLane.now().needs,
    parked: () => pending.list(),
  });
  /** What the check of a session's work waits on (check-waits.ts); the checks are made further down, and none runs before the hub is up. */
  const checkWaits = createCheckWaits({
    answerWait: waitsOnAnswer,
    instance: (id) => db.getInstancesByIds([id])[0],
    reviewerOf: (itemId) =>
      designVerify.reviewerOf(itemId) ?? acceptanceCheck.reviewerOf(itemId),
  });
  /** The waits sessions set on their plans' steps (step-waits.ts): set once plans exist. */
  const stepWaitsPort = portOf<StepWaits | undefined>("stepWaits", undefined);
  /**
   * The sessions whose asks moved since the last look: where one is a
   * check's reviewer, its worker's chip says what the check waits on
   * (work-items.ts `checkMoved`). Read once the step that moved them is
   * done, as the record of who answers an ask is written after it parks.
   */
  const asksMoved = new Set<string>();
  const checkMoved = (instanceId: string): void => {
    if (asksMoved.size === 0) {
      soon(() => {
        const moved = [...asksMoved];
        asksMoved.clear();
        for (const id of moved) {
          workItems.checkMoved(id);
        }
      });
    }
    asksMoved.add(instanceId);
  };
  pending.onMoved(checkMoved);
  /** What each work item made, read now, its linked results' states with it (linked.ts). */
  const linkedResults = createLinked({
    // What a work item made reads otherwise: every page is told.
    changed: (item, made) =>
      registry.broadcast({
        verb: "frames",
        machineId: "hub",
        payload: { kind: "made.changed", item, made },
      }),
    forgeRead: (machineId, url) =>
      askMachine(machineId, CONTROL_FORGE_READ, [{ url }]).pipe(
        Effect.map((answer) =>
          answer.kind === "unanswered" || !answer.value.ok
            ? undefined
            : answer.value.result
        )
      ),
    lifetime,
    live: (item) => isLive(item.state),
    markOf: (itemId) => db.sessionItems.markOf(itemId),
    mirrored: (ref) => db.taskLinks.mirrored(ref),
    online: (machineId) => Boolean(registry.agent(machineId)),
    ownedPulls: (instanceId) =>
      (db.sessionItems.ofSessions([instanceId]).get(instanceId) ?? []).map(
        (pull) => pull.url
      ),
    run: runOnMachine,
    watching: () => registry.hasDashboards(),
    workItem: (id) => db.workItem(id),
    workspace: (id) => db.workspacesNamed(id)[0],
  });
  /** What an item made, named by each thing's link: in its report, and in its acceptance check's evidence. */
  const madeLinesOf = (item: WorkItemRow): string =>
    linkedResults.reportLines(item, (id) => db.artifacts.get(id)?.title || id);
  // What a page watches is read again, and the page told when it reads
  // otherwise.
  lifetime.fork(
    "made refresh",
    linkedResults.refresh.pipe(Effect.repeat(Schedule.spaced(MADE_REFRESH)))
  );
  // Who made each commit (commit-makers.ts), by what the machines'
  // transcript indexes say of the commands that ran.
  const commitMakers = createCommitMakers({
    ask: async (machineId, ask) => {
      const answer = await hubRead(
        machineId,
        CONTROL_COMMIT_MAKERS,
        [ask],
        "who made a commit"
      );
      if (answer.kind === "unanswered" || !answer.value.ok) {
        throw new Error(searchMiss(answer));
      }
      if (!answer.value.result) {
        throw new Error("its answer named no commits");
      }
      return answer.value.result;
    },
    db,
    lifetime,
    online: () =>
      db
        .namedMachines()
        .map(({ machineId }) => machineId)
        .filter((machineId) => registry.agent(machineId)),
    runOnMachine: (machineId, cwd, cmd) => runOnMachine(machineId, cwd, cmd),
  });
  const workItems = createWorkItems({
    // A finish_item's artifacts, named as its session names them.
    artifactNamed: (instanceId, asked) => artifacts.named(instanceId, asked),
    workPlaces,
    placeHeldMoved: () => offersWaiting.changed(),
    // A hub-started session's conclusion, its transcript's last line.
    concluded: noteConcluded,
    // A delegate whose tools reach the fleet's chrome-devtools is told the
    // dashboard's address off this machine (core `withDashboardLine`).
    browserDashboard: (machineId, projectId) =>
      givesBrowserTool(machineId, projectId)
        ? delegateDashboard(registry, hubOwnNames())
        : undefined,
    // Undecided while the machine is away or has not read its custody since
    // it came back, and while it holds the session's process alive: neither
    // proves the session gone. Its machine's word that the process is gone
    // does, a start it refused among them, whatever it can read.
    custodyPending: (machineId, instanceId) =>
      !lifecycle.goneByWord(instanceId) &&
      (machineCustody.get(machineId)?.state !== "available" ||
        heldProcesses(machineCustody.get(machineId)).includes(instanceId)),
    db,
    // What a session hands by name (handed-inputs.ts), made further down;
    // nothing starts an item before the hub is up.
    resolveHanded: (caller, input) => handedInputs.resolve(caller, input),
    // What workspaces read of the hub (workspaces.ts `WorkspacesHub`).
    forWorkspaces: {
      commitMakers,
      directs: (from, instanceId) => {
        const [row] = db.getInstancesByIds([instanceId]);
        return row !== undefined && reach.above(row).has(from);
      },
      stageRuns: machineStages.hold,
      // A workspace's housekeeping that keeps failing: the session that
      // started its work hears it while it takes input; else you, in Needs
      // you, while the workspace stands. Never a trigger: nothing is started
      // for it.
      tellOfHousekeeping: (delegate, about, words) => {
        if (!tellLiveReportees(delegate, words.toSession, words.headline)) {
          watchPort
            .now()
            ?.tellYou(
              delegate,
              words.toPerson.title,
              words.toPerson.body,
              about
            );
        }
      },
      // Files set aside from a workspace's path: heard the same way, and in
      // Needs you standing until that is dealt with.
      tellOfFound: (delegate, workspaceId, { folder, ...words }) => {
        if (!tellLiveReportees(delegate, words.toSession, words.headline)) {
          watchPort
            .now()
            ?.tellFound(
              delegate,
              { body: words.toPerson, folder, title: words.headline },
              workspaceId
            );
        }
      },
      housekeepingHeard: (delegate, { cause, workspaceId }) =>
        reporteesHear(delegate) ||
        db
          .keptWatchNotices()
          .some(
            (one) => one.workspaceId === workspaceId && one.cause === cause
          ),
      // What a workspace serves that waits on the person refuses its archive
      // or discard (workspaces.ts `waitingFrom`); the artifacts service is
      // made above.
      waitingOnPerson: (served) => artifacts.waitingOnPerson(served),
      makingFrom: (id) => artifacts.makingFrom(id),
      reading: (instanceId) => notifications.reading(instanceId),
      // A routine's or design check's run, or a parent gone or over for
      // good, never decides the work its clone holds (workspaces.ts
      // `startedByNoOne`): it goes to a carry.
      starterGone: (parentInstanceId) => {
        if (isHubParent(parentInstanceId)) {
          return true;
        }
        const [parent] = db.getInstancesByIds([parentInstanceId]);
        return !parent || overForGood(parent);
      },
      // A send that wakes its session holds its finished item's workspace.
      sendWakes: (instanceId) => {
        const [row] = db.getInstancesByIds([instanceId]);
        return (
          !!row &&
          db.sendsIn(instanceId, ["pending"]).some((send) => {
            const { origin, shouldQuery } = send.body;
            return (
              !isKeepAlive(send.body) &&
              !!origin &&
              startsTurnIn(row, { origin, shouldQuery })
            );
          })
        );
      },
      launchesOn: nextLaunchOn,
      startsFreed: (machineId) => flushOwedStarts(machineId),
      workspaceChanged: (workspace) => {
        watchPort.now()?.workspaceChanged();
        // Archived or held, nothing runs in it: a stage it had is over.
        if (workspace.state !== "active") {
          machineStages.forget(workspace.id);
        }
        // Whether what it serves can be shown moves with it.
        previewsOfWorkspaceMoved(workspace);
      },
    },
    // What a landing reads of the hub (landing-run.ts `LandingsHub`).
    forLandings: {
      commitMakers,
      connection: (machineId) => registry.agent(machineId)?.id,
      madeLines: madeLinesOf,
      // A landing's pull request goes through the write door (writes.ts).
      writes: writeDoor,
      // What a pull request an attempt opens is titled by.
      taskTitle: (projectId, taskId) =>
        db.taskStanding(projectId, taskId)?.title,
      // Both copies a landing kept go to the person as tasks (kept-both-tasks.ts).
      keptBoth: (item, kept) => {
        const { projectId } = item;
        if (!projectId) {
          return;
        }
        lifetime.fork(
          "kept-both tasks",
          Effect.promise(() => keptBothTasks.file(projectId, kept, item.taskId))
        );
      },
    },
    startHeld: startHeldWords,
    // The design check (design-verify.ts) and the acceptance check
    // (acceptance-check.ts), made further down; nothing finishes an item
    // before the hub is up. A task that cannot be read is the
    // finish_item's problem.
    designHold: (item, submission) => designVerify.hold(item, submission),
    acceptanceHold: (item, submission) =>
      acceptanceCheck.hold(item, submission),
    checkChip: (itemId, held) => checkWaits.chip(itemId, held),
    checkHeld: (itemId) =>
      designVerify.held(itemId) || acceptanceCheck.held(itemId),
    lifetime,
    modelRefusal,
    online: (machineId) => Boolean(registry.agent(machineId)),
    // What a session waits on the person for: an item's session resting on
    // it is neither told to finish nor failed for idling.
    answerWait: waitsOnAnswer,
    pauses: (projectId) => caps.pauses(projectId),
    // A session already ended, or stopped with no process on its machine's
    // last custody reading, has nothing to confirm its stop: its stop is
    // stored and the end returns at once, as it does for a machine that is
    // away, on which nothing of its workspace is cleared either. Any other is
    // stopped and waited on while its machine holds the stop: one whose
    // machine cannot read its custody may have a process.
    end: async (instanceId) => {
      const row = db.ownedInstance(instanceId);
      if (!row) {
        return;
      }
      // Ended already, it has no process to stop: what it was sent since its
      // last stop, and not gone yet, this one ends.
      if (row.endIntent && row.endConfirmedAt) {
        stopGiven([instanceId], () => undefined);
        return;
      }
      if (
        OVER_STATUSES.has(row.status) &&
        (!registry.agent(row.machineId) ||
          lifecycle.ruledOut(row.machineId, instanceId))
      ) {
        oweStop(instanceId, ITEM_OVER);
        return;
      }
      const requestId = crypto.randomUUID();
      endSession(instanceId, "stop", ITEM_OVER, requestId);
      await stopHeard(instanceId, row.machineId, requestId);
    },
    // An attempt at a task ended: the dispatcher moves the task. Deferred: the
    // boot sweep below ends items before the dispatcher exists.
    itemEnded: (item) => {
      // Its asks end in the step that ends it, never a later one.
      endItemAsks(item.instanceId);
      soon(() => {
        dispatcher.itemEnded(item);
        routines.itemEnded(item);
        // A plan step waiting on its session ends now; its own plan's
        // waits end with it.
        stepWaitsPort.now()?.itemEnded(item);
        changing.moved();
        designVerify.itemEnded(item);
        acceptanceCheck.itemEnded(item);
        // Its own readings go with its work (artifact_create's `reading`).
        artifacts.itemEnded(item.instanceId);
        // A design proposal made in its clone goes to the default branch now.
        detach(designSystem.itemEnded(), "design proposals of an ended item");
        watchPort.now()?.itemEnded(item);
        endBrowserOf(item);
        if (item.briefOwed) {
          briefSettledPort.now()(item);
        }
      });
    },
    briefGone: (item) => soon(() => briefSettledPort.now()(item)),
    command: runOnMachine,
    machinePaused: (machineId) => machinePause.words(machineId),
    machinePausedUntil: (machineId) => machinePause.until(machineId),
    olderBuild: (machineId) =>
      registry.agent(machineId) &&
      !speaksContract(agentProtocols.get(machineId))
        ? updatesWords.olderBuild(
            machineName(machineId),
            updatesWords.olderBuildInputs
          )
        : undefined,
    stalled: (instanceId) => stallOfPort.now()(instanceId)?.words,
    holdSignedOut: (instanceId) => holdSignedOut(instanceId),
    // The stops, made below: a held item's stop whose end was taken back
    // is asked again (tree-stops.ts `look`).
    stopsLook: () => stopsLookPort.now()(),
    providersLook: () => providersLookPort.now()(),
    // The sweep's wake of work asleep asks the same gate every sender does,
    // and leaves a session to the send already on its way to it.
    inputRefusal,
    awaitsSend: (instanceId) => awaitsSend(instanceId),
    // A project's first work item on a machine where it has no checkout:
    // the machine holds its rows from now on, for each clone of it cut there.
    projectReached: (machineId) =>
      fleetSyncs.changed("a project's first work item there", { machineId }),
    // A held item's notice in Needs you: fleet watch keeps them, made once
    // the hub is up (`watch`), before any sweep runs.
    tellYou: (row, title, body) => watchPort.now()?.tellYou(row, title, body),
    untellYou: (instanceId) => watchPort.now()?.untell(instanceId),
    inTurn: (row) => row.status === "running" && !!pulses.get(row.id)?.busy,
    atWork: (instanceId) => {
      const pulse = pulses.get(instanceId);
      // Not heard yet by a hub that just started: its row says whether a
      // turn is open.
      return pulse ? pulseAtWork(pulse) : db.turnOpen(instanceId);
    },
    between: (row) => sessionIdle(row),
    // What a work item's session cannot start again without: the type it
    // runs as, its machine, the account it runs on.
    missingFor: (row) => {
      if (
        row.delegateType &&
        !projectTypes.resolveTypeFor(row.delegateTypeProject, row.delegateType)
      ) {
        return { kind: "type", name: row.delegateType };
      }
      if (!db.machineKnown(row.machineId)) {
        return { kind: "machine", name: row.machineId };
      }
      if (row.accountId && !db.accounts.get(row.accountId)) {
        return { kind: "account", name: row.accountId };
      }
    },
    unblocked: (instanceId) => releaseOwed({ instanceId }),
    report: (row, body, failed, notice, headline, outputs) => {
      reportToParent(row, body, failed, { notice, headline, outputs });
      // An item that ends while its session is at rest (checks a restarted
      // hub ran again) has no turn's end left to stop it at.
      sleepFinished(row.id);
    },
    stepAt: (instanceId, thing, kept) => plans.stepAt(instanceId, thing, kept),
    // To every dashboard, as delegate events go: the parent's tray may be open
    // on any of them.
    publish: (item) => {
      // What it made may read otherwise now (its landing, its end).
      detach(linkedResults.changed(item.id), "made changed");
      const [parent] = db.getInstancesByIds([item.parentInstanceId]);
      registry.broadcast({
        verb: "frames",
        machineId: parent?.machineId ?? "",
        instanceId: item.parentInstanceId,
        payload: { kind: "work_item", instanceId: item.parentInstanceId, item },
      });
    },
    // A session's project's catalog: its own types shadow the fleet's.
    types: (projectId?: string | null) => projectTypes.typesFor(projectId),
    // How long the session that owns a delegate call's work stays warm (`warmOwner`).
    cacheOf: (row, now) => cacheState(row, followupState(row), now),
    placeAhead: placeItem,
    // A `delegate` call's session (a routine's run and a design check's
    // verifier among them); Caw's, when he made the call.
    spawn: (machineId, payload, workItemId, fallbackMode, placed) => {
      const issued = issueSpawn(
        machineId,
        payload,
        "delegate",
        workItemId,
        fallbackMode,
        placed
      );
      return issued instanceof ElysiaStatus ? issued : undefined;
    },
    // A finishing session's plan waits end with its item, unwoken.
    waitsEndWith: (instanceId) =>
      stepWaitsPort.now()?.endWith(instanceId) ?? [],
    // A send's record: what became of the words.
    send: (envelope) => {
      const sent = deliverSend(envelope);
      return sent instanceof ElysiaStatus
        ? { reason: sent.response.detail, refusal: null, state: "failed" }
        : (sent ?? { reason: null, refusal: null, state: "pending" });
    },
    // The plan ↔ to-do link: the task's to-dos and its acceptance criteria.
    todos: {
      read: async (projectId, taskId) => {
        const task = await tasks.get(projectId, taskId);
        return task instanceof ElysiaStatus ? task : task.todos;
      },
      criteria: async (projectId, taskId) => {
        const task = await tasks.get(projectId, taskId);
        return task instanceof ElysiaStatus ? [] : criteriaOf(task.acceptance);
      },
    },
    call: callMachine,
    // A handoff to a delegate whose workspace retired waited at the hub
    // while the clone was cut again; it goes now, waking the session.
    recutDone: (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      const agent = row ? registry.agent(row.machineId) : undefined;
      if (row && agent && wakesForSend(row) && !keptAsleep(row)) {
        wakeForSend(agent, row.machineId, instanceId);
      }
      releaseOwed({ instanceId });
    },
    recutFailed: (instanceId, reason) => {
      for (const send of db.owedSends({ instanceId })) {
        db.takeOwedSend(send.uuid);
        failSend(send, reason);
      }
      // Whoever sent them hears it by them; its row says it to the person.
      db.failInstance(instanceId, reason);
    },
    // Not cut yet, for a reason that passes: filed as a start its machine had
    // no place for is, all it was sent kept, and said once however often the
    // cut is tried meanwhile. Its row says that it was, whether it failed or
    // had been stopped, as clearing its workspace does, and stays so.
    recutWaits: (instanceId, reason) => {
      const [row] = db.getInstancesByIds([instanceId]);
      if (row?.lastErrorKind !== "not-written") {
        processFailed(instanceId, reason, "not-written");
      } else if (row.lastError !== reason) {
        db.failInstance(instanceId, reason, "not-written");
      }
    },
    // Not cut yet for its agent's restart: what was kept goes through the
    // send path again, whose hold asks for the cut again.
    recutKept: (instanceId) => releaseOwed({ instanceId }),
    // A delegate's finish_item ends its turn: what its harness holds unread
    // waits at the hub, and goes once that turn is over.
    reclaimUnread,
    finishOver: (instanceId) => releaseOwed({ instanceId }),
  });
  startSentPort.fill((instanceId) => workItems.startSent(instanceId));
  // Story files in the checkouts sessions work in (checkout-mocks.ts).
  const checkoutMocks = createCheckoutMocks({
    command: (machineId, cwd, cmd) => runOnMachine(machineId, cwd, cmd),
    db,
    lifetime,
    tell: (instanceId, text, quiet) =>
      tellSession(instanceId, text, { name: WORK_ITEM_ORIGIN, quiet }),
    workItems,
  });
  // A stop walks a session's tree (tree-stops.ts): each session's end asked
  // once nothing under it is left, its item's final state once its machine
  // confirms it.
  const treeStops = createTreeStops({
    db,
    workItems,
    given: stopGiven,
    settled: stopEnded,
    end: (instanceId, by, requestId) => {
      askEnd(instanceId, "stop", by, requestId);
      endPreviews(instanceId);
      noteInterrupt(instanceId);
    },
  });
  // A hub crash after intent persistence leaves no work item reading live
  // and unheld: its stop holds it until the machine confirms the end. Who
  // asked for the stop was not kept with its intent.
  for (const row of db.sessionOwnership()) {
    if (row.endIntent && !row.endConfirmedAt) {
      workItems.stopping(row, null);
    }
  }
  stopsLookPort.fill(() => treeStops.look());
  // The standing stops carry on once the hub serves (its boot step "tree
  // stops"): a stop that settles reports to its root's parent, whose send
  // path reads parts made further down this function.
  // A work item's session in its provider's retry past its deadline for
  // that: the item fails, its parent told, and its turn is halted, which
  // stops the harness retrying too (provider-retries.ts).
  const providerRetries = createProviderRetries({
    waitsMoved: () => publishStalls(),
    again: (instanceId, words) => workItems.tellSession(instanceId, words),
    db,
    lifetime,
    online: (machineId) => Boolean(registry.agent(machineId)),
    ended: (instanceId, why) => {
      const [row] = db.getInstancesByIds([instanceId]);
      if (row) {
        workItems.retryPassed(row, why);
      }
      interruptTurn(
        instanceId,
        false,
        `by the hub: its provider's retries ran past their deadline (${why})`,
        turnCutWords.retries
      );
    },
  });
  providersLookPort.fill(() => providerRetries.look());
  // A project's tasks: files in its hub folder, indexed here (tasks.ts).
  // One repository is one project: duplicates fold into the oldest
  // (project-merge.ts), at start and when a project learns its remote.
  const merging: MergeDeps = {
    // Made further down; a fold runs off the boot path, once it is.
    connections: {
      projectFolded: (grants, keepId) =>
        connections.projectFolded(grants, keepId),
    },
    db,
    tasks: {
      adopt: (...args) => tasks.adopt(...args),
      stages: (projectId) => tasks.stages(projectId),
    },
    placesChanged,
    projectsChanged,
    folderMoved: () => projectFolderMoved(),
    pageStoresMoved: (projectIds) => {
      for (const id of projectIds) {
        pageStores.drop({ scope: "project", id });
      }
    },
  };
  /** Set once approved actions exist (below): until then no `action` move goes. */
  const actionMovesPort = portOf<NonNullable<TaskStore["actionMove"]>>(
    "actionMoves",
    () => false
  );
  /** Whether a project can wait on GitHub at all: its poll reads what a wait names (clock.ts); set once event routing is made. */
  const linkWaitsPort = portOf<
    Pick<EventRoutes, "linkWaitRefusal"> | undefined
  >("linkWaits", undefined);
  /** A session a wait names by its handle (`cockpit#5a167bde`): the one whose id its handle begins, among every session the hub holds. */
  const sessionByHandle = (
    handle: string
  ): { dir: string; id: string; item: boolean } | string => {
    const id = handleId(handle);
    const found = isHandle(handle)
      ? db.getInstancesByIds(db.find.idsByPrefix(id))
      : [];
    const [row] = found;
    if (found.length !== 1 || !row) {
      return found.length > 1
        ? `“${handle}” names ${found.length} sessions; give more of its id.`
        : `“${handle}” names no session on this hub.`;
    }
    return {
      id: row.id,
      dir: sessionLabel(row).name,
      item: row.workItemId !== null && row.workItemId !== undefined,
    };
  };
  /** Set once the design system exists (below, design-system.ts `approvalHold`). */
  const designApprovalPort = portOf<NonNullable<TaskStore["approvalRefusal"]>>(
    "designApproval",
    () => Promise.resolve(undefined)
  );
  const tasks = createTasks({
    // The routines (routines.ts), made further down: a task's routine and its runs, and a session's move of one to done.
    routines: () => leadRunsPort.now(),
    actionMove: (projectId, taskId, to, actionId) =>
      actionMovesPort.now()(projectId, taskId, to, actionId),
    approvalRefusal: (projectId, taskId) =>
      designApprovalPort.now()(projectId, taskId),
    // Who marks its tasks done, from its decision rules in effect: a table that
    // does not read is every kind the person's, so is this.
    doneByYou: async (projectId) => {
      const project = db.project(projectId);
      if (!project) {
        return false;
      }
      const table = await decidesTable(
        { projectId, areaId: project.areaId },
        db.decides.fleet()
      );
      return table instanceof ElysiaStatus || doneByYou(table.routes);
    },
    project: (id) => db.project(id),
    machines: () => db.machineFacts(),
    projectIds: () => db.listProjects().map((project) => project.id),
    index: db.taskIndex,
    claims: db.taskClaims,
    heads: db.taskHeads,
    seen: db.taskSeen,
    standing: db.taskStanding,
    parts: db.taskParts,
    waitTargets: db.taskWaitTargets,
    dataMigrated: db.dataMigrated,
    markDataMigrated: db.markDataMigrated,
    holding: db.taskPathsHolding,
    lifetime,
    waiters: db.taskWaiters,
    put: db.putTaskIndex,
    drop: db.dropTaskIndex,
    findings: db.routineFindings,
    merges: db.projectMerges,
    links: (projectId, taskId) => {
      const held = db.trackers.held(projectId, taskId);
      // The sync's own problem is its record link's, never the item's: a
      // related link of another task does not show it.
      const synced = db.trackers.problem(projectId, taskId);
      return db.taskLinks
        .ofTask(projectId, taskId)
        .flatMap((row): ExternalRef[] => {
          const ref = linkRefOf(row);
          if (!ref) {
            return [];
          }
          if (ref.mode !== "record") {
            return [ref];
          }
          const record = { ...ref, problem: synced ?? ref.problem };
          return held ? [{ ...record, baselineUnread: true }] : [record];
        });
    },
    carried: (projectId, taskId) =>
      db.taskLinks.comments(projectId, taskId).map((row) => ({
        ...linkViaOf(row),
        entryAt: row.entryAt,
      })),
    linked: (projectId, link) =>
      links.linked(
        projectId,
        link,
        githubReposOf(db.project(projectId)?.links ?? [])
      ),
    // The template's starter skills go to the project's places, and the old one's leave.
    setTemplate: (id, template) => {
      db.setProjectTemplate(id, template);
      fleetChanged();
    },
    attempts: db.projectAttempts,
    attemptSummary: (workItemId) => db.workItemTexts(workItemId).summary,
    workItemsOfParents: db.workItemsOfParents,
    commentSaid: db.taskCommentSaid,
    noteComment: db.noteTaskComment,
    heldComments: db.triggers.heldComments,
    awayComments: (projectId, taskId) => awaySends.onTask(projectId, taskId),
    input: db.taskInput,
    saveResult: (workItemId, taskResult) => {
      db.updateWorkItem(workItemId, { taskResult });
    },
    startProblem: (projectId, task) => dispatcher.problemOf(projectId, task),
    resolvesType: (projectId, type) =>
      projectTypes.resolveTypeFor(projectId, type) !== undefined,
    queuedStarts: (projectId) =>
      db.queuedTaskStarts(projectId).map((row) => row.taskId),
    // What the one resolver reads past the project's tasks (task-waits.ts).
    waitWorld: (projectId) => ({
      card: (artifactId, card) => artifacts.waitCard(artifactId, card),
      pin: (artifactId, number) => artifacts.waitPin(artifactId, number),
      // A pull request's or run's state is its item's mirror row's (links.ts).
      link: (target) => links.linkWait(projectId, target),
      session: (instanceId) => {
        // A task's file keeps the id its wait was written with.
        const [row] = db.getInstancesByIds([continuationNow(instanceId)]);
        if (!row) {
          return;
        }
        const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
        return { title: boardTitle(row), item: item?.state ?? null };
      },
      // A routine is a task of the project with a trigger, read by its task even once the task is gone (routine-stop.ts).
      routine: (taskId) => {
        const row = db.routines.byTask(projectId, taskId);
        return row?.target
          ? {
              id: row.id,
              stop: row.stop,
              enabled: row.enabled,
              held: row.held,
              asked: row.asked,
              deadline: row.deadline,
              nextSlot: row.nextSlot,
              newest: db.routines
                .runs([row.id], 30)
                .get(row.id)
                ?.find((run) => run.state === "ended"),
              closeReason: null,
            }
          : undefined;
      },
    }),
    waitReader: (projectId, actor) => ({
      projectId,
      page: (asked) =>
        artifacts.waitPage(actor.instanceId ?? null, projectId, asked),
      cards: (artifactId) => artifacts.waitCards(artifactId),
      pinHeld: (artifactId, number) =>
        artifacts.waitPin(artifactId, number) !== undefined,
      session: sessionByHandle,
      routine: (taskId) => {
        const row = db.routines.byTask(projectId, taskId);
        return row?.target ? { stop: row.stop, title: row.name } : undefined;
      },
      // No refusal is an answer of its own: only a hub whose routes are not
      // up yet refuses for that.
      linkRefusal: (target) => {
        const routes = linkWaitsPort.now();
        return routes
          ? routes.linkWaitRefusal(projectId, target)
          : "the hub's poll is not up yet; try again in a moment.";
      },
    }),
    // A wait of a live session's task moved: it hears once, as the hub.
    tell: (instanceId, text) => {
      const [row] = db.getInstancesByIds([instanceId]);
      if (!row) {
        return;
      }
      const sent = deliverSend(
        sessionWord(row, text, { kind: "system", name: TASK_WAITS_ORIGIN })
      );
      if (sent instanceof ElysiaStatus) {
        console.warn(
          `[tasks] a wait's word was not sent: ${sent.response.detail}`
        );
      }
    },
  });
  // Both copies a landing kept, filed for the person (kept-both-tasks.ts).
  const keptBothTasks = createKeptBothTasks({
    makers: commitMakers,
    tasks,
    sessionTitle: (instanceId) =>
      db.getInstancesByIds([db.instanceIdOf(instanceId)])[0]?.title ?? null,
  });
  // A project file's older copies, read where it is checked out (file-history.ts).
  const fileHistory = createFileHistory({
    db,
    lifetime,
    machineName,
    makers: commitMakers,
    online: (machineId) => Boolean(registry.agent(machineId)),
    runOnMachine: (machineId, cwd, cmd, timeoutMs) =>
      runOnMachine(machineId, cwd, cmd, timeoutMs),
  });
  // A broken law opens a defect task in the project whose repository is
  // CawCo's (law-tasks.ts), the breaks caught at boot before this first.
  laws.fileWith(
    createLawTasks({
      after: lifetime.after,
      projects: () => db.listProjects(),
      tasks,
      unwritten: (unwritten) => push.defectUnwritten(unwritten),
      version: HUB_VERSION,
    }).broke
  );
  // Links (links.ts): what happens to an outside item reaches the tasks
  // that link it, and its comments reach them as data, through one door.
  const links = createLinks({
    db,
    lifetime,
    tasks,
    // A link's state moved: a wait on its pull request may settle, and the board redraws it.
    linksMoved: (projectId) => {
      // What a page shows of it as made reads its state again.
      detach(linkedResults.mirrorMoved(), "made mirror moved");
      // A pull request merged or closed settles an approved change that waited with it.
      designSystem.bringOwed();
      detach(
        tasks.waitsMoved(projectId).then((refused) => {
          if (refused) {
            console.warn(
              `[task links moved] failed: ${refused.response.detail}`
            );
          }
        }),
        "task links moved"
      );
    },
  });
  // A project made from a template before the hub recorded which one is
  // known by its stages.md (stages.ts `templateOf`: kinds and moves, through
  // renames), so its starter skills reach it. A tie is left to Apply template.
  const recordTemplates = async (): Promise<void> => {
    let found = false;
    for (const project of db.listProjects()) {
      if (project.template) {
        continue;
      }
      const read = await tasks.stages(project.id).catch(() => undefined);
      // Stages that do not read off the folder are skipped, as a failed read is.
      const view = read instanceof ElysiaStatus ? undefined : read;
      if (!(view?.source === "file" && view.problems.length === 0)) {
        continue;
      }
      const match = templateOf(view);
      if ("template" in match) {
        db.setProjectTemplate(project.id, match.template);
        found = true;
      } else if (match.candidates.length > 1) {
        console.log(
          `[templates] ${project.id}: stages match no single template (${match.candidates.join(", ")})`
        );
      }
    }
    if (found) {
      fleetChanged();
    }
  };
  // Attempts at tasks: started by a session, a stage's `runs:` hook, or the
  // dispatcher itself for a project that dispatches (dispatch.ts).
  // A project's views: drafts Caw writes, kept when you approve, and the
  // view tools they read (views.ts).
  const views = createViews({
    db,
    projectName: (id) => db.project(id)?.name,
    tasks,
    tellClosed: (instanceId, text, line) =>
      tellProposer(instanceId, text, line),
    unproposed: (projectId, view) => blocks.discarded(projectId, view),
  });
  // Pages are blocks (blocks.ts): each project page's arrangement, and the
  // views placed on it; every dashboard showing the project reads it again.
  const blocks = createBlocks({
    db,
    projectName: (id) => db.project(id)?.name,
    keptViews: async (id) => {
      const kept = await views.kept(id);
      return kept instanceof ElysiaStatus ? undefined : kept;
    },
    changed: (projectId) =>
      registry.broadcast({
        verb: "frames",
        machineId: "hub",
        payload: { kind: "blocks.changed", projectId },
      }),
  });
  /**
   * A proposal's session told what became of its proposal (proposal-base.ts):
   * the session as it is now (a former id is the one it went on in), under
   * CawCo's own word about an ask ({@link tellOfAsk}), its transcript
   * reading `line`. One that can never act again is told nothing: false.
   */
  const tellProposer = (
    instanceId: string,
    text: string,
    line: string,
    personSaid?: string[]
  ): boolean => {
    const now = db.instanceIdOf(instanceId);
    if (endedForGood(now)) {
      return false;
    }
    tellOfAsk(now, text, { line, personSaid });
    return true;
  };
  /** A parked ask of a type proposal or a system change settled, `closed` when it was withdrawn. */
  const settleParked = (requestId: string, closed?: string): void => {
    if (closed === undefined) {
      pending.resolve(requestId);
    } else {
      pending.resolve(requestId, "cancelled", {
        closed: { by: "hub", why: closed },
      });
    }
  };

  // A project's memory (memory.ts): the rules file every session
  // launches with, changed through memory_rule, and a brief's named files.
  const projectMemory = createMemory({
    db,
    folderChanged: (projectId) => tasks.touched(projectId),
  });
  // A project's delegate type proposals (type-proposals.ts): Caw's
  // delegates/ writes, the person's asks.
  const typeProposals = createTypeProposals({
    db,
    folderChanged: (projectId) => tasks.touched(projectId),
    // The proposer's chat with Caw keeps the person's answer as a line in
    // it (caw.ts `noteOwnAct`), made further down; read once a call runs.
    noteOwnAct: (actor, note) => leadPort.now()?.noteOwnAct(actor, note),
    park: (envelope) => parkForPerson(envelope),
    settle: settleParked,
    tell: (instanceId, text, line) => tellProposer(instanceId, text, line),
  });
  // Open type proposals are the person's asks again as the hub starts.
  // Read by the boot's sweep of the asks push took (below), which waits on it.
  let proposalsParked: Promise<void> = Promise.resolve();
  /**
   * The control interrupt_delegate sends: the turn stops, the session keeps
   * its state. `hold`: as {@link noteInterrupt} says.
   */
  const interruptTurn = (
    instanceId: string,
    hold: boolean,
    why: string,
    /** Who or what cut it, as the call and line it ends say it (core `turnCutWords`). */
    cause: string
  ): void => {
    const [row] = db.getInstancesByIds([instanceId]);
    const agent = row ? registry.agent(row.machineId) : undefined;
    if (!(row && agent)) {
      return;
    }
    saidInterrupt(instanceId, why);
    const requestId = crypto.randomUUID();
    sendToMachine(agent, {
      verb: "control",
      machineId: row.machineId,
      instanceId,
      requestId,
      payload: {
        instanceId,
        requestId,
        method: CONTROL_INTERRUPT,
        args: [],
      } satisfies AddressedControl,
    } satisfies HubEnvelope<"control">);
    noteInterrupt(instanceId, hold);
    cutTurn(instanceId, cause);
  };

  /** The session's calls that wait for leave to run, by their harness's id: none of them has begun. */
  const callsAsked = (instanceId: string): string[] =>
    (pending.ofProcesses([instanceId])[instanceId] ?? []).flatMap((id) => {
      const payload = pending.get(id)?.payload;
      return payload?.toolUseId && payload.requestKind !== "question"
        ? [payload.toolUseId]
        : [];
    });

  /**
   * The hub cut the session's turn, for `cause`: kept (db `turnCuts`), so
   * the call and the line the cut ends say so in every transcript built of
   * it, where its harness wrote "rejected" or "aborted" (core turn-cuts.ts).
   */
  const cutTurn = (instanceId: string, cause: string): void => {
    if (db.getInstancesByIds([instanceId]).length === 0) {
      return;
    }
    db.turnCuts.add(
      instanceId,
      transcripts.noteInterrupt(
        instanceId,
        Date.now(),
        cause,
        callsAsked(instanceId)
      )
    );
  };

  /**
   * A machine's pause cuts the session's turn, and sends it word to carry
   * on, which the pause keeps at the hub until it ends: a finish
   * (hub-words.ts), which starts its turn then, asleep or cold. Only a turn
   * the pause itself cut is carried on: one stopped or interrupted before is
   * over, and what stops it later ends that word (sends.ts `stopGiven`,
   * `noteInterrupt`).
   */
  const cutForPause = (
    instanceId: string,
    machineId: string,
    until: Date
  ): void => {
    const [row] = db.getInstancesByIds([instanceId]);
    if (!row || OVER_STATUSES.has(row.status) || stoppedInTurn(instanceId)) {
      return;
    }
    // Stopped with its delegates, it runs until they have ended.
    const stopped = treeStops.awaited(instanceId);
    interruptTurn(
      instanceId,
      false,
      "by the hub: its machine was paused",
      turnCutWords.pause(machineName(machineId), pauseClock(until.getTime()))
    );
    if (stopped) {
      return;
    }
    const sent = deliverSend({
      verb: "send",
      machineId,
      instanceId,
      payload: {
        instanceId,
        message: {
          type: "user",
          uuid: crypto.randomUUID(),
          message: {
            role: "user",
            content: `Your machine was paused until ${pauseClock(until.getTime())}, which stopped your turn. The pause is over: carry on from where you stopped.`,
          },
          parent_tool_use_id: null,
          origin: { kind: "system", name: PAUSE_ORIGIN },
        },
      },
    });
    if (sent instanceof ElysiaStatus) {
      console.warn(
        `[hub] the end of a machine's pause was not told to a session: ${sent.response.detail}`
      );
    }
    console.log(
      `[pause] ${instanceId}: its turn was cut by its machine's pause`
    );
  };

  /**
   * Sessions whose own tool call paused their machine, by session: that
   * call, by its harness's id, and the pause (machine-pause.ts
   * `PauseCaller`). Each one's turn is cut as its harness writes the call's
   * answer down ({@link afterPausingCall}).
   */
  const pausingCalls = new Map<
    string,
    { call: string; machineId: string; until: Date }
  >();

  /**
   * A frame of a session whose own call paused its machine: the call's
   * answer, as its harness wrote it down, and its turn is cut now, the
   * answer the pause's own; its turn over first, there is nothing to cut;
   * a pause ended or moved meanwhile cuts nothing.
   */
  const afterPausingCall = (instanceId: string, neutral: NeutralMessage) => {
    const pausing = pausingCalls.get(instanceId);
    if (!pausing) {
      return;
    }
    if (neutral.type === "result") {
      pausingCalls.delete(instanceId);
      return;
    }
    if (neutral.type !== "user" || neutral.parent_tool_use_id) {
      return;
    }
    const { content } = neutral.message;
    const answered =
      Array.isArray(content) &&
      content.some(
        (block) =>
          block.type === "tool_result" && block.tool_use_id === pausing.call
      );
    if (!answered) {
      return;
    }
    pausingCalls.delete(instanceId);
    if (machinePause.until(pausing.machineId) === pausing.until.getTime()) {
      cutForPause(instanceId, pausing.machineId, pausing.until);
    }
  };

  /**
   * A pause began (machine-pause.ts): every turn in flight on the machine is
   * interrupted, and its session is sent word to carry on, which the pause
   * keeps at the hub until it ends ({@link deliverToSession}). The cut holds
   * no delegated work ({@link noteInterrupt}): that word is what wakes it.
   * Every command the hub runs there is cancelled, to run again once the
   * pause is over ({@link stopCommands}); answers how many.
   */
  const pauseBegan = (
    machineId: string,
    until: Date,
    caller?: PauseCaller
  ): Promise<number> => {
    const stopped = stopCommands(machineId);
    for (const row of db.listInstances()) {
      if (
        row.machineId !== machineId ||
        !(turnsWritten.has(row.id) || pulses.get(row.id)?.busy === true)
      ) {
        continue;
      }
      // The session whose own call paused its machine is mid-call: its
      // turn is cut once its harness has the call's answer
      // ({@link afterPausingCall}), so that answer is the pause's own.
      if (caller?.call && row.id === caller.instanceId) {
        pausingCalls.set(row.id, { call: caller.call, machineId, until });
        console.log(
          `[pause] ${row.id}: its own call paused its machine; its turn is cut once it has the call's answer`
        );
        continue;
      }
      cutForPause(row.id, machineId, until);
    }
    workItems.pauseChanged(machineId);
    // Paused, it serves no preview: every surface showing one says so.
    previewsOnMachineMoved(machineId);
    return stopped;
  };

  /**
   * A pause ended: what the machine was kept goes, in the order taken.
   * Starts first, then the sends behind them, then the delegates queued for
   * it ({@link flushOwedStarts}, {@link releaseOwed}, work-items.ts
   * `resumeQueued`).
   */
  const pauseEnded = (machineId: string): void => {
    flushOwedStarts(machineId);
    releaseOwed({ machineId });
    // Offline as its pause ends: what the pause alone kept for it is kept by
    // the machine now, which is the person's own.
    if (machinePresence(machineId).kind === "offline") {
      failOwedAway(machineId);
    }
    workItems.resumeQueued();
    dispatcher.machineOnline(machineId);
    detach(
      triggers.rerunAll(`${machineId}'s pause ended`),
      "triggers held for a pause"
    );
    routines.machineOnline();
    offersWaiting.changed();
    workItems.pauseChanged(machineId);
    // A copy due an update was held by the pause alone: it goes now
    // (tool-installs.ts `keepCopiesOn`).
    keepCopiesOn(machineId);
    previewsOnMachineMoved(machineId);
  };
  // Each project's conversation: the session the person's words reach (caw.ts).
  const caw = createCaw({
    askContinued: (projectId, said) => cawAsk.continued(projectId, said),
    blocks,
    caps,
    db,
    decisionMissing: (projectId, path) => decisions.missing(projectId, path),
    proposeType: (actor, path, content, toolUseId) =>
      typeProposals.proposeType(actor, path, content, toolUseId),
    online: (machineId) =>
      machineId === undefined
        ? onlineMachines().length > 0
        : Boolean(registry.agent(machineId)),
    leadHome,
    workPlaces,
    handItself: (row, entry) => workItems.handItself(row, entry),
    folderChanged: (projectId) => {
      tasks.touched(projectId);
      decisionsChanged(projectId);
    },
    machines: {
      name: machineName,
      online: () => onlineMachines().map(machineName),
    },
    // Caw's project_name: the rename the project head's details tray makes.
    rename: async (projectId, name) => {
      const edited = await projectEdits.edit(projectId, { name });
      return edited instanceof ElysiaStatus ? edited : edited.project.name;
    },
    projectsChanged,
    // A project note, a line in its conversation's transcript as it lands.
    noted: (instanceId, note) => noteProject(instanceId, note),
    // The switch turned on: what was held while off goes to one fresh
    // session (triggers.ts); off, what is held says he sleeps. The router
    // is made just below.
    switched: (projectId, on) =>
      detach(
        on ? triggers.rerunHeld(projectId) : triggers.heldWhyMoved(projectId),
        on ? "triggers held while off" : "triggers held as he sleeps"
      ),
    trigger: (projectId, event) => triggers.routeQuietly(projectId, event),
    // The project's conversation, started as any session is, in the mode
    // its payload names (caw.ts `startOf`: the project's, else the one you
    // last chose for its harness on that machine), or refused, saying so,
    // when it names none.
    spawn: (machineId, payload) => spawnSession(machineId, payload, "project"),
    runsOn: cawRunsOn,
    freeWay: cawFreeWay,
    startRefusal: async (
      { machineId, cwd, harness, model, permissionMode },
      projectId
    ) => {
      const { machines } = await checkStarts({
        machineIds: [machineId],
        start: {
          cwd,
          harness,
          projectId,
          ...(model ? { model } : {}),
          ...(permissionMode ? { permissionMode } : {}),
        },
      });
      return machines[0]?.refusal;
    },
    // Turning Caw off stops what he started the way a forget stops a
    // project's sessions: each row confirmed as its machine ends it.
    stops: {
      running: (projectId) => projectStops.running(projectId),
      stop: (projectId, ids) => projectStops.stop(projectId, ids),
    },
    send: (envelope) => {
      const sent = deliverToSession(byIdNow(envelope), false);
      return sent instanceof ElysiaStatus
        ? { reason: sent.response.detail, refusal: null, state: "failed" }
        : sent;
    },
    end: (instanceId) =>
      endSession(instanceId, "stop", { kind: "session", name: "Caw" }),
    // Its row goes once its machine confirms the end (session-lifecycle.ts).
    discard: (instanceId) =>
      endSession(instanceId, "delete", { kind: "session", name: "Caw" }),
    // The routines are made further down; a turn ends only once the hub is up.
    turnEnded: (instanceId, why, gone) =>
      routines.turnEnded(instanceId, why, gone),
    views,
  });
  leadPort.fill(caw);
  // Each kind of trigger's harness, model, mode and account (trigger-settings.ts).
  const triggerSettings = Context.get(services, TriggerSettings);
  triggerSettings.fillCawRunsOn(cawRunsOn);
  // The trigger router (triggers.ts): every trigger on a project's thing
  // goes to the session on it, else a fresh one; never to Caw's conversation.
  /** A continuation of `owner` as the same session, on its harness, its model (or the one `ride` names) and in its place, `ride` on its opening. */
  const rideRequest = (
    owner: InstanceRow,
    {
      attachments,
      images,
      model = owner.model ?? undefined,
      note,
      trigger,
    }: Pick<ContinueRequest, "attachments" | "images" | "note" | "trigger"> & {
      model?: string;
    }
  ): ContinueRequest => ({
    ...(note ? { note } : {}),
    ...(attachments?.length ? { attachments } : {}),
    ...(images?.length ? { images } : {}),
    ...(trigger ? { trigger } : {}),
    target: {
      harness: owner.harness,
      machineId: owner.machineId,
      cwd: owner.cwd,
      ...(model ? { model } : {}),
      ...(owner.projectId ? { projectId: owner.projectId } : {}),
    },
  });
  /** Why the session's context is over its token cap (core `STANDING_CONTEXT_SHARE`), or nothing. */
  const sessionOverCap = async (
    session: InstanceRow
  ): Promise<string | undefined> => {
    const [row] = db.getInstancesByIds([session.id]);
    const tokens = row?.contextTokens ?? null;
    if (!row || tokens === null) {
      return;
    }
    const window = await contextWindowOf(
      row.machineId,
      row.harness,
      row.model ?? undefined,
      // The hub's own reading: the hub holds the read.
      lifetime.signal,
      row.accountId
    ).catch(() => undefined);
    const cap = window
      ? Math.floor(window * STANDING_CONTEXT_SHARE)
      : undefined;
    return window && cap !== undefined && tokens > cap
      ? triggerWords.overCap(tokens, cap, window)
      : undefined;
  };

  /** What `owner`'s continuation is filed with, its opening carrying `ride`, or why it can't be. */
  const ownerFiling = async (
    owner: InstanceRow,
    ride: Parameters<typeof rideRequest>[1],
    asker: Extract<ContinuationAsker, { kind: "event" | "caw" }>
  ): Promise<ContinuationFiling | string> => {
    try {
      const prepared = await prepareContinuation(owner.id, ride.note);
      if (prepared instanceof ElysiaStatus) {
        return prepared.response.detail;
      }
      const request = rideRequest(owner, ride);
      const refusal = await continuationRefusal(prepared, request, asker);
      if (refusal) {
        return refusal;
      }
      const held = await inFlightFor(owner.id);
      if ("refusal" in held) {
        return held.refusal;
      }
      // Over its token cap with a turn under way, it ends that first.
      const inFlight =
        held.work ??
        ((await sessionIdle(owner))
          ? undefined
          : { since: null, why: "its turn is under way" });
      return { prepared, request, inFlight };
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
  /**
   * A project's conversation goes on from a summary for the person's words,
   * which `say` sends it as any send of theirs: held from there
   * (continuations.ts `waitsForContinuation`), they go in behind its
   * opening. The summary is written with `focus`, what they say. Refused,
   * the send is taken back, and the words are their sender's again.
   */
  const continueForWords = (
    owner: InstanceRow,
    { focus, model, say }: ContinuedForWords,
    projectId: string
  ): Promise<GoneOn> => {
    const asker = { kind: "caw", id: projectId } as const;
    return goOnOnce(owner.id, asker, async () => {
      const said = say(owner);
      if ("why" in said) {
        return said.why;
      }
      const filing = await ownerFiling(
        owner,
        { note: focus, ...(model ? { model } : {}) },
        asker
      );
      const send =
        typeof filing === "string" ? db.sendRecord(said.uuid) : undefined;
      if (send) {
        withdrawOwed(send);
      }
      return filing;
    });
  };
  const taskTurns = makeTaskTurns();
  /** Whether an attempt at the task still waits for its brief (work-items.ts `handInWhenStarted`). */
  const briefOwed = (projectId: string, taskId: string): boolean =>
    db
      .projectAttempts(projectId, taskId)
      .some((item) => item.briefOwed && isLive(item.state));
  const triggers = createTriggers({
    briefOwed,
    turns: taskTurns,
    artifactWaits: (id, now, by) => artifacts.waits(id, now, by),
    taskWaits: (projectId, taskId) => tasks.heldMoved(projectId, taskId),
    caps,
    checking: (machineId, harness) =>
      harnessReportOf(machineId, harness) === undefined,
    db,
    continuationNow,
    itemOwners: (projectId, url) => db.sessionItems.owners(projectId, url),
    // An owner over its token cap goes on from a summary as the same
    // session, the trigger riding its opening (the owner's pick "When the
    // owner of a thing has gone quiet").
    continueWith: async (owner, said, trigger) => {
      const failed = db
        .continuationSlips()
        .find(
          (job) =>
            job.sourceInstanceId === owner.id &&
            job.askedBy?.kind === "event" &&
            (job.stage === "failed" || job.stage === "cancelled")
        );
      if (failed) {
        return {
          kind: "refused",
          why: triggerWords.notContinued(
            failed.error ?? CONTINUATION_CANCELLED
          ),
        };
      }
      const asker = { kind: "event", id: said.name } as const;
      return await goOnOnce<string>(owner.id, asker, () =>
        ownerFiling(
          owner,
          {
            note: said.note,
            trigger,
            attachments: [
              {
                kind: "text" as const,
                name: triggerWords.continuedTrigger,
                content: said.text,
              },
            ],
          },
          asker
        )
      );
    },
    goingOn,
    sayAgain: (eventId) =>
      db.ingress.setEvent(eventId, {
        routedTo: null,
        handledAt: null,
        processedAt: null,
      }),
    hearAnswers: async (session, artifactId, since) => {
      const artifact = db.artifacts.get(artifactId);
      if (!artifact) {
        return false;
      }
      const told = await signalResponses(session, artifact, {
        notes: (from) => artifacts.notesOf(artifact, from),
        since,
      });
      if (!told.ok) {
        return false;
      }
      setupRead(artifact, told.send);
      return true;
    },
    hearMarks: marksHeard,
    idle: (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      const state = row ? followupState(row) : undefined;
      return {
        busy: state?.midTurn ?? false,
        lastTurnAt: state?.lastTurnAt ? Date.parse(state.lastTurnAt) : null,
      };
    },
    lifetime,
    unread: (instanceId) => {
      const send = db
        .sendsIn(instanceId, ["pending"])
        .find((one) => opensTurn(one.body));
      return send && { hold: send.owedHeld ? (send.hold ?? null) : null };
    },
    openAsk: (instanceId) =>
      waitsOnAnswer(instanceId) ? "a question of its is open" : undefined,
    overCap: sessionOverCap,
    folder: (project) => workPlaces.now(project),
    machineName,
    place: (project) => caw.placeFor(project),
    placeHeldMoved: () => offersWaiting.changed(),
    settingUp: (project) => !(isFleetProject(project.id) || isSetUp(project)),
    overForGood: (row) => overForGood(row, PROJECT_ORIGIN),
    refusal: (row) =>
      inputRefusal(row.id, { kind: "system", name: PROJECT_ORIGIN })?.reason,
    showing: (artifactId) =>
      [...previewTargets.entries()].flatMap(([instanceId, target]) =>
        target.artifact.id === artifactId ? [instanceId] : []
      ),
    send: (row, said) => {
      const sent = deliverToSession(
        byIdNow({
          verb: "send",
          machineId: row.machineId,
          instanceId: row.id,
          payload: {
            ...said.carried,
            instanceId: row.id,
            message: {
              type: "user",
              uuid: crypto.randomUUID(),
              message: { role: "user", content: said.content },
              parent_tool_use_id: null,
              origin: said.origin,
              ...(said.personSaid ? { personSaid: said.personSaid } : {}),
            },
          },
        }),
        false
      );
      return sent instanceof ElysiaStatus
        ? { reason: sent.response.detail, state: "failed" }
        : { reason: sent?.reason ?? null, state: sent?.state ?? "failed" };
    },
    sendYours: (row, said, carried) => sendYours(row, said, { carried }),
    reportHeld,
    settings: triggerSettings,
    tasks,
    workItems,
  });
  triggersPort.fill(triggers);
  /** The tasks waiting in a stage of yours, read as the board reads them, and a sentence for each project whose tasks could not be read: Jump's waiting list (find.ts). */
  const tasksWaiting = async () => {
    const read = await Promise.all(
      db.listProjects().map(async (project) => {
        const unread = (why: string) => ({
          missing: [`${project.name}'s tasks could not be read: ${why}`],
          tasks: [],
        });
        try {
          const list = await tasks.listAsking(
            project.id,
            null,
            (task) => task.kind === "you"
          );
          if (list instanceof ElysiaStatus) {
            return unread(list.response.detail);
          }
          return {
            missing: [],
            tasks: list.map((task) => ({
              id: task.id,
              projectId: project.id,
              title: task.title,
              stage: task.stage,
              since: task.updatedAt,
            })),
          };
        } catch (error) {
          return unread(error instanceof Error ? error.message : String(error));
        }
      })
    );
    return {
      missing: read.flatMap((each) => each.missing),
      tasks: read.flatMap((each) => each.tasks),
    };
  };

  /**
   * The views thread (views/worker.ts): find's names and engine, the
   * machines' catalogs and Recent's stored list, kept by the change log off
   * this thread. What it asks back is what only this thread can do: a
   * machine's answer, a project's stages, which pages are kept blocks.
   */
  const viewsThread = createViewsThread({
    lifetime,
    path: DB_PATH,
    hub: {
      askMachine: async ({ machineId, query, options, caller }, signal) => {
        const answer = await readStoppable(
          machineId,
          CONTROL_SEARCH_TRANSCRIPTS,
          [query, options],
          { caller, signal }
        ).catch((error: unknown) => {
          if (signal.aborted) {
            return null;
          }
          throw error;
        });
        if (answer === null) {
          return { error: "its asker asked something newer first" };
        }
        switch (answer.kind) {
          case "unanswered":
            return { error: searchMiss(answer) };
          case "answered":
            if (!answer.value.ok) {
              return { error: searchMiss(answer) };
            }
            break;
          default:
            throw unreachable(answer);
        }
        // An answer with no conversations list (one that is not its type
        // fails above) is named as one that did not answer, never read as
        // one that found nothing.
        const { result } = answer.value;
        if (!result) {
          return { error: "its answer to this search had no conversations" };
        }
        return result;
      },
      askLog: async ({ machineId, ask, caller }, signal) => {
        const answer = await readStoppable(
          machineId,
          CONTROL_QUERY_TRANSCRIPTS,
          [ask],
          { caller, signal }
        ).catch((error: unknown) => {
          if (signal.aborted) {
            return null;
          }
          throw error;
        });
        if (answer === null) {
          return { error: "its asker let it go" };
        }
        if (answer.kind === "unanswered" || !answer.value.ok) {
          return { error: searchMiss(answer) };
        }
        // An answer with no result (one that is not its type fails above)
        // is named as one that did not answer, never read as no rows.
        const { result } = answer.value;
        if (!result) {
          return { error: "its answer to this statement had no rows" };
        }
        return result;
      },
      listStored: async (machineId): Promise<Listed> => {
        const answer = await hubRead(
          machineId,
          CONTROL_LIST_SESSIONS,
          [{}],
          "Recent's stored list"
        );
        switch (answer.kind) {
          case "unanswered":
            return { error: searchMiss(answer) };
          case "answered":
            return answer.value.ok
              ? {
                  sessions: answer.value.result,
                  unanswered: answer.value.unanswered ?? [],
                  failed: answer.value.failed ?? [],
                }
              : { error: searchMiss(answer) };
          default:
            throw unreachable(answer);
        }
      },
      stageKinds: async (projectId) => {
        const view = await tasks.stages(projectId);
        if (view instanceof ElysiaStatus) {
          console.warn(
            `[find: ${projectId}'s stages] failed: ${view.response.detail}`
          );
          return null;
        }
        return view.stages.map((stage): [string, StageKind] => [
          stage.name,
          stage.kind,
        ]);
      },
      blockPages: (ids) =>
        ids.filter((id) => isBlockProgram(artifacts.program(id))),
    },
    stored: (held) => storedRecent.told(held),
    // A thread started again reads the database whole; what it held of
    // the machines is listed again.
    restarted: () => {
      for (const machineId of registry.machineIds()) {
        detach(find.relist(machineId), `find: ${machineId}'s stored sessions`);
      }
    },
  });
  // The fleet's one finding engine (find.ts), on the views thread: the
  // names the hub holds, and every machine's transcripts, under one ranking.
  const find = createFind({
    views: viewsThread,
    settle: board.settle,
    live: () => ({
      online: registry.machineIds(),
      needsYou: [...needsYouNow()],
    }),
    waitingFrom: async () => ({
      lane: artifactLane.now(),
      tasks: await tasksWaiting(),
    }),
  });
  // The requests sessions opened before ownership was recorded, read once
  // from each machine's transcripts as it registers.
  const pullOwnersBackfill = createPullOwnersBackfill(ctx);
  // Read whole once on its own thread; from here on it hears what moved.
  viewsThread.start();
  lifetime.onClose(() => viewsThread.close());
  /** A task moved by the hub to its project's first stage of `kind`, and why. */
  const moveToKind = async (
    projectId: string,
    taskId: string,
    kind: "done" | "todo",
    why: string
  ): Promise<void> => {
    const read = await tasks.stages(projectId);
    const stage =
      read instanceof ElysiaStatus
        ? undefined
        : read.stages.find((one) => one.kind === kind);
    if (!stage) {
      return;
    }
    const moved = await tasks.move(
      projectId,
      taskId,
      stage.name,
      hubActor(why)
    );
    if (moved instanceof ElysiaStatus) {
      console.warn(
        `[fleet-watch] ${taskId}: not moved to ${stage.name}: ${moved.response.detail}`
      );
    }
  };
  // Fleet watch (fleet-watch.ts): code detectors, and an overseer run the
  // trigger router starts on the stuck session, which decides once.
  watchPort.fill(
    createFleetWatch({
      // Waiting on someone's answer is no stall, whoever is to give it.
      asking: (instanceId) => waitsOnAnswer(instanceId) !== undefined,
      db,
      // An overseer run's item, once it decided.
      endRun: (itemId, headline) => workItems.endForHub(itemId, headline),
      interrupt: (instanceId) =>
        interruptTurn(
          instanceId,
          true,
          "by fleet watch's triage",
          turnCutWords.triage
        ),
      lifetime,
      line: (instanceId, content) => noteWatch(instanceId, content),
      name: (row) => sessionName(row),
      notices: (notices) =>
        registry.broadcast({
          verb: "frames",
          machineId: "hub",
          payload: { kind: "fleet_watch.notices", notices },
        }),
      online: (machineId) => Boolean(registry.agent(machineId)),
      above: (row) => reach.above(row),
      feedback: usabilityFeedback,
      taskOf: async (projectId, taskId) => {
        const task = await tasks.get(projectId, taskId);
        return task instanceof ElysiaStatus
          ? undefined
          : { title: task.title, completedAt: task.completedAt };
      },
      // A cause's task moved by the hub: linked to its issue and done, or
      // back to its first open stage on a regression.
      closeTask: async (projectId, taskId, url) => {
        const task = await tasks.get(projectId, taskId);
        if (task instanceof ElysiaStatus) {
          return;
        }
        const linked = await tasks.update(
          projectId,
          taskId,
          { links: [...task.links.map((link) => link.url), url] },
          hubActor("fleet watch posted its cause")
        );
        if (linked instanceof ElysiaStatus) {
          console.warn(
            `[fleet-watch] ${taskId}: not linked to ${url}: ${linked.response.detail}`
          );
          return;
        }
        await moveToKind(projectId, taskId, "done", "its issue posted");
      },
      reopenTask: async (projectId, taskId) => {
        await moveToKind(
          projectId,
          taskId,
          "todo",
          "fleet watch saw its cause again after it was done"
        );
      },
      // A cause's task, and a hub comment on it, as the hub writes them.
      fileTask: async (projectId, draft, fingerprint) => {
        const made = await tasks.create(
          projectId,
          draft,
          hubActor("fleet watch filed a cause"),
          fingerprint
        );
        return made instanceof ElysiaStatus
          ? made.response.detail
          : { id: made.id, title: made.title };
      },
      commentTask: async (projectId, taskId, text, id) => {
        const made = await tasks.comment(
          projectId,
          taskId,
          text,
          hubActor("fleet watch saw another session on a cause"),
          id
        );
        if (made instanceof ElysiaStatus) {
          console.warn(
            `[fleet-watch] ${taskId}: the comment was not written: ${made.response.detail}`
          );
        }
      },
      heard: (instanceId, tool) => usabilityFeedback.heardOf(instanceId, tool),
      push: (notice) => push.watchNotice(notice),
      send: (envelope) => {
        const sent = deliverSend(envelope);
        if (sent instanceof ElysiaStatus) {
          console.warn(
            `[fleet-watch] a send to ${envelope.instanceId} was not taken: ${sent.response.detail}`
          );
        }
      },
      stop: (instanceId) =>
        endSession(instanceId, "stop", {
          kind: "hub",
          why: "fleet watch's triage stopped it",
        }),
      reading: (instanceId) => notifications.reading(instanceId),
      readSince: (instanceId, at) => notifications.readSince(instanceId, at),
      stands: (machineId, path) =>
        folderStandsOn(readStoppable, machineId, path, lifetime.signal),
      // An overseer run whose loop closed before it decided: its item
      // stopped, and its turn cut so it ends now.
      stopRun: (itemId) => {
        const item = db.workItem(itemId);
        if (!item || item.endedAt) {
          return;
        }
        workItems.stopForHub(itemId, "its loop ended before it decided");
        interruptTurn(
          item.instanceId,
          true,
          "by fleet watch: its loop ended",
          turnCutWords.triage
        );
      },
      route: (projectId, event) => triggers.route(projectId, event),
    })
  );
  /**
   * The member Decision rules name for marking tasks done (`done`) in the
   * project's table in effect; a table that does not read is every kind
   * the person's.
   */
  const acceptanceBy = async (projectId: string): Promise<Member> => {
    const project = db.project(projectId);
    if (!project) {
      return BUILT_IN.you;
    }
    const fleet = db.decides.fleet();
    const table = await decidesTable(
      { projectId, areaId: project.areaId },
      fleet
    );
    return table instanceof ElysiaStatus
      ? BUILT_IN.you
      : (memberOf(fleet, table.routes[DONE_KIND] ?? DEFAULT_ROUTES.done) ??
          BUILT_IN.you);
  };
  const dispatcher = createDispatcher({
    // A brief a session wrote waits for the fleet's guidance, as a delegate's does.
    briefing: (request) => workItems.briefing(request),
    // The brief's AGENTS.md and the knowledge files the task needs (memory.ts).
    context: (projectId, task) => projectMemory.contextFor(projectId, task),
    // Its design system, read in the attempt's clone inside its boundary,
    // or the problem of a clone it could not read.
    designSection: (clone) =>
      designSection(
        (machineId, cwd, cmd, timeoutMs, workspace) =>
          runOnMachine(machineId, cwd, cmd, timeoutMs, workspace),
        clone
      ),
    db,
    lifetime,
    tasks,
    // A routine's run, under the routine's own parent (routines.ts).
    startForHub: (request, parent) => workItems.startForHub(request, parent),
    workPlaces,
    machineName,
    placeHeldMoved: () => offersWaiting.changed(),
    pauses: (projectId) => caps.pauses(projectId),
    placement: { acceptanceBy },
    // Whether its starter hears an attempt's report now; one under its
    // task has none (ask-routing.ts).
    reportHeard: (item) => {
      const [delegate] = db.getInstancesByIds([item.instanceId]);
      return delegate ? reportHeard(delegate) : false;
    },
    start: (request) => workItems.start(request),
    // Made further down: no attempt ends before the hub is up.
    acceptance: { outcome: (item) => acceptanceCheck.outcome(item) },
    tell: (instanceId, words) => workItems.tellSession(instanceId, words),
    turns: taskTurns,
  });
  tasks.listen(dispatcher.taskChanged);
  tasks.listen(push.taskChanged);
  // What the person writes on a task, a trigger on it (task-input.ts,
  // triggers.ts), gathered over a quiet spell and read as one.
  const taskInput = createTaskInput({
    approved: (projectId, taskId) => taskApproval.tell(projectId, taskId),
    barred: (projectId, event) => triggers.barred(projectId, event),
    briefOwed,
    db: db.taskInput,
    lifetime,
    route: (projectId, event) => triggers.route(projectId, event),
    tasks,
    turns: taskTurns,
  });
  tasks.listen(taskInput.taskChanged);
  briefSettledPort.fill((item) => {
    const { projectId, taskId } = item;
    if (projectId && taskId) {
      tasks.heldMoved(projectId, taskId);
      taskInput.briefSettled(projectId, taskId);
      detach(triggers.rerunHeld(projectId), "triggers held for a brief");
    }
  });
  // Every dashboard showing the project reads its tasks again, whoever moved
  // them; one showing the task the change names reads it again too.
  tasks.listen((event) =>
    registry.broadcast({
      verb: "frames",
      machineId: "hub",
      payload: {
        kind: "tasks.changed",
        projectId: event.projectId,
        ...(event.id ? { taskId: event.id } : {}),
      },
    })
  );
  // The project page's Decisions tab (decisions.ts): its pages, their sends
  // and Make tasks, its graph. A record keeps its tasks as they are filed.
  // A kept block is a page that asks nothing (kept-blocks.ts): none of it.
  /** Each page's picks and last send as last read off its doc, by its artifact, and the doc's facts stamp then. */
  const pagesRead = new Map<
    string,
    { page: ReturnType<DecisionsDeps["page"]>; stamp: number }
  >();
  const decisions = createDecisions({
    // Who hears him on a page: where his marks and the hub's own send go.
    taker: (artifact, writer) =>
      artifactTaker(
        writer,
        artifact,
        (session) =>
          inputRefusal(
            session.id,
            { kind: "system", name: ARTIFACT_ORIGIN },
            session
          )?.reason
      ),
    // Newest-touched first: a republished page is its name's current one.
    artifacts: (projectId) =>
      db.artifacts
        .ofProject(projectId)
        .filter((row) => isDecisionPage(row))
        .toSorted((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()),
    changed: decisionsChanged,
    commit: async (projectId, change, message) => {
      const changed = await changeFolderFiles(projectId, change, {
        author: FOLDER_YOU,
        message,
      });
      if (changed instanceof ElysiaStatus) {
        return changed;
      }
    },
    dataMigrated: db.dataMigrated,
    markDataMigrated: db.markDataMigrated,
    folderHistory: (projectId, path, skip) =>
      folderHistory(projectId, path, undefined, skip),
    folderTextAt: readFolderFileAt,
    folderNames: folderFileNames,
    instance: (id) => db.getInstancesByIds([id])[0],
    instances: (ids) => db.getInstancesByIds(ids),
    lifetime,
    page: (artifactId) => {
      // Read again only once its state or meta moved, so a list of every
      // page loads the docs of none that sleep unchanged.
      const kept = pagesRead.get(artifactId);
      if (kept && kept.stamp === artifactDocs.factsStamp(artifactId)) {
        return kept.page;
      }
      const doc = artifactDocs.doc(artifactId);
      const meta = docMeta(doc);
      const page = {
        state: Object.fromEntries(doc.getMap<ChoiceEntry>("state").entries()),
        meta: {
          revisedAt: meta.get("revisedAt") ?? null,
          sentAt: meta.get("sentAt") ?? null,
          waits: meta.get("waits") ?? null,
          sentText: meta.get("sentText") ?? null,
        },
      };
      pagesRead.set(artifactId, {
        page,
        stamp: artifactDocs.factsStamp(artifactId),
      });
      return page;
    },
    projectExists: (projectId) => db.project(projectId) !== undefined,
    // The artifact's refusal ("Nothing new to send…") passes up as the tab's route's.
    send: (artifactId, route, to) => artifacts.sendPage(artifactId, route, to),
    takeWrites: (artifactId, writes, keyring) =>
      takeSentWrites(artifactDocs, artifactId, writes, keyring),
    tasks: async (projectId) => {
      const list = await tasks.listFields(projectId);
      return list instanceof ElysiaStatus ? list : decidedTasks(list);
    },
    // The person's note, their words alone with the page beside them for
    // the agent; or their act, CawCo's notice of it.
    tell: (instance, said, uuid, carried) =>
      sendYours(instance, said, { uuid, carried }),
    // The person on a page whose session takes no input: a trigger on it (triggers.ts).
    trigger: (projectId, event) => triggers.route(projectId, event),
    // The send's own record: unread while pending, then the turn that read
    // it until that session's next turn end (the send may have gone on to
    // a continuation: its record names where).
    sendInFlight: (uuid) => {
      const send = db.sendRecord(uuid);
      const [row] = send?.instanceId
        ? db.getInstancesByIds([send.instanceId])
        : [];
      if (!(send && row) || ENDED_STATUSES.has(row.status)) {
        return false;
      }
      if (send.state === "pending") {
        return true;
      }
      return (
        send.state === "read" &&
        pulses.get(row.id)?.busy === true &&
        !(
          send.readAt &&
          row.turnEndedAt &&
          row.turnEndedAt.getTime() >= send.readAt.getTime()
        )
      );
    },
  });
  tasks.listen((event) => decisions.tasksChanged(event.projectId));
  // "Make this a project": offered once to a plain session that outgrew
  // itself, at a turn's end or a delegate's spawn (project-offers.ts).
  const projectOffers = createProjectOffers({
    db,
    lifetime,
    run: runOnMachine,
    online: (machineId) => Boolean(registry.agent(machineId)),
    createProject: createOrJoinProject,
    // The project is made either way: why its Caw did not start is on its
    // page (caw.ts `setup`), not the offer's to answer.
    setup: async (projectId, note) => {
      const set = await caw.setup(projectId, { note });
      return set instanceof ElysiaStatus ? undefined : set;
    },
    publish: (row, offer) =>
      registry.broadcast({
        verb: "frames",
        machineId: row.machineId,
        instanceId: row.id,
        payload: {
          kind: "project_offer",
          instanceId: row.id,
          offer,
        } satisfies FramePayload,
      }),
  });
  delegateSpawned.add(projectOffers.delegateSpawned);
  // Caw asking once whether to build a design system, on the code signal: a
  // design-shaped task entering an active stage in a project with none
  // (design-offers.ts).
  const designOffers = createDesignOffers({
    db,
    tasks,
    call: callMachine,
    run: runOnMachine,
    online: (machineId) => Boolean(registry.agent(machineId)),
    offersChanged: offersWaiting.changed,
  });
  tasks.listen(designOffers.taskChanged);
  /**
   * Project `id` for a machine asking about its large files (agent
   * host-lfs.ts): one that holds a place of it, a delegate workspace of it
   * among them (Projects spec §5.1: "places[] (checkouts on any machine,
   * delegate workspaces)"; work-items.ts `holdsProjectOn`), one being cut
   * included, and nothing else. A cut on a machine with no checkout of the
   * project was refused here before any item of it was filed (2026-11-04).
   */
  const lfsMachineProject = (
    id: string,
    caller: Caller
  ):
    | { machineId: string | null; row: ProjectRow }
    | { refused: string; status: 403 | 404 } => {
    // The route's rule lets in a machine or the owner (hub-auth.ts): an
    // agent with no proof is the owner on a trusted hub, and names no machine.
    if (caller.kind !== "machine" && caller.kind !== "owner") {
      return { status: 403, refused: "Only a machine asks this." };
    }
    const row = db.project(id);
    if (!row) {
      return { status: 404, refused: `There is no project ${id}.` };
    }
    if (caller.kind === "owner") {
      return { row, machineId: null };
    }
    return row.places.some((place) => place.machineId === caller.machineId) ||
      workItems.holdsProjectOn(caller.machineId, row.id)
      ? { row, machineId: caller.machineId }
      : {
          status: 403,
          refused: workWords.lfsNoPlace(
            machineName(caller.machineId),
            row.name
          ),
        };
  };
  // Ask Caw's one decision: the project's conversation while warm and under
  // its token cap, else on from a summary, else a new one (caw-ask.ts).
  const cawAsk = createCawAsk({
    db,
    cold: (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      return !!row && provenCold(row, followupState(row));
    },
    goingOn,
    overCap: (row) => sessionOverCap(row),
    continueForWords,
    say: (row, said) => caw.say(row, said),
  });
  // A project's suggestions: its folder's suggestions.md, told to every
  // open dashboard as a commit changes it (project-suggestions.ts).
  const projectSuggestions = createProjectSuggestions({
    db,
    broadcast: (payload) =>
      registry.broadcast({ verb: "frames", machineId: "hub", payload }),
  });
  // Every session's plan (§5.2): the tasks and to-dos it works on, an attempt's to-dos,
  // live to the session's followers (plans.ts).
  const plans = createPlans({
    continuationNow,
    db,
    lifetime,
    tasks,
    needs: () => artifactLane.now().needs,
    publish: (instanceId, message) => {
      streams.planToFollowers(instanceId, message);
      // A step ticked, removed or waiting: an artifact's ask stands on it.
      // A plan published because Needs you moved (`needsMoved` below) has
      // the steps the lane read, and moves it no more.
      artifactLane.sessionsMoved([instanceId]);
    },
    stepsWritten: (instanceId) => {
      workItems.placeOnSteps(instanceId);
      const [row] = db.getInstancesByIds([instanceId]);
      if (row) {
        artifacts.placeOnSteps(row);
      }
    },
    waitsWritten: (instanceId) => stepWaitsPort.now()?.written(instanceId),
  });
  plansPort.fill(plans);
  // The waits each session sets on its plan's steps, and the wake at their
  // end (step-waits.ts), for every session, read from the database.
  const stepWaits = createStepWaits({
    continuationNow,
    db,
    lifetime,
    waitStates: (projectId, handles) => tasks.waitStates(projectId, handles),
    readPlan: (instanceId) => plans.read(instanceId),
    planChanged: (instanceId) => plans.changed(instanceId),
    deliver: (envelope) => deliverSend(envelope),
  });
  stepWaitsPort.fill(stepWaits);
  tasks.listen(stepWaits.taskChanged);
  tasks.listen(changing.moved);
  // What a plan waits on the person on is Needs you's (core `planWaitsOf`): a change there is read again.
  artifactLane.listen((read) => plans.needsMoved(read.needs));
  tasks.listen(plans.taskChanged);
  // A session's open items, built from its records: what every compaction
  // and every person's Continue carries (open-items.ts).
  const openItems = createOpenItems({
    changing: changing.ofAsker,
    db,
    plan: plans.read,
    questions: (instanceId) => artifacts.questions(instanceId),
    projectAsks: (row) => openAsks.of(row),
    waits: (row) => openAsks.waits(row),
    tasks,
  });
  /**
   * The person's plan changes to a session, through the one send path as
   * their own words go: taken, or refused in its words; `ended` when it
   * cannot go on (its conversation gone, or its workspace retired for
   * good), which a new session follows (plan-changes.ts).
   */
  const tellPlan = (
    planOf: string,
    { personSaid, text }: PlanWords
  ): PlanTold => {
    // The session its work goes on in now, never a second one started from it.
    const instanceId = continuationNow(planOf);
    const origin = { kind: "system" as const, name: PLAN_ORIGIN };
    const refused = inputRefusal(instanceId, origin);
    if (refused?.gone || refused?.refusal?.kind === "workspace-archived") {
      return { kind: "ended", reason: refused.reason };
    }
    if (refused) {
      return { kind: "refused", reason: refused.reason };
    }
    const [row] = db.getInstancesByIds([instanceId]);
    if (!row) {
      return { kind: "refused", reason: "This session is gone." };
    }
    const uuid = crypto.randomUUID();
    try {
      const record = deliverSend({
        verb: "send",
        machineId: row.machineId,
        instanceId,
        payload: {
          instanceId,
          message: {
            type: "user",
            uuid,
            message: { role: "user", content: text },
            parent_tool_use_id: null,
            origin,
            personSaid,
          },
        },
      });
      if (record instanceof ElysiaStatus) {
        return { kind: "refused", reason: record.response.detail };
      }
      return record?.state === "failed"
        ? { kind: "refused", reason: record.reason ?? "The send failed." }
        : { kind: "taken", uuid };
    } catch (error) {
      return {
        kind: "refused",
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  };
  // The person's changes to a plan, and who hears them when (plan-changes.ts).
  const changesOfPlans = createPlanChanges({
    db,
    busy: (instanceId) => pulses.get(instanceId)?.busy === true,
    cardsGoOn,
    lifetime,
    machineName,
    openItems,
    plans,
    sendUnread: (uuid) => {
      const state = db.sendRecord(uuid)?.state;
      return state === "pending" || state === "failed";
    },
    sessionName,
    spawnFromHub,
    tell: tellPlan,
    // A change to an attempt's plan: a trigger on its task (triggers.ts).
    trigger: async (projectId, planOf, { personSaid, text }) => {
      const [plan] = db.getInstancesByIds([planOf]);
      const item = plan?.workItemId ? db.workItem(plan.workItemId) : undefined;
      if (!item?.taskId) {
        return "its plan's session is no attempt at a task now";
      }
      const routed = await triggers.route(projectId, {
        kind: "person-request",
        thing: {
          kind: "task",
          id: item.taskId,
          name: `${item.taskId} (${item.title})`,
        },
        what: `The person changed the plan of ${sessionLink(planOf, item.title)}, an attempt at ${item.taskId}.`,
        delta: text,
        personSaid,
        who: "you",
      });
      return routed.to === "lost" ? routed.why : undefined;
    },
  });
  planChangesPort.fill(changesOfPlans);
  changesOfPlans.resume();
  // A routine moves a task on once its stage's hold is over, and tells a project a date passed (waits.ts).
  const waits = createWaits({
    lifetime,
    tasks,
    projectIds: () => db.listProjects().map((project) => project.id),
  });
  tasks.listen(waits.taskChanged);
  // A task's wait on a pull request closed unmerged or a run gone red is told to the person once (wait-flags.ts).
  const waitFlags = createWaitFlags({
    kept: db.taskWaitFlags,
    lifetime,
    push,
    tasks,
  });
  tasks.listen(waitFlags.taskChanged);
  /** Your words or act to a session ({@link personsMessage}), with the pictures and files that came with them (`carried`): why it did not take them, or nothing. */
  const sendYours = (
    row: InstanceRow,
    said: PersonsSend,
    {
      carried,
      uuid = crypto.randomUUID(),
    }: { carried?: Carried | undefined; uuid?: string | undefined } = {}
  ): string | undefined => {
    const unsent = (why: string) => {
      console.warn(`[sends] your words did not reach ${row.id}: ${why}`);
      return why;
    };
    try {
      const sent = deliverSend({
        verb: "send",
        machineId: row.machineId,
        instanceId: row.id,
        payload: {
          ...carried,
          instanceId: row.id,
          message: personsMessage(said, uuid),
        },
      });
      if (sent instanceof ElysiaStatus) {
        return unsent(sent.response.detail);
      }
      return sent && sent.state !== "failed"
        ? undefined
        : unsent(sent?.reason ?? "its session did not take them");
    } catch (error) {
      return unsent(error instanceof Error ? error.message : String(error));
    }
  };
  // Your approval of a task, to the agent that filed it (task-approval.ts).
  const taskApproval = createTaskApproval({
    db: db.taskInput,
    route: (projectId, event) => triggers.route(projectId, event),
    tasks,
  });
  tasks.listen(taskApproval.taskChanged);
  // Jev placement on the board (§5.9, jev-tasks.ts): Triage as a task is
  // filed; phone requests. Your comment on a task is a
  // trigger on it (task-input.ts, triggers.ts).
  const jevTasks = createJevTasks({
    caw,
    db,
    dispatcher,
    lifetime,
    tasks,
  });
  tasks.listen(jevTasks.taskChanged);
  /**
   * What `handoff`'s cold check reads of a session (`/api/followup-state`):
   * its recorded turns, whether one is under way, and when the last ended.
   */
  const followupState = (row: KeepAliveRow) => {
    const turns = db.recordedTurns(row.id);
    const activityBound =
      turns.unbounded ||
      (promptCacheLife(row.harness, row.model) !== null &&
        !!row.sessionId &&
        !turns.hasTurns);
    // Activity writes are throttled; the closing pulse can land within that window.
    const lastTurnAt = activityBound
      ? new Date(
          Math.max(
            row.updatedAt.getTime() + ACTIVITY_TOUCH_MS,
            Date.parse(turns.lastTurnAt ?? "") || 0
          )
        ).toISOString()
      : turns.lastTurnAt;
    return {
      midTurn: !!pulses.get(row.id)?.busy,
      requestAt: turnInFlight.requestAt(row.id) ?? null,
      hasTurns: turns.hasTurns,
      recordedTurnAt: turns.lastTurnAt,
      lastTurnAt,
      activityBound,
    };
  };
  /**
   * What `row`'s next turn is decided and priced on (decide.ts
   * `TurnFacts`): its cache now, its context, and its own measured prices.
   */
  const turnFactsOf = (
    row: ReturnType<typeof db.getInstancesByIds>[number],
    now: number
  ): TurnFacts => {
    const context = contextSize(
      row.contextTokens ?? lastRequestContext.get(row.id) ?? null
    );
    return {
      now,
      session: {
        cache: cacheState(row, followupState(row), now),
        context,
        costs: sessionCostsOf(db, row, context, now),
      },
    };
  };
  /** {@link turnFactsOf} a session by its id; undefined for one the hub has no row of. */
  const turnFacts = (instanceId: string, now: number) => {
    const [row] = db.getInstancesByIds([instanceId]);
    return row ? turnFactsOf(row, now) : undefined;
  };
  /**
   * The one decision (decide.ts) on a turn a send from `origin` would start
   * in `instanceId`, by what its words are (hub-words.ts `hubWordOf`): its
   * cache now, whether it waits on its own work (its last turn ended
   * waiting on work of its own, or it holds a live work item), whether the
   * person stopped it since they last wrote to it, and what its first
   * request re-reads at its context and its own measured prices.
   */
  const hubTurn = (
    instanceId: string,
    origin: NeutralOrigin
  ): TurnChoice | undefined => {
    const [row] = db.getInstancesByIds([instanceId]);
    if (!row) {
      return;
    }
    return decide(turnFactsOf(row, Date.now()), {
      kind: "hub-turn",
      word: hubWordOf(origin),
      ownWork: row.wakesItself || liveWorkOf(db, row),
      personStopped: db.personStopped(row.id),
    });
  };
  /** Whether `instanceId`'s prompt cache is warm now (keep-alive.ts `cacheState`): false when it is cold or unknown. */
  const cacheWarm = (instanceId: string): boolean => {
    const [row] = db.getInstancesByIds([instanceId]);
    return (
      !!row && cacheState(row, followupState(row), Date.now()).kind === "warm"
    );
  };
  /**
   * What a session's workspace holds on no remote, for its cold check
   * (delegation-actions.ts `checkCold`) and its stop: the read, or why it
   * could not be made.
   */
  const coldWork = async (
    instanceId: string
  ): Promise<Unlanded | { error: string } | null> => {
    try {
      return (await workItems.unlanded(instanceId)) ?? null;
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  };
  /**
   * `delegate` naming its task: an attempt at it on the dispatcher's one
   * path (dispatch.ts `AttemptAsk`), reporting to the caller, briefed with
   * its prompt above the task file and run where the task runs.
   */
  const delegatedAttempt = async ({
    task,
    clean,
    parentInstanceId,
    cwd,
    machineId,
    workspace,
    host,
    ...asked
  }: AttemptAsk &
    Pick<
      WorkItemRequest,
      "clean" | "cwd" | "host" | "machineId" | "parentInstanceId" | "workspace"
    > & { task: string }) => {
    // An attempt runs on its task's own word, never clean.
    if (clean) {
      return problem(400, {
        code: "delegate-task-clean",
        detail: harnessWords.cleanWith("task"),
      });
    }
    const placed = [
      ...(workspace ? ["workspace"] : []),
      ...(host ? ["host"] : []),
      ...(cwd ? ["cwd"] : []),
      ...(machineId ? ["machine"] : []),
    ];
    if (placed.length > 0) {
      return problem(400, {
        code: "delegate-task-placed",
        detail: `An attempt at ${task} runs where the task runs (its runs_on, at its project's place for its work), so it takes no ${placed.join(", ")}. Leave ${placed.length === 1 ? "it" : "them"} out, or delegate without task.`,
      });
    }
    const [parent] = db.getInstancesByIds([parentInstanceId]);
    if (!parent?.projectId) {
      return problem(400, {
        code: "delegate-task-no-project",
        detail: `This session belongs to no project, so it has no task ${task}. Delegate without task.`,
      });
    }
    const started = await dispatcher.startAttempt(
      parent.projectId,
      task,
      parent,
      { asked }
    );
    if (started instanceof ElysiaStatus) {
      return started;
    }
    return delegatedResult(parent.projectId, asked.title.trim(), started);
  };
  /** What `delegate` naming a task answers of its attempt: started, or queued for owned files with no session yet. */
  const delegatedResult = (
    projectId: string,
    title: string,
    started: AttemptStart
  ): DelegateResult => {
    const { instanceId, workItemId, workspaceId } = started;
    if (!(instanceId && workItemId && workspaceId)) {
      return {
        state: "queued-task",
        projectId,
        task: started.task,
        title,
        text: started.text,
      };
    }
    return {
      state: "started",
      instanceId,
      workItemId,
      workspaceId,
      title,
      text: started.text,
    };
  };
  /** What follows a workspace's archive: its sessions' pending sends and routed asks, and the dashboards. */
  const workspaceArchived = (workspace: WorkspaceRow): void => {
    for (const item of db.workItemsIn(workspace.id)) {
      // Its sessions were stopped for it: what they were sent since waits for
      // the workspace to be made again, or is refused as it goes.
      forgetPending(item.instanceId, UNREAD.ended, false, "newer");
      escalateRoutedAsks(item.instanceId);
    }
  };
  // A workspace lives as long as its work item; the sweep settles what no
  // event reached (workspace-retire.ts).
  const workspaceRetire = createWorkspaceRetire({
    keepUp: (online) => artifacts.keepWaitingUp(online),
    keepPins: (machineId) => artifacts.pinsBack(machineId),
    lifetime,
    machineName,
    online: onlineMachines,
    workItems,
  });
  // Which stored conversations have to stay on each machine, past Claude
  // Code's own clean-up (kept-conversations.ts).
  // The deletions that wait on a store of conversations that isn't there, and
  // the person's word that it is gone for good (gone-stores.ts).
  const goneStores = createGoneStores({
    call: callMachine,
    db,
    deleteAgain: (machineId) => lifecycle.deleteAgain(machineId),
    machineName,
    watch: () => watchPort.now(),
  });
  // The repositories that may be others than they were, and the person's word
  // that one is the same project (changed-origins.ts).
  const changedOrigins = createChangedOrigins({
    call: callMachine,
    db,
    machineName,
    watch: () => watchPort.now(),
  });
  const keptConversations = createKeptConversations({
    back: (instanceId) => transcripts.reread(instanceId),
    call: callMachine,
    db,
    lifetime,
    lost: (instanceId) => {
      conversationLost(instanceId, CONVERSATION_GONE);
      escalateRoutedAsks(instanceId);
    },
    machineName,
    needs: () => artifactLane.now().needs,
    online: onlineMachines,
    parked: () => pending.list(),
  });
  // `delegate_list`: a session's own delegation tree (§5.2).
  const delegationTree = createDelegationTree({
    db,
    answerWait: waitsOnAnswer,
    held: () => workItems.heldWorkspaces(),
    kept: () => workItems.keptForGuests(),
    queued: (caller) => workItems.queuedOf(caller),
    grants: (caller) => reachCalls.listed(caller),
    // What the caller weighs before it delegates, from recorded usage.
    freshStarts: (projectId) =>
      projectTypes.typesFor(projectId).map((type) => ({
        type: type.name,
        harness: type.harness,
        first: db.turnUsage.firstTurnUsd(type.name, type.harness, false),
      })),
    turnFacts,
    landingWait: (itemId) => workItems.landingWaitOf(itemId),
    machineName,
    machinePaused: (machineId) => machinePause.words(machineId),
    stalled: (instanceId) => stallOfPort.now()(instanceId),
    startHeld: startHeldWords,
    unlanded: (instanceId) => workItems.unlanded(instanceId),
    busy: (row) => row.status === "running" && !!pulses.get(row.id)?.busy,
    changed: async (row) => {
      // A retired folder held nothing uncommitted.
      if (!row.cwd || db.ownFolderOf(row.id)?.retired) {
        return;
      }
      const answer = await machineCalls.readStoppable(
        row.machineId,
        CONTROL_FOLDER_FILES,
        [row.cwd],
        {
          caller: "what the sessions a session directs changed",
          signal: lifetime.signal,
          whileAway: "answer",
        }
      );
      if (answer.kind === "unanswered") {
        return { unread: silentWords(row.machineId, answer) };
      }
      const { value } = answer;
      if (!value.ok) {
        return { unread: value.error ?? "its machine gave no reason" };
      }
      const read = value.result;
      switch (read.repo) {
        case false:
          return;
        case "unread":
          return { unread: `git exited ${read.exitCode}` };
        case true: {
          const { root } = read;
          const tree = `${row.machineId}:${root}`;
          // With no remote, a session's own folder is of the repository it was cut from.
          const own = db.ownFolderOf(row.id);
          return {
            files: read.files,
            repo:
              (read.origin && normaliseRemote(read.origin)) ||
              (own ? `${row.machineId}:${own.root}` : tree),
            root,
            tree,
          };
        }
        default:
          throw unreachable(read);
      }
    },
    pages: async (instanceId, enough, most) => {
      const read = await pagesUntil(instanceId, enough, most);
      if ("gone" in read) {
        return { fault: `its transcript no longer holds block ${read.gone}` };
      }
      return "fault" in read ? { fault: read.message } : read;
    },
    context: async (row) => {
      if (row.contextTokens === null) {
        return { tokens: null };
      }
      const window = await contextWindowOf(
        row.machineId,
        row.harness,
        row.model ?? undefined,
        // The hub's own reading: the hub holds the read.
        lifetime.signal,
        row.accountId
      ).then(
        (found) => ({ window: found ?? null }),
        (error: unknown) => ({
          window: null,
          windowWhy: error instanceof Error ? error.message : String(error),
        })
      );
      return {
        tokens: row.contextTokens,
        ...window,
        ...filingOf(row.id),
      };
    },
    activity: (row) =>
      new Date(
        Math.max(
          row.updatedAt.getTime(),
          row.lastRequestAt?.getTime() ?? 0,
          Date.parse(followupState(row).recordedTurnAt ?? "") || 0
        )
      ),
    plan: async (instanceId) => {
      const plan = await plans.read(instanceId);
      if (plan instanceof ElysiaStatus) {
        return plan;
      }
      const { steps } = plan;
      return {
        done: steps.filter((step) => step.status === "completed").length,
        total: steps.length,
      };
    },
  });
  // Who directs each session, and its changing hands (control.ts).
  const control = createControl({
    askAgain: (controller, asked) =>
      askAgain(controller, asked, reachCalls.movedTo(controller, asked)),
    askPerson: (actor, name, input) => hubAsks.ask(actor, name, input),
    asksReturn,
    db,
    instancesByPrefix: (prefix) =>
      db.getInstancesByIds(db.find.idsByPrefix(prefix)),
    overForGood,
    publishItems: (delegates) => workItems.handedOver(delegates),
    table: delegationTree.table,
    tell: tellSession,
  });
  controlPort.fill(control);
  // Routines made before routines were tasks: their tasks filed once each
  // project is set up (routine-carry.ts).
  const routinesCarried = carryRoutines({
    db,
    isSetUp: (project) => isSetUp(project),
    tasks: () => tasks,
    files: async (projectId) => {
      // Reading a folder makes it: a project with none has no task files.
      if (!(await hasProjectFolder(projectId))) {
        return [];
      }
      const names = await folderFileNames(projectId, "tasks");
      return names instanceof ElysiaStatus
        ? []
        : names.filter((name) => name.endsWith(".md"));
    },
    read: async (projectId, path) => {
      const file = await readFolderFile(projectId, path);
      return file instanceof ElysiaStatus ? undefined : file.content;
    },
    write: async (projectId, writes, message) => {
      const changed = await changeFolderFiles(
        projectId,
        { writes, deletes: [] },
        { author: { name: "hub" }, message }
      );
      return changed instanceof ElysiaStatus ? changed : undefined;
    },
  });
  // Routines (routines.ts): tasks that start on their own, each slot once.
  const routines = createRoutines({
    carry: routinesCarried,
    // A routine's check made or changed by a session whose mode would ask
    // before a shell command: the person's approval, as an admin write's.
    askPerson: (actor, name, input) => hubAsks.ask(actor, name, input),
    // A routine's check: on the machine's host, as the agent's user, in no
    // workspace (routine-check.ts).
    runOnHost: (machineId, cmd, timeoutMs, how) =>
      runOnMachine(machineId, "/", cmd, timeoutMs, undefined, how),
    machines: () => db.machineFacts(),
    placeHeldMoved: () => offersWaiting.changed(),
    // A routine moved (paused, held, on again): its project's waits are read again.
    waitsMoved: (projectId) => {
      detach(
        tasks.waitsMoved(projectId).then((refused) => {
          if (refused) {
            console.warn(`[routine moved] failed: ${refused.response.detail}`);
          }
        }),
        "routine moved"
      );
    },
    // Dispatch starts every run a session does.
    dispatch: dispatcher,
    tasks: () => tasks,
    isSetUp: (project) => isSetUp(project),
    toRouter: (projectId, event) => triggers.route(projectId, event),
    // A trim run's findings, read before any model is asked (unused-trim.ts).
    trimBrief: (projectId) => trim.brief(projectId),
    db,
    lifetime,
    anyOnline: () => onlineMachines().length > 0,
    pauses: (projectId) => caps.pauses(projectId),
    quiets: (projectId) => caps.quiets(projectId),
    push,
    types: (projectId) => projectTypes.typesFor(projectId),
    workItems,
  });
  leadRunsPort.fill(routines);
  // The person's comment on a routine's task answers the question it asked (§5.5).
  tasks.listen((event) => {
    if (
      event.kind === "changed" &&
      event.id &&
      event.comment?.actor.mover === "you"
    ) {
      routines.personWrote(event.projectId, event.id);
    }
  });
  /** The views' one-time task table rename (view-task-tables.ts), over every project's folder. */
  const viewTaskTables = {
    dataMigrated: (name: string) => db.dataMigrated(name),
    markDataMigrated: (name: string) => db.markDataMigrated(name),
    projectIds: () => db.listProjects().map((project) => project.id),
    listViews: async (projectId: string, dir: string) => {
      // Reading a folder makes it: a project with none has no views.
      if (!(await hasProjectFolder(projectId))) {
        return [];
      }
      return await folderFilePaths(projectId, dir);
    },
    read: async (projectId: string, path: string) => {
      const file = await readFolderFile(projectId, path);
      return file instanceof ElysiaStatus ? file : file.content;
    },
    write: async (
      projectId: string,
      writes: { content: string; path: string }[],
      options: { author: { name: string }; message: string }
    ) => {
      const changed = await changeFolderFiles(
        projectId,
        { writes, deletes: [] },
        options
      );
      return changed instanceof ElysiaStatus ? changed : undefined;
    },
  };
  /** The memory inbox, the nightly run's records and its routines cut once (memory-cut.ts), over every project's folder. */
  const memoryCut = {
    dataMigrated: (name: string) => db.dataMigrated(name),
    markDataMigrated: (name: string) => db.markDataMigrated(name),
    projectIds: () => db.listProjects().map((project) => project.id),
    hasFolder: (projectId: string) => hasProjectFolder(projectId),
    entries: async (projectId: string, dir: string) => {
      const listing = await listFolder(projectId, dir);
      if (listing instanceof ElysiaStatus) {
        return listing.status === 404 ? [] : listing;
      }
      return listing.entries;
    },
    names: (projectId: string, dir: string) => folderFileNames(projectId, dir),
    read: (projectId: string, path: string) => folderText(projectId, path),
    catchUp: (projectId: string) => tasks.catchUp(projectId),
    touched: (projectId: string) => tasks.touched(projectId),
  };
  /** Kept blocks filed under decisions/ moved to artifacts/ once (kept-blocks.ts), over every project's folder. */
  const keptBlocks = {
    dataMigrated: (name: string) => db.dataMigrated(name),
    markDataMigrated: (name: string) => db.markDataMigrated(name),
    projectIds: () => db.listProjects().map((project) => project.id),
    folders: async (projectId: string, dir: string) =>
      // Reading a folder makes it: a project with none keeps no pages.
      (await hasProjectFolder(projectId))
        ? await folderFileNames(projectId, dir)
        : [],
    read: (projectId: string, path: string) => folderText(projectId, path),
    move: async (
      projectId: string,
      change: {
        writes: { content: string; path: string }[];
        deletes: string[];
      },
      options: { author: { name: string }; message: string }
    ) => {
      const changed = await changeFolderFiles(projectId, change, options);
      return changed instanceof ElysiaStatus ? changed : undefined;
    },
  };
  // Connections (connections.ts): outside services the hub signs in to and
  // calls for the sessions its delegate types and projects grant them to.
  const connections = createConnections({
    db: db.connections,
    lifetime,
    // A session's write through a connection's tool, recorded as its own
    // (writes.ts).
    wrote: (actor, answer, tool, input) => {
      // What a tool that opens a request or an issue answered is the
      // session's own: its updates come to it (session-items.ts).
      sessionItems.ownAnswered(actor, { answer, input, tool });
      if (recordWritten(actor, answer, tool, input)) {
        console.info(
          `[writes] ${actor.id}'s connection call wrote an item or a comment, recorded`
        );
      }
    },
    judged: judgesConnectionCall({
      ask: (name, tool) => connections.callConnection(name, tool, {}),
      judge: (machineId, workspace, call) =>
        hubRead(
          machineId,
          CONTROL_JUDGE_FORGE_TOOL,
          [workspace, call],
          "the judge of a connection's call"
        ),
      machineName,
      silentWords,
      workspaceOf: sessionWorkspace,
    }),
    hubOrigin: hubHttpUrl,
    projectExists: (id) => Boolean(db.project(id)),
    areaExists: (id) => db.areas.get(id) !== undefined,
    // A connection's projects poll their repositories with it (clock.ts),
    // made further down: no connection is written before the hub serves.
    projectsWritten: (connection, dropped) =>
      clock.followConnection(connection, dropped),
    signedIn: (connection) => clock.connectionSignedIn(connection),
    // A push-only service connected (§5.5): each project with no relay for
    // its provider has its Caw woken to offer one (caw.ts `offerRelay`).
    pushOnlyConnected: (connection, projects) => {
      const provider = pushOnlyProvider(connection.service);
      if (!provider) {
        return;
      }
      for (const projectId of projects) {
        if (!relays.hasRelay(projectId, provider)) {
          caw.offerRelay(projectId, connection, provider);
        }
      }
    },
    trash: (name) =>
      db.trash.put({ kind: "connection", key: name }, Date.now()),
    typeConnections: (row) =>
      row.delegateType
        ? (projectTypes.resolveTypeFor(
            row.delegateTypeProject,
            row.delegateType
          )?.connections ?? [])
        : [],
    changed: () => toolInputsChangedPort.now()(),
    // The machines' gh (agent host-gh.ts): each connected machine's
    // accounts, asked together, and one account's token on its machine.
    gh: {
      machineName,
      accounts: async () => {
        const asked = await Promise.all(
          onlineMachines().map(async (machineId) => ({
            machineId,
            answer: await hubRead(
              machineId,
              CONTROL_GH_ACCOUNTS,
              [],
              "the gh accounts of the fleet"
            ),
          }))
        );
        return {
          signIns: asked.flatMap(({ machineId, answer }) =>
            answer.kind === "answered" &&
            answer.value.ok &&
            Array.isArray(answer.value.result)
              ? answer.value.result.map((account) => ({
                  ...account,
                  machineId,
                  machine: machineName(machineId),
                }))
              : []
          ),
          unread: asked
            .filter(({ answer }) => answer.kind !== "answered")
            .map(({ machineId }) => machineName(machineId)),
        };
      },
      token: async (machineId, host, login) => {
        const answer = await hubRead(
          machineId,
          CONTROL_GH_TOKEN,
          [host, login],
          "a gh account's token"
        );
        if (answer.kind === "unanswered") {
          return {
            kind: "away",
            why:
              answer.reason === "dead"
                ? `${machineName(machineId)} isn't connected.`
                : `${machineName(machineId)} didn't answer in time.`,
          };
        }
        const token = answer.value.result?.token;
        return answer.value.ok && typeof token === "string" && token
          ? { kind: "token", token }
          : {
              kind: "refused",
              why: answer.value.error ?? "gh has no sign-in for it.",
            };
      },
    },
  });
  toolDestroysPort.fill(connections.sessionToolDestroys);

  // Tracker sync (sync.ts): a project's tasks one record with their
  // GitHub or Linear issues, through each service's own SDK.
  const trackers = createTrackers({
    connections,
    db,
    lifetime,
    linksMoved: (projectId, items) => links.moved(projectId, items),
    pollNow: (projectId) => clock.pollSyncNow(projectId),
    tasks,
    turn: (projectId, work) => intake.turn(projectId, work),
    writes: writeDoor,
  });
  // Outsiders (outsiders.ts): the words of someone an outside service does
  // not vouch for, held for the person or let through by the project's rule.
  const outsiders = createOutsiders({
    db,
    offersChanged: () => offersWaiting.changed(),
    again: (projectId) => intake.again(projectId),
    routed: ({ event, row }) => eventRoutes.routed(row.projectId, event),
    tasks,
    turn: (projectId, work) => intake.turn(projectId, work),
  });
  // The door (intake.ts): everything read from an outside service stored
  // once, then links, sync, lifecycle, outsiders and routing in the
  // project's turn.
  const intake = createIntake({
    db,
    lifetime,
    writes: writeDoor,
    subscribers: {
      adopt: (projectId, item) => links.adopt(projectId, item),
      links: (arrived) => links.onEvent(arrived),
      linksMoved: (projectId, items) => links.moved(projectId, items),
      // The tracker sync takes in what its watch's read stored (sync.ts).
      sync: trackers.subscriber,
      syncs: (projectId, itemId) =>
        trackers.subscriber.syncs(projectId, itemId),
      outsiders: (arrived, taskId, synced) =>
        outsiders.hold(arrived, taskId, synced),
      // A merged pull request an attempt opened moves its task (dispatch.ts).
      lifecycle: async ({ event, row }) => {
        if (event.kind !== "pr.merged" || !event.url) {
          return;
        }
        workItems.pullMerged(row.projectId, {
          branch: event.branch,
          url: event.url,
        });
        const moved = await dispatcher.pullRequestMerged(event.url);
        if (moved instanceof ElysiaStatus) {
          console.warn(
            `[pull request ${event.url} merged] failed: ${moved.response.detail}`
          );
          return;
        }
        if (moved?.projectId !== row.projectId) {
          return;
        }
        console.log(
          `[intake] ${event.url} merged: ${moved.task} is in ${moved.stage}`
        );
        return moved.task;
      },
      route: (arrived, routing) => eventRoutes.route(arrived, routing),
    },
  });
  // The poll loop (clock.ts): every watch read on its interval, into the door.
  const clock = createClock({ connections, db, intake, lifetime, links });
  // A pull request or an issue no open session answers for, made a session's
  // own (take-over.ts).
  const takeOver = createTakeOver({
    clock,
    db,
    lifetime,
    sessionItems,
    triggers,
  });
  // Self-managed GitLabs' and Giteas' hosts named before any task file is
  // read, so a link to one of their items reads as that item (forge-hosts.ts).
  clock.nameHosts();
  // Event routing (event-routes.ts): routes to routines, else a trigger on
  // the task or item an event is about.
  const eventRoutes = createEventRoutes({
    clock,
    connections,
    db,
    routines,
    taskTitle: async (projectId, taskId) => {
      const task = await tasks.get(projectId, taskId);
      return task instanceof ElysiaStatus ? undefined : task.title;
    },
    // An event no route took, a trigger on what it is about (triggers.ts).
    trigger: (projectId, event) => triggers.route(projectId, event),
  });
  linkWaitsPort.fill(eventRoutes);
  // The relay (relay.ts): a project's one public webhook path through
  // Funnel, to a receiver of its own on 127.0.0.1; deliveries go to ingest.
  const relays = createRelay({
    askPerson: (actor, name, input) => hubAsks.ask(actor, name, input),
    connections,
    db,
    intake,
    lifetime,
  });
  relayPort.fill(relays);
  // Approved actions (actions.ts): one exact call a session proposes, you
  // approve, and the hub runs once at its time.
  const actions = createActions({
    connections,
    db,
    lifetime,
    push,
    tasks,
    publish: (needsYou) =>
      registry.broadcast({
        verb: "frames",
        machineId: "hub",
        payload: { kind: "actions", actions: needsYou },
      }),
  });
  // The stage engine's one door for a `by: action` move (tasks.ts).
  actionMovesPort.fill(actions.actionMove);

  /**
   * The shell's state for one dashboard, whole, as its socket opens
   * (dashboard-greeting.ts): what each of these routes answers, as the
   * frames that keep it after (`GET /api/person`, `/api/actions/waiting`,
   * `/api/fleet-watch/notices`, `/api/offers/waiting`,
   * `/api/project-offers`, `/api/usage/limits` and `/api/usage/spend`,
   * `/api/tailnet-https`, `/api/stream-relay`). Read by the page after its
   * socket opened, a change between those reads and the socket was heard
   * by nobody, and each answer landed as a flush of its own.
   */
  const shellNow = (ws: AuthSocket<ClientSocket>): ClientPayload[] => {
    const headers = new Headers(
      Object.entries(ws.headers ?? {}).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string"
      )
    );
    return [
      {
        kind: "person",
        person: notifications.view(),
        thisMachine: notifications.machineAt(socketAddress(ws)),
      },
      { kind: "actions", actions: actions.waiting() },
      { kind: "fleet_watch.notices", notices: db.watchNotices() },
      { kind: "offers.waiting", offers: offersWaiting.list() },
      { kind: "project_offers", offers: projectOffers.open() },
      { kind: "away_notes", notes: awayNotes.standing() },
      { kind: "usage", ...usageLimits(db), spend: spendNow() },
      { kind: "tailnet.https", tailnet: tailnetHttps.state() },
      {
        kind: "stream_relay.journey",
        journey: relayJourney.view(),
        domain: domainOf(headers, hubOwnNames()),
      },
    ];
  };
  // A project's name, where its work lands, its large
  // files and its account: the person's PATCH and Caw's project_settings
  // both change them here (project-edit.ts), its landing through the
  // dispatcher's own write.
  // The project's conversation, the one session of it that lives on, moves
  // to the account it starts on now as a person's move of it would
  // (`moveByHand`): at rest now, else at its turn's end.
  const conversationToAccount = async (
    project: ProjectRow
  ): Promise<string | undefined> => {
    const account = project.inEffect.account.value;
    const to = account ? db.accounts.get(account) : undefined;
    const [row] = project.conversationInstanceId
      ? db.getInstancesByIds([project.conversationInstanceId])
      : [];
    if (!(to && row) || row.accountId === to.id) {
      return;
    }
    const why = handMoveRefusal(row, to);
    if (why) {
      return why;
    }
    const moved = await moveByHand(row, to);
    return "refusal" in moved ? moved.refusal : moved.why;
  };
  // Areas (areas.ts): every reader of a project's settings reads them in
  // effect with its row, so a change here reaches each at once; what is
  // told of it is told here.
  /** A Decision rules table changed, project `projectId`'s or the fleet's (null): who marks tasks done is part of the stages' rules (tasks.ts `ruled`). */
  const decidesRulesChanged = (projectId: string | null) => {
    for (const id of projectId
      ? [projectId]
      : db.listProjects().map((project) => project.id)) {
      tasks.touched(id);
    }
  };
  /** A project's decision rules table in effect (decides-file.ts); the folder's problem when its decides.md does not read. */
  const decidesOf = (project: { areaId: string | null; id: string }) =>
    decidesTable(
      { projectId: project.id, areaId: project.areaId },
      db.decides.fleet()
    );
  const projectAreas = createAreas({
    accountMoved: conversationToAccount,
    changed: () => {
      projectsChanged();
      ruleEngine.forgetFacts();
      caps.recheck();
      fleetChanged("an area changed");
    },
    db,
    folderSources: async (project) => {
      const table = await decidesOf(project);
      if (table instanceof ElysiaStatus) {
        return table;
      }
      return {
        decides: Object.values(table.from),
        types: projectTypes.typesFor(project.id).map((type) => type.source),
      };
    },
  });
  const projectEdits = createProjectEdits({
    accounts: () => db.accounts.list(),
    conversationTo: conversationToAccount,
    db,
    lands: (projectId, lands) => dispatcher.configure(projectId, { lands }),
    lfsProblem: (connection) => connections.lfsProblem(connection),
    projectsChanged,
  });
  // A setup page's picks applied as the person's own edits (setup.ts).
  const applySetupPicks = createSetupPicksApply({
    applyTemplate: tasks.applyTemplate,
    edit: projectEdits.edit,
    place: projectAreas.place,
  });

  // Caw's own project settings, applied through the settings' own paths, or
  // asked about as an admin write is (project-settings.ts).
  const settings = createProjectSettings({
    accounts: () => db.accounts.list(),
    areas: {
      named: projectAreas.named,
      place: projectAreas.place,
      names: () => db.areas.list().map((area) => area.name),
    },
    inEffect: async (project) => {
      const table = await decidesOf(project);
      if (table instanceof ElysiaStatus) {
        return table;
      }
      return {
        decides: Object.entries(table.routes).map(([kind, member]) => ({
          kind,
          member,
          from: table.from[kind] ?? "fleet",
        })),
        types: projectTypes
          .typesFor(project.id)
          .map((type) => ({ name: type.name, from: type.source })),
      };
    },
    ask: (actor, input, toolUseId) =>
      hubAsks.ask(actor, PROJECT_SETTINGS, input, toolUseId),
    // His switch's own path: off, what he started finishes, his turn among them.
    cawRunsOn,
    caw: (projectId, change) =>
      caw.configure(
        projectId,
        "on" in change && !change.on
          ? { ...change, initiated: { stop: [] } }
          : change
      ),
    connections,
    db,
    dispatch: dispatcher,
    edit: (projectId, change) => projectEdits.edit(projectId, change),
    isCaw: (actor) => caw.isConversation(actor),
    machineName,
    places: {
      connect: projectConnect.connectAsked,
      machine: (named) => resolveMachine(board.machines(), named).machineId,
      plan: projectConnect.planAsked,
    },
    publish: createRepoPublish({
      bare: (key) => bareRepoPath(GIT_ROOT, key),
      call: callMachine,
      connections,
      db,
      lifetime,
      places: placeRepos,
      writes: writeDoor,
    }),
    // The session review as Project details reads and sets it, a change
    // here the person's own (routines.ts `setReview`).
    review: {
      read: (projectId) => routines.review(projectId),
      set: (projectId, asked) => routines.setReview(projectId, asked, "hub"),
    },
    triggers: triggerSettings,
    // Only a change the person's chat with Caw made is a line in it: any
    // other session hears its own outcome as its call's or ask's answer,
    // and the change shows in Settings (the owner's "Where triggers go",
    // 2026-11-23: nothing a session of its own does goes in that chat).
    note: (actor, note) => leadPort.now()?.noteOwnAct(actor, note),
    writeStartingSet: writeProjectStartingSet,
  });
  projectSettingsPort.fill(settings);
  // What show_image may show from other workspaces: its
  // delegates', at any depth (shown-files.ts).
  const shownDeps: ShownDeps = {
    boundaryOf: (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      return row ? sessionWorkspace(row)?.id : undefined;
    },
    home: (machineId) => db.machineHome(machineId) ?? undefined,
    itemsIn: (workspaceId) => db.workItemsIn(workspaceId),
    ledBy: (instanceId, leadId) => workItems.ledBy(instanceId, leadId),
    parentOf: (instanceId) => {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row?.workItemId ? db.workItem(row.workItemId) : undefined;
      return item?.parentInstanceId ?? undefined;
    },
    workspaces: (id8) => db.workspacesNamed(id8),
  };
  // The hub's own session tools (hub-tools.ts): what sessions once did on
  // the person's routes.
  const designSystem = createDesignSystem({
    lifetime,
    // Inside a live workspace's boundary when one is named (core safe-git.ts).
    run: (machineId, cwd, cmd, timeoutMs, workspace) =>
      runOnMachine(machineId, cwd, cmd, timeoutMs, workspace),
    boundary: (workspaceId) => workItems.workspaceRef(workspaceId),
    ownMachineId,
    folderChanged: (projectId) => {
      tasks.touched(projectId);
    },
    db,
    online: (machineId) => Boolean(registry.agent(machineId)),
    designTask: async (projectId, taskId) => {
      const task = await tasks.get(projectId, taskId);
      if (task instanceof ElysiaStatus) {
        return task;
      }
      return (
        task.title === BUILD_TITLE ||
        designShaped(db.project(projectId)?.template ?? null, task)
      );
    },
    taskOpen: async (projectId, taskId) => {
      const task = await tasks.get(projectId, taskId);
      if (task instanceof ElysiaStatus) {
        return task;
      }
      return task.kind !== "done" && task.kind !== "dropped";
    },
    // An agent's change to a system its project had is the person's ask,
    // as a delegate type proposal is, answered below with the rest.
    park: (envelope) => parkForPerson(envelope),
    settle: settleParked,
    tell: (instanceId, text, line, personSaid) =>
      tellProposer(instanceId, text, line, personSaid),
    tellAbove: (ask, mark, line, how) =>
      delegateWaits.afterApproval(ask, mark, line, how),
    approvalNotIn: (said) => push.approvalNotIn(said),
    approvalIn: (id) => notifications.clear([askCollapseId(id)], "settled"),
    pulls: (itemId, at) => linkedResults.pulls(itemId, at),
    pull: (url, machineId) => linkedResults.pull(url, machineId),
    // The hub's own, through the one write door a landing's goes through.
    openPull: async ({
      base,
      body,
      head,
      machineId,
      projectId,
      remote,
      title,
    }) => {
      const outcome = await lifetime.run(
        Effect.result(
          writeDoor.post({
            by: "hub",
            target: { machine: machineId, repo: remote },
            op: { op: "change-request.open", base, head, title, body },
            projectId,
          })
        )
      );
      const url = Result.isSuccess(outcome)
        ? outcome.success.item?.url
        : undefined;
      if (url) {
        return { url };
      }
      return Result.isFailure(outcome)
        ? {
            refused: outcome.failure.reason === "unanswered" ? "unsure" : "no",
            words: outcome.failure.words,
          }
        : {
            refused: "no",
            words: "the forge returned no pull or merge request.",
          };
    },
  });
  // The task store's hold is words: a task or folder the design system could
  // not read holds the approval in the problem's own words.
  designApprovalPort.fill(async (projectId, taskId) => {
    const hold = await designSystem.approvalHold(projectId, taskId);
    return hold === undefined || typeof hold === "string"
      ? hold
      : hold.response.detail;
  });
  // A commit to a project's folder: the open proposals on the files it
  // changed (memory and delegate types, design/) are read again, and one
  // that no longer applies closes then.
  onFolderCommits((projectId, { written, deleted }) => {
    const paths = new Set([...written, ...deleted]);
    // A type file moved the connections its type grants (connections.ts
    // `granted`): every tool list looked at again.
    if ([...paths].some(isTypeFile)) {
      toolInputsChangedPort.now()();
    }
    /** `work` detached, a refusal it answers logged as a failure is. */
    const reread = (work: Promise<AnyProblem | undefined>, what: string) =>
      detach(
        work.then((refused) => {
          if (refused) {
            console.warn(`[${what}] failed: ${refused.response.detail}`);
          }
        }),
        what
      );
    reread(
      projectMemory.folderCommitted(projectId, paths),
      "the memory index a commit changed"
    );
    reread(
      typeProposals.folderCommitted(projectId, paths),
      "type proposals on the files a commit changed"
    );
    detach(
      designSystem.folderCommitted(projectId, paths),
      "design proposals on the files a commit changed"
    );
    reread(
      views.folderCommitted(projectId, paths),
      "drafts of the kept views a commit changed"
    );
    detach(
      projectSuggestions.folderCommitted(projectId, paths),
      "the suggestions a commit changed"
    );
  });
  // Design work in a project with a design system is judged by a verifier
  // session before it reaches review (design-verify.ts).
  const designVerify = createDesignVerify({
    checkWaits: checkWaits.said,
    db,
    artifact: (id) => {
      const row = db.artifacts.get(id);
      if (!row) {
        return;
      }
      let html: string | null = null;
      if (row.kind === "page") {
        try {
          html = readFileSync(join(ARTIFACTS_ROOT, id, "index.html"), "utf8");
        } catch {
          html = null;
        }
      }
      return { kind: row.kind, name: row.name, html };
    },
    // Inside the builder's workspace's boundary (core safe-git.ts), but a
    // move that writes a path the boundary keeps (`CommandOptions.moves`).
    run: (machineId, cwd, cmd, timeoutMs, workspace, movesTo) =>
      runOnMachine(
        machineId,
        cwd,
        cmd,
        timeoutMs,
        workspace,
        movesTo ? { moves: movesTo } : {}
      ),
    tasks,
    workItems,
  });
  // A finished task is checked by the decider Decision rules name for
  // marking tasks done, before its work lands (acceptance-check.ts).
  const acceptanceCheck = createAcceptanceCheck({
    checkWaits: checkWaits.said,
    madeLines: madeLinesOf,
    db,
    decider: (projectId) => acceptanceBy(projectId),
    reach: (member, projectId) => {
      if (member.type === "caw") {
        const project = db.project(projectId);
        if (!project) {
          return { ok: false, reason: decidesWords.noProject };
        }
        const { harness, model } = cawRunsOn(project);
        return deciderHarnessOnline(harness)
          ? {
              ok: true,
              runs: { harness, ...(model ? { model } : {}) },
            }
          : {
              ok: false,
              reason: decidesWords.cantRun(
                member.name,
                deciderHarnessName(harness)
              ),
            };
      }
      const type =
        member.delegateType === null
          ? undefined
          : db.delegateTypes.get(member.delegateType);
      if (!type) {
        return {
          ok: false,
          reason: decidesWords.memberUnread(member.name),
        };
      }
      return deciderHarnessOnline(type.harness)
        ? { ok: true, runs: { type: type.name } }
        : {
            ok: false,
            reason: decidesWords.cantRun(
              member.name,
              deciderHarnessName(type.harness)
            ),
          };
    },
    run: (machineId, cwd, cmd, timeoutMs, workspace, movesTo) =>
      runOnMachine(
        machineId,
        cwd,
        cmd,
        timeoutMs,
        workspace,
        movesTo ? { moves: movesTo } : {}
      ),
    settle: (item) => dispatcher.resettle(item),
    tasks,
    workItems,
  });
  // `find`: the dashboard's Finder as every session's tool (find-tool.ts).
  const findTool = createFindTool({
    find,
    instance: (id) => db.getInstancesByIds([id])[0],
    instancesByPrefix: (prefix) =>
      db.getInstancesByIds(db.find.idsByPrefix(prefix)),
    purged: () => db.find.purged(),
    machines: () =>
      db.namedMachines().map((agent) => ({
        id: agent.machineId,
        name: machineLabel(agent.hostname),
      })),
    projects: () =>
      db.listProjects().map((project) => ({
        id: project.id,
        name: project.name,
      })),
    indexedTurns: async (machineId, query, signal) => {
      const answer = await readStoppable(
        machineId,
        CONTROL_TRANSCRIPT_TURNS,
        [query],
        { caller: "an agent's find, reading a hit's turns", signal }
      ).catch((error: unknown) => {
        if (signal.aborted) {
          return null;
        }
        throw error;
      });
      if (answer === null) {
        return { error: "its asker let it go" };
      }
      if (answer.kind === "unanswered" || !answer.value.ok) {
        return { error: searchMiss(answer) };
      }
      // An answer with neither turns nor why (one that is not its type
      // fails above) is named as one that did not answer, never read as a
      // conversation with no turns.
      const { result } = answer.value;
      if (!result) {
        return { error: "its answer to this read had no turns" };
      }
      return result;
    },
    sessionIds: (id) => {
      const [row] = db.find.instances([id]);
      return row
        ? [row.sessionId, ...row.priorSessionIds].filter(
            (each): each is string => !!each
          )
        : [];
    },
  });
  /**
   * A session's transcript, every page back to the conversation's start,
   * or what stopped the walk: the pages are the in-memory builder's
   * (transcripts.ts), so the whole walk reads no disk twice.
   */
  const everyPage = (instanceId: string) =>
    pagesUntil(instanceId, () => false, Number.POSITIVE_INFINITY);
  /**
   * A session's transcript pages, newest first, read back from its newest
   * until `enough` holds of what is read, the conversation's start, or
   * `most` pages; or what stopped the walk.
   */
  async function pagesUntil(
    instanceId: string,
    enough: (pages: readonly TranscriptPage[]) => boolean,
    most: number
  ) {
    const id = db.instanceIdOf(instanceId);
    const pages: TranscriptPage[] = [];
    let before: string | undefined;
    for (;;) {
      const page = await transcripts.page(id, ATTACHMENT_PAGE_LIMIT, before);
      if ("gone" in page || "fault" in page) {
        return page;
      }
      pages.push(page);
      if (page.cursor === null || pages.length >= most || enough(pages)) {
        return { pages };
      }
      before = page.cursor;
    }
  }
  const { files: treeFiles } = createTreeFiles(ctx);
  // What a session hands another by name, as files (handed-inputs.ts).
  const handedInputs = createHandedInputs({
    artifacts,
    attachments: async (instanceId) => {
      const read = await everyPage(instanceId);
      if ("gone" in read) {
        throw new Error(`the transcript no longer holds block ${read.gone}`);
      }
      if ("fault" in read) {
        throw new Error(read.message);
      }
      return attachmentsOfPages(read.pages);
    },
    // An input is read as the hub's own work for the item it is handed
    // to, which lasts as long as the hub does.
    find: async (actor, input) => {
      const turns = await findTool.call(
        actor,
        input,
        "detailed",
        lifetime.signal
      );
      return turns instanceof ElysiaStatus
        ? { why: turns.response.detail }
        : { turns };
    },
    filesAt: (caller, at) => {
      const place = places.reachedPlace(caller, at, "see");
      if (place instanceof ElysiaStatus) {
        return place;
      }
      return place.kind === "machine"
        ? problem(400, {
            code: "handed-files-machine",
            detail: `${place.said}'s files go as absolute paths in inputs, read on your own machine; files with at reads a workspace's or a session's.`,
          })
        : { said: place.said, tree: place.id };
    },
    // By its own id, or by its session's: the item that session works now.
    itemsNamed: (asked) => {
      const id = handleId(asked);
      return [
        ...db.workItemsNamed(id),
        ...db.getInstancesByIds(db.find.idsByPrefix(id)).flatMap((row) => {
          const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
          return item ? [item] : [];
        }),
      ].toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },
    outputsFolder,
    sees: (caller, of) => places.sees(caller, of),
    sessionsNamed: (asked) =>
      db.getInstancesByIds(db.find.idsByPrefix(handleId(asked))),
    texts: (itemId) => db.workItemTexts(itemId),
    // Every picture a send that reached the session carried, as its record
    // keeps it: a media store address (`sentFrame`, `externalizeImages`).
    sentPictures: (instanceId) =>
      db.sendsIn(instanceId, ["pending", "read"]).flatMap((row) => {
        const { content } = row.body.message;
        return typeof content === "string"
          ? []
          : content.flatMap((block) =>
              block.type === "image" &&
              block.source.type === "url" &&
              MEDIA_ADDRESS.test(block.source.url)
                ? [block.source.url.replace(MEDIA_ADDRESS, "")]
                : []
            );
      }),
    treeFiles,
  });
  /** What `update_machines` and its approved run do: look for the build, and update a machine. */
  const buildCalls = {
    checkBuild: () => binaryUpdates.check(),
    updateAgent: agentUpdate(ctx),
  };
  const hubTools = createHubTools({
    ...buildCalls,
    askPerson: (actor, name, input) => hubAsks.ask(actor, name, input),
    find: (actor, input, format, signal) =>
      findTool.call(actor, input, format, signal),
    designVerdict: (actor, verdict) => designVerify.verdict(actor, verdict),
    acceptanceVerdict: (actor, verdict) =>
      acceptanceCheck.verdict(actor, verdict),
    designWrite: (actor, files, why, toolUseId) =>
      designSystem.write(actor, files, why, toolUseId),
    machineIds: () => registry.machineIds(),
    pairing: () => hubAuth.mode() === "pairing",
    capabilityCalls: (asked) => capabilityCalls(db, asked),
    projects: () =>
      db.listProjects().map((project) => ({
        id: project.id,
        name: project.name,
      })),
    trimPropose: (actor, toolUseId) => trim.propose(actor, toolUseId),
    orchestrate: control.orchestrate,
    projectCreate: createProjectCreate({
      instance: (id) => db.getInstancesByIds([id])[0],
      machines: board.machines,
      machineName,
      newProject,
    }),
  });
  // The account router as an orchestrator reads it, and a move of one of
  // its delegates to an account the person named (account-tools.ts).
  const accountTools = createAccountTools({
    db,
    handMove: handMoveOf(ctx),
    machineName,
    outlook: (instanceId) => outlookPort.now()(instanceId),
    placement: placementOf,
  });
  // A relayed tool call sent again under its key is answered, not run again.
  const toolCallKeys = Context.get(services, ToolCallKeys);
  // A session's sends and starts through its tools (delegation-sends.ts).
  const delegationSends = createDelegationSends({
    cutTurn,
    db,
    delegateWaits,
    machineFault,
    noteInterrupt,
    pending,
    registry,
    machineCalls,
    saidInterrupt,
    sessionName,
    sessionSend,
    spawnSession,
    workItems,
  });
  const ruleRowsOf = createRuleRows(db);

  /** A kind's rows, as its read route answers them. */
  const harnessConfigList = (
    kind: HarnessConfigKind
  ): { rows: FleetHarnessConfig[] } => ({ rows: db.listHarnessConfig(kind) });

  /**
   * A partial put of one row: a given field replaces what is stored, `null`
   * clears it, an absent one keeps it; `projectId` binds the row to that
   * project, `null` makes it every machine's. The merged row is what
   * `harnessConfigProblem` judges, the same check each machine runs again.
   * Settings given are read as Claude Code reads them first: a value it
   * can't read is refused, naming it (claude-settings-notes.ts `readOnHub`).
   */
  const harnessConfigPut = async (
    kind: HarnessConfigKind,
    name: string,
    body: HarnessConfigBody
  ) => {
    const { unread } =
      kind === "claudeSettings" && body.settings
        ? await readOnHub(body.settings)
        : { unread: [] };
    if (unread.length > 0) {
      return problem(400, {
        code: "harness-config-invalid",
        detail: claudeSettingsRowsWords.refused(unread),
      });
    }
    const stored = db.getHarnessConfig(kind, name);
    const merged: FleetHarnessConfig = {
      ...stored,
      kind,
      name,
      enabled: body.enabled ?? stored?.enabled ?? true,
      settings: givenOver(body.settings, stored?.settings),
      // Settings given take the place of the ones that didn't open; without
      // them the row is placed, or turned off, as it is.
      unopened: body.settings === undefined ? stored?.unopened : undefined,
      module: givenOver(body.module, stored?.module),
      package: givenOver(body.package, stored?.package),
      projectId: givenOver(body.projectId, stored?.projectId),
      areaId: givenOver(body.areaId, stored?.areaId),
    };
    const row = boundAsAsked(merged, body);
    row.scope = row.projectId || row.areaId ? "project" : undefined;
    const unplaced = boundProblem(row);
    if (unplaced) {
      return problem(400, {
        code: "harness-config-unplaced",
        detail: unplaced,
      });
    }
    const misfit = harnessConfigProblem(row);
    if (misfit) {
      return problem(400, { code: "harness-config-invalid", detail: misfit });
    }
    const kept = db.putHarnessConfig(row);
    fleetChanged();
    return kept;
  };

  /** A row's delete, kept in the trash for its undo. */
  const harnessConfigDelete = (kind: HarnessConfigKind, name: string) => {
    const trashed = db.getHarnessConfig(kind, name)
      ? db.trash.put(
          { kind: "harnessConfig", key: `${kind}:${name}` },
          Date.now()
        )
      : undefined;
    if (trashed === undefined) {
      return problem(404, {
        code: "no-harness-config",
        detail: `the fleet keeps no ${kind} row ${name}`,
      });
    }
    fleetChanged();
    return undoable(trashed);
  };

  /** Every shown preview again, at its address now: how previews are reached changed. */
  const republishPreviews = () => {
    for (const [instanceId, target] of previewTargets) {
      loadAgain(instanceId, target);
    }
    // The board carries the mode (`previewSettings`, which a
    // dashboard's Decisions page follows) and refreshes every
    // artifact's tab, whose revision names the mode (`tabTarget`):
    // each frame of a page or a machine's preview loads again at its
    // new origin, its listener opened there.
    board.listMoved("previewSettings");
    board.listMoved("previews");
  };
  const adminCallsMade = adminCalls(ctx, {
    areas: projectAreas,
    republishPreviews,
  });
  const delegationMcp = createDelegationMcp({
    workItemCalls: workItemCalls(ctx),
    adminCalls: adminCallsMade,
    sessionCalls: sessionCalls(ctx),
    lifetime,
    decidesKinds: () => db.decides.kinds(),
    isCaw: (row) => caw.isConversation(row),
    // Kept with the relayed calls' keys, whose table tool-call-keys prunes.
    callKeys: createCallKeys({ db: db.toolCallKeys, lifetime }),
    tasks,
    connections,
    hubTools,
    browserTools: (actor, toolUseId) => browserAsks.tools(actor, toolUseId),
    accountTools: (actor) => accountTools.tools(actor),
    connectTools: (actor, toolUseId) => connectAsks.tools(actor, toolUseId),
    askTools: (actor, toolUseId) => hubAsks.tools(actor, toolUseId),
    workItemTask: (id) => db.workItem(id)?.taskId,
    recordsProject: (actor) => recordsProjectOf(db, actor),
    // Where a task a session files was found: its work item's task in the
    // same project, else the pin whose thread it heard a person's words
    // from in the last half hour (tasks.ts `found_in`).
    foundIn: (actor) => {
      const item = actor.workItemId ? db.workItem(actor.workItemId) : undefined;
      if (item?.taskId && item.projectId === actor.projectId) {
        return item.taskId;
      }
      const pin = artifacts.askedFromPin(actor.id, Date.now() - PIN_ASK_MS);
      return pin ? `${pin.artifactId}/${pin.number}` : null;
    },
    stepWait: (actor, written) =>
      tasks.keptWait(recordsProjectOf(db, actor), sessionActor(actor), written),
    // A host-scope item ends with its report alone (work-items.ts `startHost`).
    workItemLands: (id) => {
      const item = db.workItem(id);
      if (!item) {
        return;
      }
      const [workspace] = db.workspacesNamed(item.workspaceId);
      if (workspace?.host) {
        return "host";
      }
      return workspace && isFolderOverlay(workspace) && item.lands !== "none"
        ? "folder"
        : item.lands;
    },
    designBuild: (projectId, actor, stage) =>
      designOffers.fileBuild(projectId, actor, stage),
    projectRunsOn: (projectId) => db.project(projectId)?.runsOn ?? null,
    gettingStores: (instanceId) => workItems.gettingStores(instanceId),
    startAttempt: (projectId, ref, parent) =>
      dispatcher.startAttempt(projectId, ref, parent),
    retryAttempt: (projectId, ref, parent) =>
      dispatcher.retryAttempt(projectId, ref, parent),
    // What a call its harness cut had started (call-cuts.ts): its session
    // and tree stopped, or its queued start withdrawn before it starts.
    stopStarted: (actor, started, tool) => {
      const why = turnCutWords.startedStopped(tool);
      const notStopped = (reason: string) =>
        console.warn(
          `[delegation-mcp] ${actor.id}'s cut ${tool} started a ${started.kind} that could not be stopped: ${reason}`
        );
      try {
        switch (started.kind) {
          case "session":
            treeStops.stop(started.instanceId, { kind: "hub", why });
            return;
          case "queued-delegate": {
            const withdrawn = workItems.withdrawQueued(
              actor.id,
              started.queued
            );
            if (withdrawn instanceof ElysiaStatus) {
              notStopped(withdrawn.response.detail);
            }
            return;
          }
          case "queued-task":
            db.dropQueuedTaskStart(started.projectId, started.taskId);
            return;
        }
      } catch (error) {
        notStopped(error instanceof Error ? error.message : String(error));
      }
    },
    projectFromSession: (actor) => projectOffers.accept(actor.id, "session"),
    writePlan: (actor, written) => changesOfPlans.written(actor, written),
    delegationTree: (actor, query) => delegationTree.read(actor, query),
    cawTools: (actor, toolUseId) => caw.tools(actor, toolUseId),
    routines,
    ingressTools: (actor) => eventRoutes.tools(actor),
    actionTools: (actor) => actions.tools(actor),
    relayTools: (actor) => relays.tools(actor),
    memoryTools: (actor) => projectMemory.tools(actor),
    projectSettings: settings,
    triageTools: (actor) => watchPort.now()?.tools(actor) ?? [],
    askPerson: (actor, name, input, toolUseId) =>
      hubAsks.ask(actor, name, input, toolUseId),
    bindAdminInput: (actor, name, input) =>
      bindFolderInstall(actor, name, input, lifetime.signal),
    replyOwed: (actor) => {
      if (db.personUnanswered(actor.id) === "read") {
        return "person";
      }
      const controller = controllerOf(actor);
      return controller && db.peerUnanswered(actor.id, controller) === "read"
        ? "controller"
        : null;
    },
    awayNote: (actor, note) => awayNotes.write(actor, note),
    shownRefusal: (actor, tool, paths) =>
      shownRefusal(shownDeps, {
        instanceId: actor.id,
        machineId: actor.machineId,
        paths,
        tool,
      }),
    instancesByIds: (ids) => db.listedInstancesByIds(ids),
    runningOf: (harness) => db.runningInstancesOf(harness),
    instanceById: (id) => db.getInstancesByIds([id])[0],
    instancesByShortId: (prefix) =>
      db.getInstancesByIds(db.find.idsByPrefix(prefix)),
    // A handoff to a workspace, work item or artifact reaches the session
    // that works there (places.ts).
    placeSession: (actor, target) => places.sessionNamed(actor, target),
    reach: reachCalls,
    // What `GET /api/instances` and `GET /api/agents` answer, without the
    // hub calling itself over HTTP for them.
    fleet: {
      instances: board.rows,
      machines: board.machines,
      ...sessionReads(db, (rows) =>
        board.withSessionPresence(rows).map((row) => {
          const stall = stallOfPort.now()(row.id);
          return stall ? { ...row, stalled: stall } : row;
        })
      ),
    },
    formerIds: db.formerIds,
    answersFor: delegationSends.answersFor,
    ledBy: (id, leadId) => workItems.ledBy(id, leadId),
    forkOrigins: (id) =>
      forkLineage(id).map((row) => ({ id: row.id, title: sessionName(row) })),
    credentialActor: (authorization) => {
      const identity = identities.resolve(authorization);
      return identity
        ? db.getInstancesByIds([identity.instanceId])[0]
        : undefined;
    },
    knownCredential: (token) =>
      identities.resolve(`Bearer ${token}`) !== undefined,
    toolListing: db.toolListing,
    putToolListing: db.putToolListing,
    refreshTools: (row) => {
      const agent = registry.agent(row.machineId);
      if (!agent) {
        return;
      }
      const requestId = crypto.randomUUID();
      // The host's refresh is the session's; the hub only logs how it went.
      detach(
        awaitReply(row.machineId, CONTROL_REFRESH_CAWCO_TOOLS, requestId, () =>
          sendAnswerable(agent, {
            verb: "control",
            machineId: row.machineId,
            instanceId: row.id,
            requestId,
            payload: {
              instanceId: row.id,
              requestId,
              method: CONTROL_REFRESH_CAWCO_TOOLS,
              args: [],
            } satisfies AddressedControl,
          } satisfies HubEnvelope<"control">)
        ).then((reply) => {
          switch (reply.kind) {
            case "unanswered":
              console.warn(
                `[delegation-mcp] ${row.id} (pi) did not answer its tools refresh within ${secondsOf(reply.after)} s`
              );
              return;
            case "answered":
              if (!reply.value.ok) {
                console.warn(
                  `[delegation-mcp] ${row.id} (pi) did not refresh its tools: ${reply.value.error ?? "refused"}`
                );
              }
              return;
            default:
              throw unreachable(reply);
          }
        }),
        "pi tool refresh"
      );
    },
    answerAsk: delegationSends.answerAsk,
    deliver: delegationSends.deliver,
    handOff: delegationSends.handOff,
    projectAt: projectAtFolder,
    spawn: delegationSends.spawn,
    startHeld: startHeldWords,
    // One in-process dispatcher in place of six relay routes
    // (delegation-sends.ts `forward`).
    forward: delegationSends.forward,
    feedback: usabilityFeedback,
  });
  toolsMovedPort.fill(delegationMcp.toolsMoved);
  toolInputsChangedPort.fill(delegationMcp.toolInputsChanged);

  /**
   * What the hub keeps in memory of a session's conversation, ended as it is
   * deleted (session-lifecycle `deleteBegun`) and again as its row goes: the
   * transcript built of it, its stream cut with it (its followers reset) and
   * the plan its followers last heard. Each is read again from the row,
   * which a delete hides, so the session reads as one that never was.
   */
  const forgetConversation = (id: string): void => {
    transcripts.forget(id);
    plans.forget(id);
  };

  /**
   * Where a session's conversation was found (spawns.ts `locateSession`),
   * under its id and under every key that named the same conversation:
   * located again, a session whose row went is asked of the machines,
   * which no longer hold it.
   */
  const forgetLocation = (id: string): void => {
    const at = locations.get(id);
    locations.delete(id);
    if (!at) {
      return;
    }
    for (const [key, other] of locations) {
      if (
        other?.machineId === at.machineId &&
        other.sessionId === at.sessionId
      ) {
        locations.delete(key);
      }
    }
  };

  /**
   * What the hub holds in memory for sessions whose rows were just deleted —
   * the same forgetting a stopped session gets — so nothing points at a row
   * that is gone.
   */
  const forgetInstances = (ids: readonly string[]): void => {
    for (const id of ids) {
      forgetConversation(id);
      forgetLocation(id);
      forgetPending(id, UNREAD.ended);
      anchors.delete(id);
      settleBackoff.delete(id);
      unanswered.delete(id);
      forgetSessionRuntime(id);
      usabilityFeedback.forget(id);
      startModelMoves.forget(id);
      releaseHeld(id);
    }
  };

  const ensureIdentityWorkspace = async (row: InstanceRow): Promise<void> => {
    const workspace = sessionWorkspace(row);
    if (!workspace) {
      return;
    }
    const masked = await callAgent(row.machineId, CONTROL_WORKSPACE_BOUNDARY, [
      workspace,
    ]);
    switch (masked.kind) {
      case "unanswered":
        throw new Error(
          `Workspace secret masking got no answer: ${silentWords(row.machineId, masked)}`
        );
      case "answered":
        if (!masked.value.ok) {
          throw new Error(
            masked.value.error ?? "Workspace secret masking is still waiting"
          );
        }
        return;
      default:
        throw unreachable(masked);
    }
  };

  const healthySessionIdentity = (instanceId: string): boolean => {
    const identity = db.sessionIdentity(instanceId);
    return !!(
      identity?.credentialHash &&
      identity.installedAt &&
      !identity.pendingHash &&
      identity.error === null
    );
  };

  const failedSessionIdentity = (instanceId: string, misfit: unknown) => {
    const error = misfit instanceof Error ? misfit.message : String(misfit);
    db.sessionIdentityError(
      instanceId,
      error,
      error === LIVE_CREDENTIAL_ENROLLMENT_REFUSAL
    );
    return { instanceId, installed: false, error };
  };

  /** Operator-selected delivery; the raw credential is never returned to the caller. */
  const deliverSessionIdentity = async (instanceId: string) => {
    try {
      const [row] = db.getInstancesByIds([instanceId]);
      if (!row) {
        throw new Error("No such session");
      }
      if (healthySessionIdentity(instanceId)) {
        return { instanceId, installed: true, changedServers: [] };
      }
      const agent = registry.agent(row.machineId);
      if (!agent) {
        throw new Error("Machine is not connected");
      }
      // A mint now would cut off the credential its launch carries.
      const inFlight = inFlightRefusal(instanceId);
      if (inFlight) {
        throw new Error(inFlight);
      }
      await ensureIdentityWorkspace(row);
      const credential = identities.mint(instanceId);
      const requestId = crypto.randomUUID();
      const reply = await awaitReply(
        row.machineId,
        INSTALL_SESSION_CREDENTIAL,
        requestId,
        () =>
          sendAnswerable(agent, {
            verb: "control",
            machineId: row.machineId,
            instanceId,
            requestId,
            payload: {
              instanceId,
              requestId,
              method: INSTALL_SESSION_CREDENTIAL,
              args: [credential],
            } satisfies AddressedControl,
          } satisfies HubEnvelope<"control">)
      );
      switch (reply.kind) {
        case "unanswered":
          throw new Error(
            `Credential installation is still waiting: no answer within ${secondsOf(reply.after)} s`
          );
        case "answered":
          if (!reply.value.ok) {
            throw new Error(
              reply.value.error ?? "Credential installation failed"
            );
          }
          break;
        default:
          throw unreachable(reply);
      }
      if (db.sessionIdentity(instanceId)?.pendingHash) {
        throw new Error("Harness returned without an installation ACK");
      }
      const installed = reply.value.result;
      return {
        instanceId,
        installed: true,
        ...(installed?.changedServers
          ? { changedServers: installed.changedServers }
          : {}),
      };
    } catch (misfit) {
      return failedSessionIdentity(instanceId, misfit);
    }
  };
  const identityDeliveries = makeJoin<
    string,
    Awaited<ReturnType<typeof deliverSessionIdentity>>
  >();
  /**
   * {@link deliverSessionIdentity}, one per session at a time: an ask while
   * one is under way joins it, as a second mint would revoke the credential
   * the machine is installing. It goes to its end whether or not whoever
   * asked is still there.
   */
  const installSessionIdentity = (instanceId: string) =>
    identityDeliveries.runPromise(instanceId, () =>
      deliverSessionIdentity(instanceId)
    );

  /**
   * Whether a session is between turns, on its machine's own word: no turn
   * running, no send still pending that starts one, no prompt of its harness
   * holding one. An ask that waits beside it holds no turn, so it is moved
   * and kept warm as any other. The one
   * moment the hub puts anything into a session unasked: a keep-alive ping, or
   * a move to another account at its limit.
   */
  const sessionIdle = async (row: {
    id: string;
    machineId: string;
  }): Promise<boolean> => {
    if (!registry.agent(row.machineId)) {
      return false;
    }
    const answer = await hubRead(
      row.machineId,
      AGENT_BUSY,
      [],
      "whether a session is idle"
    );
    // Not idle on its machine's word: nothing is put in now, and its caller
    // asks again at its next turn (R/WAIT).
    switch (answer.kind) {
      case "unanswered":
        return false;
      case "answered":
        if (!answer.value.ok) {
          return false;
        }
        break;
      default:
        throw unreachable(answer);
    }
    const reading = answer.value.result;
    return (
      reading?.ready === true &&
      Array.isArray(reading.instances) &&
      !reading.instances.includes(row.id) &&
      !!registry.agent(row.machineId) &&
      // What is owed at the hub never reached the process, and a quiet note
      // it was handed waits for a turn something else starts.
      db
        .sendsIn(row.id, ["pending"])
        .every((send) => send.owedHeld || isQuietNote(send.body)) &&
      !pending.list().some((ask) => ask.instanceId === row.id && holdsTurn(ask))
    );
  };

  /**
   * Sessions a boundary relaunch was sent for, held {@link RELAUNCH_SETTLE_MS}
   * so a second word on it before the spawn lands sends no second one. An ask
   * that comes while it is held is said in the log and asked again as the
   * hold ends (`askedAgain`, the machine it came from), rather than left to
   * the session's next turn's end; once only: a relaunch that was itself
   * that second ask (`second`) leaves a further one to its next turn's end,
   * so a process that comes back on a hook that fails open is not relaunched
   * every hold while it is idle.
   */
  const relaunching = new Map<
    string,
    { askedAgain?: string; second: boolean }
  >();
  const RELAUNCH_SETTLE_MS = 60_000;

  /**
   * A session its machine asks to have relaunched at a turn's end: its CLI
   * runs a boundary hook that fails open ({@link BOUNDARY_RELAUNCH}, said at
   * the attach and at each of its turns' ends), so it comes back with the
   * workspace's hook that refuses instead; or its Claude Code process ran a
   * manual `/compact` ({@link COMPACT_RELAUNCH}), so its next one runs in a
   * process that never held the history before it; or its process names
   * another MCP gateway port than its agent serves on, or fixed its fleet
   * servers before they changed ({@link GATEWAY_RELAUNCH}), so it reaches
   * them as they are; or it was started on THE OLD WAY, before its credential
   * had a file (agent session-credential.ts, {@link CREDENTIAL_RELAUNCH}), so
   * its tools read it there. Relaunched on its conversation, account and
   * config dir — the at-limit move's path. Only between turns: one mid-turn, or with a send or an ask outstanding, is
   * left to its next turn's end, which says so again. A send that follows the
   * spawn waits behind it on the machine and reaches the new process.
   */
  const relaunchAtRest = async (
    machineId: string,
    instanceId: string,
    why: RelaunchFor,
    /** The ask a hold kept back, asked again as it ended ({@link relaunching}). */
    second = false
  ): Promise<void> => {
    // A compaction's ask comes only from the process that ran it, and a
    // launch on its way already refuses a second ({@link inFlightRefusal}):
    // held for {@link RELAUNCH_SETTLE_MS}, a second `/compact` within it
    // would run in the process its first was relaunched into, and go on.
    const held = why === "boundary" ? relaunching.get(instanceId) : undefined;
    if (held) {
      const holdSeconds = RELAUNCH_SETTLE_MS / 1000;
      if (held.second) {
        console.info(relaunchWords.heldTwice(instanceId, holdSeconds));
      } else if (held.askedAgain === undefined) {
        console.info(relaunchWords.heldBack(instanceId, holdSeconds));
        held.askedAgain = machineId;
      }
      return;
    }
    const [row] = db.getInstancesByIds([instanceId]);
    const agent = registry.agent(machineId);
    // One put to sleep at that boundary has no process left to replace: its
    // next wake launches it afresh.
    if (
      !(row?.sessionId && agent && row.machineId === machineId) ||
      row.status === "sleeping"
    ) {
      return;
    }
    if (!(await sessionIdle(row))) {
      console.info(relaunchWords.midTurn(why, instanceId));
      return;
    }
    const { sessionId } = row;
    if (why === "boundary") {
      const hold: { askedAgain?: string; second: boolean } = { second };
      relaunching.set(instanceId, hold);
      lifetime.after("relaunch settled", RELAUNCH_SETTLE_MS, () => {
        relaunching.delete(instanceId);
        const from = hold.askedAgain;
        if (from === undefined) {
          return;
        }
        console.info(relaunchWords.holdEnded(instanceId));
        relaunchAtRest(from, instanceId, "boundary", true).catch(
          (error: unknown) =>
            console.error(
              `[hub] boundary: relaunching ${instanceId} failed: ${String(error)}`
            )
        );
      });
    }
    resumeSpawn(agent, machineId, { ...row, sessionId }, true);
    console.info(relaunchWords.relaunching(why, instanceId));
  };

  /**
   * When each account's confirmed reading was last said to every screen.
   * Each screen reckons a reading stale on its own clock from the time it
   * was told, so a confirmation is said once this long has passed since the
   * last one said, or a busy account whose percent holds would read stale.
   */
  const confirmationSaid = new Map<string, number>();
  const CONFIRMATION_SAID_MS = 10 * 60_000;
  /** A claimed turn's tokens, on the account the session runs on. */
  const recordTurnUsage = (
    session: Parameters<typeof turnUsageOf>[0] & {
      harness: string;
      machineId: string;
    },
    result: NeutralResultMessage,
    keepAlive: boolean
  ) => {
    if (!result.uuid) {
      return;
    }
    const at = result.timestamp ? Date.parse(result.timestamp) : Date.now();
    // What started it: the send it read last, so the hub's own turns can be
    // summed.
    const started = keepAlive
      ? undefined
      : db
          .sendsIn(session.id, ["read"])
          .filter((send) => !send.owedHeld && opensTurn(send.body))
          .at(-1)?.body.origin;
    const turn = turnUsageOf(
      session,
      { ...result, uuid: result.uuid },
      keepAlive,
      at,
      turnOrigin(started)
    );
    db.turnUsage.put(session.id, turn.rows, turn.seen);
    // Its spend is recorded: a charge whose move it was goes.
    admission.recorded();
    // A turn that reached the model and said nothing of its account's limits
    // left them where they stood, on a harness that reports every move of
    // the account's own windows (Claude Code).
    const reached = turn.rows.some(
      (row) => row.inputTokens + row.outputTokens > 0
    );
    const { accountId } = session;
    if (
      traitsOf(session.harness).reportsLimitMoves &&
      accountId &&
      reached &&
      confirmReading(db, accountId, session.machineId, at) &&
      at - (confirmationSaid.get(accountId) ?? 0) >= CONFIRMATION_SAID_MS
    ) {
      confirmationSaid.set(accountId, at);
      publishUsage(session.machineId);
    }
  };
  const pruneTurnUsage = () => {
    const gone = db.turnUsage.prune();
    if (gone > 0) {
      console.info(`[usage] pruned ${gone} turns past retention`);
    }
  };
  pruneTurnUsage();
  lifetime.every("turn usage pruned", DAY_MS, pruneTurnUsage);
  // What is owed to a session nothing will wake ends (owed-ends.ts): the
  // notices this hub kept before it started, then each hour's.
  endOwedNotices("every");
  lifetime.every("owed notices ended", HOUR_MS, () => endOwedNotices("every"));

  const keepAliveScheduler = createKeepAliveScheduler({
    lifetime,
    // A paused machine's sessions are sent no ping: a ping is a turn. Nor is
    // one compacting after a move: its steps go alone ({@link compactions}).
    rows: () =>
      db
        .keepAliveInstances()
        .filter(
          (row) =>
            machinePause.until(row.machineId) === undefined &&
            !db.atLimit.compaction(row.id)
        ),
    row: (id) => db.listedInstancesByIds([id])[0],
    limits: () => sessionLimitsReader(db),
    idle: sessionIdle,
    send: deliverSend,
  });
  // A prompt or a question whose session may run again stays as the hub's
  // own ask; the rest go with the process that parked them.
  goneWithProcess(droppedAtStart.filter((parked) => !keepPrompt(parked)));
  // An approved ask this hub was running when it went is told, never run
  // again; the asks of sessions that ended meanwhile are withdrawn.
  hubAsks.boot();
  // A reach ask left open past its work item's end goes the same way.
  reachCalls.boot();
  connectAsks.boot();
  // An open continuation whose asker no longer reads goes no further.
  unreadAskersFail();

  /**
   * A leak said by the session the machine runs, not told before: its row and
   * what was said. What was already told is not told again; the list holds
   * only the latest it must.
   */
  const firstTellingOfLeak = (
    machineId: string,
    instanceId: string,
    said: { uuid?: unknown; content?: unknown }
  ) => {
    const [row] = db.getInstancesByIds([instanceId]);
    if (
      !row ||
      row.machineId !== machineId ||
      typeof said.uuid !== "string" ||
      typeof said.content !== "string"
    ) {
      return;
    }
    const key = `${row.id} ${said.uuid}`;
    if (leaksTold.has(key)) {
      return;
    }
    leaksTold.add(key);
    const [oldest] = leaksTold;
    if (leaksTold.size > LEAKS_KEPT && oldest !== undefined) {
      leaksTold.delete(oldest);
    }
    return { row, uuid: said.uuid, content: said.content };
  };

  const atLimit = createAtLimit({
    db,
    lifetime,
    accountOf: (row) => row.accountId ?? undefined,
    accountRows: limitRows,
    signinsFor,
    signinsHeard,
    idle: sessionIdle,
    admission,
    cacheState: (row) => cacheState(row, followupState(row), Date.now()),
    context: (row) =>
      row.contextTokens ?? lastRequestContext.get(row.id) ?? null,
    // A person waits on it (decided 2026-11-19): their last message to it
    // is unanswered, or something of it waits on them (an ask, a card).
    waitedOn: (row) =>
      heldNow().has(row.id) || db.personUnanswered(row.id) !== null,
    machineName,
    noticed: (notice) => {
      rebalanceNotices.unshift(notice);
      rebalanceNotices.splice(REBALANCE_NOTICES_KEPT);
      console.info(
        `[rebalance] ${rebalanceWords(notice).title}: ${rebalanceWords(notice).lines.join(" · ")}`
      );
      publishUsage();
    },
    move: moveAs,
    moving: (row) =>
      db.atLimit.compaction(row.id) !== undefined || continuingAsMove(row.id),
    goingOn: (row) =>
      db.atLimit.compaction(row.id) !== undefined ||
      owedCarries.has(row.id) ||
      goingOn(row.id),
    carryRefusal: (row) =>
      inputRefusal(row.id, { kind: "system", name: LIMIT_ORIGIN })?.reason,
    dropCompaction: (row) => {
      const plan = db.atLimit.compaction(row.id);
      if (!plan) {
        return;
      }
      db.atLimit.dropCompaction(row.id);
      // A filing at its threshold stopped by its limit: its line says so,
      // and the rise stands, so it is not asked again before its next
      // compaction.
      if (plan.fill) {
        sayFiling(plan, "stopped");
        return;
      }
      unnoteAtLimit(row, plan.lineId);
    },
    resume: (row, stopped, quiet) => carryOn(row, { kind: stopped }, quiet),
    // A stale hold's notice in Needs you, kept and gone as a held item's is.
    stale: (row, title, body) => watchPort.now()?.tellYou(row, title, body),
    unstale: (row) => watchPort.now()?.untell(row.id),
    owed: owedTargets,
    named: (row) => sessionName(row),
    // The compaction's steps are the hub's word to the session: one whose
    // finished work takes it from nobody is moved whole, never compacted.
    compactable: (row) =>
      !inputRefusal(row.id, { kind: "system", name: COMPACTION_ORIGIN }),
    handMove: (row) => {
      const owed = owedMoves.get(row.id);
      return owed?.byHand && owed.to !== undefined && owed.to !== row.accountId
        ? owed.to
        : undefined;
    },
    carryHandMove: async (row) => {
      await takeUpOwedMove(row.id);
    },
    // A delegate's parent hears of it as a notice, the line its transcript has.
    tellParent: (row, move) => {
      const [listed] = db.listedInstancesByIds([row.id]);
      if (listed && controllerOf(listed)) {
        reportToParent(listed, accountMoveSentence(move, Date.now()), false, {
          notice: true,
        });
      }
    },
    note: noteAtLimit,
    unnote: unnoteAtLimit,
    // Whatever it decided, what a session it no longer holds was kept goes,
    // and each work item whose stop at its limit began, moved or ended goes
    // out again, its chip saying so.
    changed: () => {
      board.stallsMoved();
      releaseLimitHeld();
      publishStalls();
      // A session held at its limit reads none of its delegates' asks.
      releaseTurns();
    },
  });
  // A prompt holds its session's turn only while the person is on its chat.
  notifications.onPerson(() => releaseTurns());
  // The at-limit controller's holds, and what each project holds for want of
  // an account to start its session on (triggers.ts `rerunAll`).
  accountsMovedPort.fill(() => {
    atLimit.accountsChanged();
    detach(
      triggers.rerunAll("the accounts moved"),
      "triggers held for an account"
    );
  });
  /**
   * A session on its machine's own sign-in whose harness itself waits out
   * its limit, its turn still open (OpenCode's; provider-retries.ts
   * `limitWaits`), in the words of one the controller holds.
   */
  const retryStall = (instanceId: string): Stall | undefined => {
    const until = providerRetries.limitWait(instanceId);
    const [row] = until === undefined ? [] : db.getInstancesByIds([instanceId]);
    return until !== undefined && row?.status === "running"
      ? {
          words: accountsWords.stalled.waiting(
            harnessName(row.harness),
            clockWords(until)
          ),
          stays: true,
          until,
        }
      : undefined;
  };
  stallOfPort.fill((instanceId) => {
    const stall =
      atLimit.stall(instanceId) ??
      strandedStall(instanceId) ??
      retryStall(instanceId);
    // A ChatGPT session stopped on its plan offers its way on.
    const offer =
      stall &&
      stallOffer(
        db,
        { listing: modelListing, resolvedModel, signinsFor },
        instanceId
      );
    return offer ? { ...stall, offer } : stall;
  });
  outlookPort.fill((instanceId) => atLimit.outlook(instanceId));
  stalledNowPort.fill(() => [
    ...new Set([
      ...atLimit.stalled(),
      ...db.accounts.stranded().map((one) => one.instanceId),
      ...providerRetries.limitWaits(),
    ]),
  ]);
  // Every stop at a limit nothing carries on is held (at-limit.ts `holdStops`).
  atLimit.start();
  // The board was laid before the controller existed: its stalls now.
  board.stallsMoved();

  // Every wake owed since before the hub stopped is sent, and every
  // session's plan waits read and armed (step-waits.ts).
  stepWaits.start();
  // Every question off the person's list as the hub stopped is looked at.
  changing.start();
  // Every stored pause armed again; one whose time came while the hub was
  // down ends now, and what it kept goes as its machine registers.
  machinePause.start();

  /**
   * A dashboard's start of a session by a former id (a tab or link from
   * before the hub folded its continuations into it): the session is woken
   * on its own conversation and settings when its process is gone, and the
   * dashboard told it is up under its id now. True when the start named a
   * former id.
   */
  const resumeFormer = (
    ws: ClientSocket,
    message: ClientEnvelope<"spawn">
  ): boolean => {
    const named = message.instanceId;
    const now = named ? db.instanceIdOf(named) : undefined;
    if (!(named && now) || now === named) {
      return false;
    }
    const [row] = db.getInstancesByIds([now]);
    const agent = row ? registry.agent(row.machineId) : undefined;
    if (!(row && agent)) {
      sendToClient(
        ws,
        failure(
          message,
          `${named} is ${now} now, whose machine is not connected.`
        )
      );
      return true;
    }
    if (wakesForSend(row)) {
      resumeSpawn(agent, row.machineId, row);
      // A person brought it back: what was kept for it goes behind the start.
      releaseOwed({ instanceId: now });
    }
    const requestId =
      message.requestId ?? message.payload.requestId ?? crypto.randomUUID();
    sendToClient(ws, {
      ...message,
      instanceId: now,
      machineId: row.machineId,
      verb: "frames",
      requestId,
      payload: { kind: "control_result", requestId, ok: true },
    } satisfies HubEnvelope<"frames">);
    return true;
  };

  /** Answers a dashboard's start as taken, for the hub keeps it until its machine can make it. */
  const answerTaken = (
    ws: ClientSocket,
    message: ClientEnvelope<"spawn">
  ): void => {
    const requestId = message.requestId ?? message.payload.requestId;
    if (requestId) {
      sendToClient(ws, {
        ...message,
        verb: "frames",
        requestId,
        payload: { kind: "control_result", requestId, ok: true },
      } satisfies HubEnvelope<"frames">);
    }
  };

  /**
   * A dashboard's start, its row written: taken as every start is
   * ({@link sendSpawn}), and answered by what became of it. One that went is
   * answered by its machine, or by {@link startUnanswered}. One kept is
   * answered as taken now: whoever asked is not left waiting out a hold that
   * lasts until the machine updates. So is a rewind asked `inTurn`, which
   * its machine makes once that turn ends and the hub keeps until then (db
   * rewinds.ts).
   */
  const sendDashboardStart = (
    ws: ClientSocket,
    message: ClientEnvelope<"spawn">,
    instanceId: string,
    payload: SpawnPayload,
    inTurn: boolean
  ): void => {
    const { machineId } = message;
    const agent = registry.agent(machineId);
    const held = holdingStarts(machineId, payload.cwd);
    if (!(agent || held)) {
      sendToClient(ws, failure(message, commandAwayWords(machineId)));
      return;
    }
    // Bound as it goes: a launch that may run on no account goes nowhere.
    const requestId = message.requestId ?? payload.requestId;
    const asked = requestId ? { ...payload, requestId } : payload;
    const taken = held || (inTurn && db.rewinds.of(instanceId) !== undefined);
    if (requestId && !taken) {
      registry.rememberRequester(requestId, ws);
    }
    const sent = sendSpawn(agent, machineId, { ...message, payload: asked });
    if (sent instanceof ElysiaStatus) {
      registry.takeRequester(requestId ?? "");
      dashboardStartRefused(ws, message, instanceId, sent.response.detail);
      return;
    }
    if (held) {
      console.info(
        `[hub] start of ${instanceId} kept for ${machineName(machineId)}: ${startHold(machineId)?.words ?? "its workspace is being closed"}`
      );
    }
    if (taken) {
      answerTaken(ws, message);
    }
  };

  /** A dashboard's start that may not go, for `why`: said, and a rewind it was for undone on every screen. */
  const dashboardStartRefused = (
    ws: ClientSocket,
    message: ClientEnvelope<"spawn">,
    instanceId: string,
    why: string
  ): void => {
    console.warn(spawnWords.refusedLine(why));
    if (message.payload.resume?.atMessage) {
      db.rewinds.drop(instanceId);
      transcripts.reread(instanceId);
    }
    sendToClient(ws, failure(message, why));
  };

  /**
   * No answer came to the start of a session: whoever asked for it at a
   * dashboard hears what became of it. Failed, why; else taken: it runs, or
   * it stands on its row, to go again as its machine is back or to fail
   * where that machine no longer has it (launches.ts `settleLaunchesOn`).
   */
  startUnansweredPort.fill((instanceId, requestId) => {
    const asker = registry.takeRequester(requestId);
    const [row] = db.getInstancesByIds([instanceId]);
    if (!(asker && row)) {
      return;
    }
    const failed = row.status === "error" ? row.lastError : null;
    sendToClient(asker, {
      verb: "frames",
      machineId: row.machineId,
      instanceId,
      requestId,
      payload: {
        kind: "control_result",
        instanceId,
        requestId,
        ...(failed ? { ok: false, error: failed } : { ok: true }),
      },
    });
  });

  /**
   * Files a dashboard start's mode as the person's choice for its harness on
   * `machineId` when it is one: a new session's form (`known` false), or a
   * relaunch to switch it. A revive or a rewind that carries the row's own
   * is no choice.
   */
  const noteChosenMode = (
    machineId: string,
    asked: SpawnPayload,
    known: boolean
  ): void => {
    const chosen = permissionModeNamed(asked.permissionMode);
    if (chosen && !(known && !asked.relaunch)) {
      db.chooseMode(machineId, asked.harness ?? "claude", chosen);
    }
  };

  /**
   * Who a dashboard's start is, as its row opens: the person's, under the
   * parent it names, if any (a socket of an agent's browser starts nothing:
   * person-acts.ts `PERSON_SOCKET_WORDS`). Its project as
   * {@link projectOfStart} gives it.
   */
  const dashboardStartOf = (
    message: Pick<ClientEnvelope<"spawn">, "machineId" | "payload">,
    cwd: string
  ): {
    origin: SessionOrigin;
    parent: ReturnType<typeof peekParent>;
    projectId: string | undefined;
  } => {
    const parent = peekParent(message.payload);
    return {
      origin: "person",
      parent,
      projectId: projectOfStart(
        parent.parentInstanceId,
        message.payload.projectId,
        message.machineId,
        cwd
      ),
    };
  };

  /**
   * What a dashboard's start that goes notes before its row opens. A
   * relaunch replaces the process — questions the old one had open are
   * settled by its teardown and must not replay. What no process was ever
   * handed (owed) goes to the new one, and what the old one was handed and
   * never read its machine hands back for it ({@link takeBack}). A session
   * whose harness never began a conversation comes back fresh under its id
   * (core `relaunchOf`), and its transcript says so.
   */
  const noteDashboardStart = (
    message: ClientEnvelope<"spawn">,
    instanceId: string,
    asked: NamedSpawn,
    before: ReturnType<typeof rowNamed>
  ): void => {
    forgetPending(instanceId, UNREAD.restarted, false, "all");
    noteChosenMode(message.machineId, asked, before !== undefined);
    if (
      before &&
      !resumedKey(message.payload) &&
      relaunchOf(before).kind === "fresh"
    ) {
      noteFreshStart(before);
    }
  };

  /** Whether `machineId` takes a start now (core `takesStarts`): linked, or inside its reconnect window. */
  const takesStartsNow = (machineId: string): boolean => {
    const presence = machinePresence(machineId);
    return takesStarts(
      {
        linked: registry.agent(machineId) !== undefined,
        awayUntil: presence.kind === "reconnecting" ? presence.until : null,
      },
      Date.now()
    );
  };

  /** What `machineId` says of the folder at `path` (core `CONTROL_FOLDER_STATE`), asked now. */
  const folderOnMachine = async (machineId: string, path: string) => {
    const answer = await hubRead(
      machineId,
      CONTROL_FOLDER_STATE,
      [path],
      "a start's folder"
    );
    if (answer.kind === "unanswered") {
      return "unanswered" as const;
    }
    return answer.value.ok ? answer.value.result : undefined;
  };
  /**
   * What each machine said of each folder lately, by machine and folder: a
   * start's check asks the machine once while its answer stands
   * ({@link START_FOLDER_FRESH}), so a pick of model, mode, effort or account
   * asks it nothing again. The press reads it fresh and leaves its answer
   * here. One the machine didn't answer, or can't say, is not kept.
   */
  const startFolders = Effect.runSync(
    Cache.makeWith(
      (key: string) => {
        const [machineId = "", path = ""] = key.split("\u0000");
        return Effect.promise(() => folderOnMachine(machineId, path));
      },
      {
        capacity: 256,
        timeToLive: (exit) =>
          Exit.isSuccess(exit) && exit.value && exit.value !== "unanswered"
            ? START_FOLDER_FRESH
            : 0,
      }
    )
  );

  /**
   * What `machineId` says of the folder a new start names: read fresh for
   * the press, the last answer that stands for a check; undefined where it
   * isn't asked (no link, a path that is none) or can't say (an agent that
   * predates the read).
   */
  const startFolder = async (
    machineId: string,
    cwd: string,
    fresh: boolean
  ) => {
    const path = db.machinePathOn(machineId, cwd);
    if (
      !cwd.trim() ||
      path instanceof MachinePathRefused ||
      !registry.agent(machineId)
    ) {
      return;
    }
    const key = `${machineId}\u0000${path}`;
    if (!fresh) {
      return await lifetime.run(Cache.get(startFolders, key));
    }
    const state = await folderOnMachine(machineId, path);
    Effect.runSync(Cache.set(startFolders, key, state));
    return state;
  };

  /**
   * What a start reads of its machine before its checks, which run in one
   * synchronous step with its row's write: pi's own default model, and for
   * a new session what the machine says of its folder (a row runs in the
   * launch directory its machine already holds).
   */
  const startReads = async (
    machineId: string,
    asked: NamedSpawn,
    folder: "fresh" | "kept" | "none"
  ) => {
    const [own, state] = await Promise.all([
      ownDefaultOf(machineId, asked),
      folder === "none"
        ? undefined
        : startFolder(machineId, asked.cwd, folder === "fresh"),
    ]);
    return { own, folder: state };
  };

  /** A start's refusal, with what it is about (core `StartRefusal`) and the mode ask a page puts right. */
  interface StartHeld {
    ask?: ModeAsk;
    refused: StartRefusal;
  }
  const heldFor = (
    about: StartRefusal["about"],
    words: string,
    more: Omit<StartRefusal, "about" | "words"> = {}
  ): StartHeld => ({ refused: { about, words, ...more } });

  /** Why a new start names no folder to start in: none at all, or a repository with no git URL. */
  const whereRefusal = (asked: NamedSpawn): string | undefined => {
    if (!asked.cwd.trim()) {
      return spawnWords.form.enterDirectory;
    }
    return asked.bootstrap && !isGitUrl(asked.bootstrap.repo)
      ? spawnWords.held.repo
      : undefined;
  };

  /** `settleMode`'s refusal, as what it is about: a model is placement's to fix. */
  const settledRefusal = ({
    refusal,
    ask,
    about,
  }: {
    refusal: string;
    ask?: ModeAsk;
    about?: "clean" | "model" | "where";
  }): StartHeld => {
    if (about) {
      return about === "model"
        ? heldFor("start", refusal, { fix: "accounts" })
        : heldFor(about, refusal);
    }
    const mode = ask && !ask.refused ? "unchosen" : "refused";
    return {
      ...heldFor("mode", refusal, { mode }),
      ...(ask ? { ask } : {}),
    };
  };

  /**
   * Why a new start's folder refuses it, as its machine read it: it can't be
   * read, the machine didn't say, or it is a checkout's own folder that has
   * gone, which is never made again (launches.ts `placeHolding`). A folder
   * missing inside a checkout that stands is made by the start (agent
   * session.ts `workdirFor`), so only the checkout's own folder refuses
   * here; a start inside one that has gone is refused by its machine.
   */
  const folderHeld = (
    machineId: string,
    folder: Awaited<ReturnType<typeof startFolder>>,
    cwd: string
  ): string | undefined => {
    const host = machineName(machineId);
    if (folder === "unreadable") {
      return spawnWords.form.dirUnreadable(host);
    }
    if (folder === "unanswered") {
      return spawnWords.form.folderUnanswered(host);
    }
    return folder === "missing" &&
      placeHolding(machineId, cwd).place ===
        posix.normalize(cwd).replace(TRAILING_SLASHES, "")
      ? spawnWords.form.placeMissing(host)
      : undefined;
  };

  /**
   * Why `machineId` takes no start of `asked` whatever else it names: it is
   * offline, or its harness is signed out there. A conversation or a row
   * (`before`) an account holds is refused for that account, by placement.
   */
  const unreadyFor = (
    machineId: string,
    asked: NamedSpawn,
    before: { accountId: string | null } | undefined
  ): StartHeld | undefined => {
    if (!takesStartsNow(machineId)) {
      return heldFor("machine", machineFault(machineId, "offline"));
    }
    if (asked.resume || before?.accountId) {
      return;
    }
    const signedOut = signedOutHarness(machineId, asked.harness);
    return signedOut
      ? heldFor("start", signedOut, { fix: "sign-in" })
      : undefined;
  };

  /** Placement's refusal of a start, with its fix: the harness's CLI, its sign-in, else Accounts. */
  const placementHeld = (
    machineId: string,
    harness: HarnessKind,
    {
      refusal,
      status,
      unlisted,
      waits: unpicked,
    }: { refusal: string; status?: number; unlisted?: true; waits?: string }
  ): StartHeld => {
    if (status) {
      return heldFor("start", refusal);
    }
    if (refusedHarness(machineId, harness) !== undefined) {
      return heldFor("start", refusal, { fix: "cli-tools" });
    }
    const signedOut = signedOutHarness(machineId, harness) === refusal;
    return heldFor("start", refusal, {
      fix: signedOut ? "sign-in" : "accounts",
      ...(unpicked ? { unpicked } : {}),
      ...(unlisted ? { unlisted } : {}),
    });
  };

  /**
   * A dashboard start's checks, in the press's order: its machine taking
   * starts (core `takesStarts`: one inside its reconnect window takes it on
   * its register, {@link startHold}) and, for a new conversation, its harness
   * signed in there, so nobody chooses a folder for a start that can't run;
   * then a folder named and a git URL, its mode, model and directory
   * (`settleMode`), what its machine says of the folder (a checkout's that
   * has gone is never made again, launches.ts `placeHolding`), its launch
   * directory, the account it is placed on, and its project's starting set.
   * Or the first refusal, with what it is about (core `StartRefusal`). The
   * press runs them and opens the row in the same
   * step, claiming the account; a check of the start ({@link checkStarts})
   * runs them alone and claims nothing.
   */
  const startChecks = (
    start: Pick<ClientEnvelope<"spawn">, "machineId" | "payload"> & {
      instanceId: string;
    },
    asked: NamedSpawn,
    { own, folder }: Awaited<ReturnType<typeof startReads>>,
    use: AccountUse
  ) => {
    const { machineId, instanceId } = start;
    const before = rowNamed(instanceId);
    const unready = unreadyFor(machineId, asked, before);
    if (unready) {
      return unready;
    }
    if (own instanceof ElysiaStatus) {
      return heldFor("start", own.response.detail);
    }
    const where = whereRefusal(asked);
    if (where) {
      return heldFor("where", where);
    }
    const settled = settleMode(machineId, asked, reviveMode(before));
    if ("refusal" in settled) {
      return settledRefusal(settled);
    }
    const held = folderHeld(machineId, folder, settled.payload.cwd);
    if (held) {
      return heldFor("folder", held);
    }
    const launched = atLaunchDir(instanceId, settled.payload);
    if ("refusal" in launched) {
      return heldFor("start", launched.refusal);
    }
    const placing = { ...launched.payload, instanceId };
    const placed = placeSpawn(machineId, placing, {}, own, use);
    if ("refusal" in placed) {
      return placementHeld(machineId, asked.harness, placed);
    }
    // On the model placement named: the harness is handed it. In the
    // checkout a session's own folder was cut from, when it names one.
    const payload = {
      ...launched.payload,
      cwd: startFolderOf(machineId, launched.payload),
      model: placed.model,
    };
    const { origin, parent, ...named } = dashboardStartOf(start, payload.cwd);
    // A row keeps the project it opened in, and its machine is handed that
    // one, as every revive hands it the row's (`revivePayloadOf`).
    const projectId = before?.projectId ?? named.projectId;
    const begins = startingSetOf({ ...payload, projectId });
    if ("refusal" in begins) {
      return heldFor("start", begins.refusal);
    }
    const { startingSet } = begins;
    const makesFolder = folder === "missing";
    return {
      before,
      settled,
      placed,
      payload,
      origin,
      parent,
      projectId,
      startingSet,
      makesFolder,
    };
  };

  /** Why `machineId` won't take each mode of `harness` it refuses (launches.ts `modeRefusal`). */
  const modeRefusalsOf = (machineId: string, harness: HarnessKind) =>
    Object.fromEntries(
      traitsOf(harness).permissionModes.flatMap((mode) => {
        const why = modeRefusal(machineId, harness, mode);
        return why ? [[mode, why]] : [];
      })
    );

  /** One machine's answer to a start's check ({@link checkStarts}). */
  const machineCheck = async (
    machineId: string,
    { start, move }: StartAsk
  ): Promise<MachineCheck> => {
    const instanceId = crypto.randomUUID();
    const payload = { ...start, cwd: start.cwd ?? "", instanceId };
    const asked = namedSpawn(payload);
    if ("refusal" in asked) {
      const refusal = { about: "start" as const, words: asked.refusal };
      return { machineId, modeRefusals: {}, refusal };
    }
    const modeRefusals = modeRefusalsOf(machineId, asked.harness);
    // A move makes the folder: there is none to read yet.
    const reads = await startReads(machineId, asked, move ? "none" : "kept");
    const checking = { machineId, instanceId, payload };
    const checked = startChecks(checking, asked, reads, "ask");
    if ("refused" in checked) {
      return { machineId, modeRefusals, refusal: checked.refused };
    }
    const { settled, placed, makesFolder } = checked;
    const { permissionMode } = settled;
    return {
      machineId,
      modeRefusals,
      mode:
        permissionMode === null ? null : permissionModeNamed(permissionMode),
      ...(makesFolder ? { makesFolder } : {}),
      placement: {
        model: placed.model,
        ...(placed.accountId ? { accountId: placed.accountId } : {}),
        ...(placed.why ? { why: placed.why } : {}),
      },
    };
  };

  /**
   * What New Session's start would meet on each machine it goes to, its
   * press's checks run alone ({@link startChecks}, claiming nothing), each
   * mode the machine refuses, and the move a start that moves its project
   * first would make (`POST /api/starts/check`). The form holds and says
   * what this says, so it holds exactly what the press would.
   */
  const checkStarts = async (ask: StartAsk): Promise<StartCheck> => {
    const { machineIds, move } = ask;
    const machines = await Promise.all(
      machineIds.map((machineId) => machineCheck(machineId, ask))
    );
    const [target] = machineIds;
    if (!(move && target)) {
      return { machines };
    }
    const estimated = await moves.estimate(move.project, target, {
      ...(move.from ? { from: move.from } : {}),
      ...(move.path ? { path: move.path } : {}),
    });
    return {
      machines,
      move:
        estimated instanceof ElysiaStatus
          ? { error: estimated.response.detail }
          : estimated,
    };
  };

  /**
   * A dashboard's start: its checks ({@link startChecks}), then, in the same
   * step, its row and the start itself ({@link sendDashboardStart}).
   */
  const startFromDashboard = (
    ws: ClientSocket,
    message: ClientEnvelope<"spawn">,
    asked: NamedSpawn,
    reads: Awaited<ReturnType<typeof startReads>>
  ): void => {
    const { instanceId } = message;
    if (!instanceId) {
      sendToClient(
        ws,
        failure(message, machineFault(message.machineId, "offline"))
      );
      return;
    }
    const checked = startChecks(
      { ...message, instanceId },
      asked,
      reads,
      "claim"
    );
    if ("refused" in checked) {
      const refusal = checked.refused.words;
      console.warn(spawnWords.refusedLine(refusal));
      sendToClient(
        ws,
        refusedStart(message, {
          refusal,
          ...(checked.ask ? { ask: checked.ask } : {}),
        })
      );
      return;
    }
    const { before, settled, placed, payload, origin, parent, projectId } =
      checked;
    noteDashboardStart(message, instanceId, asked, before);
    // Read before its row opens again, which ends what was open on it.
    const inTurn = db.turnOpen(instanceId);
    // Brought back by the operator: nothing of the stop is left to carry.
    openInstance({
      id: instanceId,
      machineId: message.machineId,
      cwd: payload.cwd,
      sessionId: resumedKey(message.payload),
      harness: payload.harness,
      origin,
      projectId,
      title: message.payload.title,
      kind: peekKind(message.payload),
      permissionMode: settled.permissionMode,
      model: payload.model,
      hubModel: placed.hubModel,
      // A start that is a leaf is one on its row too: its machine withholds
      // the spawning tools from it, and the hub reads its row for every
      // other answer about it (what it may start, its memory role, a restore).
      mayStart: payload.mayStart,
      // Started clean; a row started again keeps its own word (written at
      // its first spawn alone, `db.openInstance`).
      clean: payload.clean === true,
      // A person's start in a project takes its project's starting set.
      startingSet: checked.startingSet,
      skills: payload.skills,
      bootstrap: payload.bootstrap,
      ...parent,
      ...openedAccount(payload, placed),
      ...forkedFromOf(payload),
    });
    noteRewind(instanceId, message.payload);
    sendDashboardStart(
      ws,
      message,
      instanceId,
      { ...payload, projectId },
      inTurn
    );
    // A conversation that starts here: its first turn is its name.
    if (awaitsItsName(message.payload)) {
      awaitingFirstTurn.add(instanceId);
    }
  };

  /** The fleet's update policy and the builds it is offered; its channel is what an SSH add installs (join.ts). */
  const binaryUpdates = createBinaryUpdates({
    dbPath: DB_PATH,
    states: () => binaryUpdateStates,
    kept: () => db.keptBinaryUpdates(),
    online: () =>
      db
        .machineFacts()
        .filter((row) => registry.agent(row.machineId))
        .map((row) => ({
          machineId: row.machineId,
          build: row.build,
          hostsHub: row.machineId === ownMachineIdRead,
        })),
    setState: (machineId, state) => {
      const read = binaryUpdateOf(state);
      heardBinaryUpdate(machineId, read);
      const known = read.state;
      if (known) {
        // Set only when it moved: each set lays the machine's status again.
        if (!sameBinaryUpdate(binaryUpdateStates.get(machineId), known)) {
          binaryUpdateStates.set(machineId, known);
        }
        restarts.note(known);
        flushOwedStarts(machineId);
      }
    },
    cancel: (machineId) => callAgent(machineId, CANCEL_BINARY_UPDATE, []),
    configure: (machineId, policy: BinaryUpdatePolicy) =>
      callAgent(machineId, CONFIGURE_BINARY_UPDATES, [policy]),
  });

  // A machine's socket in its order: agent-socket/frame-stages.ts, machine-return-steps.ts.
  const frameStages = frameStagesOf(ctx);
  const machineReturnSteps = machineReturnStepsOf(ctx);

  // Everything is made. Before it listens, each known machine's fleet items
  // are hashed (fleet-sync.ts `warmHashes`), so no machine's register is the
  // one that hashes the fleet's files. A hub that serves starts the rest of
  // its work once it listens (`startWork`, index.ts), each step on a turn of
  // its own, so a request is answered between them; one built only to be
  // read starts none of it.
  /** Every one of `boot`'s steps has begun: the hub's start is over (routes/hub-info.ts `/health`). */
  let running = false;
  const boot: { before: () => void; steps: readonly BootStep[] } = serves
    ? {
        before: warmFleetHashes,
        steps: [
          // Before anything else: an end confirmed while the hub was down
          // settles its item and reports, which read every part made here.
          // Resumed during construction, a stop's report reached
          // `followupState` before it was made, and the hub did not start
          // (a copy of the live database, 2026-12-10: "Cannot access
          // 'followupState' before initialization").
          { name: "tree stops", run: () => treeStops.resume() },
          // Every plan's steps, as their tasks moved while the hub was down (plans.ts).
          {
            name: "plans read",
            run: () => {
              lifetime.fork("plans read", plans.readEvery);
            },
          },
          {
            name: "ssh tunnels",
            run: () => {
              sshTunnels.start();
            },
          },
          {
            name: "due refusals",
            run: () => {
              checkDueRefusals();
              lifetime.every("due refusals", REFUSAL_LOOK_MS, checkDueRefusals);
            },
          },
          // `cawco pairing off` and `cawco open` while this hub runs: each
          // request taken and answered here, so the hub stays its database's
          // one writer (hub-requests.ts).
          {
            name: "requests from this machine's commands",
            run: () =>
              watchHubRequests(
                DB_PATH,
                {
                  "pairing-off": () => {
                    hubAuth.pairingOff(true);
                    return {};
                  },
                  "way-in": hubAuth.wayIn,
                },
                lifetime
              ),
          },
          {
            name: "machines waiting for this hub's own update",
            run: () => {
              lifetime.onClose(binaryUpdates.tellAsTrialEnds());
            },
          },
          {
            name: "stream relay watch",
            run: () => {
              streamRelay.watch();
            },
          },
          // What each project holds of what the person sent, and why, said on
          // its artifacts as it stands now (core held-sends.ts).
          {
            name: "held sends",
            run: () => {
              const held = db.triggers.heldProjects();
              if (!db.dataMigrated(HELD_SENDS_SAID)) {
                for (const [id, ats] of Map.groupBy(
                  held
                    .flatMap((projectId) => db.triggers.heldOn(projectId))
                    .filter((one) => one.thingKind === "artifact"),
                  (one) => one.thingId
                )) {
                  artifacts.markHeld(
                    id,
                    ats.map((one) => one.at.toISOString())
                  );
                }
                db.markDataMigrated(HELD_SENDS_SAID);
              }
              for (const projectId of held) {
                detach(
                  triggers.heldWhyMoved(projectId),
                  "held sends said as the hub starts"
                );
              }
            },
          },
          // Marks the person wrote just before the hub went down still go.
          {
            name: "artifact marks",
            run: () => detach(artifacts.resumeMarks(), "artifact marks"),
          },
          // Work whose inputs, and its brief with them, went down with the last hub.
          {
            name: "lost briefs",
            run: () => workItems.failLostBriefs(),
          },
          // What the person wrote on a task, or approved, just before it went down is told.
          {
            name: "task input",
            run: () => detach(taskInput.resume(), "task input"),
          },
          // Readings whose maker's item ended while the hub was down, or before they went with it.
          {
            name: "ended readings",
            run: () => detach(artifacts.readingsLeft(), "ended readings"),
          },
          // Logs owed their snapshot that no open will compact, a step a turn (stored-logs.ts).
          {
            name: "stored artifact logs compacted",
            run: () =>
              detach(
                compactStoredLogs(db.artifacts, artifactDocs, {
                  done: () => db.dataMigrated(ARTIFACT_LOGS_SWEPT),
                  mark: () => db.markDataMigrated(ARTIFACT_LOGS_SWEPT),
                }),
                "stored artifact logs compacted"
              ),
          },
          // The reports whose changes are not worked out yet, each once.
          { name: "finished items' changes", run: () => keepItemChanges() },
          { name: "tool releases", run: () => toolReleases.start() },
          {
            name: "claude releases",
            run: () =>
              watchClaudeReleases({
                lifetime,
                moved: (releases) => {
                  db.accounts.putClaudeReleases(releases);
                  publishUsage();
                },
              }),
          },
          {
            name: "model prices",
            run: () => {
              lifetime.fork(
                "model prices refreshed",
                Effect.repeat(
                  Effect.promise(refreshPricing),
                  Schedule.spaced(MINUTE_MS)
                )
              );
            },
          },
          {
            name: "relay journey watch",
            run: () => {
              relayJourney.watch();
            },
          },
          // Named first, so a plugin re-resolved below is looked up under its row's
          // current name. An update check follows when one is due, then one every
          // six hours.
          {
            name: "marketplace names",
            run: () =>
              detach(
                nameMarketplacesByManifest()
                  .then(reresolveFailed)
                  .then(() => (checkDue() ? checkSources() : undefined)),
                "fleet marketplace names, source re-resolve and update check"
              ),
          },
          // Startup discovery settles the fleet's URL servers; what it moved goes to
          // the machines then, as any change does. A hub built only to be read
          // dials none of them.
          {
            name: "fleet MCP probes",
            run: () => {
              mcpDiscovered.resolve(
                Promise.all(
                  db.fleetConfig().mcp.map((row) => fleetMcp.probe(row.name))
                )
              );
              detach(
                mcpReady.then(() =>
                  fleetChanged("the hub's MCP discovery finished")
                ),
                "fleet MCP discovery"
              );
            },
          },
          {
            name: "project moves and watches",
            run: () => {
              // Moves go on from their records: an approval is asked again, every
              // other step waits for its machine's register.
              moves.resume();
              folderMoves.resume();
            },
          },
          {
            name: "project templates",
            run: () => detach(recordTemplates(), "project templates"),
          },
          {
            // Each project's memory inbox and nightly run cut once (memory-cut.ts),
            // then its rules read for the sessions it launches, and the open
            // delegate type proposals parked again.
            name: "memory and type proposals",
            run: () => {
              proposalsParked = cutProjectMemory(memoryCut)
                .then(() => projectMemory.start())
                .then(() => typeProposals.start());
              detach(proposalsParked, "memory and type proposals");
            },
          },
          // Pages sent before a Send decided them are decided once, from
          // their sent picks; then each record's picks are dated once, and
          // its answers in his own words marked as answers once.
          {
            name: "decisions sent",
            run: () => {
              for (const project of db.listProjects()) {
                detach(
                  decisions
                    .decideSent(project.id)
                    .then(() => decisions.datePicksOnce(project.id))
                    .then(() => decisions.ownWordsOnce(project.id)),
                  "sent pages decided"
                );
              }
            },
          },
          {
            name: "dispatcher and work watches",
            run: () => {
              // The dispatcher's safety net: a slow look at every dispatching project.
              dispatcher.watch();
              // Stage holds (`until:`, `after:`) over: their tasks move on (waits.ts).
              waits.start();
              // Runs a stopped hub left live settle, then the catch-up: each routine's
              // newest missed slot, once.
              detach(routines.start(), "routines start");
              // Off the boot path: projects that share a repository are folded into
              // its oldest (project-merge.ts), then a folder edited while the hub was
              // down is re-read once.
              detach(
                mergeSameRemote(merging)
                  .then(() => tasks.syncAll())
                  .then((refused) => {
                    if (refused) {
                      console.warn(
                        `[project merge and task catch-up] failed: ${refused.response.detail}`
                      );
                    }
                  })
                  .then(() => renameViewTaskTables(viewTaskTables))
                  .then(() => moveKeptBlocks(keptBlocks))
                  .then(() =>
                    carryDoneRoutes({
                      owed: () => db.decides.doneRoutesOwed(),
                      carried: (projectId) => {
                        db.decides.doneRouteCarried(projectId);
                        tasks.touched(projectId);
                      },
                      fleet: () => db.decides.fleet(),
                      fileWith: decidesFileWith,
                      write: async (projectId, content, message) => {
                        const written = await writeFolderFile(
                          projectId,
                          DECIDES_FILE,
                          content,
                          { author: { name: "hub" }, message }
                        );
                        return written instanceof ElysiaStatus
                          ? written
                          : undefined;
                      },
                    })
                  ),
                "project merge, task catch-up, the views' task tables, kept blocks and marking tasks done"
              );
            },
          },
          { name: "design system", run: () => designSystem.start() },
          { name: "design verify", run: () => designVerify.start() },
          { name: "acceptance check", run: () => acceptanceCheck.start() },
          {
            name: "connections and pollers",
            run: () => {
              // Each connection looked at once, off the boot path: its tools for sessions' lists.
              connections.start();
              // The events a stopped hub left unprocessed run again, then the
              // poll loop picks up from the cursors it kept.
              intake.start();
              clock.start();
              // The receiver listens and the relays' wanted state is applied.
              relays.start();
              // A call a stopped hub left under way becomes unknown, never re-run;
              // then due approved actions run.
              actions.start();
            },
          },
          // Last off the boot path, once every ask the hub parks again as it starts
          // is parked (design proposals at once, type proposals once read): the
          // waits the person was told of whose asks are parked no more ended with
          // the last hub or as this one started (a proposal closed before it was
          // parked again) and never settled here. Their marks go (db `askPushes`),
          // and a parent told one waits hears it ended, once (delegate-waits.ts).
          {
            name: "parked ask pushes",
            run: () =>
              detach(
                proposalsParked.then(() => {
                  const left = db.askPushes.keepOnly(
                    pending
                      .list()
                      .flatMap((one) => (one.requestId ? [one.requestId] : []))
                  );
                  if (left.length > 0) {
                    console.log(
                      `[push] ${left.length} ask(s) told before this start and parked no more: their marks dropped`
                    );
                  }
                  for (const requestId of left) {
                    const told = db.sendRecord(
                      waitNoticeUuid(requestId, "waits")
                    );
                    const about =
                      told &&
                      parseDelegateWaitNotice(userTurnText(told.body) ?? "");
                    if (about?.delegate) {
                      delegateWaits.endedWithHub(
                        about.delegate,
                        requestId,
                        about.what ?? requestId
                      );
                    }
                  }
                }),
                "ask push marks"
              ),
          },
        ],
      }
    : { before: () => mcpDiscovered.resolve(), steps: [] };
  boot.before();
  // The hub's HTTP routes after the plugins above, in the order the generated
  // OpenAPI document lists its paths (`hub.routes`' order is the contract: a
  // family moved out of this order moves a path in openapi.json). Built across
  // statements and joined as one plugin: each statement gets its own
  // instantiation-depth allowance, and more `.use` calls on the root app or
  // one list of them all run the checker past it (TS2589; see the list below),
  // as `.ws` does after them, so the sockets are registered first.

  // What a machine's agent reads for its places and its browsers, a
  // statement of its own for its depth allowance.
  const machineReads = new Elysia().use([
    lfsRoutes(ctx),
    browserPassRoutes({
      callerOf: (request, address) => hubAuth.callerOf(request, address),
      knows: (machineId) => db.machineFactsOf(machineId) !== undefined,
      origins: () => dashboardOrigins(registry),
    }),
  ]);
  // Where the person starts something with Caw (a suggestion sent, Ask
  // Caw), a statement of their own for its depth allowance.
  const startRoutes = new Elysia().use([
    suggestionRoutes(projectSuggestions),
    cawAskRoutes(cawAsk),
  ]);
  // A project's moves, and the archive of a build, a stream of bytes as a
  // folder's move is, a statement of their own for its depth allowance.
  const moveFamilies = new Elysia().use([
    moveRoutes(ctx),
    folderMoveRoutes(ctx),
    binaryUpdates.archiveRoutes,
  ]);
  // A project and its files' copies, a statement of their own for its depth allowance.
  const projectFamilies = new Elysia().use([
    projectRoutes(ctx),
    projectFileRoutes(fileHistory, lifetime),
  ]);
  // A session's name and its away note's Close, a statement of their own
  // for its depth allowance.
  const sessionLineRoutes = new Elysia().use([
    instanceTitleRenameRoutes(ctx),
    awayNoteRoutes(awayNotes),
  ]);
  // A session's row and its folder's changes, a statement of their own for
  // its depth allowance.
  const sessionFamilies = new Elysia().use([
    instanceEditRoutes(ctx),
    sessionChangesRoutes(ctx),
    writtenFileRoutes(ctx),
    controlRoutes(control),
  ]);
  // How another machine or device comes in, a statement of its own for its
  // depth allowance.
  const comingInRoutes = new Elysia().use([
    joinRoutes({ installs, offered: () => binaryUpdates.offered() }),
    openNetworkRoutes(hubAuth),
  ]);
  // What is asked of a machine itself, a statement of its own for its depth
  // allowance.
  const removalRoutes = new Elysia().use([
    instanceDeleteRoutes(ctx),
    keptSendRoutes(ctx),
  ]);
  const machineFamilies = new Elysia().use([
    machinePauseRoutes(ctx),
    agentControlRoutes(ctx),
  ]);
  const hubRoutesPart1 = new Elysia().use([
    mcpRoutes(ctx, delegationMcp),
    delegationRoutes(ctx, delegationMcp),
    sessionIdentityRoutes(ctx),
    machineReads,
    hubInfoRoutes(ctx, profiler, () => running),
    agentListRoutes(ctx),
    instanceMediaRoutes(ctx),
    modelWindowRoutes(ctx),
    continuationRoutes(ctx),
    moveFamilies,
    instancePreviewRoutes(ctx),
    agentMediaRoutes(ctx),
    removalRoutes,
    machineFamilies,
    new Elysia().get("/api/instances", () =>
      board.rows().map((row) => ({ ...row, ...instanceTimes(row) }))
    ),
    pulseRoutes(ctx),
    followupStateRoutes(ctx),
    instanceTitleRoutes(ctx),
    fileRoutes(lifetime),
    sessionFamilies,
    pendingRoutes(ctx),
    personStopRoutes(ctx),
    sessionLineRoutes,
    findRoutes(ctx),
    delegateEventRoutes(ctx),
    workItemRoutes(ctx),
    toolRoutes(ctx),
    fleetRoutes(ctx),
    fleetMcpRoutes(ctx),
    ruleRoutes(ctx),
  ]);
  // The fleet's settings, a statement of their own for its depth allowance.
  const settingRoutes = new Elysia().use([
    imageSettingRoutes(ctx),
    ownToolRoutes(ctx),
    deniedToolRoutes(ctx),
    usabilityFeedbackRoutes(ctx),
    firstRunRoutes(ctx),
  ]);
  const hubRoutes = hubRoutesPart1.use([
    trashRoutes(ctx),
    ruleActivityRoutes(ctx),
    modelAccessRoutes(ctx),
    settingRoutes,
    fleetWatchRoutes(ctx),
    fleetMarketplaceRoutes(ctx),
    fleetPluginRoutes(ctx),
    fleetSkillRoutes(ctx),
    fleetAgentRoutes(ctx),
    fleetMemoryRoutes(ctx),
    fleetHookRoutes(ctx),
    fleetHarnessConfigRoutes(ctx),
    fleetSyncRoutes(ctx),
    projectFamilies,
    workspaceRoutes(ctx),
    new Elysia().use([
      accountRoutes(ctx),

      accountPlacementRoutes(ctx),

      startCheckRoutes(ctx),

      new Elysia().use([accountSigninRoutes(ctx), accountHomeLoginRoutes(ctx)]),
    ]),
    usageRoutes(ctx, viewsThread),
  ]);

  // ── The agent socket ────────────────────────────────────────────────────

  /**
   * Whether `message`'s connection speaks for its machine. A register speaks
   * for itself: it proves its key once it runs. A connection held for its
   * machine's admission was told it waits (`holdWaiting`): what it sent
   * before it heard that is not acted on, and not refused either: it is no
   * machine's yet. The same goes for one a quiet machine is held on
   * (machine-contact.ts). Any other that is not its machine's registered one (a
   * superseded, unregistered or unproven connection, or one speaking for a
   * machine it did not register as) is not acted on, and is told so.
   */
  const speaksForMachine = (ws: AgentSocket, message: Addressed): boolean => {
    if (message.verb === "register") {
      return true;
    }
    if (
      waitingSockets.get(ws.id) === message.machineId ||
      contact.returningOn(message.machineId, ws.id)
    ) {
      return false;
    }
    if (
      socketMachines.get(ws.id) === message.machineId &&
      registry.agent(message.machineId)?.id === ws.id
    ) {
      return true;
    }
    const fault = `${message.verb} refused: this connection is not machine ${message.machineId}'s registered one; register first`;
    console.warn(`[hub] ${fault}`);
    recordHubEvent({
      kind: "frame-refused",
      machineId: message.machineId,
      verb: message.verb,
    });
    sendToMachine(ws, refusalFrame(message, fault));
    return false;
  };

  /**
   * A machine's register: a machine that re-joins under a new id takes its
   * rows, its key among them, before it proves itself (`takeFormerId`); its
   * key's proof next, so an unproven register never evicts a machine's
   * connection, nor hears anything meant for it; a machine that went quiet
   * is held until it keeps answering (machine-contact.ts); then its return,
   * step by step ({@link machineReturnSteps}), awaited.
   */
  const registerFromMachine: AgentVerbs["register"] = async (ws, message) => {
    const agentFrame = message.payload;
    takeFormerId(ws, message);
    if (!registerProven(ws, message)) {
      return;
    }
    if (contact.holdsReturn(message.machineId, ws.id)) {
      return;
    }
    contact.heard(message.machineId);
    // It states each stage it holds again once acknowledged (agent stage.ts `stagesHeld`).
    machineStages.registering(message.machineId);
    await runMachineReturn(machineReturnSteps, {
      ws,
      message,
      agentFrame,
      settled: [],
      custody: agentFrame.custody,
      handedBack: new Set(),
      heldIds: new Set(),
      heldOpencode: false,
      outlived: () => false,
      returningRemoved: new Set(),
      cutoff: 0,
      heldRows: new Set(),
      revivable: [],
      toEnd: [],
    });
  };

  /**
   * A beat heard: the sessions' addresses it replays, the machine touched,
   * a fleet delta it did not acknowledge sent again (fleet-sync.ts), its
   * desktop toward whether the person is here, and the keep-alive schedule
   * woken: a recovered machine can now answer an idle receipt for an
   * overdue one.
   */
  const beatHeard = (
    ws: AgentSocket,
    machineId: string,
    agentFrame: HeartbeatReads
  ): void => {
    syncSection("beat: session addresses recorded", () => {
      for (const claim of agentFrame.sessionAddresses) {
        recordSessionAddress(ws, machineId, claim);
      }
    });
    syncSection("beat: machine touched", () => db.touchAgent(machineId));
    syncSection("beat: prompts said", () => promptsSaid(machineId));
    syncSection("beat: fleet sync", () => fleetSyncs.heartbeat(machineId));
    syncSection("beat: desktop activity", () => {
      const { activity, activityReadable } = agentFrame;
      if (activityReadable !== undefined) {
        notifications.readable(machineId, activityReadable);
      }
      if (activity) {
        notifications.machine(machineId, activity);
      }
    });
    // Background on the hub's admission (scheduler.ts): one wake however
    // many machines beat before it runs.
    lifetime.jobs.want({
      key: "keep-alive wake",
      name: "keep-alive wake",
      priority: "background",
      run: () => {
        lifetime.fork("keepalive wake", keepAliveScheduler.wake);
      },
    });
  };

  /**
   * The beat is the truth (contract C4): the machine's rows reconciled with
   * what it carries, then the hub's column made to agree with it. Payload
   * fields outside the declared heartbeat (old listing reports among them)
   * are ignored; fresh reads and stored row intent alone drive lifetime.
   * Once a beat: a fresh custody's reconcile does all a cached one would,
   * and each reads every row the machine has.
   *
   * Every 15s the machine says what it is carrying: listed ids become
   * `running`, and rows claiming a process the machine neither lists nor
   * holds in custody (the newest custody it reported) settle, `sleeping`
   * when there is a conversation to resume, `error` when there is not.
   *
   * Deliberately no respawn from this path. A heartbeat is a report, and
   * answering a report by starting processes turns the fleet's
   * slowest-moving surface into its most destructive one: the daemon would
   * be told to relaunch a session every 15 seconds for as long as it
   * disagreed with the hub. Recovery is register's job, where it happens
   * once, bounded, on an event that means "the machine just came back".
   *
   * A row whose start stands is that start's to settle: it is starting,
   * whatever the beat lists, until that start is over (launches.ts
   * `launches`). Filed asleep instead, it was owed its sends again
   * and woken by each one, every launch minting over the last (2026-10-10).
   */
  const beatReconciled = (machineId: string, agentFrame: HeartbeatReads) => {
    const { custody } = agentFrame;
    if (custody === undefined) {
      lifecycle.reconcile(machineId);
    } else {
      keepCustody(machineId, custody);
      lifecycle.reconcile(machineId, {
        custody,
        attached: agentFrame.instances,
      });
      settleLaunchesOn(
        machineId,
        agentFrame.instances,
        custody,
        agentFrame.working
      );
      flushOwedStarts(machineId);
    }
    // A `starting` row is its start's to settle.
    const held = machineCustody.get(machineId);
    // What the register could not settle, its custody not known then.
    hearTurnsLeft(machineId, agentFrame.instances, held);
    return db.reconcileHeartbeat(
      machineId,
      agentFrame.instances,
      held?.state === "available"
        ? [...held.instances, ...startsOn(machineId)]
        : undefined
    );
  };

  /**
   * What a beat settled, listed and promoted, each taken up in that order,
   * and the custody the machine did not answer for asked again.
   */
  const beatTakenUp = (
    machineId: string,
    agentFrame: HeartbeatReads,
    beat: ReturnType<typeof beatReconciled>
  ): void => {
    for (const row of beat.settled) {
      // Its parked questions cannot be answered by a process that is
      // gone. What it was sent and never read goes to its next
      // process: on its conversation, or fresh when it never began
      // one (core `relaunchOf`).
      resumeUnheardTurn(row.id);
      losePending(row.id, relaunchOf(row).kind !== "refused");
      escalateRoutedAsks(row.id);
      // Settled at rest: what was handed back and waited for a
      // process wakes it, as a session put to sleep is woken.
      if (processEvent(row.id)) {
        releaseOwed({ instanceId: row.id });
      }
    }
    // A session its machine lists attached has a process to take
    // what was handed back meanwhile.
    for (const id of agentFrame.instances) {
      if (waitingForProcess.has(id) && processEvent(id)) {
        releaseOwed({ instanceId: id });
      }
    }
    // A restored process up before it said a word (Claude's CLI
    // speaks its `init` only once it has input) is handed back the
    // turn a restart cut on the beat that lists it.
    for (const id of beat.promoted) {
      resumeCutTurn(id);
    }
    // An outlived session whose sends could not be decided because
    // the machine did not answer the read is asked again.
    for (const [instanceId, held] of inCustody) {
      if (held.machineId === machineId) {
        decideCustody(instanceId);
      }
    }
  };

  /**
   * The update state and the damaged records a beat carries, kept: each
   * change is board news on its own, so it joins the session reconciliation
   * in deciding to republish. A moved update state flushes the starts owed
   * to the machine.
   */
  const beatStates = (machineId: string, agentFrame: HeartbeatReads) => {
    const { binaryUpdate: beaten } = agentFrame;
    const updated =
      beaten !== undefined &&
      !sameBinaryUpdate(binaryUpdateStates.get(machineId), beaten);
    if (beaten) {
      // Set only when it moved: each set lays the machine's status again.
      if (updated) {
        binaryUpdateStates.set(machineId, beaten);
      }
      restarts.note(beaten);
    }
    // The repositories it asks the person about (changed-origins.ts).
    if (agentFrame.changedOrigins !== undefined) {
      changedOrigins.heard(machineId, agentFrame.changedOrigins);
    }
    // The machine's damaged records: the rows they belong to say so, and
    // stop saying it once the machine's list drops them (the workspace
    // archived, the session ended).
    const { damagedRecords: damaged } = agentFrame;
    if (damaged !== undefined) {
      board.sessionsMoved(damagedRecords.heard(machineId, damaged));
      const inForce = rulesInForce(damaged);
      if (inForce !== damagedRules.get(machineId)) {
        if (inForce) {
          damagedRules.set(machineId, inForce);
        } else {
          damagedRules.delete(machineId);
        }
      }
    }
    if (updated) {
      flushOwedStarts(machineId);
    }
  };

  /**
   * The harnesses a beat reports, filed. A report with no word (Claude's,
   * its dirs unanswered) is filed with the last word kept of that harness;
   * with none kept, it is not filed, and the harness reads as not reported
   * yet. One whose machine refuses to run it (its Claude Code too old: no
   * dir was asked) is filed all the same, its word `unauthenticated` (no
   * account can run on it; the machine's own word stays): the refusal is the
   * report, and the dashboard puts it, with its fix, where Claude would
   * start. Each is filed by the machine's own name for its harness, one
   * this hub does not run included (a newer agent's): its read narrows it
   * (db machines.ts `harnessesByMachine`). Filed as a harness this hub
   * runs, such a report failed its write and took the beat's every other
   * report with it.
   */
  const harnessesReported = (
    machineId: string,
    reported: NonNullable<HeartbeatReads["harnesses"]>
  ): void => {
    const filed = reported.flatMap((report): NamedHarnessReport[] => {
      const auth =
        report.auth ??
        harnessReportOf(machineId, report.harness)?.auth ??
        (report.refused ? "unauthenticated" : undefined);
      return auth
        ? [
            keptAs(
              NamedHarnessReportSchema,
              { ...report, auth },
              "a machine's report beat (a harness's report)"
            ),
          ]
        : [];
    });
    const moved = filed.some(
      (report) =>
        !Bun.deepEquals(harnessReportOf(machineId, report.harness), report)
    );
    db.mergeAgentHarnesses(machineId, filed);
    capabilityReports.delete(machineId);
    // What was held while the machine had yet to say it runs the harness, or
    // refused it (triggers.ts `startNow`).
    if (moved) {
      detach(
        triggers.rerunAll(`${machineId} said which harnesses it runs`),
        "triggers held for a machine's harnesses"
      );
    }
    const claudeReport = reported.find((report) => {
      const harness = harnessNamed(report.harness);
      return harness !== undefined && traitsOf(harness).accountDir;
    });
    // The machine's word on Claude moves with its Claude report,
    // not only at its register: a keychain unlocked from the
    // dashboard clears the machine's row (its Unlock offer) now.
    // A report whose dirs did not answer carries no word, and the
    // row keeps the last one.
    const claudeWord = AUTH_STATES.find(
      (state) => state === claudeReport?.auth
    );
    if (claudeWord) {
      db.setAgentAuth(machineId, claudeWord);
    }
    // Where each Claude account is signed in on this machine, as
    // its Claude Code config dirs say; the dirs it gave no answer
    // for stay as they were.
    const claudeAccounts = claudeReport?.accounts;
    if (claudeAccounts) {
      syncAccounts(machineId, "claude", {
        reports: claudeAccounts.map(accountReportOf),
        unread: claudeReport?.unreadAccounts ?? [],
      });
    }
  };

  /**
   * The tools a beat reports, merged, with what the machine is owed
   * installed; and what the machine has installed, on its own beat once its
   * probe has asked every tool for its version. Its platform is its
   * register's `os`'s (core `machinePlatform`), so this beat moves no
   * platform-scoped server.
   */
  const toolsReported = (
    machineId: string,
    agentFrame: HeartbeatReads
  ): void => {
    const tools = agentFrame.tools.map(keptToolStatus);
    if (tools.length > 0) {
      sayTakenOver(machineId, tools);
      db.mergeAgentTools(machineId, tools);
      keepCopiesOn(machineId);
      // The cells are this connection's now, with any install the pass just
      // sent: a read waiting to ask them why it failed asks now.
      toolFacts.reported(machineId);
    }
    const capabilities = keptCapabilities(agentFrame.machineCapabilities);
    if (!capabilities) {
      return;
    }
    db.setAgentCapabilities(machineId, capabilities);
  };

  /**
   * The accounts a beat reports. What the machine's own pi and OpenCode
   * stores hold is moved into accounts on each connection and whenever they
   * change under it (a login made there with `opencode auth login`); a
   * lender back lends what its borrowers could not get while it was away;
   * then every other provider's accounts on this machine, as their stores
   * there say, and the providers it knows.
   */
  const accountsReported = (machineId: string, agentFrame: HeartbeatReads) => {
    const { homeStores } = agentFrame;
    if (homeStores !== undefined && homeStamps.get(machineId) !== homeStores) {
      homeStamps.set(machineId, homeStores);
      adoptHomeCredentials(machineId, lifetime.signal).catch(console.error);
    }
    lendToWaiting(machineId);
    const { codexAccounts, providerAccounts, providers } = agentFrame;
    if (codexAccounts && codexBeat(machineId, codexAccounts)) {
      publishUsage(machineId);
    }
    if (providerAccounts) {
      syncAccounts(machineId, "providers", {
        reports: providerAccounts,
        unread: [],
      });
    }
    if (providers) {
      const held = machineProviders.get(machineId);
      const known = { ...held, ...providers };
      if (!Bun.deepEquals(held, known)) {
        machineProviders.set(machineId, known);
        // What an account can be signed in for moved (an agent just
        // installed there names its providers): every open page reads it.
        publishUsage(machineId);
      }
    }
  };

  /**
   * The stored sessions a beat dates: when the conversations a harness's
   * server lists last moved, read after the register so the register never
   * waits on that server's start, join the machine's catalog. How many it
   * dated.
   */
  const beatDated = (machineId: string, agentFrame: HeartbeatReads): number => {
    const { resumableAt: served } = agentFrame;
    if (served) {
      const kept = keptOn.get(machineId) ?? new Set();
      for (const key of Object.keys(served)) {
        kept.add(key);
      }
      keptOn.set(machineId, kept);
      keptConversations.seen(machineId, Object.keys(served));
    }
    return db.dateStoredSessions(machineId, agentFrame.instances, served);
  };

  /**
   * A machine's beat, its steps in this order: heard ({@link beatHeard}),
   * reconciled ({@link beatReconciled}) and taken up ({@link beatTakenUp}),
   * its states kept ({@link beatStates}), then what the machine can do,
   * each part on a beat of its own, sent the moment the daemon reads it (a
   * harness's report, its tools, its providers), so a part that is slow
   * never holds another back: Claude's sign-ins land when Claude's report is
   * read. It used to ride the register, which made the register wait on
   * those probes, and the register is what puts a machine back in the
   * registry. So everything that reads a machine's harnesses or tools runs
   * here, off the part it reads. Then its stored sessions dated, and its
   * acknowledgement. What any step wrote reaches the board by the database's
   * change log, so a beat that moved nothing sends nothing. Each step a
   * section of its own (core loop-watch.ts `syncSection`): a hold in a beat
   * names its step.
   */
  const heartbeatFromMachine: AgentVerbs["heartbeat"] = (ws, message) => {
    const { machineId, payload: agentFrame } = message;
    beatHeard(ws, machineId, agentFrame);
    const beat = syncSection("beat: reconciled", () =>
      beatReconciled(machineId, agentFrame)
    );
    syncSection("beat: taken up", () =>
      beatTakenUp(machineId, agentFrame, beat)
    );
    syncSection("beat: states kept", () => beatStates(machineId, agentFrame));
    const { harnesses: reported } = agentFrame;
    if (reported) {
      syncSection("beat: harnesses reported", () =>
        harnessesReported(machineId, reported)
      );
    }
    syncSection("beat: tools reported", () =>
      toolsReported(machineId, agentFrame)
    );
    syncSection("beat: accounts reported", () =>
      accountsReported(machineId, agentFrame)
    );
    syncSection("beat: stored sessions dated", () =>
      beatDated(machineId, agentFrame)
    );
    syncSection("beat: acknowledged", () => {
      const beatIds = agentFrame.instances;
      const tailnetServing = tailnetHttps.serving();
      sendToMachine(ws, {
        verb: "heartbeat",
        machineId,
        payload: {
          ok: true,
          // What this hub took of each session: the agent lets go
          // of what it kept to send again.
          delivered: streams.deliveredFor(beatIds),
          keepAwake: keptWarm(machineId, beatIds),
          // Each keeps its boundary up there, whatever else holds it: a
          // live item's, or one whose landing runs. Said on each beat, so
          // a boundary the hub stops naming closes a quiet spell after
          // (agent boundary/holding.ts `recentlyHeld`).
          liveWorkspaces: db.liveWorkspacesOn(
            machineId,
            workItems.landingItems()
          ),
          sessionLimits: db.sessionLimits(),
          // Its loopback carries over https while this hub serves it.
          ...(tailnetServing ? { tailnetHttps: tailnetServing } : {}),
          // Its desktop is read only once the person said yes to it.
          reportActivity: notifications.reports(machineId),
        },
      });
    });
  };

  /**
   * The per-machine scanner's usage report (USAGE-SPEC.md §6.4): each
   * metered account's windows as the machine just read them, the buckets
   * and the OpenCode Go reading stored, then the small frame of limits and
   * the fleet's spend pushed, which moves exactly here: the dashboard pulls
   * the heavy aggregates over REST. Claude's accounts are among the
   * metered ones: Anthropic's usage endpoint read on the machine, and
   * between reads their sessions' `rate_limit_event`s.
   */
  const usageFromMachine: AgentVerbs["usage"] = (_ws, message) => {
    const { buckets, codexAccounts, openCodeGo, accounts, signins } =
      message.payload;
    if (codexAccounts) {
      // Published with the rest, below.
      codexBeat(message.machineId, codexAccounts);
    }
    if (signins) {
      syncAccounts(message.machineId, "providers", {
        reports: signins,
        unread: [],
      });
    }
    for (const reading of accounts ?? []) {
      noteProviderReading(db, message.machineId, reading);
    }
    // A bucket of a harness this build does not scan (a newer agent's) is
    // left out, as `usage_buckets.harness` holds only the harnesses it reads.
    const scanned = (buckets ?? []).filter((bucket): bucket is UsageBucket =>
      USAGE_HARNESSES.some((harness) => harness === bucket.harness)
    );
    if (scanned.length < (buckets?.length ?? 0)) {
      console.warn(
        `[usage] ${machineName(message.machineId)}: ${(buckets?.length ?? 0) - scanned.length} bucket(s) of a harness this hub does not scan left out`
      );
    }
    if (scanned.length > 0) {
      db.putUsageBuckets(message.machineId, scanned);
      // Spend moved: every capped project's state with it.
      caps.recheck();
    }
    if (openCodeGo !== undefined) {
      db.putOpenCodeGoLimits(
        message.machineId,
        openCodeGo &&
          keptAs(
            OpenCodeGoLimitsSchema,
            openCodeGo,
            "a machine's usage report (OpenCode Go)"
          )
      );
    }
    publishUsage(message.machineId);
  };

  /**
   * A launch starting on its machine: what it runs on, minted now. A grant
   * that throws is answered with why: the frame's own failure is no answer
   * to the ask, whose machine would wait out its 90 s and fail the start
   * saying only that nothing came.
   */
  const launchFromMachine: AgentVerbs["launch"] = (ws, message) => {
    let grant: LaunchGrant;
    try {
      grant = grantLaunch(
        message.machineId,
        message.instanceId,
        message.payload
      );
    } catch (error) {
      grant = {
        refusal: `The hub could not grant this launch: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    if ("refusal" in grant) {
      console.warn(
        `[hub] launch of ${message.instanceId} refused at its start: ${grant.refusal}`
      );
    }
    sendToMachine(ws, {
      verb: "launch",
      machineId: message.machineId,
      instanceId: message.instanceId,
      requestId: message.requestId,
      payload: grant,
    });
  };

  /**
   * One line of a session's output taken: what `run` writes of it and the
   * mark that says it was taken (stream.ts `keepMarks`) are one transaction,
   * so whatever ends this hub, the next one has both or neither, and is sent
   * the line again only when it has neither. A stage that throws keeps what
   * the ones before it wrote, as it does for any other frame, and the line
   * counts as taken. The pieces of a reply being written keep no mark.
   */
  const takeFrame = (
    { instanceId, payload }: MachineEnvelope<"frames">,
    run: () => void
  ): void => {
    if (
      !instanceId ||
      payload.kind !== "frame" ||
      payload.message.type === "stream_event"
    ) {
      run();
      return;
    }
    let failed: { error: unknown } | undefined;
    db.atomically(() => {
      try {
        run();
      } catch (error) {
        failed = { error };
      }
      streams.keepMarks(instanceId);
    });
    if (failed) {
      throw failed.error;
    }
  };

  /**
   * Each verb a machine's socket takes, and its handler; a verb a dashboard
   * sends is refused here as one no machine sends. Every verb has its
   * entry: a new one does not compile until it is handled here.
   */
  const agentVerbs: AgentVerbs = {
    register: registerFromMachine,
    heartbeat: heartbeatFromMachine,
    usage: usageFromMachine,
    launch: launchFromMachine,
    frames: (ws, message) =>
      takeFrame(message, () =>
        runFrameStages(frameStages, {
          ws,
          message,
          agentFrame: frameReads(message.payload),
          hubReply: false,
          ownedSession: undefined,
          internal: false,
        })
      ),
  };

  /** `message` to its verb's handler ({@link agentVerbs}). */
  const handleAgentVerb = <V extends MachineVerb>(
    ws: AgentSocket,
    message: MachineEnvelope<V>
  ): void | Promise<void> => agentVerbs[message.verb](ws, message);

  /**
   * The fields a machine sent that were not their type, left out of what the
   * hub read (core agent-frame.ts `FieldReader`): each said in the log once
   * per machine, as `received` says a key a type does not declare.
   */
  const fieldsLeftOut = new Set<string>();
  const sayLeftOut = (machineId: string, dropped: readonly string[]): void => {
    for (const field of dropped) {
      const said = `${machineId}\n${field}`;
      if (!fieldsLeftOut.has(said)) {
        fieldsLeftOut.add(said);
        console.warn(
          `[hub] ${machineName(machineId)} (${machineId}) sent \`${field}\`, which is not its type: left out of what the hub read`
        );
      }
    }
  };

  /** The beats waiting for their turn, by machine ({@link admitBeat}). */
  const beatsWaiting = new Map<
    string,
    { message: MachineEnvelope<"heartbeat">; ws: AgentSocket }
  >();
  const beatKey = (machineId: string): string => `beat ${machineId}`;

  /**
   * ONLY A MACHINE'S NEWEST BEAT COUNTS. A beat is not worked as it comes:
   * it waits on the hub's admission (scheduler.ts) at a machine's priority,
   * and a later beat from the same socket that comes before its turn is
   * merged into it (beat-merge.ts), so a hub behind its loop works one beat
   * per machine, not every late one. Order stays the machine's: any other
   * frame from it works the waiting beat first ({@link agentMessage}). A
   * beat whose socket is no longer its machine's by its turn is dropped: the
   * socket after it beats again. It fails as any frame does
   * ({@link agentFrameFailed}).
   */
  const admitBeat = (
    ws: AgentSocket,
    message: MachineEnvelope<"heartbeat">
  ): void => {
    const { machineId } = message;
    const earlier = beatsWaiting.get(machineId);
    beatsWaiting.set(machineId, {
      ws,
      message:
        earlier?.ws.id === ws.id
          ? {
              ...message,
              payload: mergeBeats(earlier.message.payload, message.payload),
            }
          : message,
    });
    lifetime.jobs.want({
      key: beatKey(machineId),
      name: "machine beat",
      priority: "machine",
      run: () => {
        const taken = beatsWaiting.get(machineId);
        beatsWaiting.delete(machineId);
        if (!taken || registry.agent(machineId)?.id !== taken.ws.id) {
          return;
        }
        try {
          doingWithin(machineWork(taken.message), () =>
            heartbeatFromMachine(taken.ws, taken.message)
          );
        } catch (error) {
          agentFrameFailed(taken.ws, taken.message, error);
        }
      },
    });
  };

  /**
   * EVERY MESSAGE ON A MACHINE'S SOCKET, in this order: one that is no
   * envelope is refused; it is parsed once into the message its verb names
   * (core agent-frame.ts `readMachineEnvelope`), for every step after; a
   * connection that does not speak for its machine stops it
   * ({@link speaksForMachine}); a beat's word on whether sessions run there
   * is noted (machine-contact.ts);
   * then one that is no message a machine sends (a verb outside its union,
   * a payload that is no JSON object, a frame of no kind this hub knows) is
   * refused with why, and any other goes to its verb's handler
   * ({@link agentVerbs}), awaited. What any of it throws meets the socket's
   * one error policy ({@link agentFrameFailed}).
   */
  const agentMessage = async (
    ws: AgentSocket,
    message: unknown
  ): Promise<void> => {
    const addressed = addressedOf(message);
    if (!addressed) {
      const fault = envelopeFault(message);
      console.warn(`[hub] agent ${fault}`, message);
      sendToMachine(ws, refusalFrame(message, fault));
      return;
    }
    const read = readMachineEnvelope(addressed);
    if (!speaksForMachine(ws, addressed)) {
      return;
    }
    const envelope = "envelope" in read ? read.envelope : undefined;
    if (envelope?.verb === "register" || envelope?.verb === "heartbeat") {
      heardBinaryUpdate(envelope.machineId, {
        state: envelope.payload.binaryUpdate,
        dropped: envelope.payload.binaryUpdatePhaseDropped,
      });
    }
    doing(machineWork(addressed, envelope));
    if (envelope?.verb === "heartbeat") {
      contact.heard(envelope.machineId, envelope.payload.instances.length > 0);
    }
    if ("fault" in read) {
      console.warn(`[hub] ${read.fault}, from ${addressed.machineId}`);
      sendToMachine(ws, refusalFrame(addressed, read.fault));
      return;
    }
    sayLeftOut(addressed.machineId, read.dropped);
    if (read.envelope.verb === "heartbeat") {
      // What it names running is heard as it comes, before the beat waits
      // its turn: a call waits while its machine names it.
      machineCalls.beatNamed(read.envelope.payload.working);
      admitBeat(ws, read.envelope);
      return;
    }
    // A beat still waiting is worked before what its machine sent after it.
    lifetime.jobs.runNow(beatKey(read.envelope.machineId));
    await handleAgentVerb(ws, read.envelope);
  };

  // ── The dashboard socket ────────────────────────────────────────────────

  /**
   * A message no client sends: a verb no dashboard sends (a machine's, or
   * one no build sends any more, from a page or app still running an older
   * one), or a payload that is not its verb's. The client is named.
   */
  const dashboardMessageFault = (
    ws: DashboardSocket,
    message: Addressed,
    fault: string
  ): void => {
    console.warn(
      `[hub] ${fault}, from ${ws.headers["user-agent"] ?? "a client with no user agent"} at ${ws.headers.origin ?? ws.remoteAddress}`
    );
    sendToClient(ws, refusalFrame(message, fault));
  };

  /**
   * A dashboard's spawn, in this order: a resume by a former id resumes its
   * session by its id now; a start names its harness; one launch at a time
   * ({@link launches}); then the row's key, not the client's (see
   * `enforceRowSessionKey`). Then it starts, from the dashboard.
   */
  const spawnFromDashboard: DashboardVerbs["spawn"] = (ws, message) => {
    if (resumeFormer(ws, message)) {
      return;
    }
    const start = namedSpawn(message.payload);
    if ("refusal" in start) {
      console.warn(spawnWords.refusedLine(start.refusal));
      sendToClient(ws, failure(message, start.refusal));
      return;
    }
    const [known] = message.instanceId
      ? db.getInstancesByIds([message.instanceId])
      : [];
    const why =
      (message.instanceId ? inFlightRefusal(message.instanceId) : undefined) ??
      enforceRowSessionKey(known, start);
    if (why) {
      console.warn(spawnWords.refusedLine(why));
      sendToClient(ws, failure(message, why));
      return;
    }
    // A spawn that names no model runs on the one placement names for it
    // (spawns.ts `placeSpawn`): "no model picked" is the field's
    // absence, never an empty string. Its permission mode is
    // the one rule's (`settleMode`): one the person chose for a
    // harness with modes, refused when omitted, and none for one
    // that has none.
    // What it may start is never the client's to say: only
    // `delegate` makes a leaf, and a leaf stays one whatever brings
    // it back, so its row's word goes to its machine (as `restore`
    // sends it). A relaunch without it gave an OpenCode or pi leaf
    // its spawning tools back while its row stayed a leaf.
    const { model: named, mayStart: _asked, ...rest } = start;
    const spawning: NamedSpawn = {
      ...rest,
      ...(named ? { model: named } : {}),
      ...(known?.mayStart ? { mayStart: known.mayStart } : {}),
    };
    // What its machine says first: pi's own pick in the session's
    // directory, the first model a start that picks none is tried on, and
    // for a new session its folder.
    startReads(message.machineId, spawning, known ? "none" : "fresh")
      .then((reads) => startFromDashboard(ws, message, spawning, reads))
      .catch((error: unknown) => dashboardThrew(ws, message, error));
  };

  /** The app's Stop ({@link stopByPerson}), its receipt a frame on its socket. A page asks it as a request (routes/person-stops.ts). */
  const stopAskedOnSocket: DashboardVerbs["stop"] = (ws, message) => {
    const { instanceId, machineId, payload } = message;
    if (!instanceId) {
      sendToClient(
        ws,
        failure(message, "No session was named. Refresh, then retry.")
      );
      return;
    }
    const requestId =
      message.requestId ?? payload.requestId ?? crypto.randomUUID();
    detach(
      stopByPerson({
        discard: payload.discard === true,
        instanceId,
        machineId,
        requestId,
      }).then((frame) =>
        sendToClient(ws, {
          ...message,
          verb: "frames",
          requestId,
          payload: frame,
        })
      ),
      "stop receipt"
    );
  };

  /**
   * Each verb a dashboard's socket takes, and its handler; a machine's verb
   * is refused here as one no dashboard sends. Every verb has its entry: a
   * new one does not compile until it is handled here.
   */
  const dashboardVerbs: DashboardVerbs = {
    spawn: spawnFromDashboard,
    stop: stopAskedOnSocket,
    control: (ws, message) => relayControl(message, ws),
    // Answered on `control_result` too, so the same requester map routes it.
    fs: (ws, message) => {
      forward(message, ws);
    },
  };

  /** `message` to its verb's handler ({@link dashboardVerbs}). */
  const handleDashboardVerb = <V extends ClientVerb>(
    ws: DashboardSocket,
    message: ClientEnvelope<V>
  ): void => dashboardVerbs[message.verb](ws, message);

  /**
   * EVERY MESSAGE ON A DASHBOARD'S SOCKET, in this order: the Ledger
   * Protocol's own shapes, which are not envelopes, read before the
   * envelope check, which would otherwise log them as junk; one that is no
   * envelope refused; one that is no message a client sends (a verb outside
   * its union, a payload that is not its verb's: core client-envelope.ts)
   * refused with why; then its verb's handler ({@link dashboardVerbs}).
   * What any of it throws is answered by {@link dashboardThrew}.
   */
  /**
   * Why a message is one the hub would record as the person's, by its
   * Ledger command's kind or its envelope's verb (person-acts.ts
   * `PERSON_SOCKET_WORDS`); undefined for any other.
   */
  const personsSocketAct = (message: unknown): string | undefined => {
    if (!isRecord(message)) {
      return;
    }
    const named = message.type === "command" ? message.kind : message.verb;
    return typeof named === "string"
      ? PERSON_SOCKET_WORDS.get(named)
      : undefined;
  };

  const dashboardMessage = (ws: DashboardSocket, message: unknown): void => {
    // A project's browser's socket sends nothing the hub would record as
    // the person's (person-acts.ts `PERSON_SOCKET_WORDS`); the person's own
    // controls are refused where every control goes (relay-control.ts).
    if (browserSockets.has(ws.id)) {
      const refused = personsSocketAct(message);
      if (refused) {
        console.warn(`[hub] an agent's browser: ${refused}`);
        sendToClient(ws, refusalFrame(message, refused));
        return;
      }
    }
    if (streams.handleClientMessage(ws, message)) {
      return;
    }
    const addressed = addressedOf(message);
    if (!addressed) {
      const fault = envelopeFault(message);
      console.warn(`[hub] dashboard ${fault}`, message);
      sendToClient(ws, refusalFrame(message, fault));
      return;
    }
    const read = readClientEnvelope(addressed);
    if ("fault" in read) {
      dashboardMessageFault(ws, addressed, read.fault);
      return;
    }
    handleDashboardVerb(ws, read.envelope);
  };

  /** The one setter of an away machine's headers (machine-reads.ts `nameAwayMachine`). */
  const nameAway = nameAwayMachine(ctx);
  const hubApp = Object.assign(
    // Every body, query and params schema closed (Elysia's
    // `nonAdditionalProperties`): a field a route doesn't take is refused,
    // never dropped. Normalizing dropped it, so a caller on an old shape
    // (setup-send's `{ card }` once the show took `{ at: { card } }`,
    // 5646cadda) was answered as if it had sent nothing. No route declares
    // a response schema, so none is held to one.
    new Elysia({ normalize: false })
      // A request with a field its route doesn't take: a 422 naming each
      // (unknown-fields.ts), before any plugin's or route's own error
      // words, which would say only that the shape was wrong.
      .onError("global", ({ error, set }) => {
        // A machine's cause thrown from deep in a step: Elysia answers the
        // problem it holds (machine-answers.ts `MachineProblem`), and its
        // machine, when away, is named on it by the one setter a returned
        // answer meets below. Returning it here would add it to every
        // route's answers.
        if (error instanceof MachineProblem) {
          nameAway({ responseValue: error.value(), set });
          return;
        }
        const unknown = unknownFieldsOf(error);
        return unknown
          ? problem(422, {
              code: "unknown-fields",
              detail: hubFailureWords.unknownFields(unknown.on, unknown.fields),
            })
          : undefined;
      })
      // Every answer the hub sends, its text compressed for the client that
      // asked (core compress-answer.ts): the phone and the machines reach
      // the hub here, and the dashboard's server asks it for none. And each
      // says the hub gave it, on which wire (hub-wire.ts), whatever answered:
      // a route, a refusal before one, a throw, a path no route has. A
      // socket's upgrade answers nothing.
      .wrap((fetch) => async (request: Request, ...rest: unknown[]) => {
        const answer: Response | undefined = await fetch(request, ...rest);
        return answer
          ? onOurWire(await compressAnswer(request, answer))
          : answer;
      })
      // No page of another origin calls the hub with the browser's cookies:
      // a previewed app on its own port of this host least of all. The
      // preview server's relay of a preview origin's page is let by: it
      // carries that page's own Origin, never the hub's, and its token on
      // loopback is its credential (preview-control.ts `fromPreviewServer`).
      .onRequest(({ request, server }) => {
        // The work the hub started last, for its loop's watch (hub-loop.ts).
        doing(`${request.method} ${new URL(request.url).pathname}`);
        if (fromPreviewServer(request, server)) {
          return;
        }
        const refused = crossSiteRefusal(
          request.method,
          (name) => request.headers.get(name),
          new URL(request.url).origin
        );
        if (refused) {
          console.warn(
            `[hub] refused ${refused} to ${request.method} ${new URL(request.url).pathname}`
          );
          return problem(403, {
            code: "hub-answers-own-dashboard",
            detail:
              "The hub answers its own dashboard only: this request came from another page.",
          });
        }
      })
      // ADMISSION: a request carries its deadline, its signal, which aborts
      // once its asker goes (a closed connection, a newer keystroke). One
      // whose asker went while it waited for the hub's turn (a loop behind
      // runs requests seconds late) is not worked: its answer would go to
      // no one. Heavy work further in checks the same signal before it
      // starts (find.ts, routes/find.ts).
      .onRequest(({ request }) => {
        if (request.signal.aborted) {
          return problem(503, {
            code: "asker-gone",
            detail: hubFailureWords.askerGone,
          });
        }
      })
      // Who is calling, and whether they may (hub-auth.ts): every route is
      // the person's unless it is listed for sessions, machines or anyone.
      // A socket's upgrade passes here too.
      .onRequest(({ request, server, set }) =>
        hubAuth.gate(request, addressOf(server, request), set)
      )
      // Each route's body cap, met before a request is routed or its body
      // read (body-limits.ts).
      .onRequest(async ({ request }) => await bodyLimitRefusal(request))
      // A machine that is away named on whatever answer says so, however
      // deep it was made (machine-answers.ts `awayProblem`): its headers'
      // one setter, before every route.
      .mapResponse("global", nameAway)
      .use(
        previewControlRoutes(previewLink, {
          documents: artifactDocuments,
          listeners: previewListeners,
          origin: artifactListener,
          pageKeys: db.hubAuth.pageKeys,
          passes: db.previewPasses,
          previews: db.previews,
          reach: (key) => {
            const origin = originOfKey(key);
            const row =
              origin === null ? undefined : db.artifacts.byOrigin(origin);
            return row && servedByMachine(row)
              ? previewService.reach(row)
              : undefined;
          },
          // The workspace a machine said is gone, as the person opens what
          // it served: cut again at its last version (design-revive.ts).
          revive: (key) => {
            const origin = originOfKey(key);
            const row =
              origin === null ? undefined : db.artifacts.byOrigin(origin);
            return row && servedByMachine(row) ? reviveServed(row) : undefined;
          },
          built: async (id, stories) => {
            await builtForOpen(id);
            await stageBuilds.current(id, stories);
          },
          serving: previewService.serving,
          unreachable: (key, upstream) =>
            previewService.unreachable(key, upstream),
        })
      )
      .use(
        previewRoutes({
          callerOfSocket: (headers) =>
            hubAuth.classify(
              (name) => headers[name],
              "GET",
              "/ws/artifact",
              null
            ),
          holdSocket: hubAuth.holdSocket,
          releaseSocket: hubAuth.releaseSocket,
          askerOf: (request) => {
            const caller = hubAuth.callerOf(request, null);
            return caller.kind === "owner"
              ? { deviceId: caller.device?.id ?? null, page: caller.key }
              : { deviceId: null, page: null };
          },
          keyringOf: hubAuth.keyringOf,
          takeWrites: (id, writes, keyring) =>
            takeSentWrites(artifactDocs, id, writes, keyring),
          hasInstance: (id) => db.getInstancesByIds([id]).length > 0,
          hasProject: (id) => db.project(id) !== undefined,
          artifactAddress,
          // As the first of the sessions that drive the browser which may read
          // it: the one that holds it, then the last at work.
          agentsPage: async (id, { key, machineId }) => {
            const owner = db.artifacts.get(id)?.instanceId;
            const drivers = db
              .liveInstancesOn(machineId)
              .filter((one) => browsers.keyOf(one) === key)
              .toSorted(
                (a, b) =>
                  Number(b.id === owner) - Number(a.id === owner) ||
                  b.updatedAt.getTime() - a.updatedAt.getTime()
              );
            let refused: AnyProblem = problem(404, {
              code: "no-session-drives-browser",
              detail: "No session drives this browser now.",
            });
            for (const { id: driver } of drivers) {
              const page = await artifacts.browse(driver, id);
              if (!isProblem(page)) {
                return page;
              }
              refused = page;
            }
            return refused;
          },
          panelSees: (instanceId, artifactId) =>
            artifacts.panelSees(instanceId, artifactId),
          listener: artifactListener,
          listeners: previewListeners,
          passes: db.previewPasses,
          portNames: () => {
            const host = new URL(dashboardUrl(registry)).hostname;
            return isIP(host.replace(IPV6_BRACKETS, ""))
              ? null
              : { patterns: [host], sample: host };
          },
          republish: republishPreviews,
          unsentOrigins,
        })
      )
      // Every route's large JSON answer is written as it is sent.
      .mapResponse("global", streamLargeJson)
      // The route plugins, in one `.use` of a list: each chained `.use` nests
      // the app's type one level deeper, and a chain of all of them runs past
      // TypeScript's instantiation depth (TS2589). A list is folded by
      // Elysia's tail-recursive MergeElysiaInstances, which TypeScript lets
      // run far deeper. Elysia uses them one by one, in this order, as it
      // would chained (elysiajs.com/patterns/typescript).
      .use([
        websocket(),
        hubAuth.routes(),
        dashboardErrorsRoutes(),
        delegateTypesRoutes(ctx),
        projectDelegateTypesRoutes(projectTypes, (id) =>
          db.listProjects().some((project) => project.id === id)
        ),
        browserRoutes(browsers, keptSignIns),
        browserStreamRoutes(browserStream),
        relayJourneyRoutes(relayJourney, relayAsker, (request, server) =>
          addressOf(server, request)
        ),
        projectFolderRoutes(
          (id) => db.listProjects().some((project) => project.id === id),
          (id) => {
            tasks.touched(id);
            decisionsChanged(id);
          }
        ),
        decidesRoutes({
          db: db.decides,
          types: delegateTypes,
          trashType: (name) =>
            db.trash.put({ kind: "delegateType", key: name }, Date.now()),
          project: (id) => db.project(id),
          projects: () => db.listProjects(),
          rulesChanged: decidesRulesChanged,
          harnesses: harnessOffers,
          skills: () =>
            db
              .listSkills()
              .filter(
                (skill) => skill.enabled && !skill.projectId && !skill.areaId
              )
              .map((skill) => ({ id: skill.name, note: skill.source })),
          spend: (instances, since) => db.decides.spend(instances, since),
          cawRecord: (projectId, since) => ({
            ...db.cawThreads(projectId),
            spendUsd: db.cawSpentSince(projectId, since.getTime()),
          }),
          live: (id) => {
            const state = db.workItem(id)?.state;
            return state === "starting" || state === "running";
          },
          waitingUnder: (kind) => artifacts.waitingUnder(kind),
          reviewStage: async (projectId) => {
            const stages = await tasks.stages(projectId);
            return stages instanceof ElysiaStatus
              ? null
              : (stages.stages.find((stage) => stage.kind === "you")?.name ??
                  null);
          },
          refile: async (artifactId, program, cards, from, to) => {
            const row = db.artifacts.get(artifactId);
            const owner = row?.madeBy ?? row?.instanceId;
            const statements = refiledStatements(program, cards, from, to);
            if (!(owner && statements)) {
              return false;
            }
            try {
              const revised = await artifacts.revise(
                owner,
                artifactId,
                statements
              );
              if (revised instanceof ElysiaStatus) {
                console.warn(
                  `[decides] ${artifactId}: its cards did not move to ${to}: ${revised.response.detail}`
                );
                return false;
              }
              return true;
            } catch (error) {
              console.warn(
                `[decides] ${artifactId}: its cards did not move to ${to}: ${error instanceof Error ? error.message : String(error)}`
              );
              return false;
            }
          },
        }),
        taskRoutes(tasks),
        artifactRoutes(artifacts, blockPicks),
        decisionRoutes(decisions, hubAuth.keyringOf),
        pushRoutes(db, push),
        notificationRoutes(db, notifications),
        // The hub as a git remote and LFS server, for fleet machines and
        // sessions only (git-remote.ts).
        gitRemoteRoutes({
          root: GIT_ROOT,
          lfsRoot: LFS_ROOT,
          lifetime,
          projectExists: (projectId) => db.project(projectId) !== undefined,
          authenticate: (authorization) =>
            basicCaller(
              authorization,
              machineCredentials,
              (credential) =>
                identities.resolve(`Bearer ${credential}`)?.instanceId
            ),
        }),
        faviconRoutes(lifetime),
        appleDiagnosticsRoutes(),
        projectOfferRoutes(projectOffers),
        designOfferRoutes(designOffers, YOU_ACTOR),
        offersWaitingRoutes(offersWaiting, placeQuestion),
        outsiderRoutes(outsiders),
        startRoutes,
        planRoutes(plans),
        planChangeRoutes(changesOfPlans),
        dispatchRoutes(dispatcher),
        cawRoutes(caw),
        triggerSettingsRoutes(triggerSettings),
        phoneRequestRoutes(jevTasks),
        routineRoutes(routines),
        connectionRoutes(connections),
        trackerRoutes(trackers),
        ingressRoutes(eventRoutes),
        relayRoutes(relays),
        actionRoutes(actions),
        caps.routes(),
        projectAreas.routes(),
        sessionLimitRoutes(db),
        viewRoutes(views, blocks),
        blockRoutes(blocks),
        noticesSeen.routes,
        comingInRoutes,
        binaryUpdates.routes,
      ])
      .ws("/ws", {
        // An agent on this build sends parts of at most 4 MiB
        // (`@cawco/core/wire`), joined in `guardedAgentMessage`; one on the
        // build before sends each message whole, a transcript read tens of
        // MB, until it updates through this very socket. So a frame is taken
        // up to the largest message the wire carries. Bun has one WebSocket
        // config per server, so both routes name the same limit.
        maxPayloadLength: WIRE_MESSAGE_LIMIT_BYTES,
        open(handed) {
          openLine(handed, "machine");
          const ws = machineSocket(handed);
          // The first frame on every connection: the nonce its register
          // answers with its key's proof (hub-auth.ts).
          const nonce = randomBytes(24).toString("base64url");
          machineNonces.set(ws.id, nonce);
          sendToMachine(ws, {
            verb: "admission",
            machineId: "",
            payload: { kind: "challenge", nonce, hubId: hubId() },
          } satisfies HubEnvelope<"admission">);
        },
        drain(ws) {
          drainLine(ws);
        },
        // The agent's ping, each 15 s (agent daemon.ts, the link's
        // deadline): word from its machine that waits behind no message
        // (machine-contact.ts). Bun answers it with a pong either way.
        ping(ws) {
          wordFrom(machineSocket(ws));
        },
        message: guardedAgentMessage(agentMessage),
        close(ws) {
          closeLine(ws);
          machineNonces.delete(ws.id);
          const claimed =
            socketMachines.get(ws.id) ?? waitingSockets.get(ws.id);
          socketMachines.delete(ws.id);
          waitingSockets.delete(ws.id);
          if (claimed) {
            hubAuth.released(claimed, ws.id);
          }
          // Calls waiting on it are held as it leaves (registry
          // `onAgentLeft`), here or at the register that replaced it,
          // whichever came first, and go again on its next register.
          const machineId = registry.dropAgent(ws.id);
          if (!machineId) {
            return;
          }
          // One the hub ended for its silence was gone from its last word.
          const lastThere = contact.quietSince(machineId) ?? Date.now();
          promptsUnsaid(machineId);
          // Sends to it wait for its next register, within its window: one
          // that went while installing an update has the update's trial too.
          hubStep({
            kind: "agent-close",
            machineId,
            updating: binaryUpdateStates.get(machineId)?.phase === "installing",
            now: lastThere,
          });
          // A summariser's turn cannot end where nobody hears it: its
          // continuation waits for the machine's next register instead.
          for (const waiter of turnWaiters.values()) {
            if (waiter.machineId === machineId) {
              waiter.reject(awayError(machineId));
            }
          }
          // A preview outlives its machine's socket, without an upstream,
          // until the register that brings the machine back points it at a
          // listener again or a request starts one. Every surface showing
          // what it serves draws its machine away, from the hub's word.
          previewService.machineGone(machineId);
          previewsOnMachineMoved(machineId);
          // The install may well still be running out there, but its reply can no
          // longer arrive on this socket — and the register that follows carries
          // the machine's own account of what landed.
          for (const [requestId, install] of pendingInstalls) {
            if (install.machineId === machineId) {
              pendingInstalls.delete(requestId);
            }
          }
          fleetSyncs.gone(machineId);
          db.markAgentOffline(machineId, new Date(lastThere));
          // Its update state was true of a connection that has just ended.
          binaryUpdateStates.delete(machineId);
          machineCustody.delete(machineId);
          lifecycle.disconnect(machineId);
          // A forget waiting on its stops: they are owed to its next register.
          projectStops.machineGone(machineId);
          // The project conversations it ran are gone with it.
          caw.machineGone(machineId);
          db.reconcileInstances(machineId, []);
        },
      })
      // A presented artifact's stage follows its session here
      // (artifact-session.ts).
      .ws(`${ARTIFACT_SESSION_PATH}:artifact`, {
        perMessageDeflate: true,
        maxPayloadLength: WIRE_MESSAGE_LIMIT_BYTES,
        drain(ws) {
          drainLine(ws);
        },
        open: guardedOpen((handed) => {
          openLine(handed, "client");
          const ws = clientSocket(handed);
          const { artifact } = ws.params;
          // The person's alone, read here rather than at the gate (hub-auth.ts
          // lets this upgrade through): a browser cannot read the answer to a
          // refused upgrade, only a close's code and reason, so the tab is
          // told on the socket why it is refused, and opens none again.
          const caller = hubAuth.classify(
            (name) => ws.headers[name],
            "GET",
            `${ARTIFACT_SESSION_PATH}${artifact}`,
            socketAddress(ws)
          );
          // The person's, or an agent's browser (an agent of its project).
          const agent = caller.kind === "browser" && caller.pass !== null;
          if (!(caller.kind === "owner" || agent)) {
            ws.close(ARTIFACT_SESSION_REFUSED.unpaired, PAIRING_REQUIRED);
            return;
          }
          // The session the tab follows, found here and named in each frame:
          // the tab opens this socket at once, with no read of its own first.
          const instance = tabSessionOf(artifact);
          if (instance === undefined) {
            ws.close(ARTIFACT_SESSION_REFUSED.gone, ARTIFACT_GONE);
            return;
          }
          artifactTabs.set(ws.id, artifact);
          if (caller.kind === "owner") {
            hubAuth.holdSocket(ws.id, caller, () => reopenArtifactTab(ws));
          }
          // A presented artifact's stage frames its preview from this origin; a
          // tab the preview listener relayed names none (`dashboardOriginOf`),
          // nor does an agent's browser: what may frame a preview is the
          // person's dashboards' to say.
          if (!agent) {
            noteParent(dashboardOriginOf(ws.headers));
          }
          // The person's own material is not sent to an agent's browser, nor
          // is it heard for the person's own acts (`personsSocketAct`).
          if (agent) {
            limitLine(ws, notPersonsOwn);
            browserSockets.add(ws.id);
          }
          artifactSessions.open(ws, instance, artifact);
        }),
        message: guardedDashboardMessage((ws, message) => {
          // A socket refused at its open is closing: it is answered nothing.
          if (!artifactTabs.has(ws.id)) {
            return;
          }
          // Answered at once: a tab that hears nothing within its deadline
          // calls the socket dead and opens another.
          if (isRecord(message) && message.type === "heartbeat") {
            sendToClient(ws, { type: "heartbeat" } satisfies StreamHeartbeat);
            return;
          }
          // A page's place picker browsing a machine's folders; the reply
          // comes back to this socket as it does to a dashboard's.
          const refused = browserSockets.has(ws.id)
            ? personsSocketAct(message)
            : undefined;
          if (refused) {
            sendToClient(ws, refusalFrame(message, refused));
            return;
          }
          // The person's pick on a question on the tab's artifact's elements.
          if (
            isRecord(message) &&
            message.type === ARTIFACT_ANSWER &&
            !browserSockets.has(ws.id)
          ) {
            answerFromTab(ws, artifactTabs.get(ws.id), message);
            return;
          }
          const addressed = addressedOf(message);
          const read = addressed && readClientEnvelope(addressed);
          if (read && "envelope" in read && read.envelope.verb === "fs") {
            forward(read.envelope, ws);
            return;
          }
          const fault =
            "an artifact's session socket takes heartbeat and fs alone";
          console.warn(`[hub] ${fault}`, message);
          sendToClient(ws, refusalFrame(message, fault));
        }),
        close(handed) {
          const ws = clientSocket(handed);
          closeLine(ws);
          artifactTabs.delete(ws.id);
          hubAuth.releaseSocket(ws.id);
          browserSockets.delete(ws.id);
          artifactSessions.close(ws);
        },
      })
      .ws("/ws/dashboard", {
        // Offered to the browser; every frame to a dashboard then goes out
        // with the flag Bun compresses on (`openLine(ws, "client")`).
        perMessageDeflate: true,
        // The same limit as the agent route: Bun's config is server-wide.
        maxPayloadLength: WIRE_MESSAGE_LIMIT_BYTES,
        drain(ws) {
          drainLine(ws);
        },
        open: guardedOpen((handed) => {
          // Before anything is sent to it: every frame goes through its line.
          openLine(handed, "client");
          const ws = clientSocket(handed);
          // The person's (the gate refused anyone else at the upgrade; read
          // again here, so nothing else ever holds one), or a project's
          // browser an agent drives, which reads the board and sends
          // nothing. It is held by the person's device and its page's key,
          // so either's end closes it.
          const caller = hubAuth.classify(
            (name) => ws.headers[name],
            "GET",
            "/ws/dashboard",
            socketAddress(ws)
          );
          if (caller.kind === "browser" && caller.pass) {
            // An agent of its project: sent everything but the person's own
            // material (person-acts.ts `notPersonsOwn`), from before its
            // first frame; heard for all but what the hub would record as
            // the person's (`dashboardMessage`). Its page's origin is
            // recorded nowhere: the hub's links and previews' framing are
            // the person's dashboards' alone.
            limitLine(ws, notPersonsOwn);
            browserSockets.add(ws.id);
            greetDashboard(
              ws,
              false,
              readBoardHeld(ws.query[BOARD_HELD_PARAM])
            );
            registry.addDashboard(ws, false);
            return;
          }
          if (caller.kind !== "owner") {
            ws.close(4401, PAIRING_REQUIRED);
            return;
          }
          hubAuth.holdSocket(ws.id, caller, () =>
            ws.close(4401, PAIRING_REQUIRED)
          );
          if (hubAuth.mode() === "pairing") {
            sendToClient(ws, {
              verb: "frames",
              machineId: "hub",
              payload: hubAuth.frame(),
            } satisfies HubEnvelope<"frames">);
          }
          // A page names the wire it was built for (WIRE_PROTOCOL, 6). One
          // that names none was built before pages did: a browser sends
          // `Origin` on every socket it opens, and the clients that are not
          // pages (the Apple app, scripts) send none and read this wire.
          const named = Number(ws.query.protocol);
          const page = pageOrigin(ws.headers);
          noteDashboardClient(
            ws,
            page,
            caller.device,
            ws.headers["user-agent"]
          );
          const older = Number.isFinite(named)
            ? named < WIRE_PROTOCOL
            : Boolean(page);
          if (older) {
            console.warn(
              `[hub] dashboard page at ${page ?? ws.remoteAddress} is on wire ${Number.isFinite(named) ? named : "4 or older"}, this hub on ${WIRE_PROTOCOL}: it is sent the board whole once, which reloads it, and no move after`
            );
          }
          // The one moment the hub learns a URL that reaches its own dashboard:
          // this browser just used one. See `dashboardUrl` in dashboard-url.ts.
          // A dashboard served as a preview reached it at the address the
          // preview listener gave its server, never one of the hub's
          // (`dashboardOriginOf`): it is recorded as neither.
          const reachedAt = dashboardOriginOf(ws.headers);
          registry.noteDashboardOrigin(reachedAt);
          // Its previews may be framed from it, and from no other origin.
          noteParent(reachedAt);
          // The board, then the browsers: the FIRST messages every dashboard
          // receives, unconditionally.
          greetDashboard(ws, older, readBoardHeld(ws.query[BOARD_HELD_PARAM]));
          // It hears the board's moves only after its first frame: a move
          // the greeting itself took is in that frame already.
          registry.addDashboard(ws, older);
          // A reconnected dashboard earns the current sign-in state again.
          // The snapshot follows startup discovery on this socket.
          detach(
            mcpReady.then(async () => {
              await fleetMcp.ready();
              if (ws.readyState !== 1) {
                return;
              }
              sendToClient(ws, {
                verb: "frames",
                machineId: "",
                payload: {
                  kind: "fleet_mcp",
                  servers: db.fleetConfig().mcp.map(maskMcpServer),
                },
              } satisfies HubEnvelope<"frames">);
            }),
            "fleet snapshot"
          );
        }),
        message: guardedDashboardMessage(dashboardMessage),
        close(handed) {
          const ws = clientSocket(handed);
          closeLine(ws);
          hubAuth.releaseSocket(ws.id);
          dashboardClients.delete(ws.id);
          browserSockets.delete(ws.id);
          registry.dropDashboard(ws);
          // Follows nothing, awaits nothing: a stream subscription and a command
          // ack both die with the socket that asked for them.
          streams.dropSocket(ws.id);
        },
      })
      .use([hubRoutes]),
    {
      previews: previewListeners,
      profiler,
      /**
       * The serving hub's work begun once it listens, each step on a turn of
       * its own (boot.ts `runBootSteps`); settles when every step has begun.
       */
      startWork: async () => {
        await runBootSteps(boot.steps);
        running = true;
      },
      keyAtStart,
      tailnet: tailnetHttps,
      // Routines made before routines were tasks, filed (routine-carry.ts):
      // the boot's own pass, and a check's on a copy of a hub's database.
      routinesCarried,
    }
  );
  // Each method and path registered once (routes-once.ts).
  routesOnce(hubApp.routes);
  return hubApp;
};
