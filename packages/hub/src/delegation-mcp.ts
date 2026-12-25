import { createHash } from "node:crypto";
import { unwatchFile, watchFile } from "node:fs";
import { isAdminWrite, PROJECT_SETTINGS } from "@cawco/core/asks";
import type { Kind } from "@cawco/core/decides";
import {
  ANY_TYPE,
  type DelegateType,
  parseConnectionTool,
  startsAny,
} from "@cawco/core/delegate-types";
import { HARNESS_PLUGINS } from "@cawco/core/harness/kinds";
import { GETTING_STORES, LONG_CALLS } from "@cawco/core/long-calls";
import { syncSection } from "@cawco/core/loop-watch";
import type { ReplyOwed } from "@cawco/core/no-reply";
import type { InstanceRow } from "@cawco/core/protocol";
import { type VerifiedCheck, verifiedCheckOf } from "@cawco/core/triggers";
import { USABILITY_FEEDBACK_TOOL } from "@cawco/core/words/usability-feedback";
import type { TypeChoice } from "@cawco/core/words/work";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  CallToolRequestSchema,
  type CallToolResult,
  CancelledNotificationSchema,
  ListToolsRequestSchema,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { Effect, Schedule } from "effect";
import { ElysiaStatus } from "elysia";
import { problemResponse } from "elysia/error";
import {
  ACCOUNT_DEFINITIONS,
  ACCOUNT_TOOLS,
  type AccountTools,
} from "./account-tools";
import { ACTION_DEFINITIONS, ACTION_TOOLS, type Actions } from "./actions";
import type { AdminCalls } from "./admin-calls";
import { adminTools, answeredWithoutAsking } from "./admin-tools";
import type { Artifacts } from "./artifacts/service";
import { ASK_TOOLS, type Asks } from "./asks";
import {
  BROWSER_DEFINITIONS,
  BROWSER_TOOLS,
  type BrowserAsks,
} from "./browser-tools";
import { createCallCuts, type Started, whenCut } from "./call-cuts";
import { type CallKeys, CLAUDE_CALL_META, mcpCallKey } from "./call-keys";
import { CAW_DEFINITIONS, type Caw } from "./caw";
import {
  CONNECT_DEFINITIONS,
  CONNECT_TOOLS,
  type ConnectAsks,
} from "./connect-asks";
import type { Connections } from "./connections";
import {
  type Fleet,
  type ForkOrigin,
  type HandoffDeps,
  handoffActions,
  type ItemEnd,
} from "./delegation-actions";
import type { DelegationSends, SessionEmitted } from "./delegation-sends";
import {
  handoffInstructions,
  handoffTools,
  type Listable,
  listDelegateTypesTool,
  loadsUpfront,
  type ToolView,
  type UpfrontFor,
} from "./delegation-tools";
import type {
  DelegateList,
  DelegateListQuery,
  DelegatePeek,
} from "./delegation-tree";
import type { Dispatcher } from "./dispatch";
import {
  type EventRoutes,
  INGRESS_DEFINITIONS,
  INGRESS_TOOLS,
} from "./event-routes";
import { type FleetWatch, TRIAGE_DEFINITIONS } from "./fleet-watch";
import {
  ACCEPTANCE_VERDICT,
  type createHubTools,
  DESIGN_VERDICT,
  HUB_DEFINITIONS,
  HUB_TOOLS,
} from "./hub-tools";
import type { HubLifetimeShape } from "./lifetime";
import { bindTool, type ToolDefinition, withoutRefusalCode } from "./mcp-tool";
import { MEMORY_DEFINITIONS, MEMORY_TOOLS, type Memory } from "./memory";
import {
  mayMakeProject,
  PROJECT_FROM_SESSION,
  type ProjectOffers,
  projectFromSessionTool,
} from "./project-offers";
import {
  type ProjectSettings,
  projectSettingsListed,
} from "./project-settings";
import { type ReachCalls, reachFor } from "./reach-calls";
import { RELAY_DEFINITIONS, RELAY_TOOLS, type Relay } from "./relay";
import { admitToolCall } from "./restart-holds";
import {
  allows,
  CAW_TOOLS,
  changesAnyTask,
  makesRoutines,
  memoryRoleOf,
  refusal,
  roleOf,
  TRIAGE_TOOLS,
} from "./roles";
import type { SessionCalls } from "./session-calls";
import { TASK_TOOLS, type TaskToolContext, taskTools } from "./task-tools";
import type { Tasks } from "./tasks";
import {
  feedbackDefinition,
  type UsabilityFeedback,
} from "./usability-feedback";
import type { WorkItemCalls } from "./work-item-calls";

type ToolFactory = typeof handoffTools;
type CawTool = ReturnType<Caw["tools"]>[number];
type IngressTool = ReturnType<EventRoutes["tools"]>[number];
type ActionTool = ReturnType<Actions["tools"]>[number];
type RelayTool = ReturnType<Relay["tools"]>[number];
type MemoryTool = ReturnType<Memory["tools"]>[number];
type TriageTool = ReturnType<FleetWatch["tools"]>[number];
/** One of the hub's own session tools (hub-tools.ts). */
type HubTool = ReturnType<ReturnType<typeof createHubTools>>[number];
type BrowserTool = ReturnType<BrowserAsks["tools"]>[number];
type ConnectTool = ReturnType<ConnectAsks["tools"]>[number];
type AskTool = ReturnType<Asks["tools"]>[number];
type AccountTool = ReturnType<AccountTools["tools"]>[number];

/** A tool of a project's own groups: ingress, approved actions, relays, memory. */
type ProjectTool = IngressTool | ActionTool | RelayTool | MemoryTool;

/** What `tools/list` answers one listing, and its hash (db `toolListing`). */
interface Listing {
  hash: string;
  tools: ReturnType<ReturnType<typeof listedFor>>[];
}

/** What a session's parent is, as its listing reads it: none, a check's (which check), or a session's. */
const parentKind = (
  parentInstanceId: string | null | undefined
): "none" | "session" | `verifier:${VerifiedCheck}` => {
  if (!parentInstanceId) {
    return "none";
  }
  const check = verifiedCheckOf(parentInstanceId);
  return check ? `verifier:${check}` : "session";
};

/** What a view's tools are built by: every field of {@link ToolView}. */
const viewKey = (view: ToolView): string =>
  JSON.stringify([
    view.harness,
    view.mayStart,
    view.lands ?? null,
    view.workItem ?? false,
    view.types.map((type) => [
      type.name,
      type.model,
      type.effort ?? null,
      type.description,
    ]),
  ]);

/** The listing every unbound connection shares: OpenCode's discovery, the superset. */
const SHARED_DISCOVERY = "shared-discovery";

/** What a session credential a call names reads as once it is replaced. */
const REDACTED_CREDENTIAL = "[cawco credential]";

/**
 * A token with a session credential's shape (32 random bytes, base64url:
 * session-identity.ts), standing on its own in the text around it.
 */
const CREDENTIAL_TOKEN =
  /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/gu;

/**
 * Where Claude Code names a call's tool_use id in `tools/call`'s `_meta`
 * (`"_meta": {"claudecode/toolUseId": "toolu_…", "progressToken": 14}`,
 * github.com/modelcontextprotocol/python-sdk/issues/2579).
 */
const TOOL_USE_META = CLAUDE_CALL_META;

/** How often a long tool call says it is still under way, in seconds. */
const PROGRESS_S = 15;

declare const __CAWCO_RELEASE__: boolean | undefined;

/** The role-bound groups that load upfront for `row` ({@link loadsUpfront}); none for discovery, which has no session. */
const upfrontFor = (row: InstanceRow | undefined): UpfrontFor => ({
  searcher: row !== undefined && memoryRoleOf(row) === "orchestrator",
  filesTasks: row !== undefined && allows(row, "task_link"),
});

/**
 * The mark a tool that loads upfront carries in its `_meta`: each harness's
 * own key (core descriptor `mcpAlwaysLoadKey`), every one set, as each
 * client reads its own and no other.
 */
const ALWAYS_LOAD_META: Readonly<Record<string, true>> = Object.fromEntries(
  HARNESS_PLUGINS.flatMap(({ mcpAlwaysLoadKey }) =>
    mcpAlwaysLoadKey ? [[mcpAlwaysLoadKey, true] as const] : []
  )
);

/**
 * A tool as `tools/list` answers it to `row`. One that loads upfront for it
 * ({@link loadsUpfront}) carries every harness's always-load mark
 * ({@link ALWAYS_LOAD_META}). The server's config sets no `alwaysLoad`
 * (agent delegation.ts), so every other tool stays deferred.
 */
export const listedFor =
  (row: InstanceRow | undefined) =>
  ({
    name,
    description,
    inputSchema,
    ...entry
  }: {
    description: string;
    inputSchema: Record<string, unknown>;
    name: string;
  }) => {
    // MCP lists a tool's input as an object schema; every schema listed here is one (zod's z.object, or a connection's own listing).
    const objectSchema: Tool["inputSchema"] = {
      ...inputSchema,
      type: "object",
    };
    return {
      name,
      description,
      inputSchema: objectSchema,
      ...("annotations" in entry ? { annotations: entry.annotations } : {}),
      ...(loadsUpfront(name, upfrontFor(row))
        ? { _meta: ALWAYS_LOAD_META }
        : {}),
    };
  };

