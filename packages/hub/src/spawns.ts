import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Account,
  type AccountProvider,
  accountNameAmong,
  accountProvidersOf,
  CLAUDE_PROVIDER,
  isOnePlan,
  modelScope,
  type PlacementExplain,
  type PlacementPreview,
} from "@cawco/core/accounts";
import type { ClientSpawn, HubEnvelope } from "@cawco/core/envelopes";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import {
  HARNESSES,
  harnessName,
  harnessNamed,
} from "@cawco/core/harness/kinds";
import { traitsOf } from "@cawco/core/harness/traits";
import { type MachinePath, MachinePathRefused } from "@cawco/core/machine-path";
import { type ModelListing, modelListingOn } from "@cawco/core/model-names";
import type {
  InstanceRow,
  NamedSpawn,
  ScratchWorktree,
  SendPayload,
  SessionOrigin,
  SpawnPayload,
  TabNamed,
} from "@cawco/core/protocol";
import { resumedKey, startedInOf } from "@cawco/core/protocol";
import { relaunchOf, resumeOf } from "@cawco/core/relaunch";
import { CONTROL_GET_SESSION_INFO } from "@cawco/core/session/controls";
import type { SentMessage } from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import { secondsOf } from "@cawco/core/time";
import { markWords } from "@cawco/core/words/account-lines";
import { onePlanWords } from "@cawco/core/words/one-plan";
import { type StartRefused, spawnWords } from "@cawco/core/words/spawn";
import type { SessionWorkplace } from "@cawco/core/workspace/controls";
import { ElysiaStatus, problem } from "elysia";
import {
  accessMarksFor,
  creditProviderOf,
  type KeptOff,
  keptOffIn,
  markOn,
} from "./account-marks";
import type { ClosureContext } from "./closure-context";
import type { DbShape } from "./db/index";
import type { InstanceKind } from "./db/stored-types";
import { folderMoveHold } from "./folder-move-holds";
import { handleId, isHandle } from "./handles";
import type {
  AccountUse,
  Located,
  SessionLocation,
  SettledSpawn,
} from "./hub-shapes";
import type { LabelledRow } from "./labels";
import { sessionLabel } from "./labels";
import type { createLaunches } from "./launches";
import {
  awayProblem,
  MACHINE_DISCONNECTED,
  MALFORMED_REPLY,
  MachineProblem,
  silentProblem,
} from "./machine-answers";
import type { PlacementInput, TaskAccounts } from "./placement";
import {
  accountFacts,
  place as placeAccount,
  projectAccountOf,
  standings,
  unreportedHarnessRefusal,
} from "./placement";
import { projectOfHubFolder, projectRoot } from "./project-folder";
import { type ProviderRead, readProvider } from "./rebalance";
import type { createSends } from "./sends";
import { UNREAD } from "./sends";
import type { SpawnProblem } from "./spawn-problems";
import { type createStartHolds, StartsHeld } from "./start-holds";
import {
  noModelRuns,
  nothingListed,
  type OwnDefault,
  type ProviderStandings,
  pickedModel,
  startCandidates,
  type TriedPick,
} from "./start-models";
import { TaskDoc } from "./task-file";
import { unreachable } from "./unreachable";

/**
 * Whether a start's first turn names its session: a fresh one its start
 * left untitled. A start that carries its title (a summariser, a delegate)
 * is named already, so its first message, a summariser's whole transcript
 * prompt among them, is never read for one; a resumed one's next turn is
 * not its first.
 */
export const awaitsItsName = (
  payload: Pick<SpawnPayload, "resume" | "title">
): boolean => !(resumedKey(payload) || payload.title);

/** The states a row is in while its machine may run its process. */
const MAY_RUN: ReadonlySet<string> = new Set(["running", "starting"]);

/**
 * The hub row is the single authority for an instance's session key. A spawn
 * addressed to an existing row resumes under the row's key, whatever the
 * client sent: the dashboard once resumed two opencode sessions under their
 * cawco instance ids, the harness rejected both, and the rows went `error`.
 * A row that never reported a key has nothing to resume, and a key the
 * client made up for it is refused rather than tried. A start of an existing
 * row names the row's harness: its key is that harness's. A page knows a
 * session's key and not whether anyone ever wrote in its conversation: one
 * the row starts again from nothing (core `relaunchOf`) resumes none, unless
 * its process may run, which the machine then takes back. Nor does it know
 * what a fork that has no conversation of its own yet was made from: that
 * one is forked again from there, or refused where it can't be. Mutates
 * `payload` in place; returns the reason the spawn must be refused, or
 * `undefined` when it may go out.
 */
export const enforceRowSessionKey = (
  row: InstanceRow | undefined,
  payload: NamedSpawn
): string | undefined => {
  if (!row) {
    return undefined;
  }
  if (payload.harness !== row.harness) {
    return `instance ${row.id} runs on ${row.harness}; refusing to start it on ${payload.harness}`;
  }
  if (!row.sessionId && row.forkStart) {
    const plan = relaunchOf(row);
    if (plan.kind === "refused") {
      return plan.reason;
    }
    payload.resume = resumeOf(plan).resume;
    return undefined;
  }
  const asked = resumedKey(payload);
  if (asked === undefined) {
    return undefined;
  }
  if (!row.sessionId) {
    return `instance ${row.id} has no session key on record; refusing to resume it under "${asked}"`;
  }
  if (asked !== row.sessionId && payload.resume) {
    console.warn(
      `[hub] spawn ${row.id} asked to resume "${asked}"; using the row's session key "${row.sessionId}"`
    );
    payload.resume.sessionKey = row.sessionId;
  }
  if (
    relaunchOf(row).kind === "fresh" &&
    (payload.relaunch === true || !MAY_RUN.has(row.status))
  ) {
    payload.resume = undefined;
  }
  return undefined;
};

/** The account a start is placed on, and placement's word on how and why (core `PlacementExplain`). */
type Placed = { accountId?: string } & Partial<
  Pick<PlacementExplain, "strategy" | "why">
>;

/**
 * Where a start goes: the account it runs on (none: no CawCo account), and
 * the model it runs, which its harness is handed; `hubModel`, whether the hub
 * chose that model ({@link modelFor}) rather than the start or the
 * conversation it goes on with, which its row keeps (schema
 * `instances.hubModel`).
 */
export interface Started extends Placed {
  hubModel: boolean;
  model: string;
}

/** A start placed nowhere: why, to whoever started it, and to one whose send waits for it where that reads otherwise (core spawn.ts `StartRefused`). */
interface NotPlaced
  extends
    Pick<StartRefused, "refusal" | "unlisted">,
    Partial<Pick<StartRefused, "waits">> {
  status?: 404 | 409;
}

/** A start the placement answer is asked about (`GET /api/accounts/placement`'s query, account_read). */
export interface PlacementQuery {
  account?: string;
  /** The session's directory: what pi's `default` is there. */
  cwd?: string;
  forkOf?: string;
  harness: string;
  kind?: "yours" | "delegates";
  machineId: string;
  model?: string;
  projectId?: string;
  taskId?: string;
  type?: string;
}

/** Why a start that names no harness is refused. */
const HARNESS_UNNAMED = `A start names the harness it runs on (${HARNESSES.join(", ")}).`;

/**
 * `payload` as a {@link NamedSpawn}, or why it is none: every start names a
 * harness CawCo runs, and nothing stands in for one it left out.
 */
export const namedSpawn = (
  payload: ClientSpawn
): NamedSpawn | { refusal: string } => {
  const harness = harnessNamed(payload.harness);
  return harness
    ? { ...payload, harness }
    : {
        refusal: `${HARNESS_UNNAMED} This one named ${payload.harness ?? "none"}.`,
      };
};

/** A spawn asking for scratch isolation, or for a session that is never stored. */
export const peekKind = (
  payload: Pick<SpawnPayload, "persistSession" | "scratch">
): InstanceKind =>
  payload.scratch || payload.persistSession === false ? "scratch" : "mainline";

/** The session that started a spawn (`SpawnPayload.parent`), so its row nests under it. */
export const peekParent = ({
  parent,
}: Pick<SpawnPayload, "parent">): {
  parentInstanceId?: string;
  parentToolUseId?: string;
} => ({
  ...(parent ? { parentInstanceId: parent.instanceId } : {}),
  ...(parent?.toolUseId === undefined
    ? {}
    : { parentToolUseId: parent.toolUseId }),
});

/**
 * A delegate's effective permission mode, resolved to the ROOT of its delegate
 * tree. A delegate spawned by another delegate carries no `permissionMode` of
 * its own (the opencode plugin's `delegate` tool omits it), so the daemon's
 * `autoAllows` would park its tool asks even though the tree's root session
 * runs under `bypassPermissions`. Walk `parentInstanceId` up to the root and
 * inherit its mode, so the child spawns with it explicitly and the row records
 * it. `rowOf` reads one listed row by its key; `parentInstanceId` is the
 * spawn's immediate parent.
 */
const resolveDelegatePermissionMode = (
  rowOf: (id: string) => InstanceRow | undefined,
  parentInstanceId: string
): string | undefined => {
  const seen = new Set<string>();
  let current: string | undefined = parentInstanceId;
  while (current && !seen.has(current)) {
    seen.add(current);
    const row = rowOf(current);
    if (!row) {
      break;
    }
    const parent = row.parentInstanceId;
    if (parent && parent !== current) {
      current = parent;
      continue;
    }
    return row.permissionMode ?? undefined;
  }
  return undefined;
};

export type SpawnsContext = Pick<
  ClosureContext,
  | "accountProviderFor"
  | "accountStartRefusal"
  | "accountWords"
  | "awaitingFirstTurn"
  | "lifetime"
  | "awayError"
  | "db"
  | "forgetPending"
  | "forkedFromOf"
  | "harnessReportOf"
  | "hasAccountToRun"
  | "heldClaim"
  | "homeLoginMoveOf"
  | "inFlightRefusal"
  | "knownProviders"
  | "launchAccount"
  | "launchClaims"
  | "machineCalls"
  | "machineFault"
  | "machineName"
  | "modelListing"
  | "openInstance"
  | "owedMoves"
  | "owedOn"
  | "pending"
  | "ownDefaultOf"
  | "projectTypes"
  | "refusedHarness"
  | "registry"
  | "resolvedModel"
  | "sessionName"
  | "ownMachineIdRead"
  | "settleMode"
  | "signinsFor"
  | "signinsHeard"
  | "startHold"
  | "typeSettingsOf"
  | "unsignedHarness"
  | "workItems"
  | "startingSetOf"
  | "startsOnHomeLogin"
