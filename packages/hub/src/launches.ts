import { posix } from "node:path";
import type { SessionInstruction } from "@cawco/core/fleet";
import { cleanStartRefusal } from "@cawco/core/harness";
import type { EffortLevel, HarnessKind } from "@cawco/core/harness/kinds";
import { modeRefusal as coreModeRefusal } from "@cawco/core/harness/mode-refusal";
import {
  modeOn,
  type PermissionMode,
  WIRE_PERMISSION_MODES,
} from "@cawco/core/harness/modes";
import { traitsOf } from "@cawco/core/harness/traits";
import { forkNotice } from "@cawco/core/injected";
import type { MachinePath } from "@cawco/core/machine-path";
import { MachinePathRefused } from "@cawco/core/machine-path";
import { holdingCheckout } from "@cawco/core/machine-starts";
import type {
  InstanceRow,
  LaunchAsk,
  LaunchGrant,
  NamedSpawn,
  ScratchWorktree,
  SessionCustody,
  SpawnPayload,
} from "@cawco/core/protocol";
import { OVER_STATUSES, resumedKey, startedInOf } from "@cawco/core/protocol";
import type { Relaunch } from "@cawco/core/relaunch";
import { relaunchOf, resumeOf } from "@cawco/core/relaunch";
import type { ModeAsk } from "@cawco/core/session-messages";
import { signInsWords } from "@cawco/core/words/connect-lines";
import { projectRulesWords } from "@cawco/core/words/project-rules";
import { spawnWords } from "@cawco/core/words/spawn";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { ElysiaStatus, problem } from "elysia";
import { z } from "zod";
import { outlivedAgent } from "./agent-socket/wire-reads";
import { cleanSpawn, fencedSpawn } from "./caw";
import type { ClosureContext } from "./closure-context";
import type { DbShape } from "./db";
import type { PublicInstanceRow } from "./db/instances";
import { headOf } from "./db/project-work";
import type { StoredSendRefusal } from "./db/stored-types";
import { folderMoveHold } from "./folder-move-holds";
import type { AccountUse, SettledSpawn } from "./hub-shapes";
import {
  documentFacts,
  sessionInstructions,
  sessionProject,
} from "./memory-scopes";
import { projectOfHubFolder } from "./project-folder";
import { pickedModel } from "./start-models";

/** A frame of a session's that may name its settings: a control's answer, or a line of its own. */
const SETTINGS_FRAME = z.object({
  kind: z.string().optional(),
  ok: z.boolean().optional(),
  result: z.object({ permissionMode: z.unknown() }).partial().optional(),
  message: z
    .object({
      type: z.unknown(),
      subtype: z.unknown(),
      model: z.unknown(),
      permissionMode: z.unknown(),
      parent_tool_use_id: z.unknown(),
      fallback_model: z.unknown(),
    })
    .partial()
    .optional(),
});

/** Settings reported by the harness, including a live mode change's receipt. */
const peekSessionSettings = (
  payload: unknown
): { model?: unknown; permissionMode?: unknown } | undefined => {
  const read = SETTINGS_FRAME.safeParse(payload);
  if (!read.success) {
    return undefined;
  }
  const body = read.data;
  if (body.kind === "control_result") {
    const mode = body.ok ? body.result?.permissionMode : undefined;
    return typeof mode === "string" ? { permissionMode: mode } : undefined;
  }
  const frame = body.message;
  if (frame?.type !== "system") {
    return undefined;
  }
  if (frame.subtype === "init") {
    return { model: frame.model, permissionMode: frame.permissionMode };
  }
  // A mode the session moved to mid-turn (plan mode, Full Send ended), filed
  // now rather than at the next turn's `init`, so a restart restores it.
  if (
    frame.subtype === "status" &&
    typeof frame.permissionMode === "string" &&
    !frame.parent_tool_use_id
  ) {
    return { permissionMode: frame.permissionMode };
  }
  if (frame.subtype === "model_fallback") {
    return { model: frame.fallback_model };
  }
  return undefined;
};

export type LaunchesContext = Pick<
  ClosureContext,
  | "connectAsks"
  | "db"
  | "guidanceFor"
  | "harnessReportOf"
  | "hubAsks"
  | "identities"
  | "launchAccount"
  | "launchModel"
  | "launchRefusal"
  | "lifecycle"
  | "losePending"
  | "machineCalls"
  | "machineName"
  | "modelRefusal"
  | "owedOn"
  | "ownMachineIdRead"
  | "processFailed"
  | "processGeneration"
  | "projectMemory"
  | "registry"
  | "releaseOwed"
  | "sessionName"
  | "startUnanswered"
  | "stopOver"
  | "takeOwedMove"
  | "typeSettingsOf"
  | "unstrand"
  | "workItems"
>;

/** Whether the start replaces a process its machine may still be running: a session listed there, or held, says nothing of it. */
const replacesProcess = (payload: SpawnPayload): boolean =>
  payload.relaunch === true || payload.resume?.rewindId !== undefined;