/**
 * `response` with its `body` relayed as it is read, `ended` run once it
 * ends, fails or is cancelled.
 */
const endingWith = (
  response: Response,
  body: ReadableStream<Uint8Array>,
  ended: () => Promise<void>
): Response => {
  const reader = body.getReader();
  return new Response(
    new ReadableStream({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            controller.close();
            await ended();
          } else {
            controller.enqueue(value);
          }
        } catch (error) {
          controller.error(error);
          await ended();
        }
      },
      async cancel(reason) {
        await reader.cancel(reason);
        await ended();
      },
    }),
    { status: response.status, headers: response.headers }
  );
};

/**
 * Tools that act on the caller's project: a session in none is never listed
 * them, as a leaf is never listed the spawning tools. `todo_write` stays: its
 * plan scope is the session's own; so does `task_create`, which files a task
 * or routine of a session in no project in the Fleet project (§5.1).
 */
const PROJECT_ONLY: ReadonlySet<string> = new Set([
  ...[...TASK_TOOLS].filter(
    (name) => name !== "todo_write" && name !== "task_create"
  ),
  ...INGRESS_TOOLS,
  ...ACTION_TOOLS,
  ...RELAY_TOOLS,
  ...MEMORY_TOOLS,
  ...CAW_TOOLS,
  PROJECT_SETTINGS,
  "artifact_promote",
  "design_write",
]);

/**
 * What listing `actor`'s tools reads of it ({@link ToolView}), the item's end
 * it lands at being `lands` and the delegate types its calls resolve against
 * being `types`. With no session, OpenCode's shared discovery: every tool a
 * session may be listed.
 */
export const toolViewOf = (
  actor: InstanceRow | undefined,
  lands: ItemEnd | undefined,
  types: readonly TypeChoice[]
): ToolView => ({
  // A connection with no session is OpenCode's shared discovery
  // ({@link requestBinding}).
  harness: actor?.harness ?? "opencode",
  // Shared discovery lists every tool a session may be listed, a spawning
  // one included; a session's own list is its row's.
  mayStart: actor ? actor.mayStart : [ANY_TYPE],
  lands,
  workItem: !actor || !!actor.workItemId,
  types: types.map(({ name, model, effort, description }) => ({
    name,
    model,
    description,
    ...(effort ? { effort } : {}),
  })),
});

/** The names of the fleet watch's tools, which a session is listed while the watch runs. */
const TRIAGE_NAMES: ReadonlySet<string> = new Set(TRIAGE_TOOLS);

/**
 * Each group of tools a module defines, by the names the hub routes to it: a
 * call goes to the group whose names hold it, so a tool a group lists and its
 * names leave out is listed to a session and refused at its call
 * ({@link unroutedTools}, `roles:check`).
 */
const GROUPS_DEFINED: readonly (readonly [
  ReadonlySet<string>,
  readonly { name: string }[],
])[] = [
  [new Set(CAW_TOOLS), CAW_DEFINITIONS],
  [TRIAGE_NAMES, TRIAGE_DEFINITIONS],
  [BROWSER_TOOLS, BROWSER_DEFINITIONS],
  [CONNECT_TOOLS, CONNECT_DEFINITIONS],
  [HUB_TOOLS, HUB_DEFINITIONS],
  [MEMORY_TOOLS, MEMORY_DEFINITIONS],
  [RELAY_TOOLS, RELAY_DEFINITIONS],
  [INGRESS_TOOLS, INGRESS_DEFINITIONS],
  [ACTION_TOOLS, ACTION_DEFINITIONS],
  [ACCOUNT_TOOLS, ACCOUNT_DEFINITIONS],
];

/**
 * The tools a group lists whose names route elsewhere: each would be listed to
 * a session and refused at its call as unavailable (caw.ts's `project_name`
 * and `view_guide`, missing from roles.ts's list). Empty when every group's
 * tools reach it; `roles:check` fails otherwise.
 */
export const unroutedTools = (): string[] => [
  ...GROUPS_DEFINED.flatMap(([names, listed]) =>
    listed.map((tool) => tool.name).filter((name) => !names.has(name))
  ),
  ...taskTools(undefined)
    .map((tool) => tool.name)
    .filter((name) => !TASK_TOOLS.has(name)),
];

/**
 * The names the hub routes to a group that no tool of the group defines: each
 * has a handler no session is ever listed, so none can call it (`orchestrate`,
 * until 2026-12-23). Empty when every routed name is listed; `roles:check`
 * fails otherwise.
 */
export const unlistedTools = (): string[] =>
  [...GROUPS_DEFINED, [TASK_TOOLS, taskTools(undefined)] as const].flatMap(
    ([names, listed]) => {
      const defined = new Set(listed.map((tool) => tool.name));
      return [...names].filter((name) => !defined.has(name));
    }
  );

/**
 * Every tool a session may be listed, before its role and its scope narrow it
 * ({@link listedTools}): the hand-off tools in `view`'s harness's words, the
 * admin tools, and each module's own tools as their definitions alone, which
 * need nothing the module acts through. The asks' and the connections' tools
 * come to a listing from the server's own modules.
 */
export const definedTools = (
  view: ToolView,
  handoff: ToolFactory = handoffTools,
  admin: ReturnType<typeof adminTools> = adminTools()
): ToolDefinition[] => [
  ...handoff(view),
  ...admin,
  ...taskTools(undefined, view.types, !startsAny(view.mayStart)),
  projectFromSessionTool(),
  projectSettingsListed,
  ...CAW_DEFINITIONS,
  ...INGRESS_DEFINITIONS,
  ...ACTION_DEFINITIONS,
  ...RELAY_DEFINITIONS,
  ...MEMORY_DEFINITIONS,
  ...TRIAGE_DEFINITIONS,
  ...HUB_DEFINITIONS,
  ...BROWSER_DEFINITIONS,
  ...CONNECT_DEFINITIONS,
  ...ACCOUNT_DEFINITIONS,
];

/**
 * Every CawCo tool's name, the registry usability_feedback's `tool` enum is
 * built of (usability-feedback.ts): shared discovery's tools, the superset
 * of every session's, and the asks'. A connection's tools are its
 * service's, never CawCo's.
 */
const cawcoToolNames = (
  handoff: ToolFactory = handoffTools,
  admin: ReturnType<typeof adminTools> = adminTools()
): string[] => [
  ...definedTools(toolViewOf(undefined, undefined, []), handoff, admin).map(
    (tool) => tool.name
  ),
  ...ASK_TOOLS,
];

/**
 * `defined` as listed while usability feedback is on (`on`), its tool among
 * them, or off, as they are. The tool's `tool` enum is CawCo's own tools ({@link cawcoToolNames}).
 */
export const withFeedback = (
  defined: readonly ToolDefinition[],
  on: boolean,
  names: () => readonly string[] = () => cawcoToolNames()
): ToolDefinition[] =>
  on ? [...defined, feedbackDefinition(names()).listed()] : [...defined];

/**
 * The tools of `all` a session is listed: its role's and its scope's
 * (roles.ts), narrowed by its own context (a leaf gets no spawning tools,
 * only a work item `finish_item`, only a session in a project the project's
 * tools, only one that may be made a project `project_from_session`, only a
 * check's verifier its verdict), then those `granted` it by a
 * delegate type or a project. Without a session, OpenCode's shared
 * discovery: every role's, the superset; the call enforces.
 */
export const listedTools = <T extends { name: string }>(
  actor: InstanceRow | undefined,
  all: readonly T[],
  granted: readonly T[]
): T[] => {
  if (!actor) {
    return [...all, ...granted];
  }
  return [
    ...all.filter(
      (tool) =>
        allows(actor, tool.name) &&
        (!!actor.projectId || !PROJECT_ONLY.has(tool.name)) &&
        (tool.name !== PROJECT_FROM_SESSION || mayMakeProject(actor)) &&
        // A work item hands in a result on its task; a session in a
        // project answers a routine's run that woke it.
        (tool.name !== "task_result" ||
          !!actor.workItemId ||
          !!actor.projectId) &&
        // Only a check's verifier gives its verdict (design-verify.ts,
        // acceptance-check.ts); an acceptance check keeps the title the
        // hub gave it, one line under the attempt it checks.
        (tool.name !== DESIGN_VERDICT ||
          verifiedCheckOf(actor.parentInstanceId) === "design") &&
        (tool.name !== ACCEPTANCE_VERDICT ||
          verifiedCheckOf(actor.parentInstanceId) === "acceptance") &&
        (tool.name !== "set_title" ||
          verifiedCheckOf(actor.parentInstanceId) !== "acceptance")
    ),
    ...granted,
  ];
};