> &
  Pick<ReturnType<typeof createLaunches>, "bounded" | "startFolderOf"> &
  Pick<ReturnType<typeof createSends>, "deliverSend"> &
  Pick<ReturnType<typeof createStartHolds>, "sendSpawn">;

export const createSpawns = (ctx: SpawnsContext) => {
  /**
   * Each machine whose answer to a locate's ask (`getSessionInfo`) was no
   * reply of its type, by machine and method ({@link sayUnlocating}).
   */
  const malformedSaid = new Set<string>();

  /**
   * A harness's failed answer to whether it holds session `id`, said in the
   * log. A reply that is not its type ({@link MALFORMED_REPLY}) is a fault
   * of that machine's agent, the same at every ask: said the first time
   * per machine and method, not at every locate and harness that meets it.
   */
  const sayUnlocating = (
    id: string,
    machineId: string,
    harness: HarnessKind,
    failed: { error: string | undefined; code?: typeof MALFORMED_REPLY }
  ): void => {
    const malformed = failed.code === MALFORMED_REPLY;
    const said = `${machineId}\n${CONTROL_GET_SESSION_INFO}`;
    if (malformed && malformedSaid.has(said)) {
      return;
    }
    if (malformed) {
      malformedSaid.add(said);
    }
    console.warn(
      `[hub] locating ${id}: ${ctx.machineName(machineId)}'s ${harness} couldn't say whether it holds it: ${failed.error ?? "no reason given"}`
    );
  };

  /**
   * WHERE a conversation lives: which machine, which folder, which harness.
   *
   * A session id is a uuid and does not collide, so it identifies a
   * conversation completely — but it does not LOCATE one, and the two got
   * conflated. Every link carried the machine and folder around as query
   * parameters, and every client kept its own copy in a capped
   * most-recently-used record. Both were caches of a fact the fleet already
   * knew, and when a cache was lost or evicted the conversation became
   * unreachable: not missing, just unaddressed.
   *
   * So the fleet answers instead. The hub's own row first, which covers
   * everything it ever spawned or adopted. Failing that, ask the connected
   * machines whether they hold a transcript under that id — the harnesses
   * already answer exactly this question, and asking one id is a lookup
   * rather than the fleet-wide directory sweep a catalogue read would be
   * (898 files and 1.1GB on one machine here, which is why the catalogue is
   * capped and why a capped catalogue was never the thing to resolve
   * against). Each harness the machine reports is asked, because the control
   * goes to ONE adapter and only the one that wrote the transcript can find
   * it; a machine whose harnesses have not reported yet is asked about every
   * kind. A machine that is away cannot be asked: one whose last catalog
   * (machine-calls.ts `keptOn`) holds the id answers `away`, so its readers wait for it
   * rather than hear that nothing goes by the id.
   *
   * The answer is kept, so a conversation is located once per hub lifetime
   * and every reader after the first is a map lookup. Deliberately in
   * memory: this is a cache of something the machines can always be asked
   * again, and a stale row on disk claiming a transcript lives somewhere it
   * no longer does would be worse than the question being asked twice.
   */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: resolves a session's location from the cache, the stored row, or a live ask across every machine and harness in one place; splitting it would scatter the fallback order this depends on.
  const locateSession = async (id: string): Promise<Located> => {
    if (ctx.db.hiddenSession(id)) {
      return { kind: "nowhere" };
    }
    const known = ctx.machineCalls.locations.get(id);
    if (known !== undefined) {
      return known ? { kind: "found", at: known } : { kind: "nowhere" };
    }

    const [row] = ctx.db.getInstancesByIds([id]);
    if (row) {
      // The row is the single authority for its session: a row that never
      // reported a key holds nothing locatable, and no machine is asked under
      // a guessed one. Not cached, so the key it reports later is found.
      // Rows are written before their harness address is known.
      if (!row.sessionId) {
        return { kind: "nowhere" };
      }
      const found: SessionLocation = {
        id,
        machineId: row.machineId,
        sessionId: row.sessionId,
        cwd: row.cwd ?? "",
        harness: row.harness,
      };
      ctx.machineCalls.locations.set(id, found);
      return { kind: "found", at: found };
    }

    // Nobody spawned it here, so it is a transcript somebody left on a disk.
    // Ask the machines that are actually reachable, newest contact first.
    // A machine that did not answer is not one without it: the locate is
    // a miss only when every machine asked answered.
    const silent: string[] = [];
    for (const agent of ctx.db.namedMachines()) {
      if (!ctx.registry.agent(agent.machineId)) {
        continue;
      }
      const reported = ctx.db.agentHarnesses(agent.machineId) ?? [];
      const kinds =
        reported.length > 0
          ? reported.map((report) => report.harness)
          : HARNESSES;
      // One machine, every adapter at once: the asks are independent reads and
      // the machine answers them concurrently, so the wait is the slowest one
      // rather than their sum.
      const answers = await Promise.all(
        kinds.map(async (harness) => {
          // A location kept for every asker after it: the hub holds the read.
          const answer = await ctx.machineCalls.readStoppable(
            agent.machineId,
            CONTROL_GET_SESSION_INFO,
            [id],
            {
              caller: "where a conversation lives",
              harness,
              signal: ctx.lifetime.signal,
            }
          );
          switch (answer.kind) {
            case "unanswered":
              return "unanswered" as const;
            case "answered": {
              // A lookup that failed (a store that couldn't be read, a
              // harness CLI npm moved aside) is no word that the machine
              // holds no such session: remembered as nowhere, it stood as a
              // 404 for the hub's lifetime, past the store being readable
              // again. It counts as not answered, and is asked again.
              if (!answer.value.ok) {
                sayUnlocating(id, agent.machineId, harness, answer.value);
                return "unanswered" as const;
              }
              // `null`: this harness there holds no session under the id.
              const info = answer.value.result;
              return info?.sessionId
                ? { harness, sessionId: info.sessionId, info }
                : null;
            }
            default:
              throw unreachable(answer);
          }
        })
      );
      const hit = answers.find(
        (answer): answer is Exclude<typeof answer, null | "unanswered"> =>
          answer !== null && answer !== "unanswered"
      );
      if (!hit) {
        if (answers.includes("unanswered")) {
          silent.push(agent.machineId);
        }
        continue;
      }
      const found: SessionLocation = {
        id,
        machineId: agent.machineId,
        sessionId: hit.sessionId,
        cwd: hit.info.cwd ?? "",
        harness: hit.harness,
      };
      ctx.machineCalls.locations.set(id, found);
      return { kind: "found", at: found };
    }

    // A machine that is away keeps it, by its last catalog: not remembered,
    // so the machine's return finds it.
    const keeper = ctx.db
      .machineFacts()
      .find(
        (agent) =>
          !ctx.registry.agent(agent.machineId) &&
          ctx.machineCalls.keptOn.get(agent.machineId)?.has(id)
      );
    if (keeper) {
      return { kind: "away", machineId: keeper.machineId };
    }
    // Not known: nothing is cached, and the caller says who did not answer.
    if (silent.length > 0) {
      console.warn(
        `[hub] locating ${id}: ${silent.map(ctx.machineName).join(", ")} did not answer; not remembered as nowhere`
      );
      return { kind: "unanswered", machines: silent };
    }
    // Remembered as unknown too, so a bad id cannot make every render sweep
    // the fleet. A machine coming online clears this (see `locations`).
    ctx.machineCalls.locations.set(id, null);
    return { kind: "nowhere" };
  };

  /**
   * What a tab's id names (`POST /api/instances/named`, core `TabNamed`),
   * asked in the order a read resolves it: a row (a former id read as its
   * session's), a row's harness key, the one row a short id begins, an ask
   * parked under it (a pane that is that ask's card), else a stored
   * conversation located on the machines connected now. `machine`, the one
   * the tab remembers the conversation on, away: unknown, never none.
   */
  const tabNamed = async (
    asked: string,
    machine: string | null
  ): Promise<TabNamed> => {
    const session = (id: string): TabNamed => ({ asked, kind: "session", id });
    const now = ctx.db.instanceIdOf(asked);
    if (ctx.db.getInstancesByIds([now]).length > 0) {
      return session(now);
    }
    const keyed = ctx.db.instanceBySessionId(asked);
    if (keyed) {
      return session(keyed.id);
    }
    if (isHandle(asked)) {
      const [only, ...more] = ctx.db.find.idsByPrefix(handleId(asked));
      if (only && more.length === 0) {
        return session(only);
      }
    }
    if (ctx.pending.list().some((parked) => parked.instanceId === asked)) {
      return session(asked);
    }
    if (machine && !ctx.registry.agent(machine)) {
      return { asked, kind: "unknown" };
    }
    const located = await locateSession(asked);
    switch (located.kind) {
      case "found":
        return session(asked);
      case "nowhere":
        return { asked, kind: "none" };
      case "away":
      case "unanswered":
        return { asked, kind: "unknown" };
      default:
        throw unreachable(located);
    }
  };

  /**
   * Summariser turns a continuation is waiting on, by instance id. Settled by
   * frames the hub already reads: the turn's `result`, an `error` frame, or
   * the session stopping before it answered — or its machine going away. What
   * it answered is then read from its transcript.
   */
  const turnWaiters = new Map<
    string,
    {
      machineId: string;
      resolve: () => void;
      reject: (error: Error) => void;
    }
  >();

  /** Who hears that a session started a delegate (project-offers.ts). */
  const delegateSpawned = new Set<(parentInstanceId: string) => void>();

  /**
   * A spawn sent on a session's behalf — a relayed one, or a work item's —
   * recorded as every spawn is: the row is what puts it in the rail. A
   * conversation that starts here is named by its first turn.
   */
  /**
   * The accounts a project task allows its attempts (`accounts:`), read
   * from its file at each placement: null is every account (no line, or a
   * line that reads as an empty list). An `accounts:` line that does not
   * read whole is `unread`, its sentences quoted (task-file.ts
   * `listUnread`): what of it reads is not the allow-list it meant, and a
   * list left with none would read as every account.
   */
  const taskAccounts = (
    projectId: string | null | undefined,
    taskId: string | null | undefined
  ): TaskAccounts => {
    if (!(projectId && taskId)) {
      return { accounts: null };
    }
    const indexed = ctx.db.taskStanding(projectId, taskId);
    if (!indexed) {
      return { accounts: null };
    }
    const root = projectRoot(projectId);
    if (root instanceof ElysiaStatus) {
      return { accounts: null };
    }
    try {
      const doc = new TaskDoc(
        indexed.path,
        readFileSync(join(root, indexed.path), "utf8")
      );
      const unread = doc.unreadOfList("accounts");
      if (unread.length > 0) {
        return { path: indexed.path, unread: unread.join(" ") };
      }
      const { accounts } = doc.read().fields;
      return { accounts: accounts.length > 0 ? accounts : null };
    } catch {
      return { accounts: null };
    }
  };

  /**
   * Everything placement reads for a session about to start on `machineId`
   * (placement.ts): its provider's accounts, where they are signed in, their
   * readings and bench, the project's and task's lists, the delegate type's
   * preference, and who started it.
   */
  /**
   * What a spawn itself asks of placement: who started it, the account it
   * picked, its delegate type's preference, and its project's and task's
   * allow-lists.
   */
  const spawnAsks = (
    payload: SpawnPayload,
    task: { accounts?: string[] | null; projectId?: string | null }
  ): Pick<
    PlacementInput,
    | "explicit"
    | "kind"
    | "projectAccount"
    | "projectAccounts"
    | "taskAccounts"
    | "typeAccount"
  > => {
    const projectId = payload.projectId ?? task.projectId ?? undefined;
    const project = projectId ? ctx.db.project(projectId) : undefined;
    const type = payload.delegateType;
    const typeAccount = type
      ? ctx.projectTypes.resolveTypeFor(type.projectId ?? projectId, type.name)
          ?.account
      : undefined;
    const { parentInstanceId } = peekParent(payload);
    return {
      kind: parentInstanceId || payload.spawnedBy ? "delegates" : "yours",
      projectAccounts: project?.accounts ?? null,
      taskAccounts: task.accounts ?? null,
      // The start's own account wins over its project's (placement.ts `place`).
      ...(payload.account ? { explicit: payload.account } : {}),
      ...projectAccountOf(project, (id) => ctx.db.areas.get(id)?.name ?? null),
      ...(typeAccount ? { typeAccount } : {}),
    };
  };

  const placementInput = (
    machineId: string,
    payload: NamedSpawn,
    task: { accounts?: string[] | null; projectId?: string | null },
    fork: { accountId: string | null } | undefined
  ): PlacementInput | undefined => {
    const provider = ctx.accountProviderFor(
      machineId,
      payload.harness,
      payload.model,
      payload.account
    );
    return provider
      ? providerInput(provider, machineId, payload, task, fork)
      : undefined;
  };

  /** {@link placementInput} for the accounts of `provider`, signed in on `machineId` or not. */
  const providerInput = (
    provider: AccountProvider,
    machineId: string,
    payload: NamedSpawn,
    task: { accounts?: string[] | null; projectId?: string | null },
    fork: { accountId: string | null } | undefined
  ): PlacementInput => {
    const asks = spawnAsks(payload, task);
    const routing = ctx.db.accounts.routing(provider);
    const now = Date.now();
    return {
      ...accountFacts(ctx.db, provider, ctx.signinsFor(payload.harness)),
      harness: payload.harness,
      routing,
      machineId,
      machineName: ctx.db
        .machineFacts()
        .find((agent) => agent.machineId === machineId)?.hostname,
      model: payload.model,
      ...asks,
      ...(fork ? { fork } : {}),
      ...carryTestFor(provider, asks.kind),
      now,
    };
  };

  /**
   * `provider`'s accounts as a start at `now` is placed by them: the figures
   * every decision reads (rebalance.ts `readProvider`), so a start never
   * lands where a forecast moves off, and the forecast's walk
   * (forecast.ts `carrySequence`) asks placement what a start would.
   */
  const startsRead = (provider: AccountProvider, now: number): ProviderRead =>
    readProvider(ctx.db, provider, now, owedTargets());

  /**
   * What placement's run-out test reads (placement `paces`, `burn` and
   * `arrivals`), for every strategy: each of `provider`'s accounts' paces,
   * the burn a new session of `kind` brings, and the sessions already
   * arriving on each account.
   */
  const carryTestFor = (
    provider: AccountProvider,
    kind: "yours" | "delegates"
  ): Pick<PlacementInput, "arrivals" | "burn" | "paces"> => {
    const read = startsRead(provider, Date.now());
    return {
      paces: read.paces,
      burn: read.kinds[kind],
      arrivals: read.arrivals,
    };
  };

  /**
   * The account each session is on its way to and not on yet, by session: a
   * move owed to its turn's end ({@link owedMoves}), or a launch
   * placed and still carrying its conversation there ({@link launchClaims}).
   */
  const owedTargets = (): Map<string, string> => {
    const owed = new Map<string, string>();
    for (const [id, one] of ctx.owedMoves.list()) {
      if (one.to !== undefined) {
        owed.set(id, one.to);
      }
    }
    for (const id of ctx.launchClaims.keys()) {
      const to = ctx.heldClaim(id);
      if (to) {
        owed.set(id, to);
      }
    }
    return owed;
  };

  /**
   * The account a spawn already has, so nothing is placed: its row's (an
   * account is for the session's whole life), or, for a resumed conversation,
   * the account of the row it was stored under (its transcript is there).
   * Undefined for a session to place: a new one, a fork, or a conversation
   * that ran on no account (the machine carries it into the placed one's dir).
   */
  const accountHeld = (
    payload: SpawnPayload
  ): { accountId?: string } | undefined => {
    const [row] = ctx.db.getInstancesByIds([payload.instanceId]);
    if (row?.accountId) {
      return { accountId: row.accountId };
    }
    const { resume } = payload;
    if (!resume || resume.fork) {
      return undefined;
    }
    const origin = ctx.db.instanceBySessionId(resume.sessionKey);
    return origin?.accountId ? { accountId: origin.accountId } : undefined;
  };

  /**
   * The account a row opened for a launch names now. A Claude conversation
   * resumed onto an account it is not on yet (one placed now, its origin on
   * none) has its data carried there by that launch, so the row names the
   * account only once the launch says so ({@link launchClaims}); meanwhile
   * it names the account the conversation is on.
   */
  const openedAccount = (
    payload: SpawnPayload,
    placed: { accountId?: string }
  ): { accountId?: string } => {
    const on = placed.accountId ? { accountId: placed.accountId } : {};
    if (
      !(traitsOf(payload.harness).accountDir && payload.resume) ||
      payload.resume.fork ||
      !placed.accountId
    ) {
      return on;
    }
    const held = accountHeld(payload);
    if (held?.accountId === placed.accountId) {
      return on;
    }
    ctx.launchClaims.set(payload.instanceId, {
      accountId: placed.accountId,
      at: Date.now(),
    });
    return held ?? {};
  };

  /**
   * The account a session about to open runs on, and the model it runs: its
   * row's account, when it has one (an account is for the session's whole
   * life); a resumed conversation's stays where its transcript is; a fork
   * takes its origin's; anything else is placed. Its model is the one it
   * picked, else the one its row or the conversation it resumes ran on,
   * else the one the hub names for it ({@link modelFor}): the harness is
   * handed it, and never runs on a default of its own. `task`: the project
   * and task of its work item, whose allow-lists it keeps to. `own`: what
   * its harness's machine said it would run on by itself, where that was
   * asked (pi, server.ts `ownDefaultOf`). A refusal is a sentence for
   * whoever asked.
   */
  const placeSpawn = (
    machineId: string,
    payload: NamedSpawn,
    task: { projectId?: string | null; taskId?: string | null } = {},
    own?: OwnDefault,
    /** `ask`: a check of the start, which claims no account (server.ts `startChecks`). */
    use: AccountUse = "claim"
  ): Started | NotPlaced => {
    const on: typeof runsOn = (onMachine, spawn, chosen) =>
      runsOn(onMachine, spawn, chosen, use);
    // Checked here, in the same synchronous step as the row's write that
    // follows: a project deleted after it was picked refuses the start.
    if (payload.projectId && !ctx.db.project(payload.projectId)) {
      return {
        status: 404,
        refusal: `The project "${payload.projectId}" was deleted, so the session can't start in it. Pick another.`,
      };
    }
    // A machine's agent registers before it reads its harnesses: until a
    // harness has reported, nothing says it is installed there or who is
    // signed in to it, so nothing starts on it.
    const { harness } = payload;
    const report = ctx.harnessReportOf(machineId, harness);
    if (!(report && ctx.signinsHeard(harness, machineId))) {
      return {
        refusal: unreportedHarnessRefusal(ctx.machineName(machineId), harness),
      };
    }
    // A machine that refuses every start of this harness's CLI (not
    // installed, Claude Code's version not said yet or too old) is refused
    // for that, in the words its row says: its report is filed signed out
    // then (no dir was asked), which the account's check would read as no
    // account at all.
    const refused = ctx.refusedHarness(machineId, harness);
    if (refused) {
      return { refusal: refused };
    }
    // Nothing to run on where no account is signed in for the harness:
    // refused for that, before its models are asked of, which it lists only
    // for a signed-in account. A session an account holds is refused below
    // for that account, by its name.
    const held = accountHeld(payload);
    const unsigned =
      held?.accountId && ctx.db.accounts.get(held.accountId)
        ? undefined
        : ctx.unsignedHarness(machineId, harness);
    if (unsigned) {
      return { refusal: unsigned };
    }
    const model = pickedModel(payload.model) ?? conversationModel(payload);
    if (!model) {
      return modelFor(machineId, payload, task, own, held, on);
    }
    const asked = { ...payload, model };
    if (held) {
      return withModel(on(machineId, asked, held), model);
    }
    const placed = placedNew(machineId, asked, task);
    return "refusal" in placed
      ? placed
      : withModel(on(machineId, asked, placed), model);
  };

  /** `chosen` with the model it runs on, the start's or its conversation's, or its refusal as it is. */
  const withModel = <T extends object>(
    chosen: T | NotPlaced,
    model: string
  ): (T & { hubModel: false; model: string }) | NotPlaced =>
    "refusal" in chosen ? chosen : { ...chosen, model, hubModel: false };

  /**
   * `chosen` when the session can run on it on `machineId`: held, resumed,
   * forked or placed, an account with no sign-in on the machine has no dir
   * there to run in, so the start is refused. This claims the account a
   * row with none is placed on ({@link ClosureContext.accountStartRefusal}).
   */
  const runsOn = <T extends { accountId?: string }>(
    machineId: string,
    payload: NamedSpawn,
    chosen: T,
    use: AccountUse = "claim"
  ): T | { refusal: string } => {
    const [row] = ctx.db.getInstancesByIds([payload.instanceId]);
    const refusal = ctx.accountStartRefusal(
      machineId,
      {
        accountId: chosen.accountId,
        harness: payload.harness,
        model: payload.model,
      },
      row ? ctx.sessionName(row) : payload.title || "this session",
      use
    );
    return refusal ? { refusal } : chosen;
  };

  /**
   * The model a start that picked none goes on running when it goes on from
   * a conversation: its own row's (a start again of a session), else the
   * row of the conversation it resumes or forks. Undefined for a new one,
   * and for a row that never named one.
   */
  const conversationModel = (payload: NamedSpawn): string | undefined => {
    const [row] = ctx.db.getInstancesByIds([payload.instanceId]);
    const own = pickedModel(row?.model);
    if (own || !payload.resume) {
      return own;
    }
    return pickedModel(
      ctx.db.instanceBySessionId(payload.resume.sessionKey)?.model
    );
  };

  /**
   * The model a start that picked none runs on, named by the hub before it
   * spawns (start-models.ts): of the models its harness lists on
   * `machineId` in its order ({@link startCandidates}: its own default
   * first, then the picker's order), the first an account can take now.
   * For a session an account holds (`held`), the first that account runs.
   * Any other is placed as a picked model is ({@link placedNew}), so a
   * model whose account is benched, past its reserve or at its limit is
   * passed over, as is one that runs on no CawCo account. `runs`: whether
   * the session can run on what was chosen ({@link runsOn}); absent, it is
   * only asked of placement, nothing claimed. `tried`: the models and
   * accounts a refused first turn already ran on ({@link startModelAfter}),
   * none of which is named again. None: why, naming each account
   * ({@link noModelRuns}).
   */
  const modelFor = (
    machineId: string,
    payload: NamedSpawn,
    task: { projectId?: string | null; taskId?: string | null },
    own: OwnDefault | undefined,
    held: { accountId?: string } | undefined,
    runs?: typeof runsOn,
    tried: readonly TriedPick[] = []
  ): Started | NotPlaced => {
    const listing = listingFor(machineId, payload);
    const order = startCandidates(listing, own);
    const heldOn = held?.accountId
      ? ctx.db.accounts.get(held.accountId)
      : undefined;
    if (order.models.length === 0) {
      const unsigned = notSignedIn(machineId, payload, heldOn && held);
      return unsigned
        ? { refusal: unsigned }
        : nothingListed(
            payload.harness,
            ctx.machineName(machineId),
            listing,
            ctx.hasAccountToRun(machineId, payload.harness) ||
              ctx.harnessReportOf(machineId, payload.harness)?.auth ===
                "authenticated"
          );
    }
    const found =
      held && heldOn
        ? heldModel(machineId, payload, order.models, heldOn, held, runs)
        : placedModel(machineId, payload, task, order, runs, tried);
    if (!("refusal" in found)) {
      console.info(
        spawnWords.startModel.namedLine(
          payload.instanceId,
          found.model,
          found.model === order.own
            ? spawnWords.startModel.ownDefault
            : spawnWords.startModel.nextListed(order.own)
        )
      );
    }
    return found;
  };

  /**
   * Why a harness that lists nothing on `machineId` never will as it stands:
   * the machine refuses its CLI, or no account is signed in there for it to
   * list (the account the session is `held` on, else any). Undefined when it
   * is only yet to list them.
   */
  const notSignedIn = (
    machineId: string,
    payload: NamedSpawn,
    held: { accountId?: string } | undefined
  ): string | undefined => {
    const refused = ctx.refusedHarness(machineId, payload.harness);
    if (refused || !held) {
      return refused ?? ctx.unsignedHarness(machineId, payload.harness);
    }
    const on = runsOn(machineId, payload, held, "ask");
    return "refusal" in on ? on.refusal : undefined;
  };

  /**
   * The models a start's harness lists on `machineId` (server.ts
   * `modelListing`). A Claude start on the machine's own login while it
   * moves into CawCo ({@link ClosureContext.startsOnHomeLogin}) runs on the
   * account it moves into, so that account's catalog is what it lists.
   */
  const listingFor = (machineId: string, payload: NamedSpawn): ModelListing => {
    const move = ctx.startsOnHomeLogin(machineId, payload)
      ? ctx.homeLoginMoveOf(machineId, payload)
      : undefined;
    if (!move) {
      return ctx.modelListing(machineId, payload.harness);
    }
    const catalog = ctx.db.accounts
      .catalogs()
      .find((one) => one.accountId === move.accountId);
    return modelListingOn(payload.harness, {
      catalogs: catalog ? [catalog.models] : [],
    });
  };

  /** The providers whose accounts `model` of `payload`'s harness bills to on `machineId` (core `accountProvidersOf`). */
  const providersOf = (
    machineId: string,
    harness: HarnessKind,
    model: string
  ): AccountProvider[] =>
    accountProvidersOf(
      harness,
      ctx.resolvedModel(machineId, harness, model) ?? model
    );

  /**
   * {@link modelFor} for a session `account` holds: the first of `models`
   * that account runs, if the session can run on it there.
   */
  const heldModel = (
    machineId: string,
    payload: NamedSpawn,
    models: readonly string[],
    account: Account,
    held: { accountId?: string },
    runs: typeof runsOn | undefined
  ): Started | { refusal: string } => {
    const { harness } = payload;
    const opened = models.filter((one) =>
      providersOf(machineId, harness, one).includes(account.provider)
    );
    const name = accountNameAmong(account, ctx.db.accounts.list());
    const now = Date.now();
    /** Why `one` keeps off the account: its provider's credit mark, else its own access mark, in a refusal's words. */
    const refusedOf = (one: string): string | undefined => {
      const mark = markOn(
        keptOffIn(ctx.db, harness, ctx.resolvedModel(machineId, harness, one)),
        account.id
      );
      return mark ? markWords(mark, name, now) : undefined;
    };
    const model = opened.find((one) => refusedOf(one) === undefined);
    const refused = [...new Set(opened.flatMap((one) => refusedOf(one) ?? []))];
    if (!model && refused.length > 0) {
      const [row] = ctx.db.getInstancesByIds([payload.instanceId]);
      return {
        refusal: spawnWords.startModel.heldRefused(
          row ? ctx.sessionName(row) : payload.title || "this session",
          name,
          refused,
          harnessName(harness),
          ctx.machineName(machineId)
        ),
      };
    }
    if (!model) {
      const [row] = ctx.db.getInstancesByIds([payload.instanceId]);
      return {
        refusal: spawnWords.startModel.heldUnlisted(
          row ? ctx.sessionName(row) : payload.title || "this session",
          name,
          harnessName(harness),
          ctx.machineName(machineId)
        ),
      };
    }
    const chosen = runs ? runs(machineId, { ...payload, model }, held) : held;
    return "refusal" in chosen ? chosen : { ...chosen, model, hubModel: true };
  };

  /**
   * {@link modelFor} for a session no account holds: each model in
   * `order` placed as a picked one is ({@link placedNew}), the first that
   * places and runs. Placement reads a model by its provider, its scope, the
   * provider its credit marks are for and the accounts not enabled for it
   * alone, so each such set is placed once, however many models share it.
   * A model whose account is one it ran on among `tried` is passed over,
   * whatever placement reads of that account now.
   */
  const placedModel = (
    machineId: string,
    payload: NamedSpawn,
    task: { projectId?: string | null; taskId?: string | null },
    order: { models: string[]; own: string | null },
    runs: typeof runsOn | undefined,
    tried: readonly TriedPick[]
  ): Started | NotPlaced => {
    const placedBy = new Map<string, ReturnType<typeof placedNew>>();
    const access = ctx.db.accounts.access();
    const refusals = new Map<AccountProvider, string[]>();
    const refusedBy = (provider: AccountProvider, refusal: string): void => {
      refusals.set(provider, [
        ...new Set([...(refusals.get(provider) ?? []), refusal]),
      ]);
    };
    for (const model of order.models) {
      const provider = ctx.accountProviderFor(
        machineId,
        payload.harness,
        model,
        payload.account
      );
      if (!provider) {
        continue;
      }
      const asked = { ...payload, model };
      const resolved = ctx.resolvedModel(machineId, payload.harness, model);
      const key = [
        provider,
        modelScope(model) ?? "",
        creditProviderOf(payload.harness, resolved) ?? "",
        ...accessMarksFor(access, resolved)
          .map((one) => one.accountId)
          .sort(),
      ].join("\u0000");
      const placed =
        placedBy.get(key) ?? placedNew(machineId, asked, task, true);
      placedBy.set(key, placed);
      if ("refusal" in placed && placed.status) {
        return placed;
      }
      const chosen = pickOn(machineId, asked, placed, resolved, tried, runs);
      if (!("refusal" in chosen)) {
        return { ...chosen, model, hubModel: true };
      }
      refusedBy(provider, chosen.waits ?? chosen.refusal);
    }
    return whyNoModelRuns(machineId, payload, task, order, refusals);
  };

  /**
   * {@link placedModel}'s account for `asked`, as placement put it
   * (`placed`), when the session can run on it there ({@link runsOn},
   * when `runs` asks). Passed over, in placement's words, when it is an
   * account the model (`resolved`, as its harness runs it) already ran on
   * among `tried`.
   */
  const pickOn = (
    machineId: string,
    asked: NamedSpawn,
    placed: Placed | NotPlaced,
    resolved: string | null | undefined,
    tried: readonly TriedPick[],
    runs: typeof runsOn | undefined
  ): Placed | NotPlaced => {
    if ("refusal" in placed) {
      return placed;
    }
    const { accountId } = placed;
    if (
      accountId &&
      resolved &&
      tried.some((one) => one.accountId === accountId && one.model === resolved)
    ) {
      return {
        refusal: spawnWords.startModel.tried(
          resolved,
          ctx.accountWords(accountId)
        ),
      };
    }
    // A session a refusal moves on from one plan goes on no other plan of
    // its provider (core `isOnePlan`): another model of another provider,
    // or nothing.
    const plan = accountId ? ctx.db.accounts.get(accountId) : undefined;
    const ranOn =
      plan && isOnePlan(plan)
        ? tried.find((one) => {
            const before = ctx.db.accounts.get(one.accountId);
            return (
              before !== undefined &&
              before.id !== plan.id &&
              before.provider === plan.provider &&
              isOnePlan(before)
            );
          })
        : undefined;
    if (plan && ranOn) {
      return {
        refusal: onePlanWords(plan.provider).otherPlan(
          ctx.accountWords(plan.id)
        ),
      };
    }
    return runs ? runs(machineId, asked, placed) : placed;
  };

  /**
   * {@link noModelRuns} for a start of `payload` on `machineId` that no
   * model in `order` runs for: the models whose providers hold no account
   * in CawCo, and each provider's accounts as placement reads them, its
   * project's and task's lists among them. `refusals`: placement's words
   * by provider, said where its accounts' standings say nothing (a fork, an
   * account the start named).
   */
  const whyNoModelRuns = (
    machineId: string,
    payload: NamedSpawn,
    task: { projectId?: string | null; taskId?: string | null },
    order: { models: string[]; own: string | null },
    refusals: ReadonlyMap<AccountProvider, string[]>
  ): StartRefused => {
    const { harness } = payload;
    const accounts = ctx.db.accounts.list();
    const allowed = taskAccounts(
      payload.projectId ?? task.projectId,
      task.taskId
    );
    const lists = {
      projectId: task.projectId,
      accounts: "unread" in allowed ? null : allowed.accounts,
    };
    /** Each provider with an account, and the first model of it tried: its standings are read for that model's scope. */
    const providers = new Map<AccountProvider, string>();
    let ownUnaccounted = false;
    let more = 0;
    for (const model of order.models) {
      const held = providersOf(machineId, harness, model).filter((provider) =>
        accounts.some((one) => one.provider === provider)
      );
      if (held.length === 0) {
        if (model === order.own) {
          ownUnaccounted = true;
        } else {
          more += 1;
        }
        continue;
      }
      for (const provider of held) {
        if (!providers.has(provider)) {
          providers.set(provider, model);
        }
      }
    }
    const standingsOf = ([provider, model]: [
      AccountProvider,
      string,
    ]): ProviderStandings => {
      const asked = { ...payload, model };
      const read = standings({
        ...providerInput(provider, machineId, asked, lists, undefined),
        ...keptOffBy(machineId, asked),
      });
      return {
        provider: providerName(provider),
        accounts: read,
        refusals: read.every((one) => one.standing.kind === "room")
          ? (refusals.get(provider) ?? [])
          : [],
      };
    };
    return noModelRuns(
      harness,
      ctx.machineName(machineId),
      { own: ownUnaccounted ? order.own : null, more },
      [...providers].map(standingsOf),
      Date.now()
    );
  };

  /** A provider as a sentence names it: "Claude", or the name its harnesses list it by. */
  const providerName = (id: AccountProvider): string =>
    id === CLAUDE_PROVIDER
      ? "Claude"
      : (ctx.knownProviders().find((one) => one.id === id)?.name ?? id);

  /**
   * The model a launch of `row` names when its row names none (a session
   * started before every start named one), as a start that picked none is
   * named ({@link modelFor}): on the account its launch runs on when it has
   * one, else as placement finds one. Its row names it from here on, as the
   * hub's choice (schema `instances.hubModel`), so the account its launch is
   * granted is that model's. A refusal when none can.
   */
  const launchModel = (
    machineId: string,
    row: InstanceRow
  ): { model: string } | { refusal: string } => {
    const held = row.accountId ? { accountId: row.accountId } : undefined;
    const item = row.workItemId ? ctx.db.workItem(row.workItemId) : undefined;
    const found = modelFor(
      machineId,
      {
        instanceId: row.id,
        cwd: row.cwd,
        harness: row.harness,
        ...(row.projectId ? { projectId: row.projectId } : {}),
        ...ctx.typeSettingsOf(row),
      },
      { projectId: row.projectId, taskId: item?.taskId },
      undefined,
      held
    );
    if ("refusal" in found) {
      return found;
    }
    ctx.db.patchInstance(row.id, { model: found.model, hubModel: true });
    return { model: found.model };
  };

  /**
   * Where session `row`, whose model the hub chose, goes on after a provider
   * refused its first turn on the model and account it ran (start-model-moves.ts):
   * the next model its start would have been named ({@link modelFor}), with
   * the marks that refusal just wrote, placed anew as its start was, on any
   * account its project, task and type allow, and never on a model and
   * account among `tried`. Nothing is claimed: the move that takes it there
   * launches it as any move does. The refusal when none is left, in
   * {@link noModelRuns}'s words.
   */
  const startModelAfter = (
    row: ReturnType<typeof ctx.db.getInstancesByIds>[number],
    tried: readonly TriedPick[]
  ): Started | { refusal: string } => {
    const item = row.workItemId ? ctx.db.workItem(row.workItemId) : undefined;
    return modelFor(
      row.machineId,
      {
        instanceId: row.id,
        cwd: row.cwd,
        harness: row.harness,
        ...(row.projectId ? { projectId: row.projectId } : {}),
        ...(row.parentInstanceId
          ? { parent: { instanceId: row.parentInstanceId } }
          : {}),
        ...(row.namedAccount ? { account: row.namedAccount } : {}),
        ...ctx.typeSettingsOf(row),
      },
      { projectId: row.projectId, taskId: item?.taskId },
      undefined,
      undefined,
      undefined,
      tried
    );
  };

  /**
   * The account a session no account holds yet is placed on, within its
   * project's and task's allow-lists ({@link placeSpawn}); its task's list
   * read now, and one that does not read whole places it nowhere, never on
   * any account (409).
   */
  const placedNew = (
    machineId: string,
    payload: NamedSpawn,
    task: { projectId?: string | null; taskId?: string | null },
    hubPicked = false
  ): Placed | NotPlaced => {
    const allowed = taskAccounts(
      payload.projectId ?? task.projectId,
      task.taskId
    );
    if ("unread" in allowed) {
      return {
        status: 409,
        refusal: spawnWords.taskAccountsUnread(allowed.path, allowed.unread),
      };
    }
    const { resume } = payload;
    const input = placementInput(
      machineId,
      payload,
      { projectId: task.projectId, accounts: allowed.accounts },
      resume?.fork
        ? {
            accountId:
              ctx.db.instanceBySessionId(resume.sessionKey)?.accountId ?? null,
          }
        : undefined
    );
    if (!input) {
      const machine = ctx.machineName(machineId);
      const model =
        ctx.resolvedModel(machineId, payload.harness, payload.model) ??
        payload.model ??
        "This model";
      return payload.account
        ? {
            refusal: `${payload.model ?? "This model"} is no account's model on ${machine}; start it without an account. Nothing was started.`,
          }
        : {
            strategy: "none",
            why: spawnWords.placedNone.model(model, machine, payload.harness),
          };
    }
    return placedStart(
      machineId,
      payload,
      hubPicked ? { ...input, ...keptOffBy(machineId, payload) } : input
    );
  };

  /**
   * The marks a start of `payload` keeps off when the hub picks its model
   * (account-marks.ts): its model's provider's credit marks, and the
   * accounts its model is not enabled for.
   */
  const keptOffBy = (machineId: string, payload: NamedSpawn): KeptOff =>
    keptOffIn(
      ctx.db,
      payload.harness,
      ctx.resolvedModel(machineId, payload.harness, payload.model)
    );

  /**
   * The account a start goes on, by placement, or none: on the machine's own
   * Claude login while it moves into CawCo ({@link startsOnHomeLogin}), or
   * on no account where its model is none's.
   */
  const placedStart = (
    machineId: string,
    payload: SpawnPayload,
    input: Parameters<typeof placeAccount>[0]
  ): Placed | NotPlaced => {
    if (ctx.startsOnHomeLogin(machineId, payload)) {
      const machine = ctx.machineName(machineId);
      return {
        strategy: "none",
        why: spawnWords.placedNone.homeLogin(machine),
      };
    }
    const placed = placeAccount(input);
    if (!placed.ok) {
      return {
        refusal: `${placed.refusal} Nothing was started.`,
        waits: placed.refusal,
      };
    }
    const { strategy, why } = placed;
    return placed.accountId
      ? { accountId: placed.accountId, strategy, why }
      : { strategy, why };
  };

  /**
   * A start as the placement explain query describes it, for placement to
   * read, with what its harness would run on by itself where its machine is
   * asked (pi, in `cwd`: {@link ClosureContext.ownDefaultOf}); or why there
   * is none: a 400 for a harness CawCo does not run, or the machine's own
   * problem when it could not say pi's default (silent, or its failure).
   */
  const askedStart = async (query: {
    account?: string;
    cwd?: string;
    harness: string;
    kind?: "yours" | "delegates";
    machineId: string;
    model?: string;
    projectId?: string;
    type?: string;
  }) => {
    const harness = harnessNamed(query.harness);
    if (!harness) {
      return problem(400, {
        code: "placement-refused",
        detail: HARNESS_UNNAMED,
      });
    }
    const { projectId } = query;
    const asked: NamedSpawn = {
      instanceId: "",
      cwd: query.cwd ?? "",
      harness,
      ...(query.model ? { model: query.model } : {}),
      projectId,
      account: query.account,
      ...(query.type ? { delegateType: { name: query.type, projectId } } : {}),
      ...(query.kind === "delegates" ? { spawnedBy: { instanceId: "" } } : {}),
    };
    const own = await ctx.ownDefaultOf(query.machineId, asked);
    return own instanceof ElysiaStatus ? own : { asked, own };
  };

  /**
   * Which account a start would go on, and why, as its press would place it
   * ({@link placeSpawn}, claiming nothing): what `account_read` says a new
   * delegate starts on, and `GET /api/accounts/placement` (the apps' New
   * Session). Its model is named as the session would start on it there, so
   * a screen names its provider by the same answer.
   */
  const placementOf = async (query: PlacementQuery) => {
    const started = await askedStart(query);
    if (started instanceof ElysiaStatus) {
      return started;
    }
    const { machineId, projectId, taskId, forkOf } = query;
    const fork = forkOf
      ? ctx.db.getInstancesByIds([forkOf])[0]?.sessionId
      : undefined;
    const asked: NamedSpawn = {
      ...started.asked,
      instanceId: crypto.randomUUID(),
      ...(fork ? { resume: { sessionKey: fork, fork: true } } : {}),
    };
    const task = { projectId, taskId };
    const placed = placeSpawn(machineId, asked, task, started.own, "ask");
    if ("refusal" in placed) {
      if (placed.status === 409) {
        return problem(409, {
          code: "spawn-task-accounts-unread",
          detail: placed.refusal,
        });
      }
      const detail = placed.refusal;
      return ctx.refusedHarness(machineId, asked.harness) === undefined
        ? problem(400, { code: "not-placed", detail })
        : problem(400, { code: "harness-refused", detail });
    }
    const named = ctx.resolvedModel(machineId, asked.harness, placed.model);
    return {
      accountId: placed.accountId ?? null,
      strategy: placed.strategy ?? "none",
      why: placed.why ?? "",
      model: named ?? placed.model,
    } satisfies PlacementPreview;
  };

  /**
   * {@link placeSpawn} as a problem a caller passes up: a deleted project's
   * is a 404, a task's allow-list that does not read a 409, any other a 400.
   */
  const placedOrProblem = (
    machineId: string,
    payload: NamedSpawn,
    task?: { projectId?: string | null; taskId?: string | null },
    own?: OwnDefault
  ) => {
    const placed = placeSpawn(machineId, payload, task, own);
    if ("refusal" in placed) {
      switch (placed.status) {
        case 404:
          return problem(404, {
            code: "spawn-project-deleted",
            detail: placed.refusal,
          });
        case 409:
          return problem(409, {
            code: "spawn-task-accounts-unread",
            detail: placed.refusal,
          });
        case undefined:
          return problem(400, {
            code: "spawn-not-placed",
            detail: placed.refusal,
            ...(placed.waits ? { waits: placed.waits } : {}),
          });
      }
    }
    return placed;
  };

  /**
   * A new workspace's first session placed before the workspace is cut
   * (work-items `ItemPlacement`): its account by {@link placedOrProblem}, and
   * the Claude account its launch runs on as `grantLaunch` will name it
   * ({@link launchAccount} on the row it opens with: the machine's own login
   * while that moves into CawCo, else its account). The agent adds that one
   * to the workspace's accounts as the boundary first starts, as its spawn
   * would (`boundaryFor`). Placement reads no directory.
   */
  const placeItem = (
    machineId: string,
    session: Omit<NamedSpawn, "cwd">,
    task: { projectId: string | null; taskId?: string }
  ) => {
    const placed = placedOrProblem(machineId, { ...session, cwd: "" }, task);
    if (placed instanceof ElysiaStatus) {
      return placed;
    }
    if (!traitsOf(session.harness).accountDir) {
      return placed;
    }
    const launchesOn = launchedOn(
      ctx.launchAccount(
        machineId,
        {
          accountId: placed.accountId ?? null,
          harness: session.harness,
          model: placed.model,
          projectId: session.projectId,
        },
        session.title || "this session",
        "ask"
      )
    );
    return { ...placed, ...(launchesOn ? { launchesOn } : {}) };
  };

  /** The account a launch {@link launchAccount} answered runs on: the one the machine's own login moves into, else its account; none for a refusal. */
  const launchedOn = (
    launch: ReturnType<typeof ctx.launchAccount>
  ): string | undefined =>
    "refusal" in launch
      ? undefined
      : (launch.homeLoginMove?.accountId ?? launch.accountId);

  /**
   * The Claude account session `instanceId`'s next launch on `machineId`
   * runs on, as `grantLaunch` will name it (the account a move owed to
   * it names over its row's, {@link owedOn}), read without taking anything:
   * what its workspace cut again names (work-items `launchesOn`).
   */
  const nextLaunchOn = (
    machineId: string,
    instanceId: string
  ): string | undefined => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!traitsOf(row?.harness).accountDir) {
      return;
    }
    const owed = ctx.owedOn(row, "ask");
    return launchedOn(
      ctx.launchAccount(machineId, owed, ctx.sessionName(owed), "ask")
    );
  };

  /**
   * A spawn of a row that exists goes to the directory the row was launched
   * in, whatever directory the caller sent: the harness keeps the conversation
   * under that directory, and a folder the CLI later wandered into may be gone.
   * A row whose launch directory is unknown (its machine had no record of its
   * conversation) is refused: there is nothing there to resume. Every
   * start, wake, resume and restore of an existing row is decided here.
   */
  const atLaunchDir = <P extends { cwd: string }>(
    instanceId: string | undefined,
    payload: P
  ): { payload: P } | { refusal: string } => {
    const launched = instanceId ? ctx.db.launchDirOf(instanceId) : undefined;
    if (!launched) {
      return { payload };
    }
    if ("unknown" in launched) {
      const row = instanceId
        ? ctx.db.getInstancesByIds([instanceId])[0]
        : undefined;
      const name = row ? ctx.sessionName(row) : shortId(String(instanceId));
      const machine = row ? ctx.machineName(row.machineId) : "its machine";
      return {
        refusal: `${name}'s conversation is no longer on ${machine}, so it can't be resumed.`,
      };
    }
    return { payload: { ...payload, cwd: launched.cwd } };
  };
  /** {@link atLaunchDir}'s refusal for a row, if it would refuse one. */
  const launchRefusal = (instanceId: string): string | undefined => {
    const moving = folderMoveHold(instanceId);
    if (moving) {
      return moving;
    }
    const launched = atLaunchDir(instanceId, { cwd: "" });
    return "refusal" in launched ? launched.refusal : undefined;
  };

  /** A hub-issued spawn's mode (`settleMode`) and directory (`atLaunchDir`), or the first refusal. */
  const settleSpawn = (
    machineId: string,
    asked: NamedSpawn,
    fallbackMode?: string | null
  ):
    | { payload: SettledSpawn; permissionMode: string | null }
    | { refusal: string } => {
    const inFlight = ctx.inFlightRefusal(asked.instanceId);
    if (inFlight) {
      return { refusal: inFlight };
    }
    const settled = ctx.settleMode(machineId, asked, fallbackMode);
    if ("refusal" in settled) {
      return settled;
    }
    const launched = atLaunchDir(settled.payload.instanceId, settled.payload);
    return "refusal" in launched
      ? launched
      : { payload: launched.payload, permissionMode: settled.permissionMode };
  };

  /**
   * The account a spawn opens on and the model it runs: `placedAhead`, when
   * a work item's session was placed before its workspace was cut
   * ({@link placeItem}), so it is placed once; otherwise placed now, keeping
   * to the allow-lists of work item `workItemId`'s project and task.
   */
  const spawnPlacement = (
    machineId: string,
    payload: NamedSpawn,
    workItemId: string | undefined,
    placedAhead: Started | undefined,
    own: OwnDefault | undefined
  ) => {
    if (placedAhead) {
      return placedAhead;
    }
    const item = workItemId ? ctx.db.workItem(workItemId) : undefined;
    return placedOrProblem(
      machineId,
      payload,
      { projectId: item?.projectId, taskId: item?.taskId },
      own
    );
  };

  /**
   * Why `machineId` takes no start now, or nothing. A machine inside its
   * reconnect window takes it on its register, under the request id its
   * caller waits on (`flushOwedStarts`); a caller `asking` and waiting
   * on any other hold is told now rather than left to time out.
   */
  const startRefusal = (
    machineId: string,
    asking: boolean
  ): string | undefined => {
    const held = ctx.startHold(machineId);
    if (!(ctx.registry.agent(machineId) || held?.kind === "away")) {
      return ctx.machineFault(machineId, "offline");
    }
    if (asking && held && held.kind !== "away") {
      return `${held.words}; start the session again once it has`;
    }
    return undefined;
  };

  /**
   * The project whose folder holds `cwd` on `machineId`, the one rule every
   * placement by folder reads: a project's own folder on the hub
   * (`projects/<id>`), first, since a project whose checkout is the home
   * folder would otherwise hold it; else a delegate workspace's clone,
   * whose project is its work's, none included, for the same reason; else
   * the project whose place on the machine holds it most closely (core
   * `projectAt`), a session's own folder read as the checkout it was cut
   * from. `~` is the machine's home, as a spawn's own folder is
   * settled (launches.ts `spawnPaths`). Undefined: none holds it.
   */
  const projectAtFolder = (
    machineId: string,
    cwd: string
  ): string | undefined => {
    const path = ctx.db.machinePathOn(machineId, cwd);
    if (path instanceof MachinePathRefused) {
      return undefined;
    }
    // A session's own folder is its checkout's project's.
    const source = ctx.db.sourceOfOwnFolder(machineId, path);
    if (source) {
      return ctx.db.projectHolding(machineId, source);
    }
    const hubHeld =
      machineId === ctx.ownMachineIdRead ? projectOfHubFolder(path) : undefined;
    if (hubHeld && ctx.db.project(hubHeld)) {
      return hubHeld;
    }
    const clone = ctx.workItems.workspaceHolding(machineId, path);
    if (clone) {
      return clone.projectId;
    }
    return ctx.db.projectHolding(machineId, path);
  };

  /**
   * The one project a start's row opens in: the project the start names
   * (`start_session` names the one holding its folder, a delegate its
   * parent's, a task's attempt its task's); else its parent's, whatever
   * started it under one (the summariser, triage, a check), none included,
   * since those run in its parent's workspace; else the project holding its
   * folder ({@link projectAtFolder}). Undefined: none.
   */
  const projectOfStart = (
    parentInstanceId: string | undefined,
    named: string | undefined,
    machineId: string,
    cwd: string
  ): string | undefined => {
    if (named && ctx.db.project(named)) {
      return named;
    }
    const [parent] = parentInstanceId
      ? ctx.db.getInstancesByIds([parentInstanceId])
      : [];
    if (parent) {
      return parent.projectId ?? undefined;
    }
    return projectAtFolder(machineId, cwd);
  };

  /**
   * What a hub-issued spawn is cleared to be before its row opens: its
   * mode and directory settled ({@link settleSpawn}), the project its row
   * opens in, and the account it opens on ({@link spawnPlacement}); or the
   * problem that stops it, said before anything is written.
   */
  const clearedToStart = (
    machineId: string,
    asked: NamedSpawn,
    workItemId: string | undefined,
    fallbackMode: string | null | undefined,
    placedAhead: Started | undefined,
    own?: OwnDefault
  ) => {
    const refused = startRefusal(machineId, Boolean(asked.requestId));
    if (refused) {
      throw new Error(refused);
    }
    const settled = settleSpawn(machineId, asked, fallbackMode);
    if ("refusal" in settled) {
      return problem(400, {
        code: "spawn-not-settled",
        detail: settled.refusal,
      });
    }
    const { parentInstanceId } = peekParent(settled.payload);
    const cwd = workItemId
      ? settled.payload.cwd
      : ctx.startFolderOf(machineId, settled.payload);
    // Its machine is handed the project its row opens in, as every revive
    // hands it the row's (`revivePayloadOf`).
    const payload = {
      ...settled.payload,
      cwd,
      projectId: projectOfStart(
        parentInstanceId,
        settled.payload.projectId,
        machineId,
        cwd
      ),
    };
    const placed = spawnPlacement(
      machineId,
      payload,
      workItemId,
      placedAhead,
      own
    );
    if (placed instanceof ElysiaStatus) {
      return placed;
    }
    // A project starting-set file that does not read refuses it, in the
    // file's words, as an unread stages.md refuses a dispatch.
    const begins = ctx.startingSetOf(payload);
    if ("refusal" in begins) {
      return problem(409, {
        code: "starting-set-unread",
        detail: begins.refusal,
      });
    }
    return {
      // On the model placement named: the harness is handed it.
      payload: { ...payload, model: placed.model },
      permissionMode: settled.permissionMode,
      placed,
      startingSet: begins.startingSet,
    };
  };

  /** Opens the row of a start {@link clearedToStart} and sends its spawn. */
  const sendCleared = (
    machineId: string,
    cleared: Extract<ReturnType<typeof clearedToStart>, { payload: unknown }>,
    /** Who asked for it: its row's origin. */
    by: SessionOrigin,
    workItemId: string | undefined
  ) => {
    const { payload, permissionMode, placed, startingSet } = cleared;
    const agent = ctx.registry.agent(machineId);
    // A start under an id that ran before: what it was handed and never read
    // its machine hands back as it replaces the process ({@link takeBack}).
    ctx.forgetPending(payload.instanceId, UNREAD.restarted, false, "all");
    ctx.openInstance({
      id: payload.instanceId,
      machineId,
      cwd: payload.cwd,
      sessionId: resumedKey(payload),
      harness: payload.harness,
      origin: by,
      projectId: payload.projectId,
      title: payload.title,
      kind: peekKind(payload),
      permissionMode,
      model: payload.model,
      hubModel: placed.hubModel,
      mayStart: payload.mayStart,
      ...peekParent(payload),
      ...(workItemId ? { workItemId } : {}),
      ...(payload.role ? { role: payload.role } : {}),
      ...(payload.delegateType ? { delegateType: payload.delegateType } : {}),
      clean: payload.clean === true,
      startingSet,
      skills: payload.skills,
      bootstrap: payload.bootstrap,
      ...openedAccount(payload, placed),
      // The account its start named, as placement honoured it.
      ...(payload.account && placed.accountId
        ? { namedAccount: placed.accountId }
        : {}),
      ...ctx.forkedFromOf(payload),
    });
    const sent = ctx.sendSpawn(agent, machineId, {
      verb: "spawn",
      machineId,
      instanceId: payload.instanceId,
      payload,
    } satisfies HubEnvelope<"spawn">);
    if (sent instanceof ElysiaStatus) {
      return sent;
    }
    if (awaitsItsName(payload)) {
      ctx.awaitingFirstTurn.add(payload.instanceId);
    }
    const { parentInstanceId: spawnedBy } = peekParent(payload);
    if (spawnedBy) {
      for (const heard of delegateSpawned) {
        heard(spawnedBy);
      }
    }
    return sent;
  };

  /** Sends a spawn and opens its row, on the account {@link spawnPlacement} gives. */
  const issueSpawn = (
    machineId: string,
    asked: NamedSpawn,
    /** Who asked for it: its row's origin. */
    by: SessionOrigin,
    workItemId?: string,
    fallbackMode?: string | null,
    placedAhead?: Started
  ) => {
    const cleared = clearedToStart(
      machineId,
      asked,
      workItemId,
      fallbackMode,
      placedAhead
    );
    return cleared instanceof ElysiaStatus
      ? cleared
      : sendCleared(machineId, cleared, by, workItemId);
  };

  /**
   * An in-process spawn, issued. One that carries a `requestId` (start_session's)
   * is held until its machine says the session is in place, and answers with
   * the machine's own words when it is not; one without is fire-and-forget,
   * its failure reaching the row and its parent later.
   */
  const relaySpawn = async (
    machineId: string,
    asked: NamedSpawn,
    by: SessionOrigin,
    fallbackMode?: string
  ) => {
    const own = await ctx.ownDefaultOf(machineId, asked);
    if (own instanceof ElysiaStatus) {
      return own;
    }
    // Cleared before it waits on anything: what stops a start is said here.
    const cleared = clearedToStart(
      machineId,
      asked,
      undefined,
      fallbackMode,
      undefined,
      own
    );
    if (cleared instanceof ElysiaStatus) {
      return cleared;
    }
    const { payload } = cleared;
    const { requestId } = payload;
    // Sent in the step that starts the wait: nothing it answers is read before.
    const sent = sendCleared(machineId, cleared, by, undefined);
    if (sent instanceof ElysiaStatus) {
      return sent;
    }
    // One kept for its machine goes by itself, as its caller is told
    // (start-holds.ts `startHeldWords`).
    if (!(requestId && sent)) {
      return;
    }
    // Its start stands on its row, which sends it again (launches.ts): the
    // wait holds no copy of its own to send.
    const reply = await ctx.machineCalls.awaitStart(
      machineId,
      requestId,
      () => undefined
    );
    if (
      reply.kind === "answered" &&
      (reply.value.ok || reply.value.error !== MACHINE_DISCONNECTED)
    ) {
      return reply.value.ok ? undefined : startFailed(reply.value.error);
    }
    return startUnheard(machineId, payload.instanceId, reply);
  };

  /**
   * What whoever waits on a start hears when no answer to it came: what its
   * row says became of it. It failed; it runs; or it stands, kept until its
   * machine is back, or with a machine that is there and silent.
   */
  const startUnheard = (
    machineId: string,
    instanceId: string,
    reply: Awaited<ReturnType<typeof ctx.machineCalls.awaitStart>>
  ) => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (row?.status === "error") {
      return startFailed(row.lastError ?? undefined);
    }
    return reply.kind === "unanswered" &&
      ctx.registry.agent(machineId) &&
      ctx.db.startStands(instanceId)
      ? silentProblem(
          spawnWords.silent(ctx.machineName(machineId), secondsOf(reply.after))
        )
      : undefined;
  };

  /** A start its machine refused, or a session that failed as it started: in the machine's words. */
  const startFailed = (why: string | undefined) =>
    problem(502, {
      code: "spawn-start-failed",
      detail: why || "the session failed to start",
    });

  /**
   * Shared by session tools and the hub's own starts; never an HTTP
   * door. Answers the folder the session runs in, as its row was filed
   * ({@link settleMode}'s settled cwd, its own folder once its machine cut it).
   */
  const spawnSession = async (
    machineId: string,
    payload: SpawnPayload,
    /** Who asked for it: its row's origin. */
    by: SessionOrigin,
    fallbackMode?: string
  ): Promise<MachinePath | SpawnProblem> => {
    const named = namedSpawn(payload);
    if ("refusal" in named) {
      return problem(400, {
        code: "spawn-payload-unnamed",
        detail: named.refusal,
      });
    }
    const listed = (id: string) => ctx.db.listedInstancesByIds([id])[0];
    const keyHeld = enforceRowSessionKey(listed(named.instanceId), named);
    if (keyHeld) {
      return problem(409, {
        code: "spawn-session-key-held",
        detail: keyHeld,
      });
    }
    if (
      !ctx.registry.agent(machineId) &&
      ctx.startHold(machineId)?.kind !== "away"
    ) {
      return awayProblem(machineId, ctx.machineFault(machineId, "offline"));
    }
    const { parentInstanceId } = peekParent(named);
    const relayed = await relaySpawn(
      machineId,
      named,
      by,
      fallbackMode ??
        (parentInstanceId
          ? resolveDelegatePermissionMode(listed, parentInstanceId)
          : undefined)
    );
    if (relayed instanceof ElysiaStatus) {
      return relayed;
    }
    const [row] = ctx.db.getInstancesByIds([payload.instanceId]);
    if (!row) {
      throw new Error(
        `the session ${shortId(payload.instanceId)} started, and the hub has no row for it`
      );
    }
    return row.cwd;
  };

  /** What a session goes on from, as {@link carriedFrom} reads it. */
  type CarriedSource = Pick<
    InstanceRow,
    | "cwd"
    | "delegateType"
    | "delegateTypeProject"
    | "harness"
    | "id"
    | "machineId"
    | "mayStart"
    | "role"
    | "startedIn"
    | "startingSet"
  >;
  /**
   * What a session started to go on from `source` (a continuation, a plan
   * change's new session) carries over: the types it may start, on any
   * harness (a leaf goes on as a leaf); and on the same harness its delegate
   * type with the tools that type denies, its toolset, and the starting set
   * it began with, never one resolved anew. On another harness it is no
   * longer that type, and starts with everything installed. A start that
   * goes on from none resolves its set as any start does
   * ({@link startingSetOf}), and its list as its row opens
   * (db/instances.ts `openInstance`).
   */
  const carriedFrom = (
    source: CarriedSource | undefined,
    harness: HarnessKind
  ): {
    row: (
      payload: NamedSpawn
    ) => Pick<
      Parameters<DbShape["openInstance"]>[0],
      "delegateType" | "mayStart" | "role" | "startingSet"
    >;
    spawn: Pick<
      SpawnPayload,
      "delegateType" | "denyTools" | "useInstead" | "mayStart"
    >;
  } => {
    if (!source) {
      return {
        row: (payload) => {
          const begins = ctx.startingSetOf(payload);
          if ("refusal" in begins) {
            throw new Error(begins.refusal);
          }
          return begins;
        },
        spawn: {},
      };
    }
    const { mayStart } = source;
    if (source.harness !== harness) {
      return {
        row: () => ({ mayStart, startingSet: null }),
        spawn: { mayStart },
      };
    }
    const type = ctx.typeSettingsOf(source);
    return {
      row: () => ({
        ...(type.delegateType ? { delegateType: type.delegateType } : {}),
        ...(source.role ? { role: source.role } : {}),
        mayStart,
        startingSet: source.startingSet,
      }),
      spawn: { ...type, mayStart },
    };
  };

  /** What a session takes on of the one it goes on from ({@link goesOnIn}). */
  interface GoesOnIn {
    cwd: MachinePath;
    own: ScratchWorktree | undefined;
    workplace?: SessionWorkplace;
  }

  /**
   * The folder a start goes on in from `continues`, never one cut anew: the
   * one that session runs in, when the start names it or the one it was
   * started in, on its machine; or the one its project's move took that to
   * (folder-moves.ts). Its uncommitted work is there, and the source never
   * runs again, so the folder passes to the new session: the source's own
   * (`own`), or the person's checkout for a session that ran in it before
   * every session was cut a folder. So does the workspace it works in, or
   * that it works in none (`workplace`), as the hub has it: the same session
   * to the person, whatever stands at the folder now. Undefined for a start
   * that goes on from none, or elsewhere.
   */
  const goesOnIn = (
    machineId: string,
    cwd: MachinePath,
    continues: CarriedSource | undefined
  ): GoesOnIn | undefined => {
    if (!continues) {
      return;
    }
    const { id } = continues;
    if (continues.machineId !== machineId) {
      const moved = ctx.db.folderMoves
        .rows()
        .filter((row) => row.targetMachineId === machineId)
        .flatMap((row) => row.state.sessions)
        .find((one) => one.instanceId === id && one.to === cwd);
      return moved && { cwd, own: moved.own };
    }
    if (!(cwd === continues.cwd || cwd === startedInOf(continues))) {
      return;
    }
    const folder = ctx.db.machinePathOn(machineId, continues.cwd);
    if (folder instanceof MachinePathRefused) {
      throw folder;
    }
    return {
      cwd: folder,
      own: ctx.db.ownFolderOf(id),
      workplace: ctx.db.workplaceOf(id),
    };
  };

  /** What {@link goesOnIn} found kept on session `id`'s row, before its first spawn is made from that. */
  const passFolder = (id: string, { cwd, own, workplace }: GoesOnIn): void => {
    // Another ran in it: it is there to go on in, never to be made.
    ctx.db.noteLaunched(id);
    if (own) {
      ctx.db.recordScratchWorktree(id, own, cwd);
    }
    if (workplace) {
      ctx.db.recordWorkplace(id, workplace);
    }
  };

  /**
   * Spawns a session from the hub itself — a continuation's summarisers and
   * its target — recorded exactly like a dashboard's spawn, and resolved once
   * the machine says the session is in place. A refusal is the machine's own
   * words.
   */
  const spawnFromHub = async (
    machineId: string,
    asked: NamedSpawn,
    kind: InstanceKind,
    /** Who it is (core `SessionOrigin`): a continuation's, its source's; a summariser, the hub's own check. */
    origin: SessionOrigin,
    fallbackMode?: string,
    /** The work item its row names from its first listing on: a continuation's, taken on from its source. */
    workItemId?: string,
    /** The session it goes on from: its type and set carry over ({@link carriedFrom}). */
    continues?: CarriedSource
  ) => {
    const agent = ctx.registry.agent(machineId);
    if (!agent) {
      throw ctx.awayError(machineId);
    }
    const held = ctx.startHold(machineId);
    if (held) {
      throw new StartsHeld({ machineId, message: held.words });
    }
    const own = await ctx.ownDefaultOf(machineId, asked);
    if (own instanceof ElysiaStatus) {
      throw new MachineProblem(own);
    }
    const settled = settleSpawn(machineId, asked, fallbackMode);
    if ("refusal" in settled) {
      throw new Error(settled.refusal);
    }
    const goesOn = goesOnIn(machineId, settled.payload.cwd, continues);
    // The summariser reads where its source runs.
    const cwd =
      goesOn?.cwd ??
      (kind === "summariser"
        ? settled.payload.cwd
        : ctx.startFolderOf(machineId, settled.payload));
    // Its machine is handed the project its row opens in, as every revive
    // hands it the row's (`revivePayloadOf`).
    const carried = carriedFrom(continues, settled.payload.harness);
    const projected = {
      ...settled.payload,
      ...carried.spawn,
      cwd,
      projectId: projectOfStart(
        peekParent(settled.payload).parentInstanceId,
        settled.payload.projectId,
        machineId,
        cwd
      ),
    };
    const placed = placedOrProblem(machineId, projected, undefined, own);
    if (placed instanceof ElysiaStatus) {
      return placed;
    }
    // On the model placement named: the harness is handed it.
    const payload = { ...projected, model: placed.model };
    const requestId = crypto.randomUUID();
    // A start under an id that ran before: what it was handed and never read
    // its machine hands back as it replaces the process ({@link takeBack}).
    ctx.forgetPending(payload.instanceId, UNREAD.restarted, false, "all");
    ctx.openInstance({
      id: payload.instanceId,
      machineId,
      cwd: payload.cwd,
      harness: payload.harness,
      origin,
      projectId: payload.projectId,
      title: payload.title,
      kind,
      permissionMode: settled.permissionMode,
      model: payload.model,
      hubModel: placed.hubModel,
      ...peekParent(payload),
      ...(workItemId ? { workItemId } : {}),
      ...carried.row(payload),
      skills: payload.skills,
      bootstrap: payload.bootstrap,
      ...openedAccount(payload, placed),
      ...ctx.forkedFromOf(payload),
    });
    if (goesOn) {
      passFolder(payload.instanceId, goesOn);
    }
    // Bound in the step that starts the wait: a launch that may run on no account goes nowhere.
    const bound = ctx.bounded(
      { ...payload, requestId },
      undefined,
      goesOn !== undefined
    );
    if (bound instanceof ElysiaStatus) {
      return bound;
    }
    const reply = await ctx.machineCalls.awaitStart(machineId, requestId, () =>
      ctx.machineCalls.sendAnswerable(agent, {
        verb: "spawn",
        machineId,
        instanceId: payload.instanceId,
        payload: bound,
      } satisfies HubEnvelope<"spawn">)
    );
    return startedOrThrown(reply, machineId, payload.harness);
  };

  /** A hub start's answer from its machine: nothing when the session is in place; else its cause thrown (`MachineProblem`), in the machine's words. */
  const startedOrThrown = (
    reply: Awaited<ReturnType<typeof ctx.machineCalls.awaitStart>>,
    machineId: string,
    harness: string
  ): undefined => {
    switch (reply.kind) {
      case "unanswered":
        throw new MachineProblem(
          silentProblem(
            `the ${harness} session on ${ctx.machineName(machineId)} did not start within ${secondsOf(reply.after)}s`
          )
        );
      case "answered":
        if (!reply.value.ok) {
          throw reply.value.error === MACHINE_DISCONNECTED
            ? ctx.awayError(machineId)
            : new MachineProblem(startFailed(reply.value.error));
        }
        return;
      default:
        throw unreachable(reply);
    }
  };

  /**
   * Puts one user message into a session, from the session it continues,
   * under `uuid`: its send record is what says it went.
   */
  const sendFromHub = (
    machineId: string,
    instanceId: string,
    content: string,
    from: LabelledRow,
    uuid: string,
    /** What rides it beside its words, as a dashboard's send carries it. */
    extras: Pick<SendPayload, "images" | "attachments"> = {},
    {
      origin,
      personSaid,
      shouldQuery,
    }: {
      /** Who it is from, as its row says; absent, `from` as a peer. */
      origin?: SentMessage["origin"] | undefined;
      /** What the person wrote of it. */
      personSaid?: string[];
      /** False: a quiet note, which starts no turn (core harness.ts `isQuietNote`). */
      shouldQuery?: false;
    } = {}
  ): void => {
    const sent = ctx.deliverSend({
      verb: "send",
      machineId,
      instanceId,
      payload: {
        ...(extras.images?.length ? { images: extras.images } : {}),
        ...(extras.attachments?.length
          ? { attachments: extras.attachments }
          : {}),
        instanceId,
        message: {
          type: "user",
          uuid,
          message: { role: "user", content },
          parent_tool_use_id: null,
          origin: origin ?? {
            kind: "peer",
            from: from.id,
            name: sessionLabel(from).name,
            fromSession: from.id,
          },
          ...(personSaid ? { personSaid } : {}),
          ...(shouldQuery === false ? { shouldQuery } : {}),
        },
      },
    } satisfies HubEnvelope<"send">);
    if (sent instanceof ElysiaStatus) {
      console.warn(`[hub] a hub word was not sent: ${sent.response.detail}`);
    }
  };

  return {
    locateSession,
    tabNamed,
    turnWaiters,
    delegateSpawned,
    taskAccounts,
    placementInput,
    startsRead,
    owedTargets,
    openedAccount,
    placeSpawn,
    launchModel,
    startModelAfter,
    askedStart,
    placementOf,
    placeItem,
    nextLaunchOn,
    atLaunchDir,
    launchRefusal,
    projectAtFolder,
    projectOfStart,
    issueSpawn,
    spawnSession,
    spawnFromHub,
    sendFromHub,
  };
};