export const createLaunches = (ctx: LaunchesContext) => {
  /**
   * ONE LAUNCH IN FLIGHT PER SESSION. A launch carries the credential minted
   * for it ({@link bounded}), and minting replaces the one hash the hub
   * accepts for the session, so a second launch while one is still on its
   * way leaves the first holding a dead credential: on build-box (2026-10-10) a
   * session sleeping behind a held custody was woken again by every minute's
   * owed sweep, and when custody let go its machine ran 76 launches oldest
   * first, each refused 401 ("Invalid session credential"). So from its mint
   * until it settles a launch is the session's only one: no wake, relaunch,
   * restart, start or credential install sends another, and what is sent to
   * the session meanwhile goes to its machine behind the launch, which runs
   * one session's envelopes in order. It settles when its process installs
   * its credential ({@link launchSettled} from the ack), when the machine
   * says the session is up for a launch that replaces nothing, when it
   * fails, sleeps or stops, and as its machine says what it carries
   * ({@link settleLaunchesOn}).
   *
   * A START THE HUB TOOK STANDS ON ITS SESSION'S ROW (`db.oweSpawn`) until
   * then: written before it goes (start-holds.ts `sendSpawn`), so a restart
   * of the hub, of its machine's agent or of both forgets none. This map is
   * what this hub sent and has yet to hear of. Until 2026-12-26 sending a
   * start took it off its row, and one whose agent died before it read it
   * was filed asleep with no word to anyone. The hub's own launches a job
   * of its own answers for (spawns.ts `spawnFromHub`) stand on no row.
   */
  const launches = new Map<
    string,
    {
      readonly machineId: string;
      readonly generation: string;
      /** The connection of its machine it went on, by its socket's id. */
      readonly link: string | undefined;
      /** Why its machine refused it, in its answer: its session's failure once that machine has no process of it either. */
      refused?: string;
      /** It replaces a process the machine may still be running: only its own ack says it is up. */
      readonly replaces: boolean;
      /** The request its start went under, watched while its machine names it; none for a launch its machine asked a grant for that the hub had not sent ({@link grantLaunch}). */
      readonly requestId: string | undefined;
    }
  >();
  /**
   * The sessions whose launch is up by its process's own word (its
   * credential installed) and whose machine has not listed them yet, by
   * machine: it lists one once the process is wholly up, and a beat of one
   * part alone (pi's report, a second after an account is signed in) says
   * nothing of what is still starting. Read as gone, such a session was
   * filed asleep and started a second time over its first turn. Still on
   * their way ({@link startsOn}) until a beat that names what starts
   * (its custody) has said ({@link settleLaunchesOn}).
   */
  const unheard = new Map<string, string>();
  const launchInFlight = (instanceId: string): boolean =>
    launches.has(instanceId) || ctx.db.startStands(instanceId);
  /** Why another launch of `instanceId` does not go now; none when it may. */
  const inFlightRefusal = (instanceId: string): string | undefined =>
    launchInFlight(instanceId)
      ? `${instanceId} is already starting: its launch is still on its way to its machine, and only one goes at a time.`
      : undefined;
  /**
   * The launch of `instanceId` is over, for `why`, and its start off its
   * row; only the one of `generation` when one is named. Settled before
   * whatever its end does next (a sleep that wakes for what it is owed, a
   * death started again), so the next launch may go; what it is owed follows
   * that path. Whether this hub had it on its way.
   */
  const launchSettled = (
    instanceId: string,
    why: string,
    generation?: string
  ): boolean => {
    const launch = launches.get(instanceId);
    if (
      launch &&
      generation !== undefined &&
      generation !== launch.generation
    ) {
      return false;
    }
    ctx.db.takeOwedSpawn(instanceId);
    if (!launch) {
      return false;
    }
    launches.delete(instanceId);
    console.info(`[hub] launch of ${instanceId} settled: ${why}`);
    // The process this launch replaced is gone: what a stop ended with it,
    // and its machine never handed back, is decided now.
    ctx.stopOver(instanceId);
    return true;
  };
  /** The launch of `instanceId` is up: what was kept for it meanwhile goes to it now. */
  const launchStarted = (instanceId: string, why: string): void => {
    const machineId = launches.get(instanceId)?.machineId;
    if (launchSettled(instanceId, why)) {
      if (machineId !== undefined) {
        unheard.set(instanceId, machineId);
      }
      ctx.machineCalls.processEvent(instanceId);
      ctx.releaseOwed({ instanceId });
    }
  };
  /** `machineId` said what it lists (`running`) and names at all: of its sessions still {@link unheard}, only one still starting stays so. */
  const heardOf = (
    machineId: string,
    running: ReadonlySet<string>,
    named: ReadonlySet<string>
  ): void => {
    for (const [instanceId, machine] of [...unheard]) {
      const starting = named.has(instanceId) && !running.has(instanceId);
      if (machine === machineId && !starting) {
        unheard.delete(instanceId);
      }
    }
  };
  /** Its machine answered the launch that went under `requestId`: its session is in place, or `error`, why not ({@link settleLaunchesOn} files it, unless its failure's own frame has). */
  const startAnswered = (requestId: string, error?: string): void => {
    for (const [instanceId, launch] of launches) {
      if (launch.requestId !== requestId) {
        continue;
      }
      if (error === undefined) {
        launchStarted(instanceId, "its machine has it in place");
      } else {
        launch.refused = error;
      }
      return;
    }
  };
  /**
   * A machine's own word on what it carries, at each register and each
   * heartbeat, and what it means for each launch and each start of its
   * sessions. A machine that cannot say (a keeper that does not answer) has
   * said nothing: all of it waits for the beat that can. One it lists running
   * that replaces nothing is up. Every other is decided by the connection it
   * went on ({@link settleSentHere}, {@link settleSentBefore}).
   */
  const settleLaunchesOn = (
    machineId: string,
    live: readonly string[],
    custody: SessionCustody,
    /** The requests the beat names as running there. */
    working: readonly string[] = []
  ): void => {
    if (custody.state !== "available") {
      return;
    }
    const running = new Set(live);
    const named = new Set([
      ...live,
      ...custody.instances,
      ...(custody.pending ?? []),
    ]);
    heardOf(machineId, running, named);
    for (const [instanceId, launch] of [...launches]) {
      if (
        launch.machineId === machineId &&
        running.has(instanceId) &&
        !launch.replaces
      ) {
        launchStarted(instanceId, "its machine runs it");
      }
    }
    const link = ctx.registry.agent(machineId)?.id;
    settleSentHere(machineId, link, running, named, working);
    settleSentBefore(machineId, link, running, custody);
    for (const [instanceId, launch] of [...launches]) {
      if (
        launch.machineId === machineId &&
        launch.link !== link &&
        !named.has(instanceId)
      ) {
        launchSettled(instanceId, "its machine no longer has it");
      }
    }
  };
  /**
   * The launches sent on the connection `machineId` has now (`link`): its to
   * answer. While the hub waits on one (machine-calls.ts `waitsOn`) or the
   * beat names it, nothing is decided. Past that, one it refused is over
   * ({@link launchFailed}); one nothing is heard of goes again, under its
   * request: a machine that let it fall makes it now, and one that has it
   * still to read (an agent held up for a minute says its beat before it
   * reads its socket) knows the second for the first.
   */
  const settleSentHere = (
    machineId: string,
    link: string | undefined,
    running: ReadonlySet<string>,
    named: ReadonlySet<string>,
    working: readonly string[]
  ): void => {
    for (const [instanceId, { refused, ...launch }] of [...launches]) {
      const waited =
        launch.requestId !== undefined &&
        (ctx.machineCalls.waitsOn(launch.requestId) ||
          working.includes(launch.requestId));
      const goesOn = refused !== undefined && running.has(instanceId);
      if (
        launch.machineId !== machineId ||
        launch.link !== link ||
        waited ||
        (named.has(instanceId) && !goesOn)
      ) {
        continue;
      }
      if (refused === undefined && ctx.db.startStands(instanceId)) {
        goesAgain(instanceId, "its machine has said nothing of it");
      } else {
        launchFailed(
          instanceId,
          refused ?? "its machine has said nothing of it",
          goesOn
        );
      }
    }
  };
  /**
   * The starts sent to `machineId` on a connection that ended, by this hub or
   * the one before it: each was made where its process runs, or is there for
   * the register to take back (held by a keeper, nothing starting it). Else
   * it goes again ({@link goesAgain}).
   */
  const settleSentBefore = (
    machineId: string,
    link: string | undefined,
    running: ReadonlySet<string>,
    custody: Extract<SessionCustody, { state: "available" }>
  ): void => {
    const starts = ctx.db
      .owedSpawns(machineId)
      .filter(({ id, sent }) => sent && launches.get(id)?.link !== link);
    const envelopes = new Map(
      starts.map((start) => [start.id, start.envelope])
    );
    for (const row of ctx.db.getInstancesByIds([...envelopes.keys()])) {
      const asked = envelopes.get(row.id)?.payload;
      const there =
        running.has(row.id) ||
        (!custody.pending?.includes(row.id) && outlivedAgent(custody, row));
      if (there && asked && !replacesProcess(asked)) {
        launchSettled(row.id, "its process is there");
        continue;
      }
      goesAgain(
        row.id,
        "the connection it went on ended before its machine had made it"
      );
      // What it was sent and its last process never read waits for this one.
      if (!there) {
        ctx.losePending(row.id, true);
      }
    }
  };
  /**
   * The start of `instanceId` went to its machine, which has not made it, for
   * `why`: the hub sends it again, under the request it went under, so a
   * machine that is at it still, or was done with it, starts nothing twice
   * (agent request-record.ts). What the session is sent meanwhile waits here
   * for it, and goes behind it.
   */
  const goesAgain = (instanceId: string, why: string): void => {
    console.info(`[hub] the start of ${instanceId} goes again: ${why}`);
    launches.delete(instanceId);
    ctx.db.startGoesAgain(instanceId);
  };
  /**
   * The launch of `instanceId` came to nothing, for `why`: its session failed
   * to start; `goesOn`, its process before it runs on and only the start
   * failed, in one turn, so the publish reads the row live with why. A
   * launch that stands on no row is its job's to answer for.
   */
  const launchFailed = (
    instanceId: string,
    why: string,
    goesOn: boolean
  ): void => {
    const stands = ctx.db.startStands(instanceId);
    launchSettled(instanceId, why);
    if (!stands) {
      return;
    }
    if (goesOn) {
      ctx.db.failInstance(instanceId, why);
      ctx.db.markInstanceLive(instanceId);
    } else {
      ctx.processFailed(instanceId, why);
    }
  };
  /**
   * A launch of `stored` on its way, in flight from here ({@link launches}):
   * each path that builds a launch has asked {@link inFlightRefusal} first.
   * It carries no credential: its machine asks for one as it starts it
   * ({@link grantLaunch}).
   */
  const launchGoes = (
    payload: SpawnPayload,
    stored: ReturnType<typeof ctx.db.getInstancesByIds>[number]
  ): void => {
    const generation = ctx.processGeneration(stored);
    const { requestId } = payload;
    launches.set(payload.instanceId, {
      machineId: stored.machineId,
      generation,
      link: ctx.registry.agent(stored.machineId)?.id,
      replaces: replacesProcess(payload),
      requestId,
    });
    if (requestId !== undefined) {
      // Waited on while its machine's beats name it; what one they stop
      // naming means is that machine's next word's ({@link settleLaunchesOn}).
      ctx.machineCalls.watchSent(stored.machineId, requestId, () =>
        ctx.startUnanswered(payload.instanceId, requestId)
      );
    }
  };
  /**
   * What a launching session puts in its own instructions: the fleet's
   * documents for its role, delegate type, model and project, as the fleet
   * says them now (memory-scopes.ts), then its project's memory index, the
   * rules every session of the project keeps (memory.ts `indexOf`), as the
   * folder says them now, then what CawCo tells it of its place here and of
   * CawCo's tools (delegation-tools.ts `sessionGuidance`), then the fleet's
   * MCP servers that wait on the person's sign-in. All of it is here, and
   * none in the instructions of CawCo's MCP server, because this is what
   * every harness gives its model. A
   * running session keeps what it launched with,
   * and a compaction keeps it as it keeps the rest. Its project's documents
   * for its folder are placed there already: in a checkout as its rows
   * reached the machine, in a clone as the clone was cut. A clean session
   * loads none of them (core `SpawnPayload.clean`).
   */
  const launchInstructions = (stored: InstanceRow): SessionInstruction[] => {
    if (stored.clean) {
      return [];
    }
    const projects = ctx.db.listProjects();
    const places = projects.flatMap((project) => project.places);
    const started = { ...stored, cwd: startedInOf(stored) };
    const projectId = sessionProject(started, places);
    const index = projectId ? ctx.projectMemory.indexOf(projectId) : "";
    const waiting = ctx.connectAsks.waiting(stored);
    return [
      ...sessionInstructions(
        ctx.db.listFleetMemoryDocs(),
        documentFacts(
          started,
          places,
          (id) => projects.find((project) => project.id === id)?.areaId ?? null
        )
      ),
      ...(index
        ? [{ path: projectRulesWords.indexInstructionPath, content: index }]
        : []),
      ctx.guidanceFor(stored),
      ...(waiting.length > 0
        ? [
            {
              path: signInsWords.path,
              content: signInsWords.waiting(waiting),
            },
          ]
        : []),
    ];
  };

  /**
   * MINTED AT DISPATCH. A machine starting a launch asks for what it runs
   * on: the session's credential, minted now, and its account as its row
   * says now. However long the launch was held on its way (custody on the
   * machine, an update, its queue), nothing it runs on is older than this.
   * A credential minted when the launch was sent was replaced by every
   * launch minted after it, and a wake held 2.7 hours ran on one the hub no
   * longer took (2026-10-10).
   *
   * Only the launch the row is on now may ask, from the machine it runs on;
   * a stopped, discarded or replaced one is refused in a sentence its start
   * fails with. A hub that restarted while the launch was on its way has it
   * on record (the row's generation) and takes it as in flight again.
   */
  const grantLaunch = (
    machineId: string,
    instanceId: string | undefined,
    asked: Partial<LaunchAsk>
  ): LaunchGrant => {
    const read = askingLaunch(machineId, instanceId, asked);
    if ("refusal" in read) {
      return read;
    }
    const stored = ctx.takeOwedMove(read);
    const where = ctx.launchAccount(
      machineId,
      stored,
      ctx.sessionName(stored),
      "claim"
    );
    if ("refusal" in where) {
      return { refusal: where.refusal };
    }
    if (where.accountId) {
      ctx.unstrand(read.id);
    }
    let account: Pick<SpawnPayload, "accountDir" | "homeLoginMove"> = {};
    if (where.homeLoginMove) {
      account = { homeLoginMove: where.homeLoginMove };
    } else if (where.accountId) {
      account = { accountDir: { accountId: where.accountId } };
    }
    const instructions = launchInstructions(stored);
    const owned = ctx.db.ownedInstance(read.id, machineId);
    if (owned) {
      ctx.workItems.launchGranted(owned, asked.workplace);
    }
    return {
      sessionCredential: ctx.identities.mint(read.id),
      ...account,
      ...(instructions.length > 0 ? { instructions } : {}),
    };
  };
  /**
   * The row of the launch asking ({@link grantLaunch}), when it is the one
   * the row is on now, from the machine it runs on; why it may not ask,
   * otherwise. One the hub has no record of in flight (it restarted since the
   * launch went) is in flight again from here, unless its session has failed,
   * ended or been filed asleep since: whoever asked for it was told so, and a machine that wakes
   * with it still to read starts nothing behind their back.
   */
  const askingLaunch = (
    machineId: string,
    instanceId: string | undefined,
    asked: Partial<LaunchAsk>
  ):
    | ReturnType<typeof ctx.db.getInstancesByIds>[number]
    | { refusal: string } => {
    const [read] = instanceId ? ctx.db.getInstancesByIds([instanceId]) : [];
    const owned = instanceId
      ? ctx.db.ownedInstance(instanceId, machineId)
      : undefined;
    if (!(read && owned) || owned.endIntent) {
      return {
        refusal:
          "This session is no longer this machine's to start: it was stopped, discarded or moved.",
      };
    }
    const launch = launches.get(read.id);
    const current =
      asked.processGeneration === ctx.processGeneration(read) &&
      (launch
        ? launch.machineId === machineId &&
          launch.generation === asked.processGeneration
        : !(OVER_STATUSES.has(read.status) || read.status === "sleeping"));
    if (!current) {
      return {
        refusal:
          "This start of the session is no longer the one the hub has on its way: it was settled or started again since.",
      };
    }
    if (!launch) {
      launchGoes(
        { instanceId: read.id, cwd: read.cwd, harness: read.harness },
        read
      );
    }
    return read;
  };
  /** The sessions of `machineId` a process is coming for: their start stands, kept here or on its way, or their launch is ({@link launches}), or is up and about to be listed ({@link unheard}). */
  const startsOn = (machineId: string): string[] => [
    ...new Set([
      ...ctx.db.owedSpawns(machineId).map(({ id }) => id),
      ...[...launches]
        .filter(([, launch]) => launch.machineId === machineId)
        .map(([instanceId]) => instanceId),
      ...[...unheard]
        .filter(([, machine]) => machine === machineId)
        .map(([instanceId]) => instanceId),
    ]),
  ];
  /**
   * Sessions launched with no effort of their own: the first effort each
   * reads back is its model's default on its account (`putDefaultEffort`),
   * which a picker shows before anyone chooses.
   */
  const effortUnasked = new Set<string>();
  /**
   * The effort a launch going out asks for: the operator's, from one place.
   * The level the spawn names is a new choice (a first spawn's, a
   * continuation target's) and is kept on the row; every other launch (a
   * wake, a restore, a move, a relaunch) asks for the one kept. What the CLI
   * reads back never becomes it (db `chooseEffort`). A reattach launches
   * nothing and asks nothing. Notes, too, whether the launch asked any.
   */
  const launchEffort = (
    payload: SpawnPayload,
    row: { chosenEffort: EffortLevel | null }
  ): Pick<SpawnPayload, "effort"> => {
    if (payload.reattachOnly) {
      return {};
    }
    if (payload.effort) {
      ctx.db.chooseEffort(payload.instanceId, payload.effort);
    }
    const effort = payload.effort ?? row.chosenEffort;
    if (!effort) {
      effortUnasked.add(payload.instanceId);
      return {};
    }
    effortUnasked.delete(payload.instanceId);
    return { effort };
  };
  /**
   * The session's account, every time it is launched: its Claude Code runs
   * in that account's config dir on the machine, where its transcript and
   * its credential are. Every launch asked {@link launchAccount} before its
   * row opened; one that did not is refused here rather than run anywhere
   * else. A reattach launches nothing: its process already runs where it
   * runs. A Claude session on the machine's own login while that moves into
   * CawCo gets no account dir but the move it waits on (`homeLoginMove`),
   * which only this sets.
   */
  const accountDirOf = (
    row: ReturnType<typeof ctx.db.getInstancesByIds>[number],
    reattachOnly: SpawnPayload["reattachOnly"]
  ) => {
    if (reattachOnly) {
      return row.accountId ? { accountDir: { accountId: row.accountId } } : {};
    }
    const launch = ctx.launchAccount(
      row.machineId,
      row,
      ctx.sessionName(row),
      "claim"
    );
    if ("refusal" in launch) {
      return problem(409, {
        code: "launch-account-unavailable",
        detail: launch.refusal,
      });
    }
    if (launch.homeLoginMove) {
      return { homeLoginMove: launch.homeLoginMove };
    }
    return launch.accountId
      ? { accountDir: { accountId: launch.accountId } }
      : {};
  };
  /**
   * What a spawn's row records of the conversation it forks: the session it
   * branches from, by that session's id where the hub holds its row. Read
   * as the row opens, so a fork is one from before its first send: it reads
   * its origin's cache and never moves account on its own (at-limit.ts),
   * and none of its origin's delegates is its own ({@link forkLineage}).
   * With it, what it was started from, until it has a conversation of its
   * own (schema `instanceForkStart`).
   */
  const forkedFromOf: ClosureContext["forkedFromOf"] = (payload) =>
    payload.resume?.fork
      ? {
          forkStart: {
            sessionKey: payload.resume.sessionKey,
            atMessage: payload.resume.atMessage ?? null,
          },
          forkedFrom:
            ctx.db.instanceBySessionId(payload.resume.sessionKey)?.id ??
            payload.resume.sessionKey,
        }
      : {};

  /**
   * The sessions `instanceId` was forked from, nearest first: the one it
   * branched from, that one's origin, and so on. Empty for a session that
   * is no fork. Every delegate started in the history a fork copied belongs
   * to one of these, and stays theirs: its reports and asks go to it, and
   * the fork cannot list, hand off to, stop, interrupt or answer it.
   */
  const forkLineage = (instanceId: string): PublicInstanceRow[] => {
    const lineage: PublicInstanceRow[] = [];
    const seen = new Set([instanceId]);
    let [row] = ctx.db.getInstancesByIds([instanceId]);
    while (row?.forkedFrom && !seen.has(row.forkedFrom)) {
      seen.add(row.forkedFrom);
      [row] = ctx.db.getInstancesByIds([row.forkedFrom]);
      if (row) {
        lineage.push(row);
      }
    }
    return lineage;
  };

  /**
   * What a fork is told ahead of its first turn, made from its origins'
   * delegates as they stand now: whose they are, which still run, and that
   * their reports go there. Undefined for a session that is no fork, or one
   * whose origins never delegated anything, so its history holds none.
   */
  const forkNoticeFor = (instanceId: string): string | undefined => {
    const lineage = forkLineage(instanceId);
    const [origin] = lineage;
    if (!origin) {
      return;
    }
    const items = ctx.db
      .workItemsOfParents(lineage.map((row) => row.id))
      .filter((item) => item.instanceId !== instanceId);
    if (items.length === 0) {
      return;
    }
    const live = items.filter(
      (item) => item.state === "starting" || item.state === "running"
    );
    const names = new Map(lineage.map((row) => [row.id, ctx.sessionName(row)]));
    const running = live.length
      ? [
          "Running now, each with the session it reports to:",
          ...[
            ...new Map(live.map((item) => [item.instanceId, item])).values(),
          ].map(
            (item) =>
              `- “${item.title}” (${item.instanceId}), ${item.state}: reports to “${names.get(item.parentInstanceId)}” (${item.parentInstanceId})`
          ),
        ].join("\n")
      : "None of them is running now.";
    return forkNotice(
      `Forked from “${ctx.sessionName(origin)}”: its delegates stay its own.`,
      [
        `This session is a fork of “${ctx.sessionName(origin)}” (${origin.id}). It starts with no delegates of its own. Every delegate started in the conversation it copied belongs to the session that started it, and stays there: its reports and asks go to that session, never here, and this session cannot list, hand off to, stop, interrupt or answer it.`,
        running,
        "Work this session needs done, it delegates itself.",
      ].join("\n\n")
    );
  };

  /**
   * What a session's row puts on every spawn of it, whatever its caller sent:
   * the types it may start, so its machine
   * withholds the spawning tools from a leaf; and the set its first spawn
   * resolved ({@link startingSetOf}), so a wake or a restore starts with the
   * tools its conversation began with. A clean session's fence is narrower
   * still.
   */
  const rowKeeps = (
    row: InstanceRow
  ): Pick<SpawnPayload, "mayStart" | "startingSet"> => ({
    mayStart: row.mayStart,
    ...(row.startingSet && !row.clean ? { startingSet: row.startingSet } : {}),
  });

  /**
   * What a session's first start named and no caller of a revive does, for a
   * start of it from nothing (core `relaunchOf`): its skills, and the
   * repository it clones, cloned now where that failed. Nothing for a
   * reattach or a resume, nor in place of what this start names itself.
   */
  const launchedAgain = (
    row: InstanceRow,
    payload: SpawnPayload
  ): Pick<SpawnPayload, "bootstrap" | "skills"> => {
    if (payload.reattachOnly || resumedKey(payload)) {
      return {};
    }
    const skills = payload.skills ? [] : ctx.db.launchSkillsOf(row.id);
    const clone = payload.bootstrap ? undefined : ctx.db.launchCloneOf(row.id);
    const baseDir = clone && ctx.db.machinePathOn(row.machineId, clone.baseDir);
    return {
      ...(skills.length > 0 ? { skills } : {}),
      ...(!baseDir || baseDir instanceof MachinePathRefused
        ? {}
        : { bootstrap: { repo: clone.repo, baseDir } }),
    };
  };

  /** The workspace a session works in (work-items.ts `worksIn`). */
  const sessionWorkspace = (row: InstanceRow): WorkspaceRef | undefined =>
    ctx.workItems.worksIn(row);
  /**
   * The model a launch runs on: the hub's, never one its harness picks. The
   * one picked with a move owed to it (`stored`, the row as that move
   * leaves it), else the one it was sent, else its row's (`read`). A row
   * that names none (a session started before every start named its model)
   * is named one now, on the account it runs on, and keeps it
   * ({@link ClosureContext.launchModel}); why none can be, when none can.
   * None for a reattach, which launches nothing: its process runs on what
   * it runs on.
   */
  const launchModelOf = (
    payload: SpawnPayload,
    read: InstanceRow,
    stored: InstanceRow
  ): { model?: string } | { refusal: string } => {
    const named =
      (stored.model && stored.model !== read.model
        ? stored.model
        : undefined) ??
      pickedModel(payload.model) ??
      pickedModel(read.model);
    if (named) {
      return { model: named };
    }
    return payload.reattachOnly ? {} : ctx.launchModel(read.machineId, stored);
  };

  /**
   * `given` with what a person picked while its machine was away, for the
   * process this launch replaces (setting-picks.ts): the launch runs on it,
   * whatever its payload was made with (a start kept while its machine was
   * away), and the hold ends here. A reattach launches nothing and takes
   * none: the hold goes to its process as its controls.
   */
  const withHeldPicks = (given: SpawnPayload): SpawnPayload => {
    const held = given.reattachOnly
      ? undefined
      : ctx.db.heldPicks.get(given.instanceId);
    if (!held) {
      return given;
    }
    ctx.db.heldPicks.delete(given.instanceId);
    return {
      ...given,
      ...(held.model === undefined ? {} : { model: held.model }),
      ...(held.effort === undefined ? {} : { effort: held.effort }),
      ...(held.permissionMode
        ? { permissionMode: held.permissionMode.mode }
        : {}),
    };
  };

  /**
   * The checkout on `machineId` whose folder `cwd` is or is inside, the
   * deepest where they nest, once its folder has stood there (schema
   * `found`): the folder the machine never makes again
   * ({@link SpawnPayload.place}). None where `cwd` is in none, or in a new
   * project's folder its first session makes.
   */
  const placeHolding = (
    machineId: string,
    cwd: string
  ): Pick<SpawnPayload, "place"> => {
    const place = holdingCheckout(
      ctx.db.checkoutsOn(machineId).filter((one) => one.found),
      posix.normalize(cwd)
    );
    return place ? { place: place.path } : {};
  };

  /**
   * `payload` under a request id: every launch goes under one, which its
   * machine names while it starts it and answers once the session is in
   * place ({@link launchGoes}); a reattach keeps what it was given.
   */
  const underRequest = (payload: SpawnPayload): SpawnPayload =>
    payload.reattachOnly || payload.requestId
      ? payload
      : { ...payload, requestId: crypto.randomUUID() };

  /**
   * `payload` with the rewind its session still waits on (db rewinds.ts):
   * whatever the start is for (a wake, a mode, a move, the rewind itself),
   * the conversation goes back to that message before its process reads it.
   */
  const withRewind = (payload: SpawnPayload): SpawnPayload => {
    const { instanceId, requestId, resume } = payload;
    const rewind =
      payload.reattachOnly || !resume || resume.fork
        ? undefined
        : ctx.db.rewinds.of(instanceId);
    if (!(rewind && requestId && resume)) {
      return payload;
    }
    ctx.db.rewinds.goes(instanceId, requestId);
    return { ...payload, resume: { ...resume, ...rewind } };
  };

  /**
   * The folder a deleted session left behind that `cwd` on `machineId` is in,
   * as a session that goes on there has it: where it stands, or cut again
   * where it stood with all its carry holds (agent own-folders.ts), whoever
   * cleared it. For a session resumed there; or for a new one (`isNew`),
   * which takes it on while it holds work, its opening saying whose it was.
   */
  const leftFolderOf = (
    machineId: string,
    cwd: string,
    isNew = false
  ): ScratchWorktree | undefined => {
    const left = ctx.db.ownFolders.leftHolding(machineId, cwd);
    // Archived with no carry, it held nothing: a new session is cut its own.
    if (!left || (isNew && left.state === "archived" && !headOf(left)?.carry)) {
      return;
    }
    const folder = {
      dir: cwd,
      path: left.path,
      root: left.repoRoot,
      ...(isNew && left.sessionName ? { leftBy: left.sessionName } : {}),
    };
    const head = left.state === "archived" ? headOf(left) : null;
    return head
      ? {
          ...folder,
          retired: {
            commit: head.commit,
            ...(head.branch ? { branch: head.branch } : {}),
            ...(head.carry ? { carry: head.carry } : {}),
          },
        }
      : folder;
  };

  /** The folder a deleted session left that this launch of `row` goes on in ({@link leftFolderOf}): its conversation resumed there, or a session of its own begun there. */
  const leftFor = (
    { cwd, reattachOnly, resume }: SpawnPayload,
    row: InstanceRow
  ): ScratchWorktree | undefined => {
    if (resume) {
      return resume.fork ? undefined : leftFolderOf(row.machineId, cwd);
    }
    return reattachOnly ||
      row.kind === "summariser" ||
      ctx.workItems.delegatedPlace(row)
      ? undefined
      : leftFolderOf(row.machineId, cwd, true);
  };

  /**
   * The folder of its own this launch of `row` runs in: the one it has, or
   * one its machine cuts now from the repository `payload.cwd` is in (core
   * `SpawnPayload.ownFolder`). Every launch that begins a conversation is cut
   * one, a fork's included, so no session a person, an agent or the hub starts
   * works in the person's checkout. Not one that resumes, whose conversation its harness keeps
   * under the folder it has; not a delegate, which has its workspace; not
   * the hub's summariser, which only answers; and not a project's folder on
   * the hub, which is CawCo's own; nor one that goes on in the folder another
   * ran in (`goesOn`). A fork is cut at the commit its origin's folder is
   * on, and the first session of a project copied to another machine
   * (moves.ts) at the commit of that copy, its unsaved work with it. A
   * conversation resumed in the folder a deleted session left behind, and a
   * new one started there while it holds work, has that folder
   * ({@link leftFolderOf}).
   */
  const ownFolderOf = (
    payload: SpawnPayload,
    row: InstanceRow,
    goesOn: boolean
  ): Pick<SpawnPayload, "ownFolder" | "scratchWorktree"> => {
    const own = ctx.db.ownFolderOf(row.id);
    if (own) {
      return { scratchWorktree: own };
    }
    const left = goesOn ? undefined : leftFor(payload, row);
    if (left) {
      return { scratchWorktree: left };
    }
    if (resumedKey(payload)) {
      return {};
    }
    if (
      goesOn ||
      payload.reattachOnly ||
      row.kind === "summariser" ||
      ctx.workItems.delegatedPlace(row) ||
      (row.machineId === ctx.ownMachineIdRead &&
        projectOfHubFolder(payload.cwd) !== undefined)
    ) {
      return {};
    }
    if (!payload.resume) {
      return ctx.db.moveHolding(row.id) === "move"
        ? { ownFolder: { from: payload.cwd, unsaved: true } }
        : { ownFolder: {} };
    }
    const origin = ctx.db.instanceBySessionId(payload.resume.sessionKey);
    return { ownFolder: { from: origin?.cwd ?? payload.cwd } };
  };

  /**
   * The folder a start on `machineId` is for: the one it names, or, for a
   * new conversation asked for inside a session's own folder, the same
   * folder of the checkout that one was cut from, since a session is started
   * from the person's repository and never from another session's copy of it.
   * One a deleted session left with work in it is no other session's, and is
   * the new one's ({@link leftFolderOf}).
   * A row that exists, and a conversation resumed, keep the folder they have.
   */
  const startFolderOf = (
    machineId: string,
    payload: Pick<SettledSpawn, "cwd" | "instanceId" | "resume">
  ): MachinePath => {
    const { cwd, instanceId } = payload;
    const source =
      resumedKey(payload) ||
      rowNamed(instanceId) ||
      (!payload.resume && leftFolderOf(machineId, cwd, true))
        ? undefined
        : ctx.db.sourceOfOwnFolder(machineId, cwd);
    const path = source && ctx.db.machinePathOn(machineId, source);
    return !path || path instanceof MachinePathRefused ? cwd : path;
  };

  /**
   * `given` as its machine is sent it, with what only the hub says of it.
   * `goesOn`: the session goes on from another in the folder that one ran
   * in, whichever it is, so none is cut for it.
   */
  const bounded = (
    given: SpawnPayload,
    knownRow?: InstanceRow,
    goesOn = false
  ) => {
    const payload = withRewind(withHeldPicks(underRequest(given)));
    const {
      scratchWorktree: _callerWorktree,
      ownFolder: _callerFolder,
      account: _pick,
      accountDir: _callerDir,
      homeLoginMove: _callerMove,
      clean: _callerClean,
      startingSet: _callerSet,
      place: _callerPlace,
      workplace: _callerWorkplace,
      newFolder: _callerNewFolder,
      ...asked
    } = payload;
    const [read] = ctx.db.getInstancesByIds([payload.instanceId]);
    if (!read) {
      throw new Error("A spawn has no recorded process generation.");
    }
    // A process launched now runs on the account a person moved its session
    // to mid-turn, on the model picked with that move; a reattach takes the
    // process as it runs.
    const stored = payload.reattachOnly ? read : ctx.takeOwedMove(read);
    const row = knownRow ?? stored;
    const model = launchModelOf(payload, read, stored);
    // No account can take a model it lists: a launch with no account.
    if ("refusal" in model) {
      return problem(409, {
        code: "launch-account-unavailable",
        detail: model.refusal,
      });
    }
    const launching = {
      ...asked,
      ...model,
      ...launchedAgain(row, payload),
    };
    // The row's harness, on every launch it sends: its conversation is that
    // harness's ({@link enforceRowSessionKey} refused any other).
    const { harness } = read;
    // A launch carries no credential and no account: its machine asks for
    // both as it starts it ({@link grantLaunch}). It is refused here when it
    // may run nowhere, before it goes. A reattach launches nothing: it is
    // sent the account its process runs on, and that process proves its own
    // credential.
    const where = accountDirOf(stored, payload.reattachOnly);
    if (where instanceof ElysiaStatus) {
      return where;
    }
    if (!payload.reattachOnly) {
      launchGoes(payload, stored);
      // A process launched now runs where this launch says, whatever the one
      // before it ran from.
      ctx.db.accounts.removeMovedFrom(payload.instanceId);
    }
    const effort = launchEffort(payload, stored);
    const bound: NamedSpawn = {
      // A fenced run (triage, a trim run) is fenced on every spawn of
      // its row: the first, and each revive, restore and relaunch.
      // A clean session is clean on every spawn of its row: no skills, and
      // CawCo's MCP server alone (`cleanSpawn`).
      ...(row.clean
        ? cleanSpawn(fencedSpawn(launching, row, harness))
        : fencedSpawn(launching, row, harness)),
      ...rowKeeps(row),
      harness,
      ...effort,
      ...ownFolderOf(payload, row, goesOn),
      processGeneration: ctx.processGeneration(stored),
      ...(stored.keepAliveTurn ? { keepAliveTurn: stored.keepAliveTurn } : {}),
      // The workspace it works in, or that it works in none.
      ...ctx.workItems.spawnPlace(row),
      ...(payload.reattachOnly ? where : {}),
      newFolder:
        !(payload.reattachOnly || payload.resume || goesOn) &&
        row.kind !== "summariser" &&
        ctx.db.neverLaunched(row.id),
      // A checkout's folder is the person's: its machine never makes it.
      ...placeHolding(read.machineId, payload.cwd),
    };
    return bound;
  };

  /** Each folder a spawn names, as a path on `machineId`; throws the gate's refusal. */
  const spawnPaths = (
    machineId: string,
    { cwd, bootstrap }: SpawnPayload
  ): Pick<SettledSpawn, "cwd" | "bootstrap"> => {
    const on = (raw: string): MachinePath => {
      const path = ctx.db.machinePathOn(machineId, raw);
      if (path instanceof MachinePathRefused) {
        throw path;
      }
      return path;
    };
    return {
      cwd: on(cwd),
      ...(bootstrap
        ? { bootstrap: { ...bootstrap, baseDir: on(bootstrap.baseDir) } }
        : {}),
    };
  };

  /** The permission modes a machine's harness reported, or undefined when it has not reported that harness. */
  const harnessModes = (
    machineId: string,
    harness: string
  ): readonly string[] | undefined =>
    ctx.harnessReportOf(machineId, harness)?.capabilities.permissionModes;

  /**
   * The one rule for the permission mode a spawn runs in and records, applied
   * where every spawn leaves the hub (dashboard, delegate, start_session,
   * continuation, revive, restore). A harness that reports modes
   * runs in one it offers: the one asked for, else `fallback` — the mode its
   * starter declared (a work item's, Caw's, the caller's or the
   * tree's own), or for a revive the row's last, else the one the person last
   * chose for that harness on that machine ({@link reviveMode}). With neither
   * nothing starts, and the refusal says a mode must be chosen: no mode goes
   * out that nobody chose. A harness that reports none (pi) records
   * none: a fallback is dropped, and a mode asked of it is refused. A machine
   * that has not reported the harness is taken at its word on a mode named;
   * with none named it is refused, as its modes are not known. Its directory
   * is settled here too, for the same every spawn: `cwd` as a path on the
   * machine (core `machinePath`), or the refusal saying why it is none.
   * And its model, for every start that is not a resume: one its harness
   * lists there, else refused ({@link modelRefusal}); a resume runs the
   * model its conversation started on.
   */
  const settleMode = (
    machineId: string,
    payload: NamedSpawn,
    fallback?: string | null
  ):
    | { payload: SettledSpawn; permissionMode: string | null }
    | {
        refusal: string;
        ask?: ModeAsk;
        /** What it refuses: a clean start, the model, the folder; else the mode. */
        about?: "clean" | "model" | "where";
      } => {
    const { harness } = payload;
    // A clean start on a harness that can't start one is refused, never
    // started half clean (core `cleanStartRefusal`).
    const unclean = payload.clean ? cleanStartRefusal(harness) : undefined;
    if (unclean) {
      return { refusal: unclean, about: "clean" };
    }
    const unlisted = resumedKey(payload)
      ? undefined
      : ctx.modelRefusal(machineId, harness, payload.model);
    if (unlisted) {
      return { refusal: unlisted, about: "model" };
    }
    let paths: Pick<SettledSpawn, "cwd" | "bootstrap">;
    try {
      paths = spawnPaths(machineId, payload);
    } catch (error) {
      if (error instanceof MachinePathRefused) {
        return {
          refusal: `${error.message} Nothing was started.`,
          about: "where",
        };
      }
      throw error;
    }
    const {
      permissionMode: asked,
      cwd: _cwd,
      bootstrap: _bootstrap,
      ...spawn
    } = payload;
    const rest = { ...spawn, ...paths };
    const settled = modeOf(machineId, harness, asked, fallback);
    if ("refusal" in settled) {
      return settled;
    }
    const { mode } = settled;
    return mode === null
      ? { payload: rest, permissionMode: null }
      : {
          payload: { ...rest, permissionMode: mode },
          permissionMode: mode,
        };
  };

  /**
   * {@link settleMode}'s rule for the mode alone: the mode a `harness`
   * session on `machineId` runs in (null for a harness with none), or the
   * refusal. A move asks it of its target before it moves anything.
   */
  const modeOf = (
    machineId: string,
    harness: HarnessKind,
    asked: string | undefined,
    fallback?: string | null
  ): { mode: PermissionMode | null } | { refusal: string; ask?: ModeAsk } => {
    if (harnessModes(machineId, harness)?.length === 0) {
      return asked
        ? {
            refusal: `${modeRefusal(machineId, harness, asked)} Start it without one. Nothing was started.`,
          }
        : { mode: null };
    }
    const chosen = asked ?? fallback;
    if (!chosen) {
      // The page asks for one where the person acted (core `ModeAsk`).
      return {
        refusal: unchosenMode(machineId, harness),
        ask: { machineId, harness },
      };
    }
    // One mode named for every harness (a trigger kind's, Caw's, a
    // routine's, a caller's) meets this one here: Claude Code's Auto runs
    // as Bypass where the harness, as its machine reports it, has no Auto
    // (core modes.ts `modeOn`): pi, OpenCode, Codex, or an agent older than
    // Auto.
    const mode = modeOn(
      chosen,
      harnessModes(machineId, harness) ?? traitsOf(harness).permissionModes
    );
    if (mode !== chosen) {
      console.log(
        spawnWords.autoElsewhereLine(harness, ctx.machineName(machineId))
      );
    }
    const unfit = modeRefusal(machineId, harness, mode);
    const named = WIRE_PERMISSION_MODES.find((one) => one === mode);
    // A mode its machine doesn't take, or none the wire carries: the page
    // asks for one it does.
    return unfit || !named
      ? {
          refusal: `${unfit ?? spawnWords.modeUnknown(mode)} Nothing was started.`,
          ask: { machineId, harness, ...(named ? { refused: named } : {}) },
        }
      : { mode: named };
  };

  /** Why a spawn that names no permission mode does not start ({@link settleMode}). */
  const unchosenMode = (machineId: string, harness: string): string =>
    spawnWords.modeUnchosen(harness, ctx.machineName(machineId));

  /**
   * The mode a revive, restore or relaunch runs on: the row's own, else the
   * one the person last chose for its harness on its machine (db
   * `chosenMode`); none when neither is, and {@link settleMode} refuses it.
   * No row, no mode: a new session's is its starter's to name.
   */
  const reviveMode = (
    row:
      Pick<InstanceRow, "harness" | "machineId" | "permissionMode"> | undefined
  ): string | undefined =>
    row &&
    (row.permissionMode ?? ctx.db.chosenMode(row.machineId, row.harness));

  /** The hub's row for `instanceId`, when it names one the hub has. */
  const rowNamed = (instanceId: string | undefined) =>
    instanceId ? ctx.db.getInstancesByIds([instanceId])[0] : undefined;

  /** Why `harness` on `machineId` cannot run in `mode`, or nothing when it can (core `modeRefusal`). */
  const modeRefusal = (
    machineId: string,
    harness: string,
    mode: string
  ): string | undefined =>
    coreModeRefusal(
      ctx.machineName(machineId),
      harness,
      mode,
      harnessModes(machineId, harness)
    );

  /** {@link modeRefusal} for a session the hub already has. */
  const sessionModeRefusal = (
    instanceId: string,
    mode: string
  ): string | undefined => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    return row ? modeRefusal(row.machineId, row.harness, mode) : undefined;
  };

  /**
   * The session's own word on its settings, written on its row: every `init`
   * names its model and permission mode, a main-loop `status` that names a
   * mode that mode, a `model_fallback` the model
   * that answers instead of the one asked for, and a successful mode control
   * the mode the harness just applied. True when the row moved. A
   * mode the session's harness does not have is not recorded (`settleMode`'s
   * rule).
   */
  const noteSessionSettings = (
    instanceId: string,
    payload: unknown
  ): boolean => {
    const settings = peekSessionSettings(payload);
    if (!settings) {
      return false;
    }
    const { model, permissionMode: mode } = settings;
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!row) {
      return false;
    }
    // A setting picked while its machine was away is held for the process
    // until it takes it (setting-picks.ts): its word on that setting until
    // then is what it ran on before the pick, never written over it.
    const held = ctx.db.heldPicks.get(instanceId);
    const patch: { model?: string; permissionMode?: string } = {};
    if (
      typeof model === "string" &&
      model &&
      model !== row.model &&
      held?.model === undefined
    ) {
      patch.model = model;
    }
    if (
      typeof mode === "string" &&
      mode &&
      mode !== row.permissionMode &&
      held?.permissionMode === undefined &&
      !sessionModeRefusal(instanceId, mode)
    ) {
      patch.permissionMode = mode;
    }
    if (Object.keys(patch).length === 0) {
      return false;
    }
    ctx.db.patchInstance(instanceId, patch);
    if (patch.permissionMode) {
      ctx.hubAsks.fullSendFiled(instanceId);
    }
    return true;
  };

  /**
   * A session's row opened (a start, a relaunch, a revive) in the mode its
   * start settled ({@link settleMode}): one that opens in Full Send has the
   * approvals it held open approved by it (asks.ts `fullSendFiled`), as a
   * mode its harness files does ({@link noteSessionSettings}).
   */
  const openInstance = (row: Parameters<DbShape["openInstance"]>[0]): void => {
    // The start takes an unconfirmed stop back, as it replaces the process
    // that stop was for. One its machine has not been sent goes ahead of the
    // start on the same connection: a machine still running that process
    // would take the start as done and let its turn go on.
    ctx.lifecycle.sendStopAhead(row.id);
    ctx.db.openInstance(row);
    ctx.hubAsks.fullSendFiled(row.id);
  };

  /**
   * Whether `row`'s process can be started again for a wake (a send, a move
   * to another account): the one rule both the send's gate
   * ({@link inputRefusal}) and the launch ({@link resumeSpawn}) ask. Its
   * account must run on its machine, its conversation be there to resume
   * (core `relaunchOf`), its launch directory known, and a permission mode
   * its machine takes be named for it (`settleMode`). Refused, it says why,
   * with what the page offers back: a sign-in or a move (`SendRefusal`), or
   * a mode to pick (core `ModeAsk`, kept as `mode-ask`). The gate asks
   * (`ask`: nothing is placed); only the launch claims its account.
   */
  const wakeOf = (
    machineId: string,
    row: ReturnType<typeof ctx.db.getInstancesByIds>[number],
    relaunch: boolean,
    use: AccountUse
  ):
    | { refused: { reason: string; refusal?: StoredSendRefusal } }
    | {
        plan: Relaunch;
        settled: { payload: SettledSpawn; permissionMode: string | null };
      } => {
    // On the account a move owed to it names, as its launch takes it
    // ({@link grantLaunch}): a session owed a move off a refused account
    // wakes there, never refused for the account it leaves. Asked, where it
    // goes is not decided: a question never decides a move (limit-moves.ts
    // `owedNow`), as deciding one asks this gate of the same session.
    const launch = ctx.launchAccount(
      machineId,
      ctx.owedOn(row, use),
      ctx.sessionName(row),
      use
    );
    if ("refusal" in launch) {
      return {
        refused: {
          reason: launch.refusal,
          ...(launch.cause ? { refusal: launch.cause } : {}),
        },
      };
    }
    const plan = relaunchOf(row);
    if (plan.kind === "refused") {
      return { refused: { reason: plan.reason } };
    }
    // A folder move holds what it is sent, never refuses it (sends.ts
    // `workHoldOf`): only its start is refused meanwhile.
    const unlaunched =
      use === "ask" && folderMoveHold(row.id)
        ? undefined
        : ctx.launchRefusal(row.id);
    if (unlaunched) {
      return { refused: { reason: unlaunched } };
    }
    const settled = settleMode(
      machineId,
      revivePayloadOf(row, plan, relaunch),
      reviveMode(row)
    );
    if ("refusal" in settled) {
      return {
        refused: {
          reason: settled.refusal,
          ...(settled.ask
            ? { refusal: { kind: "mode-ask" as const, ...settled.ask } }
            : {}),
        },
      };
    }
    return { plan, settled };
  };

  /**
   * A revive's start: on the settings the session last ran with, on what
   * `plan` resumes (core `resumeOf`). A row whose launch directory is
   * known holds it in `cwd` (`atLaunchDir`).
   */
  const revivePayloadOf = (
    row: ReturnType<typeof ctx.db.getInstancesByIds>[number],
    plan: Relaunch,
    relaunch: boolean
  ): NamedSpawn => ({
    instanceId: row.id,
    cwd: row.cwd,
    harness: row.harness,
    ...resumeOf(plan),
    ...(relaunch ? { relaunch: true as const } : {}),
    ...(row.kind === "scratch" ? { scratch: {} } : {}),
    // Its effort is the one chosen for it, which `bounded` puts on every launch.
    ...(row.model ? { model: row.model } : {}),
    ...(row.projectId ? { projectId: row.projectId } : {}),
    // A leaf stays a leaf whatever brings it back (as `restore` says).
    mayStart: row.mayStart,
    ...ctx.typeSettingsOf(row),
  });

  return {
    launches,
    launchInFlight,
    inFlightRefusal,
    launchSettled,
    launchStarted,
    settleLaunchesOn,
    startAnswered,
    grantLaunch,
    startsOn,
    effortUnasked,
    forkedFromOf,
    forkLineage,
    forkNoticeFor,
    sessionWorkspace,
    underRequest,
    withHeldPicks,
    bounded,
    settleMode,
    modeOf,
    modeRefusal,
    placeHolding,
    startFolderOf,
    reviveMode,
    rowNamed,
    sessionModeRefusal,
    noteSessionSettings,
    openInstance,
    wakeOf,
  };
};