export function createDelegationMcp(options: {
  /** Runs the tool-list looks and each long call's heartbeat, and stops the source watchers, with the hub. */
  lifetime: HubLifetimeShape;
  /**
   * What a tool-list look reads, and no more: the rows of the sessions it
   * owes, by key, and, when every list is owed, the running sessions of one
   * harness.
   */
  instancesByIds: (ids: string[]) => InstanceRow[];
  runningOf: (harness: "pi") => InstanceRow[];
  /**
   * One row, by its key. Every MCP request reads its connection's row, and
   * a machine restoring 20 sessions makes hundreds of them in seconds: read
   * as the whole table each time (2,600 rows, their JSON columns parsed),
   * they held the hub's one thread for 1.5 to 4.8 s at a stretch, and the
   * restored sessions' credential checks timed out behind it (2026-10-09).
   */
  instanceById: (id: string) => InstanceRow | undefined;
  /** Sessions whose id starts with `prefix`, in any state find holds: a mention of one past the board's listing. */
  instancesByShortId: (prefix: string) => InstanceRow[];
  /** The session that works where `target` names a workspace, work item or artifact, for `actor`'s handoff (places.ts `sessionNamed`). */
  placeSession: (actor: InstanceRow, target: string) => InstanceRow | undefined;
  /** What a session's grants, reach asks and messages reach (reach-calls.ts). */
  reach: ReachCalls;
  /** The board and the machines, read in the hub's own process (delegation-actions.ts). */
  fleet: Fleet;
  /** Decision rules' kinds, listed in every session's instructions as it starts (core decides.ts `kindsLine`). */
  decidesKinds: () => readonly Kind[];
  /** Whether `row` is its project's conversation, Caw (caw.ts `isProjectConversation`): its instructions say how it names itself. */
  isCaw: (row: InstanceRow) => boolean;
  /** Every former id, by the id its session has now (db `formerIds`). */
  formerIds: () => Record<string, string>;
  /** Whether session `requester` may answer what `instanceId` asks (delegation-sends.ts `answersFor`). */
  answersFor?: DelegationSends["answersFor"];
  /** Whether `leadId` is the conversation of the project of the work item `instanceId` runs (work-items.ts `ledBy`). */
  ledBy?: (instanceId: string, leadId: string) => boolean;
  /** The sessions `instanceId` was forked from, nearest first (launches.ts `forkLineage`). */
  forkOrigins?: (instanceId: string) => ForkOrigin[];
  /** Carries out what a call emitted; the hub's problem when it may not, which is the call's error (delegation-sends.ts `forward`). */
  forward: DelegationSends["forward"];
  /** The project holding folder `cwd` on `machineId` (server.ts `projectAtFolder`): what a session's start_session names. */
  projectAt: (machineId: string, cwd: string) => string | undefined;
  /** A session's start_session, held until the session is in place; answers its settled folder (delegation-sends.ts `spawn`). */
  spawn: DelegationSends["spawn"];
  /**
   * Hands a session's send to the hub's one send path now, and answers what
   * became of it (`handoff` words its reply from this); a send that does not
   * go answers the hub's problem (delegation-sends.ts `deliver`).
   */
  deliver: DelegationSends["deliver"];
  /** A session's answer to its delegate's ask, and what became of it (delegation-sends.ts `answerAsk`). */
  answerAsk: DelegationSends["answerAsk"];
  /** A session's send with inputs, written and sent in one step (delegation-sends.ts `handOff`). */
  handOff: DelegationSends["handOff"];
  credentialActor: (authorization: string | null) => InstanceRow | undefined;
  /** Whether `token` is a session credential the hub holds (by its hash). */
  knownCredential: (token: string) => boolean;
  /** What a listing last answered `tools/list` with, as a hash (db `toolListing`). */
  toolListing: (listing: string) => string | undefined;
  putToolListing: (listing: string, toolsHash: string) => void;
  /** Tells a pi session's machine that the session's CawCo tool list changed. */
  refreshTools: (row: InstanceRow) => void;
  tools?: ToolFactory;
  /** Project tasks, for the `task_*` and `todo_write` tools; without it they are not offered. */
  tasks?: Tasks;
  /** The work-item calls a session's tools make directly (work-item-calls.ts). */
  workItemCalls: WorkItemCalls;
  /** The other calls a session's tools make directly, each the function its route calls (session-calls.ts). */
  sessionCalls: SessionCalls;
  /** The calls the admin tools make on the fleet's settings, each the function its route calls (admin-calls.ts). */
  adminCalls: AdminCalls;
  /** The task a work item is an attempt at, if any. */
  workItemTask?: (workItemId: string) => string | null | undefined;
  /** The project a session's records live in (records-project.ts `recordsProjectOf`). */
  recordsProject: (actor: InstanceRow) => string;
  /** Where a task a session files was found (tasks.ts `found_in`): its work item's task, else the pin thread its ask came from. */
  foundIn?: (actor: InstanceRow) => string | null;
  /** A plan step's wait as a session writes it, read as a task's wait is and kept as a file keeps it (task-waits.ts `readWait`). */
  stepWait?: (
    actor: InstanceRow,
    written: string
  ) => ReturnType<Tasks["keptWait"]>;
  /** Where a work item lands: what its session's finish_item says happens. */
  workItemLands?: (workItemId: string) => ItemEnd | undefined;
  /** "Build the design system" filed in the hub's words (design-offers.ts `fileBuild`). */
  designBuild?: TaskToolContext["designBuild"];
  /** A project's own `runs_on`, for `task_create`'s suggestion (runs-on.ts). */
  projectRunsOn?: TaskToolContext["projectRunsOn"];
  /**
   * Stops what a call started once its harness cut it (call-cuts.ts): the
   * session, a queued delegate or a queued task start. `tool` names the call.
   */
  stopStarted?: (actor: InstanceRow, started: Started, tool: string) => void;
  /** The routines (routines.ts): a task with a trigger is made, changed, run and answered there. */
  routines?: TaskToolContext["routines"];
  /** Whether every workspace being cut for a session waits for its package stores alone (workspaces.ts). */
  gettingStores?: (instanceId: string) => boolean;
  /** Starts an attempt at a task for `task_start` (dispatch.ts). */
  startAttempt?: (
    projectId: string,
    ref: string,
    parent: InstanceRow
  ) => ReturnType<Dispatcher["startAttempt"]>;
  /** Retries a task whose last attempt failed, for `task_retry` (dispatch.ts). */
  retryAttempt?: Dispatcher["retryAttempt"];
  /** Makes the calling session a project, for `project_from_session` (project-offers.ts). */
  projectFromSession?: (
    actor: InstanceRow
  ) => ReturnType<ProjectOffers["accept"]>;
  /** The whole id of the artifact a session names by its name, handle or id (artifacts/service.ts `named`), or its refusal. */
  artifactNamed?: Artifacts["named"];
  /** `todo_write`'s session scope: the caller's own steps, each a task or a to-do (plans.ts). */
  writePlan?: TaskToolContext["writePlan"];
  /** `delegate_list`: the calling session's own delegation tree (delegation-tree.ts). */
  delegationTree?: (
    actor: InstanceRow,
    query: DelegateListQuery
  ) => Promise<DelegateList | DelegatePeek>;
  /**
   * The project tools (views, the project's folder), for a session in a
   * project (caw.ts). `toolUseId` is the call's own: a delegate type
   * his `folder_write` parks as a proposal is drawn at it.
   */
  cawTools?: (actor: InstanceRow | undefined, toolUseId?: string) => CawTool[];
  /** The ingress tools (event-routes.ts): event routes and connector polls, for the same roles. */
  ingressTools?: (actor: InstanceRow | undefined) => IngressTool[];
  /** The approved-action tools (actions.ts): proposing one exact call for you to approve. */
  actionTools?: (actor: InstanceRow | undefined) => ActionTool[];
  /** The relay tools (relay.ts): a project's public webhook paths, opening one asks you. */
  relayTools?: (actor: InstanceRow | undefined) => RelayTool[];
  /**
   * The memory tools (memory.ts): `memory_rule`, a project's rules changed
   * at the person's word.
   */
  memoryTools?: (actor: InstanceRow | undefined) => MemoryTool[];
  /** Caw's `project_settings` (project-settings.ts): his own project's settings, applied or asked about. */
  projectSettings?: Pick<ProjectSettings, "tool" | "definition">;
  /** Fleet watch's `triage_decide` (fleet-watch.ts), for a triage run. */
  triageTools?: (actor: InstanceRow | undefined) => TriageTool[];
  /**
   * What a session once did on the person's routes, as its own tools
   * (hub-tools.ts): installing a build, which asks the person when the hub
   * requires paired devices, and writing its project's design system.
   */
  hubTools?: (
    actor: InstanceRow | undefined,
    toolUseId?: string,
    cut?: AbortSignal
  ) => HubTool[];
  /** `browser_ask` (browser-tools.ts): the session asks the person to take over its browser. */
  browserTools?: (
    actor: InstanceRow | undefined,
    toolUseId?: string
  ) => BrowserTool[];
  /** `connect_ask` (connect-asks.ts): the session asks the person to sign in to a fleet MCP server. */
  connectTools?: (
    actor: InstanceRow | undefined,
    toolUseId?: string
  ) => ConnectTool[];
  /** The fleet MCP servers a sign-in would bring `actor`'s session (connect-asks.ts `waiting`), named in its instructions. */
  signInsWaiting: (actor: InstanceRow) => readonly string[];
  /** `account_read` and `account_move` (account-tools.ts): the router's view of the accounts, and a move the person named. */
  accountTools?: AccountTools["tools"];
  /** `ask` (asks.ts): the session asks the person something and carries on. */
  askTools?: (actor: InstanceRow | undefined, toolUseId?: string) => AskTool[];
  /**
   * Connections (connections.ts): the `conn__<name>__<tool>` tools a session
   * is granted, and the hub's call of one for it.
   */
  connections?: Pick<
    Connections,
    "callAs" | "sessionTools" | "sessionToolsKey"
  >;
  /**
   * Records an admin write as the person's ask and answers at once with what
   * the session reads; the hub runs it once they approve (asks.ts).
   * Undefined for a session in Full Send: it runs now.
   */
  askPerson: (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>,
    toolUseId?: string
  ) => Promise<string | undefined>;
  /**
   * An admin call's input with what the caller's own place means bound in,
   * before it is asked or run, in Full Send too: a skill installed from a
   * folder names the caller's machine and pins the files read there
   * (machine-calls.ts `bindFolderInstall`). Throws, in a sentence, for input that
   * cannot be bound, so nothing is asked or stored.
   */
  bindAdminInput?: (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>
  ) => Promise<Record<string, unknown>>;
  /** The once-per-key rule of the calls that start or send (call-keys.ts). */
  callKeys: Pick<CallKeys, "once">;
  /** Whom `actor` owes a reply to a message it has read; null for none. While one is owed, `no_reply_needed` refuses. */
  replyOwed: (actor: InstanceRow) => ReplyOwed | null;
  /** `set_away_note`: `actor`'s note to the person on their return (away-notes.ts `write`); throws while they are not away. */
  awayNote: (actor: InstanceRow, note: string) => string;
  /**
   * Usability feedback (usability-feedback.ts): while it is on, its tool is
   * listed, every refusal of a CawCo tool ends with the line naming it and
   * is kept for a report of it to be grouped by.
   */
  feedback?: Pick<UsabilityFeedback, "heard" | "on" | "tool" | "withLine">;
  /** Why `actor` may not show the person one of `paths` (shown-files.ts `shownRefusal`). */
  shownRefusal?: (
    actor: InstanceRow,
    tool: string,
    paths: readonly string[]
  ) => string | undefined;
}) {
  let tools = options.tools ?? handoffTools;
  let admin = adminTools();
  let adminNames: ReadonlySet<string> = new Set(admin.map((t) => t.name));
  /**
   * THE TOOLS ARE BUILT ONCE. Each view's hand-off tools and every module's
   * definitions, their JSON schemas made (mcp-tool.ts `z.toJSONSchema`),
   * by {@link viewKey}: a session's listing filters them and never builds
   * one again. Built anew on every list, call and sweep, 34 tools' schemas
   * per open stream held the hub's thread after every board publish
   * (2026-11-19, tsk-391's cause B). Emptied only when a source reload
   * replaces the definitions.
   */
  const builtFor = new Map<
    string,
    { defined: ToolDefinition[]; handoff: ReturnType<ToolFactory> }
  >();
  /** Each listing as answered, with its hash, by {@link listingKey}: what decides a session's list, never the session itself. */
  const listings = new Map<string, Listing>();
  /**
   * Every CawCo tool's name, the registry usability_feedback's `tool` enum
   * is built of: shared discovery's tools, the superset of every session's,
   * and the asks'. A connection's tools are its service's, never CawCo's.
   * Built once, again when a source reload replaces the definitions.
   */
  let registry: string[] | undefined;
  const registryNames = (): string[] => {
    registry ??= cawcoToolNames(tools, admin);
    return registry;
  };
  const moduleUrl = new URL("./delegation-tools.ts", import.meta.url);
  const adminModuleUrl = new URL("./admin-tools.ts", import.meta.url);
  if (typeof __CAWCO_RELEASE__ !== "boolean") {
    // Reload source definitions for the next request; every open list is looked at.
    watchFile(moduleUrl, { interval: 1000, persistent: false }, () => {
      // A failed reload is logged and the registry keeps what it had.
      options.lifetime.fork(
        "delegation-mcp tool reload",
        Effect.tryPromise(() =>
          import(`${moduleUrl.href}?revision=${Date.now()}`).then((module) => {
            const definitions = module.handoffTools(viewOf(undefined));
            const all = [...definitions, ...admin];
            if (new Set(all.map((tool) => tool.name)).size !== all.length) {
              throw new Error("Duplicate delegation tool names");
            }
            tools = module.handoffTools;
            builtFor.clear();
            registry = undefined;
            toolInputsChanged();
          })
        )
      );
    });
    watchFile(adminModuleUrl, { interval: 1000, persistent: false }, () => {
      options.lifetime.fork(
        "delegation-mcp admin reload",
        Effect.tryPromise(() =>
          import(`${adminModuleUrl.href}?revision=${Date.now()}`).then(
            (module) => {
              admin = module.adminTools();
              adminNames = new Set(admin.map((tool) => tool.name));
              builtFor.clear();
              registry = undefined;
              toolInputsChanged();
            }
          )
        )
      );
    });
    options.lifetime.onClose(() => {
      unwatchFile(moduleUrl);
      unwatchFile(adminModuleUrl);
    });
  }

  /**
   * The delegate types `actor`'s calls resolve against, as
   * list_delegate_types reads them: its project's catalog, the fleet's for a
   * session in none and for shared discovery; none for a project the hub no
   * longer keeps, where every start is refused too. Read once per project
   * until a type's change makes every listing again
   * ({@link toolInputsChanged}), which forgets them.
   */
  const typesRead = new Map<string, DelegateType[]>();
  const typesOf = (actor: InstanceRow | undefined): DelegateType[] => {
    const projectId = actor?.projectId ?? undefined;
    const key = projectId ?? "";
    let types = typesRead.get(key);
    if (!types) {
      const catalog = options.sessionCalls.delegateTypes(projectId);
      types = catalog instanceof ElysiaStatus ? [] : catalog.types;
      typesRead.set(key, types);
    }
    return types;
  };

  /** How the work item a session runs lands, when it runs one. */
  const landsOf = (actor: InstanceRow | undefined): ItemEnd | undefined =>
    actor?.workItemId ? options.workItemLands?.(actor.workItemId) : undefined;

  /**
   * What listing `actor`'s tools reads of it (delegation-tools.ts
   * {@link ToolView}). With no session, OpenCode's shared discovery: every
   * tool a session may be listed.
   */
  const viewOf = (actor: InstanceRow | undefined): ToolView =>
    toolViewOf(actor, landsOf(actor), typesOf(actor));

  /** `view`'s tools as built once ({@link builtFor}). */
  const builtOf = (view: ToolView) => {
    const key = viewKey(view);
    let built = builtFor.get(key);
    if (!built) {
      const handoff = tools(view);
      built = {
        handoff,
        defined: [
          ...definedTools(view, () => handoff, admin),
          ...(options.askTools?.(undefined) ?? []),
        ],
      };
      builtFor.set(key, built);
    }
    return built;
  };

  /**
   * Whether `triage_decide` can be called: the fleet watch that answers it
   * is made (server.ts fills it at boot, before the hub serves, and it
   * stays; its switch turns its signals off, never its tool). Read once per
   * {@link listings}: a listing kept carries the answer it was made with.
   */
  let triageNow: boolean | undefined;
  const triageCallable = (): boolean => {
    triageNow ??= !!options.triageTools?.(undefined).length;
    return triageNow;
  };

  /**
   * Whether usability feedback is on (usability-feedback.ts), read once per
   * {@link listings}: it tells the hub when it turns on or off, which makes
   * every listing again ({@link toolInputsChanged}).
   */
  let feedbackNow: boolean | undefined;
  const feedbackOn = (): boolean => {
    feedbackNow ??= options.feedback?.on() ?? false;
    return feedbackNow;
  };

  /**
   * The tools a session is listed: its role's and its scope's (roles.ts),
   * narrowed by its own context (a leaf gets no spawning tools, only a work
   * item `finish_item`, only a session in a project the project's tools,
   * only one that may be made a project `project_from_session`, only a
   * design check's verifier `design_verdict`), in its harness's words
   * ({@link toolViewOf}). Without a session — OpenCode's shared discovery —
   * every role's, the superset; the call enforces. A filter over the tools
   * built once ({@link builtOf}).
   */
  const toolsFor = (actor: InstanceRow | undefined) =>
    listedTools<ToolDefinition>(
      actor,
      withFeedback(
        builtOf(viewOf(actor)).defined.filter(
          (tool) => triageCallable() || !TRIAGE_NAMES.has(tool.name)
        ),
        feedbackOn(),
        registryNames
      ),
      // Granted by a delegate type or a project, not a role's list: the
      // connections module answers which, the role's say included.
      options.connections?.sessionTools(actor) ?? []
    );

  /**
   * What decides `actor`'s listing, and nothing else of it: its view (its
   * harness, the types it may start, how its item lands, whether it runs
   * one), its role, whether it is in a project, whether it has a parent and
   * whether that is a design check, and the connections it is granted
   * (connections.ts `sessionToolsKey`). Two sessions with one key are
   * listed the same tools in the same words.
   */
  const listingKey = (actor: InstanceRow | undefined): string =>
    actor
      ? JSON.stringify([
          viewKey(viewOf(actor)),
          roleOf(actor),
          !!actor.projectId,
          !!actor.workItemId,
          parentKind(actor.parentInstanceId),
          options.connections?.sessionToolsKey(actor) ?? "",
        ])
      : "";

  /** What `actor` is listed now, kept by its {@link listingKey}. */
  const listingOfActor = (actor: InstanceRow | undefined): Listing => {
    const key = listingKey(actor);
    let listing = listings.get(key);
    if (!listing) {
      const listed = toolsFor(actor).map(listedFor(actor));
      listing = { tools: listed, hash: hashOf(listed) };
      listings.set(key, listing);
    }
    return listing;
  };

  /**
   * The credential OpenCode's plugin stamps into a call: OpenCode sends one
   * static MCP header for every session of a directory, so a session's own
   * credential rides in the call (`__cawco.credential`), written over
   * whatever the model put there (agent `buildHandoffPluginSource`).
   */
  const stampedCredential = (
    args: Record<string, unknown>
  ): string | undefined => {
    const context = args.__cawco;
    if (context === undefined) {
      return undefined;
    }
    const credential =
      typeof context === "object" &&
      context !== null &&
      !Array.isArray(context) &&
      "credential" in context
        ? context.credential
        : undefined;
    if (typeof credential !== "string" || !credential) {
      throw new Error("__cawco carries no session credential");
    }
    return credential;
  };

  /**
   * The call's id as its harness names it: Claude Code's tool_use id (its
   * `_meta`), pi's toolCallId (its call key), OpenCode's call id, which the
   * CawCo plugin stamps beside the credential (`__cawco.call`). What a
   * session's own machine_pause waits on before its turn is cut
   * (machine-pause.ts `PauseCaller`).
   */
  const callIdOf = (
    args: Record<string, unknown>,
    toolUseId: string | undefined,
    callKey: string | undefined
  ): string | undefined => {
    if (toolUseId) {
      return toolUseId;
    }
    if (callKey?.startsWith("pi:")) {
      return callKey.slice("pi:".length);
    }
    const context = args.__cawco;
    const stamped =
      typeof context === "object" &&
      context !== null &&
      !Array.isArray(context) &&
      "call" in context
        ? context.call
        : undefined;
    return typeof stamped === "string" && stamped ? stamped : undefined;
  };

  /**
   * `value` with every token shaped like a session credential that hashes to
   * one the hub holds replaced by {@link REDACTED_CREDENTIAL}, at any depth.
   */
  const scrubCredentials = (
    value: Record<string, unknown>
  ): { value: Record<string, unknown>; redacted: number } => {
    let redacted = 0;
    const scrub = (node: unknown): unknown => {
      if (typeof node === "string") {
        return node.replace(CREDENTIAL_TOKEN, (token) => {
          if (!options.knownCredential(token)) {
            return token;
          }
          redacted += 1;
          return REDACTED_CREDENTIAL;
        });
      }
      if (Array.isArray(node)) {
        return node.map(scrub);
      }
      if (node !== null && typeof node === "object") {
        return Object.fromEntries(
          Object.entries(node).map(([key, child]) => [key, scrub(child)])
        );
      }
      return node;
    };
    const scrubbed = Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, scrub(child)])
    );
    return { value: scrubbed, redacted };
  };

  /**
   * The calling session, from its own credential and nothing else: the
   * `Authorization` header (Claude, pi, the CLI) or OpenCode's stamped one.
   * One of them, never both. Its row decides its role, so naming another
   * session anywhere in a call changes nothing.
   */
  const actorOf = (
    binding: string | null,
    args: Record<string, unknown>,
    authorization?: string
  ) => {
    const stamped = stampedCredential(args);
    if (authorization !== undefined && stamped !== undefined) {
      throw new Error("A call carries one session credential, not two.");
    }
    const presented =
      authorization ??
      (stamped === undefined ? undefined : `Bearer ${stamped}`);
    if (presented === undefined) {
      throw new Error("This call carries no CawCo session credential.");
    }
    const actor = options.credentialActor(presented);
    if (!actor) {
      throw new Error("Invalid session credential");
    }
    if (binding !== null && actor.id !== binding) {
      throw new Error(
        "Session credential does not belong to the named instanceId"
      );
    }
    return actor;
  };

  /**
   * An `admin_*` call, its role already checked. A write, from any door, is
   * recorded as the person's ask and answered at once (asks.ts); the
   * hub runs it once they approve, with the arguments they were shown. A
   * session in Full Send runs it now.
   */
  const administer = async (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>,
    toolUseId: string | undefined
  ): Promise<CallToolResult> => {
    const entry = admin.find((tool) => tool.name === name);
    if (!entry) {
      throw new Error(`Unknown tool ${name}`);
    }
    // A call the tool would refuse is refused now, as any tool refuses it:
    // never asked of the person, whose approval would run it only to fail.
    const refused = entry.refusal(input);
    if (refused !== undefined) {
      throw new Error(refused);
    }
    // A write that changes nothing (a connection's key, which only the
    // owner's CLI sets) is answered at once, asking nobody.
    const answered = answeredWithoutAsking(name, input);
    if (answered !== undefined) {
      return { content: [{ type: "text", text: answered }] };
    }
    const bound = options.bindAdminInput
      ? await options.bindAdminInput(actor, name, input)
      : input;
    const recorded = isAdminWrite(name)
      ? await options.askPerson(actor, name, bound, toolUseId)
      : undefined;
    if (recorded !== undefined) {
      return { content: [{ type: "text", text: recorded }] };
    }
    return await entry.call(bound, options.adminCalls);
  };

  /**
   * What the call `name` of `actor` started, stopped if its harness cuts the
   * call (call-cuts.ts): at once when it was cut already, else when it is.
   */
  const startedBy =
    (actor: InstanceRow, name: string, cut: AbortSignal | undefined) =>
    (started: Started): void =>
      whenCut(cut, () => {
        console.log(
          `[delegation-mcp] ${actor.id}'s ${name} was cut before it answered: stopping the ${started.kind} it started`
        );
        options.stopStarted?.(actor, started, name);
      });

  /** An attempt's start, its session or its queued start stopped if the call is cut ({@link startedBy}). */
  const attemptCut = (
    start: typeof options.startAttempt,
    started: (thing: Started) => void
  ): TaskToolContext["startAttempt"] =>
    start &&
    (async (projectId, ref, parent) => {
      const attempt = await start(projectId, ref, parent);
      if (attempt instanceof ElysiaStatus) {
        return attempt;
      }
      if (attempt.instanceId) {
        started({ kind: "session", instanceId: attempt.instanceId });
      } else if (attempt.queued) {
        started({ kind: "queued-task", projectId, taskId: attempt.task });
      }
      return attempt;
    });

  /** A task tool, for its caller's project, its role already checked. */
  const taskCall = async (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>,
    cut?: AbortSignal,
    callId?: string
  ): Promise<CallToolResult> => {
    const started = startedBy(actor, name, cut);
    const entry =
      options.tasks &&
      taskTools({
        actor,
        anyTask: changesAnyTask(actor),
        designBuild: options.designBuild,
        projectRunsOn: options.projectRunsOn,
        startAttempt: attemptCut(options.startAttempt, started),
        artifactNamed: options.artifactNamed
          ? (asked) => options.artifactNamed?.(actor.id, asked) ?? asked
          : undefined,
        retryAttempt: attemptCut(options.retryAttempt, started),
        tasks: options.tasks,
        ...(options.routines
          ? {
              routines: options.routines,
              makesRoutines: makesRoutines(actor),
              ...(callId ? { callId } : {}),
            }
          : {}),
        writePlan: options.writePlan,
        recordsProject: options.recordsProject(actor),
        workItemTask: actor.workItemId
          ? (options.workItemTask?.(actor.workItemId) ?? null)
          : null,
        foundIn: options.foundIn?.(actor) ?? null,
        ...(options.stepWait
          ? {
              stepWait: (written: string) =>
                options.stepWait?.(actor, written) ?? Promise.resolve(written),
            }
          : {}),
      }).find((tool) => tool.name === name);
    if (!entry) {
      throw new Error(`Unknown tool ${name}`);
    }
    return await entry.call(input);
  };

  /**
   * The delegate-type catalog, which anyone may read without an actor;
   * undefined for every other tool.
   */
  const catalogCall = async (
    binding: string | null,
    name: string,
    args: Record<string, unknown>,
    input: Record<string, unknown>,
    authorization?: string
  ): Promise<CallToolResult | undefined> => {
    if (name === "list_delegate_types") {
      // Anyone may read it; a caller the bridge can name reads its project's
      // catalog, where the project's own types shadow the fleet's.
      let caller: InstanceRow | undefined;
      try {
        caller = actorOf(binding, args, authorization);
      } catch {
        caller = undefined;
      }
      const projectId = caller?.projectId ?? undefined;
      return await listDelegateTypesTool.call(input, {
        actions: {
          listDelegateTypes: () =>
            Promise.resolve(options.sessionCalls.delegateTypes(projectId)),
        },
      });
    }
    return undefined;
  };

  /** `project_from_session`, for a session in no project yet, its role already checked. */
  const projectCall = async (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>
  ): Promise<CallToolResult> => {
    const make = options.projectFromSession;
    if (!(make && mayMakeProject(actor))) {
      throw new Error(
        `${name} isn't available here: only a session you started, in no project yet, can be made a project.`
      );
    }
    return await projectFromSessionTool(() => make(actor)).call(input);
  };

  /**
   * Each group of tools a module answers, by the names the hub routes to
   * it: a call goes to the group whose names hold it ({@link groupCall}),
   * so a tool a group lists and its names leave out is listed to a session
   * and refused at its call ({@link unroutedTools}, `roles:check`). Each one
   * that parks an ask, a design proposal or a routine is handed the call's
   * id, which it is drawn at or reads its why off.
   */
  const groups: [
    ReadonlySet<string>,
    (
      | ((
          caller: InstanceRow | undefined,
          callId?: string,
          cut?: AbortSignal
        ) => (
          | ProjectTool
          | HubTool
          | BrowserTool
          | ConnectTool
          | AskTool
          | CawTool
          | TriageTool
          | AccountTool
        )[])
      | undefined
    ),
  ][] = [
    [new Set(CAW_TOOLS), options.cawTools],
    [new Set(TRIAGE_TOOLS), options.triageTools],
    [ASK_TOOLS, options.askTools],
    [BROWSER_TOOLS, options.browserTools],
    [CONNECT_TOOLS, options.connectTools],
    [HUB_TOOLS, options.hubTools],
    [MEMORY_TOOLS, options.memoryTools],
    [RELAY_TOOLS, options.relayTools],
    [INGRESS_TOOLS, options.ingressTools],
    [ACTION_TOOLS, options.actionTools],
    [ACCOUNT_TOOLS, options.accountTools],
  ];

  /** Every call, MCP or REST, from any machine: held for a hub restart while it runs, refused behind its fence. */
  const call = async (
    binding: string | null,
    name: string,
    args: Record<string, unknown>,
    authorization: string | undefined,
    toolUseId: string | undefined,
    /** The harness's key for the call (call-keys.ts): a delegate, handoff or page call runs once per key. */
    callKey: string | undefined,
    /** Aborts when its asker lets the call go (the harness cut it, call-cuts.ts; its REST request ended): what it started is stopped, what it reads let go. */
    cut: AbortSignal
  ): Promise<CallToolResult> => {
    // The one door every call's answer passes: a refusal of a CawCo tool
    // ends with the line naming usability_feedback while feedback is on. A
    // connection's tool is its service's, which the feedback cannot name.
    const lined = (result: CallToolResult): CallToolResult =>
      options.feedback && !parseConnectionTool(name)
        ? options.feedback.withLine(name, result)
        : result;
    const admitted = admitToolCall(name, binding ?? "unbound");
    try {
      return lined(
        await options.callKeys.once(binding, name, callKey, () =>
          answer(
            binding,
            name,
            args,
            authorization,
            toolUseId,
            callIdOf(args, toolUseId, callKey),
            cut
          )
        )
      );
    } finally {
      admitted.release();
    }
  };

  /** A call by a resolved session whose role has the tool: to the group the tool is in. */
  const route = async (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>,
    toolUseId: string | undefined,
    /** The call's id on any harness that names it ({@link callIdOf}). */
    callId: string | undefined,
    cut: AbortSignal
  ): Promise<CallToolResult | undefined> => {
    if (adminNames.has(name)) {
      return await administer(actor, name, input, toolUseId);
    }
    if (name === PROJECT_SETTINGS && options.projectSettings) {
      return await options.projectSettings.tool(actor, toolUseId).call(input);
    }
    if (name === PROJECT_FROM_SESSION && options.projectFromSession) {
      return await projectCall(actor, name, input);
    }
    if (name === USABILITY_FEEDBACK_TOOL && options.feedback) {
      return await options.feedback.tool(actor, registryNames()).call(input);
    }
    if (options.tasks && TASK_TOOLS.has(name)) {
      return await taskCall(actor, name, input, cut, callId);
    }
    return await groupCall(actor, name, input, toolUseId, cut);
  };

  /** A tool of one of the {@link groups} (caw.ts, fleet-watch.ts, routines.ts, event-routes.ts, actions.ts, relay.ts, memory.ts, hub-tools.ts and the asks), bound to the caller. */
  const groupCall = async (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>,
    toolUseId: string | undefined,
    cut: AbortSignal
  ): Promise<CallToolResult | undefined> => {
    const group = groups.find(([names]) => names.has(name))?.[1]?.(
      actor,
      toolUseId,
      cut
    );
    if (!group) {
      return undefined;
    }
    const entry = group.find((tool) => tool.name === name);
    if (!entry) {
      throw new Error(`Unknown tool ${name}`);
    }
    return await entry.call(input);
  };

  const answer = async (
    binding: string | null,
    name: string,
    args: Record<string, unknown>,
    authorization: string | undefined,
    toolUseId: string | undefined,
    callId: string | undefined,
    cut: AbortSignal
  ): Promise<CallToolResult> => {
    // The session whose call this is, once its credential is read: what it
    // is answered passes usability feedback's `heard`, which keeps a
    // refusal for a report of it and takes the refusal's code off. A
    // connection's tool is its service's, which the feedback cannot name.
    let caller: InstanceRow | undefined;
    const handed = (result: CallToolResult): CallToolResult =>
      caller && options.feedback && !parseConnectionTool(name)
        ? options.feedback.heard(caller.id, name, result)
        : withoutRefusalCode(result);
    try {
      // Routing context belongs to the bridge, not to a tool's input schema.
      const { __cawco: _context, ...asked } = args;
      // No session credential a call names is stored or passed on: every
      // tool, by MCP or the REST door, runs on arguments with it replaced.
      const { value: input, redacted } = scrubCredentials(asked);
      const catalog = await catalogCall(
        binding,
        name,
        args,
        input,
        authorization
      );
      if (catalog) {
        if (redacted > 0) {
          console.warn(
            `[delegation] ${binding ?? "an unbound caller"} passed a session credential to ${name}; it was replaced before the call ran`
          );
        }
        return withoutRefusalCode(catalog);
      }
      const actor = actorOf(binding, args, authorization);
      caller = actor;
      if (redacted > 0) {
        console.warn(
          `[delegation] ${actor.id} passed a session credential to ${name}; it was replaced before the call ran`
        );
      }
      // A connection's tool: run by the hub, with the connection's key, when
      // the caller's type or project grants it (connections.ts `callAs`).
      if (options.connections && parseConnectionTool(name)) {
        return await options.connections.callAs(actor, name, input);
      }
      // The one place a role and a scope hold: what it does not list, it cannot call.
      if (!allows(actor, name)) {
        throw new Error(refusal(actor, name));
      }
      return handed(
        (await route(actor, name, input, toolUseId, callId, cut)) ??
          (await sessionCall(actor, name, input, callId, cut))
      );
    } catch (error) {
      return handed({
        isError: true,
        content: [
          {
            type: "text",
            text: error instanceof Error ? error.message : String(error),
          },
        ],
      });
    }
  };

  /** What session `actor`'s tool `name` acts through (delegation-actions.ts), what it would start held in `emitted`. */
  const actionDeps = (
    actor: InstanceRow,
    name: string,
    emitted: SessionEmitted[],
    callId: string | undefined,
    cut: AbortSignal
  ): HandoffDeps => {
    const tree = options.delegationTree;
    return {
      instanceId: actor.id,
      instanceById: options.instanceById,
      formerIds: options.formerIds,
      fleet: options.fleet,
      callId,
      cwd: actor.cwd,
      answersFor: (id) => options.answersFor?.(id, actor.id) ?? false,
      ledBy: (id) => options.ledBy?.(id, actor.id) ?? false,
      forkOrigins: () => options.forkOrigins?.(actor.id) ?? [],
      projectId: actor.projectId ?? undefined,
      projectAt: (machineId, cwd) =>
        options.projectAt(machineId || actor.machineId, cwd),
      delegateList: tree ? (query) => tree(actor, query) : undefined,
      replyOwed: () => options.replyOwed(actor),
      awayNote: (note) => options.awayNote(actor, note),
      shownRefusal: (tool, paths) => options.shownRefusal?.(actor, tool, paths),
      instancesByShortId: options.instancesByShortId,
      placeSession: (target) => options.placeSession(actor, target),
      reach: reachFor(options.reach, actor),
      deliver: (envelope) => options.deliver(envelope, actor),
      answerAsk: (delegate, requestId, result) =>
        options.answerAsk(delegate, requestId, result, actor),
      handOff: (target, inputs, compose) =>
        options.handOff(target, inputs, compose, actor),
      emit: (envelope) => emitted.push(envelope),
      spawn: (envelope) => options.spawn(envelope, actor),
      started: startedBy(actor, name, cut),
      signal: cut,
      work: options.workItemCalls,
      calls: options.sessionCalls,
      lifetime: options.lifetime,
    };
  };

  /** A session tool (delegation-tools.ts), for a resolved session whose role has it. */
  const sessionCall = async (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>,
    callId: string | undefined,
    cut: AbortSignal
  ): Promise<CallToolResult> => {
    const emitted: SessionEmitted[] = [];
    const deps = actionDeps(actor, name, emitted, callId, cut);
    const entry = builtOf(viewOf(actor)).handoff.find(
      (tool) => tool.name === name
    );
    if (!entry) {
      throw new Error(`Tool ${name} is unavailable to this session`);
    }
    const result = await bindTool(entry, {
      actions: handoffActions(deps),
      replyOwed: deps.replyOwed,
    }).call(input);
    // A cut call's session is being stopped: its opening words would start it again.
    if (cut?.aborted) {
      return result;
    }
    for (const envelope of emitted) {
      const forwarded = await options.forward(envelope, actor);
      if (forwarded instanceof ElysiaStatus) {
        return {
          isError: true,
          content: [{ type: "text", text: forwarded.response.detail }],
        };
      }
    }
    return result;
  };

  /** The row a connection's binding names, read fresh: its role can change. */
  const boundRow = (binding: string | null) =>
    binding ? options.instanceById(binding) : undefined;

  /** Whose list a connection is: its session's, or OpenCode's shared discovery's. */
  const listingOf = (binding: string | null): string =>
    binding ?? SHARED_DISCOVERY;

  const hashOf = (listing: unknown): string =>
    createHash("sha256").update(JSON.stringify(listing)).digest("hex");

  /**
   * One connection's open GET stream, where the client hears what the server
   * says unasked. `lastListed` is the hash its list last answered
   * `tools/list` with (db `toolListing`, read as the stream opens and kept as
   * its list answers); `told`, the hash it was last told its tools changed
   * to, so a stream is told once per change.
   */
  interface Stream {
    lastListed: string | undefined;
    server: Server;
    told?: string;
  }
  /** Every open stream, by whose list it is ({@link listingOf}). */
  const streams = new Map<string, Set<Stream>>();

  /** `listing` answered `tools/list` with `hash` (pi's host listed, for a pi session): kept, and its open streams know it. */
  const listedNow = (listing: string, hash: string): void => {
    for (const stream of streams.get(listing) ?? []) {
      stream.lastListed = hash;
    }
    options.putToolListing(listing, hash);
  };

  /**
   * THE NO-STALE-LIST RULE. Every open stream whose connection's tools differ
   * from what it last listed is told `notifications/tools/list_changed`
   * (MCP: servers that declare `listChanged` "SHOULD send a notification" when
   * the list changes), once. A list is looked at only when an input of it
   * moved, and only that list:
   * - a session's own inputs (its harness, role, project, work item, parent
   *   and delegate type, the types it may start, how its work item lands):
   *   the board's change log names the session (db board-log.ts `tools`),
   *   {@link toolsMoved};
   * - what lists read beside their session (a connection, its tools, its
   *   grants; an area; a project put in one; a fleet delegate type's
   *   connections; a project's or an area's `delegates/` files; any fleet
   *   change): {@link toolInputsChanged}, every listing made again and every
   *   list looked at;
   * - a stream opening: its own list, so a client back after a hub restart
   *   onto a new build hears at once that its list moved (what each listing
   *   last listed outlives the hub);
   * - the hub starting: every running pi session's.
   * Nothing else moves a list, so nothing else looks: a session's status,
   * turn or title is no input, and a fleet at work costs no look. Each step
   * a section of its own (core loop-watch.ts `syncSection`): a hold in a
   * look names its step.
   */
  let owedAll = true;
  /** The lists a look owes, by {@link listingOf}: sessions whose inputs moved, streams that opened. */
  const owed = new Set<string>();

  const look = (): void => {
    const all = owedAll;
    const named = all ? [...streams.keys()] : [...owed];
    owedAll = false;
    owed.clear();
    const listening = named.filter((name) => streams.has(name));
    const rows = syncSection(
      "tool lists: rows read",
      () =>
        new Map(
          options
            .instancesByIds(
              listening.filter((name) => name !== SHARED_DISCOVERY)
            )
            .map((row) => [row.id, row])
        )
    );
    syncSection("tool lists: MCP streams compared", () =>
      streamsTold(listening, rows)
    );
    // A pi session lists over REST, with no stream: one owed with none may
    // be one.
    const streamless = new Set(named.filter((name) => !streams.has(name)));
    if (all || streamless.size > 0) {
      syncSection("tool lists: pi hosts compared", () =>
        hostsTold(
          options.runningOf("pi").filter((row) => all || streamless.has(row.id))
        )
      );
    }
  };

  /** Each open MCP stream of `lists` whose tools differ from what its listing last listed, told so, once per change. */
  const streamsTold = (
    lists: readonly string[],
    rows: ReadonlyMap<string, InstanceRow>
  ): void => {
    for (const listing of lists) {
      const listening = streams.get(listing);
      const row = rows.get(listing);
      // A session no longer listed has nothing to be told.
      if (!listening || (listing !== SHARED_DISCOVERY && !row)) {
        continue;
      }
      const now = listingOfActor(row).hash;
      for (const stream of listening) {
        if (
          stream.lastListed === undefined ||
          stream.lastListed === now ||
          stream.told === now
        ) {
          continue;
        }
        stream.told = now;
        console.info(
          `[delegation-mcp] tools/list_changed -> ${listing}: its tools changed since it last listed them`
        );
        options.lifetime.fork(
          "tools list changed",
          Effect.tryPromise(() =>
            stream.server.sendToolListChanged().catch((error: unknown) => {
              console.warn(
                `[delegation-mcp] tools/list_changed to ${listing} failed: ${String(error)}`
              );
            })
          )
        );
      }
    }
  };

  /**
   * A pi session lists over REST, from its own host, and hears through its
   * machine: the same check, the same once per change.
   */
  const hostsTold = (rows: readonly InstanceRow[]): void => {
    for (const row of rows) {
      const last = options.toolListing(row.id);
      const now = listingOfActor(row).hash;
      if (last === undefined || last === now || hostTold.get(row.id) === now) {
        continue;
      }
      hostTold.set(row.id, now);
      console.info(
        `[delegation-mcp] tools changed -> ${row.id} (pi): its host lists them again`
      );
      options.refreshTools(row);
    }
  };
  /** The list each pi session's host was last told to fetch again. */
  const hostTold = new Map<string, string>();

  /** One look, on the hub's admission (scheduler.ts): background, merged with any look still waiting. */
  const wantLook = () => {
    options.lifetime.jobs.want({
      key: "tool lists looked at",
      name: "tool lists looked at",
      priority: "background",
      run: look,
    });
  };
  /** Sessions whose own inputs to their list moved (db board-log.ts `tools`), or whose stream opened: their lists looked at. */
  const toolsMoved = (ids: Iterable<string>): void => {
    for (const id of ids) {
      owed.add(id);
    }
    wantLook();
  };
  /**
   * Something lists read beside their session moved (a connection, a
   * delegate type, an area, the fleet): every listing made again as it is
   * next asked, each once, and every list looked at.
   */
  const toolInputsChanged = (): void => {
    listings.clear();
    // A delegate type's words are part of a view: the catalogs read and
    // the views built of them go.
    typesRead.clear();
    builtFor.clear();
    triageNow = undefined;
    feedbackNow = undefined;
    owedAll = true;
    wantLook();
  };
  // The hub's first look: a pi host that listed before a restart onto a new
  // build hears its list moved.
  wantLook();

  /**
   * What `bound` can be listed over its life (delegation-tools.ts
   * `Listable`): its role and leaf-ness are its start's, its project may
   * come later, so its listing in a project and out of one. Unbound
   * (OpenCode's shared discovery), the superset.
   */
  const listableOf = (bound: InstanceRow | undefined): Listable => {
    const namesOf = (row: InstanceRow | undefined) =>
      listingOfActor(row).tools.map((tool) => tool.name);
    const upfrontOf = (listed: string[]) =>
      new Set(listed.filter((name) => loadsUpfront(name, upfrontFor(bound))));
    if (!bound) {
      const names = namesOf(undefined);
      return {
        names,
        upfront: upfrontOf(names),
      };
    }
    const inside = namesOf({ ...bound, projectId: bound.projectId ?? "-" });
    const outside = namesOf({ ...bound, projectId: null });
    const names = [...new Set([...inside, ...outside])];
    return {
      names,
      upfront: upfrontOf(names),
    };
  };

  /** The server's instructions for the session `bound`; with none, shared discovery's, as {@link toolViewOf} lists its tools. */
  const instructionsFor = (bound: InstanceRow | undefined): string =>
    handoffInstructions(
      { mayStart: bound ? bound.mayStart : [ANY_TYPE] },
      listableOf(bound),
      options.decidesKinds(),
      bound ? options.signInsWaiting(bound) : [],
      bound !== undefined && options.isCaw(bound)
    );

  /** Every MCP call running now, or answered a moment ago, that its harness can still cut (call-cuts.ts). */
  const cuts = createCallCuts(options.lifetime);

  /** Whether a POST's body is (or, batched, holds) an `initialize`. */
  const initializes = (body: unknown): boolean =>
    (Array.isArray(body) ? body : [body]).some(
      (message) =>
        typeof message === "object" &&
        message !== null &&
        "method" in message &&
        message.method === "initialize"
    );

  /**
   * Every request carries its own actor; no connection state outlives it but
   * its GET stream. Only an `initialize` is answered the instructions, which
   * read the session's whole listing to name its groups.
   */
  const open = async (binding: string | null, initialize: boolean) => {
    const bound = boundRow(binding);
    const server = new Server(
      { name: "cawco", version: "1.0.0" },
      {
        capabilities: { tools: { listChanged: true } },
        // A clean session's server says no instructions: its tools alone
        // (core `SpawnPayload.clean`).
        instructions:
          initialize && !bound?.clean ? instructionsFor(bound) : undefined,
      }
    );
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      // Send headers immediately; image generation must not sit behind HTTP first-byte deadlines.
      enableJsonResponse: false,
    });
    // A cancel names a call another POST's server runs: the hub-wide
    // registry finds it by caller and id (call-cuts.ts). This replaces the
    // SDK's own handler, which looks only in this server's requests.
    server.setNotificationHandler(CancelledNotificationSchema, (message) => {
      const { requestId, reason } = message.params;
      if (
        requestId !== undefined &&
        cuts.cancel(listingOf(binding), requestId, reason)
      ) {
        console.log(
          `[delegation-mcp] ${listingOf(binding)} cut its call ${requestId}${reason ? `: ${reason}` : ""}`
        );
      }
      return Promise.resolve();
    });
    // A session's role is fixed across items/checks. Shared OpenCode discovery
    // lists the superset; each invocation resolves its actor and enforces role.
    server.setRequestHandler(ListToolsRequestSchema, () => {
      // Read fresh, so a re-list after list_changed answers the new role.
      const row = boundRow(binding);
      const answered = listingOfActor(row);
      listedNow(listingOf(binding), answered.hash);
      return Promise.resolve({ tools: answered.tools });
    });
    server.setRequestHandler(CallToolRequestSchema, async (message, extra) => {
      const token = message.params._meta?.progressToken;
      let elapsed = 0;
      const doing = LONG_CALLS[message.params.name];
      /**
       * A long call's progress, every {@link PROGRESS_S} seconds of it, the
       * first once that much has passed, until it answers.
       */
      const heartbeat =
        doing && token !== undefined
          ? options.lifetime.fork(
              "long tool call progress",
              Effect.schedule(
                Effect.suspend(() => {
                  elapsed += PROGRESS_S;
                  return Effect.tryPromise(() =>
                    extra.sendNotification({
                      method: "notifications/progress",
                      params: {
                        progressToken: token,
                        progress: elapsed,
                        message: `${binding && options.gettingStores?.(binding) ? GETTING_STORES : doing} (${elapsed}s elapsed).`,
                      },
                    })
                  );
                }).pipe(
                  // A disconnected client cannot receive progress; that is no failure.
                  Effect.ignore
                ),
                Schedule.fixed(`${PROGRESS_S} seconds`)
              )
            )
          : undefined;
      // The tool call this request is, as Claude Code names it in `_meta`
      // (`claudecode/toolUseId`): an ask it parks is drawn at that call.
      const toolUseId = message.params._meta?.[TOOL_USE_META];
      const args = message.params.arguments ?? {};
      const cut = cuts.begin(listingOf(binding), extra.requestId);
      try {
        return await call(
          binding,
          message.params.name,
          args,
          typeof extra.requestInfo?.headers.authorization === "string"
            ? extra.requestInfo.headers.authorization
            : undefined,
          typeof toolUseId === "string" ? toolUseId : undefined,
          mcpCallKey(message.params._meta, message.params.name, args),
          cut.signal
        );
      } finally {
        cut.answered();
        heartbeat?.interruptUnsafe();
      }
    });
    await server.connect(transport);
    return { transport, server };
  };

  const bindingProblem = (bindings: string[]): Response | undefined => {
    const [binding] = bindings;
    if (bindings.length > 1 || (binding !== undefined && !binding.trim())) {
      return problemResponse({
        status: 400,
        code: "cawco-instanceid-must-one",
        detail: "CawCo instanceId must be one non-empty string",
      });
    }
    if (binding !== undefined && !options.instanceById(binding)) {
      return problemResponse({
        status: 400,
        code: "unknown-cawco-instanceid",
        detail: "Unknown CawCo instanceId",
      });
    }
    return undefined;
  };

  /**
   * Whose connection this is: the credential's session. A connection with no
   * credential names no session: it is OpenCode's shared discovery, which
   * lists the superset, and each of its calls carries its own credential.
   * An instanceId with no credential to back it is refused.
   */
  const requestBinding = (request: Request): string | null | Response => {
    const authorization = request.headers.get("authorization");
    const actor = options.credentialActor(authorization);
    if (authorization !== null && !actor) {
      return problemResponse({
        status: 401,
        code: "invalid-session-credential",
        detail: "Invalid session credential",
      });
    }
    const bindings = new URL(request.url).searchParams.getAll("instanceId");
    const invalid = bindingProblem(bindings);
    if (invalid) {
      return invalid;
    }
    if (bindings[0] !== undefined && !actor) {
      return problemResponse({
        status: 401,
        code: "sessions-cawco-connection-needs",
        detail: "A session's CawCo connection needs its session credential",
      });
    }
    if (actor && bindings[0] !== undefined && bindings[0] !== actor.id) {
      return problemResponse({
        status: 403,
        code: "session-credential-does-not",
        detail: "Session credential does not belong to the named instanceId",
      });
    }
    return actor?.id ?? null;
  };

  /**
   * A connection's standalone GET stream (Streamable HTTP): what the server
   * says unasked goes here. Its own server lives as long as the stream, is
   * remembered while it does, and is looked at once at once: a client back
   * after a hub restart onto a new build hears at once that its list moved.
   */
  const openStream = async (
    binding: string | null,
    request: Request
  ): Promise<Response> => {
    const { transport, server } = await open(binding, false);
    const response = await transport.handleRequest(request);
    if (!(response.ok && response.body)) {
      await server.close();
      return response;
    }
    const listing = listingOf(binding);
    const stream: Stream = {
      server,
      lastListed: options.toolListing(listing),
    };
    const listed = streams.get(listing) ?? new Set<Stream>();
    listed.add(stream);
    streams.set(listing, listed);
    console.info(`[delegation-mcp] stream open -> ${listing}`);
    toolsMoved([listing]);
    const ended = async () => {
      if (listed.delete(stream)) {
        if (listed.size === 0) {
          streams.delete(listing);
        }
        console.info(`[delegation-mcp] stream closed -> ${listing}`);
        await server.close();
      }
    };
    return endingWith(response, response.body, ended);
  };

  const handle = async (
    request: Request,
    parsedBody?: unknown
  ): Promise<Response> => {
    const binding = requestBinding(request);
    if (binding instanceof Response) {
      return binding;
    }
    if (request.method === "GET") {
      return await openStream(binding, request);
    }
    if (request.method !== "POST") {
      return problemResponse(
        {
          status: 405,
          code: "cawco-mcp-accepts-post",
          detail: "CawCo MCP accepts POST and GET requests only",
        },
        { Allow: "POST, GET" }
      );
    }
    // A body not parsed here is read by the transport: it may be one.
    const { transport, server } = await open(
      binding,
      parsedBody === undefined || initializes(parsedBody)
    );
    // Stateless SDK validation ignores old Mcp-Session-Id headers. Keep the
    // server alive until the POST SSE body completes, including long tools.
    const response = await transport.handleRequest(request, { parsedBody });
    if (!response.body) {
      await server.close();
      return response;
    }
    return endingWith(response, response.body, () => server.close());
  };
  /** What a session is listed, for the REST door (`cawco tools`); without one, the superset. */
  /** `own`: the session's own harness listing it (pi's host), remembered like a `tools/list`. */
  /** Nothing when `instanceId` names no session on this hub. */
  const list = (instanceId?: string, own = false) => {
    const actor = instanceId ? options.instanceById(instanceId) : undefined;
    if (instanceId !== undefined && !actor) {
      return;
    }
    const answered = listingOfActor(actor);
    if (own && actor) {
      listedNow(actor.id, answered.hash);
    }
    return { tools: answered.tools };
  };
  /**
   * The hub's own hand-off as session `actor` (Decision rules, settling.ts):
   * the `handoff` tool's one path (delegation-actions.ts `handoff`), its
   * delivery words answered, or the problem the tool would answer.
   */
  const handoffAs = (actor: InstanceRow, target: string, message: string) => {
    // The hub's own word: the hub holds what it reads, and routed it to
    // its target itself, so no reach of `actor`'s stands in its way.
    const deps = actionDeps(
      actor,
      "handoff",
      [],
      undefined,
      options.lifetime.signal
    );
    return handoffActions({
      ...deps,
      reach: { ...deps.reach, messages: () => undefined },
    }).handoff(target, message);
  };

  return {
    handle,
    call,
    list,
    toolsMoved,
    toolInputsChanged,
    handoffAs,
  };
}
