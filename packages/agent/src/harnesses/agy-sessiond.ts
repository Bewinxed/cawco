/**
 * The agent's side of an Antigravity session: its host, which the keeper
 * holds and which holds `agy acp` (agy-host.ts), started, followed on its
 * line (host-line.ts), and taken back after an agent restart on pi's shape
 * (pi-sessiond.ts): the ring read from the hub's mark, the host's state
 * read, each ask it still holds parked again.
 */
import { readFile, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RestartHold } from "@cawco/core/binary-updates";
import { CAWCO_ENV, readEnv } from "@cawco/core/cawco-env";
import { CONTROL_REPLIES } from "@cawco/core/control-replies";
import { type FleetMcpConfig, frontMatterBlock } from "@cawco/core/fleet";
import { SESSION_STOPPED } from "@cawco/core/harness";
import {
  type AgyHostCommand,
  type AgyHostEvent,
  type AgyHostState,
  type AgyMcpServer,
  agyHostEvent,
  agyHostState,
} from "@cawco/core/harness/agy-host-state";
import { remindedContent } from "@cawco/core/injected";
import { isRecord } from "@cawco/core/is-record";
import { fleetMemoryFile } from "@cawco/core/paths/fleet";
import { AGY_SESSION_DIR_NAME } from "@cawco/core/paths/harnesses";
import { mcpGatewayPort } from "@cawco/core/ports";
import type { SpawnPayload } from "@cawco/core/protocol";
import { runtimeVersion, standalone } from "@cawco/core/runtime";
import type { MoveEnded } from "@cawco/core/session/controls";
import {
  CONTROL_MCP_FLEET_CHANGED,
  CONTROL_MCP_FLEET_HEAL,
  CONTROL_SET_PERMISSION_MODE,
  type FleetMcpTakeAnswer,
} from "@cawco/core/session/controls";
import type {
  NeutralMessage,
  PermissionResult,
  SentMessage,
} from "@cawco/core/session-messages";
import { unhandled } from "@cawco/core/unhandled";
import { agyWords } from "@cawco/core/words/agy";
import { readPolicy } from "@cawco/core/workspace-judge";
import { Effect } from "effect";
import { runPromise } from "../daemon-runtime";
import { MCP_SERVER_NAME } from "../delegation";
import { withFleetNamed } from "../fleet-named";
import { gateForm } from "../gate-form";
import {
  type HarnessContext,
  type HarnessSession,
  HeldProcessRefused,
  type RunningCommand,
  type SessionControls,
  type TurnExtras,
} from "../harness";
import { KeeperPool } from "../keepers";
import {
  launchedWith,
  owedSkills,
  skillsGoWith,
  skillText,
} from "../launch-skills";
import { enterSpawn } from "../layer";
import { gatedCawco, throughMcpGate } from "../mcp-gate";
import { readOwnFolder } from "../own-folder-records";
import { procIdFor } from "../proc-id";
import type { SessiondClient } from "../sessiond-client";
import {
  StartedMcp,
  startedMcpAt,
  startedMcpEnv,
  takeLine,
} from "../started-mcp";
import { agyHookHeld } from "./agy-canary";
import { AGY_SKILLS } from "./agy-fleet";
import { agyDeniedTools, agyInstead } from "./agy-judge";
import {
  type AgySessionPlace,
  agyLaunch,
  agyOwnLaunch,
  agyToStart,
} from "./agy-launch";
import { bringAgyConversation } from "./agy-move";
import { changeAgyPersonNote, readAgyNote } from "./agy-notes";
import { scrubAgyStoreSoon } from "./agy-scrub";
import { findAgyConversation } from "./agy-store";
import { accountStore } from "./agy-store-files";
import { commandEnv, identityEnv, movedGateway } from "./command-env";
import { hostSnapshot } from "./host-line";
import { HostedSession } from "./hosted-session";
import { sessionMemory } from "./session-memory";

/** The machine's keepers as Antigravity's hosts reach them. */
export const agyKeepers = new KeeperPool();

declare const __CAWCO_RELEASE__: boolean | undefined;

class AgyRemoteSession
  extends HostedSession<AgyHostEvent>
  implements HarnessSession
{
  readonly harness = "agy" as const;
  /** The machine's agy as the launch read it, against which the running one is outdated. */
  readonly #installed: string | undefined;
  /** The running agy's version, as its `initialize` said it. */
  #running: string | undefined;
  /** The asks the host parked with this agent, by request id. */
  readonly #asks = new Set<string>();
  /** The gate form the host says its judge started on, in a workspace. */
  #hostForm: string | undefined;
  /** Whether its host handed agy its MCP servers on the gate alone (core agy-host-state.ts `gated`). */
  #hostGated = true;
  /** The MCP gateway port its host was started on, when it is not this agent's ({@link movedGateway}). */
  readonly #movedFrom: string | undefined;
  /** The fleet's servers it was started with, against the fleet's now. */
  readonly #mcp: StartedMcp;
  /** Why this session was refused, once it has been: said once. */
  #refusal: string | undefined;
  /** The tool calls agy began that have not ended, by id ({@link beforeFrame}). */
  readonly #pending = new Map<
    string,
    { asked?: string; name: string; since: number }
  >();

  constructor(
    client: SessiondClient,
    ctx: HarnessContext,
    host: { epoch: string; pid: number },
    options: {
      /** The account whose store agy writes (none in agy's own home, which CawCo never writes). */
      accountId?: string;
      afterSeq: number;
      installed?: string;
      mcp: StartedMcp;
      movedFrom?: string;
      recoveryHead?: number;
    }
  ) {
    super({
      client,
      ctx,
      host,
      afterSeq: options.afterSeq,
      ...(options.recoveryHead === undefined
        ? {}
        : { recoveryHead: options.recoveryHead }),
      name: "Antigravity",
      procId: procIdFor("agy", ctx.instanceId),
      read: agyHostEvent,
    });
    this.#installed = options.installed;
    this.#movedFrom = options.movedFrom;
    this.#mcp = options.mcp;
    this.#accountId = options.accountId;
  }

  /** The account whose store agy writes ({@link hostEnded}). */
  readonly #accountId: string | undefined;

  protected override applySnapshot(value: unknown): void {
    this.applyState(agyHostState(value));
  }

  /** The host's state applied: the shared part, its gate form, and a refusal it holds. */
  applyState(state: AgyHostState): void {
    // An agent that takes the host back hears no `version` the host said
    // before its cursor: the host's state says it.
    this.#running = state.version ?? this.#running;
    this.#hostForm = state.gateForm;
    this.#hostGated = state.gated === true;
    for (const call of state.pending ?? []) {
      this.#pending.set(call.id, { name: call.name, since: call.since });
    }
    this.applyShared(state);
    if (state.refused !== undefined) {
      this.#refuse(state.refused);
    }
  }

  /**
   * The session stopped for good as no longer to be trusted, in `words`:
   * said in its transcript, its row and work item failed with them
   * (`HarnessContext.refused`), and its host ended.
   */
  #refuse(words: string): void {
    if (this.#refusal !== undefined) {
      return;
    }
    this.#refusal = words;
    this.ctx.frame({
      type: "system",
      subtype: SESSION_STOPPED,
      uuid: `session-stopped-${this.ctx.instanceId}-refused`,
      session_id: this.sessionId ?? "",
      content: words,
    });
    this.ctx.refused?.(new HeldProcessRefused(words));
    this.stop().catch((error: unknown) =>
      console.warn(
        `[agy] ${this.ctx.instanceId}: stopping after its refusal: ${String(error)}`
      )
    );
  }

  /**
   * Asks the hub to relaunch a session, at the attach when no turn runs and
   * as each turn ends (the hub relaunches it only while it is idle): a
   * workspace session whose host judges by another gate than this build's
   * ({@link gateForm}), as a pi host's is (pi-sessiond.ts `askRelaunch`);
   * any session whose host handed agy a server's own headers, started
   * before the gate relayed them (core agy-host-state.ts `gated`), so agy
   * stops writing them to its store, or whose MCP servers are on another
   * port than this agent's gateway, so it reaches CawCo's tools again; and
   * one whose fleet servers changed since it started, as agy takes none
   * later (started-mcp.ts), once nothing of it runs in the background.
   */
  askRelaunch(): void {
    this.relaunchIf({
      boundary:
        this.ctx.boundary !== undefined && this.#hostForm !== gateForm("agy"),
      gateway:
        this.#movedFrom !== undefined ||
        !this.#hostGated ||
        (this.#mcp.stale && this.holding() === undefined),
    });
  }

  override attached(): void {
    super.attached();
    if (!this.busyNow) {
      this.askRelaunch();
    }
  }

  protected override afterFrame(message: NeutralMessage): void {
    if (message.type === "result" && !this.busyNow) {
      this.askRelaunch();
    }
  }

  /**
   * Each tool call agy began, from its tool use until its result: once a
   * turn is over, a running one is a command agy moved to the background,
   * which wakes the session when it ends and ends with agy's process
   * ({@link holding}).
   */
  protected override beforeFrame(message: NeutralMessage): void {
    if (message.type === "assistant") {
      for (const block of message.message.content) {
        if (block.type === "tool_use") {
          const asked = isRecord(block.input) && block.input.CommandLine;
          this.#pending.set(block.id, {
            name: block.name,
            since: Date.now(),
            ...(typeof asked === "string" ? { asked } : {}),
          });
        }
      }
    } else if (
      message.type === "user" &&
      Array.isArray(message.message.content)
    ) {
      for (const block of message.message.content) {
        if (block.type === "tool_result") {
          this.#pending.delete(block.tool_use_id);
        }
      }
    } else if (
      message.type === "result" &&
      message.wakes &&
      message.wakes.background === 0
    ) {
      // A turn that ends with nothing pending leaves no call running.
      this.#pending.clear();
    }
  }

  /** The calls still running once no turn runs: commands it moved to the background. */
  #held(): string[] {
    return [...this.#pending.keys()];
  }

  /**
   * What stopping agy now would lose beyond its turn: the sends it holds
   * unread, then the commands it moved to the background, which agy's
   * process ends with it (`assets/b5b3ca96/REPORT.md`
   * §2: a restart stops every one). A move never comes: an Antigravity
   * session stays on its account.
   */
  override holding(forMove?: boolean): string | undefined {
    const unread = super.holding();
    if (unread) {
      return unread;
    }
    // For a move its background commands are {@link heldForLater}'s to say.
    if (this.busyNow || forMove) {
      return undefined;
    }
    const commands = this.#held();
    return commands.length > 0
      ? `${commands.length} background command(s) it started are still running`
      : undefined;
  }

  protected override ownEvent(_seq: number, event: AgyHostEvent): void {
    switch (event.type) {
      case "version":
        this.#running = event.version;
        return;
      case "permission":
        this.#asks.add(event.request.requestId);
        this.ctx.permission(event.request);
        return;
      case "permissionResolved":
        if (this.#asks.delete(event.requestId)) {
          this.ctx.permissionResolved?.(event.requestId, event.outcome);
        }
        return;
      case "refused":
        this.#refuse(event.error);
        return;
      // Every host's own, which the shared session reads (hosted-session.ts).
      case "frame":
      case "busy":
      case "session":
      case "failed":
      case "rejected":
      case "reply":
        return;
      default:
        unhandled("event", event);
    }
  }

  /** Its asks and calls gone with the host, and its account's store scrubbed of any credential agy wrote while it ran (agy-scrub.ts). */
  protected override hostEnded(): void {
    this.#asks.clear();
    this.#pending.clear();
    if (this.#accountId) {
      scrubAgyStoreSoon(accountStore(this.#accountId));
    }
  }

  /** Each ask the host still holds, parked again with this agent: what an agent taking the host back owes the person. */
  parkAgain(state: AgyHostState): void {
    for (const ask of state.asks) {
      if (!this.#asks.has(ask.requestId)) {
        this.#asks.add(ask.requestId);
        this.ctx.permission(ask);
      }
    }
  }

  /** Its launch skills' words, until its first message takes them to agy, which has no way of its own to load one. */
  #launchSkills: readonly string[] = [];

  /** The launch skills it has still to be given ({@link launchedWith}). */
  owes(skills: readonly string[]): void {
    this.#launchSkills = skills;
  }

  override send(message: SentMessage, extras: TurnExtras): void {
    const skills = this.#launchSkills;
    if (skills.length === 0) {
      super.send(message, extras);
      return;
    }
    this.#launchSkills = [];
    skillsGoWith(this.ctx.instanceId, message.uuid);
    super.send(
      {
        ...message,
        message: {
          ...message.message,
          content: remindedContent(message.message.content, [...skills]),
        },
      },
      extras
    );
  }

  write(command: AgyHostCommand): Promise<void> {
    return this.line.write(command);
  }

  resolvePermission(requestId: string, result: PermissionResult): void {
    this.#asks.delete(requestId);
    this.write({ type: "resolvePermission", requestId, result }).catch(
      (error: unknown) =>
        console.warn(
          `[agy] ${this.ctx.instanceId}: answering ask ${requestId} failed: ${error instanceof Error ? error.message : String(error)}`
        )
    );
  }

  withdrawPermission(requestId: string, message: string): void {
    this.#asks.delete(requestId);
    this.write({ type: "withdrawPermission", requestId, message }).catch(
      () => undefined
    );
  }

  readonly controls: SessionControls<"agy"> = {
    ...this.sharedControls(),
    [CONTROL_SET_PERMISSION_MODE]: async (...args) =>
      CONTROL_REPLIES[CONTROL_SET_PERMISSION_MODE].parse(
        await this.ask({ method: CONTROL_SET_PERMISSION_MODE, args })
      ),
    [CONTROL_MCP_FLEET_CHANGED]: (changes) =>
      this.#tookMcp(this.#mcp.take(changes)),
    [CONTROL_MCP_FLEET_HEAL]: (names) =>
      this.#tookMcp(this.#mcp.heal(names ?? [])),
  };

  /** What a fleet MCP change came to, said on the machine's log, the relaunch it needs asked for when no turn runs. */
  async #tookMcp(
    taking: Promise<FleetMcpTakeAnswer>
  ): Promise<FleetMcpTakeAnswer> {
    const taken = await taking;
    console.info(`[agy] ${this.ctx.instanceId}: fleet MCP ${takeLine(taken)}`);
    if (!this.busyNow) {
      this.askRelaunch();
    }
    return taken;
  }

  /** Its background commands, which end with agy's process. */
  heldForLater(): RestartHold[] {
    if (this.busyNow) {
      return [];
    }
    const commands = this.#held();
    return commands.length > 0 ? [{ reason: "command", ids: commands }] : [];
  }

  /** When its oldest background command began, as the host saw it. */
  heldSince(): number | undefined {
    if (this.busyNow) {
      return undefined;
    }
    const commands = this.#held();
    const starts = commands.flatMap((id) => {
      const call = this.#pending.get(id);
      return call ? [call.since] : [];
    });
    return starts.length > 0 ? Math.min(...starts) : undefined;
  }

  /** agy ends every command it moved to the background as its process ends (`assets/b5b3ca96/REPORT.md` §2): none goes on without it. */
  runsOn(): Promise<RunningCommand[]> {
    return Promise.resolve([]);
  }

  /** agy tells its shell apart by no variable. */
  readonly shellMark = undefined;

  /** The commands a move ends with agy's process: agy brings none back on a resume. */
  endedForMove(ids: readonly string[]): Promise<MoveEnded> {
    return Promise.resolve({
      tasks: ids.map((id) => ({
        taskId: id,
        type: this.#pending.get(id)?.name ?? "command",
        description: this.#pending.get(id)?.asked ?? "a background command",
      })),
    });
  }

  /**
   * agy starts turns of its own (a background command ended, a wake-up), so
   * it can fail the same way again and again; its history is agy's, which
   * CawCo never writes, so the stop is kept in CawCo's note of the
   * conversation, which a transcript read back draws where it was made
   * (agy-history.ts).
   */
  async noteStopped(words: string): Promise<void> {
    const { sessionId } = this;
    if (!sessionId) {
      return;
    }
    await changeAgyPersonNote(sessionId, (note) => ({
      ...note,
      stops: [...(note.stops ?? []), { at: Date.now(), words }],
    }));
  }

  /** The running agy against the machine's, once both are read. */
  outdated(): Promise<{ uuid: string; words: string } | undefined> {
    const runs = this.#running;
    const machine = this.#installed;
    if (!(runs && machine) || runs === machine) {
      return Promise.resolve(undefined);
    }
    return Promise.resolve({
      uuid: `agy-outdated-${this.ctx.instanceId}-${runs}-${machine}`,
      words: agyWords.outdated(runs, machine),
    });
  }

  tables(): Record<string, number> {
    return { asks: this.#asks.size, requests: this.line.waiting };
  }
}

/** A fleet server's entry as agy takes it in `session/new` (ACP `McpServer`, its HTTP form). */
const agyServer = (
  name: string,
  config: { url: string; headers?: Readonly<Record<string, string>> }
): AgyMcpServer => ({
  type: "http",
  name,
  url: config.url,
  headers: Object.entries(config.headers ?? {}).map(([header, value]) => ({
    name: header,
    value,
  })),
});

/**
 * The MCP servers a session hands agy, every one through the session's gate
 * (mcp-gate.ts), since agy writes each server's headers into its
 * conversation database in plain text and keeps them: CawCo's own, which
 * the gate relays with the session's credential, and `fleet`, the fleet's
 * servers it starts with (started-mcp.ts `startedMcpAt`), one with a command
 * run on the host (chrome-devtools with its browser door), a remote one
 * relayed with its headers. So agy holds the session's gate token alone,
 * refused once the session's process ends.
 */
const mcpServersOf = (
  ctx: HarnessContext,
  fleet: Record<string, FleetMcpConfig>
): AgyMcpServer[] => {
  const gate = ctx.mcpGate;
  if (!gate) {
    throw new Error(agyWords.noGate);
  }
  return [
    agyServer(MCP_SERVER_NAME, gatedCawco(gate)),
    ...Object.entries(throughMcpGate(fleet, gate)).flatMap(([name, config]) =>
      "url" in config ? [agyServer(name, config)] : []
    ),
  ];
};

/** The fleet's servers a start of `spec` now takes; none in agy's own home (`own`), whose setup is agy's. */
const fleetOf = (
  spec: SpawnPayload,
  ctx: HarnessContext,
  own: boolean
): Promise<Record<string, FleetMcpConfig>> =>
  own ? Promise.resolve({}) : startedMcpAt(spec, ctx.cwd);

/**
 * The session's own memory documents, each under its path, for its dir's
 * `GEMINI.md`: its folder's placed memory and the hub's documents for it.
 * The fleet's memory is left out: the dir's `GEMINI.md` opens with it as
 * it is at each sync (agy-fleet.ts).
 */
const memoryOf = async (spec: SpawnPayload, cwd: string): Promise<string> =>
  (await sessionMemory(spec, cwd))
    .filter(({ path }) => path !== fleetMemoryFile())
    .map(({ path, content }) => `# ${path}\n\n${content.trim()}`)
    .join("\n\n");

/**
 * The dir session `spec` runs in on its account, and the fleet that dir
 * takes: its starting set's skills (every skill with none) and its own
 * memory, which in a workspace says where its commands find those skills. A conversation runs in the dir it ran in before, as CawCo's note
 * of it names (agy-notes.ts), so one conversation keeps one dir and its
 * delete removes it; a new one in a dir named by the session's id.
 */
const placeOf = async (
  spec: SpawnPayload,
  ctx: HarnessContext
): Promise<AgySessionPlace> => {
  const key = spec.resume?.sessionKey;
  const noted = key ? (await readAgyNote(key)).dir : undefined;
  return {
    name: noted && AGY_SESSION_DIR_NAME.test(noted) ? noted : ctx.instanceId,
    folders: {
      cwd: ctx.cwd,
      source: (await readOwnFolder(ctx.instanceId))?.root,
    },
    fleet: {
      skills: spec.startingSet?.skills,
      memory: [
        await memoryOf(spec, ctx.cwd),
        ...(ctx.boundary ? [agyWords.skillsInCommands(AGY_SKILLS)] : []),
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  };
};

/**
 * Refuses a workspace session that does not start at its clone's root: agy
 * reads project config and rules from its folder and each one above it up
 * to the repository's root, and the workspace holds them at the root alone
 * (core clone-denies.ts, workspace-judge.ts `heldInstructions`). A place, a
 * person's own folder, guards its config at any depth and starts anywhere.
 */
const atCloneRoot = async (ctx: HarnessContext): Promise<void> => {
  const { boundary } = ctx;
  if (!boundary) {
    return;
  }
  const policy = readPolicy(boundary.policy);
  if (
    policy.protectConfig === undefined &&
    (await realpath(ctx.cwd)) !== policy.clone
  ) {
    throw new Error(agyWords.notAtRoot);
  }
};

/** The words of each skill `names` names, read from CawCo's own files ({@link withFleetNamed}); one this machine has not refuses the start. */
const skillWords = async (
  names: readonly string[],
  cwd: string
): Promise<string[]> => {
  if (names.length === 0) {
    return [];
  }
  const known = await withFleetNamed(
    names.map((name) => `/${name}`).join(" "),
    { keys: () => [], get: () => undefined },
    cwd
  );
  return await Promise.all(
    names.map(async (name) => {
      const path = known.get(name)?.path;
      if (!path) {
        throw new Error(`Antigravity has no skill “${name}” at ${cwd}.`);
      }
      const words = await readFile(path, "utf8");
      return skillText(name, path, frontMatterBlock(words)?.body ?? words);
    })
  );
};

/**
 * Whether `spec` continues a conversation of agy's own default home: one
 * the person started in agy's terminal, which runs there, under agy's own
 * settings (tsk-340 story 14), whatever account the hub placed it on;
 * never a work item's.
 */
const continuesOwn = async (
  spec: SpawnPayload,
  ctx: HarnessContext
): Promise<boolean> => {
  const key = spec.resume?.sessionKey;
  // A work item's session runs in its account's home, under its judge:
  // never in the person's own, where no hook of CawCo's runs.
  if (!key || ctx.boundary) {
    return false;
  }
  const store = await findAgyConversation(key);
  return store !== undefined && store.accountId === undefined;
};

/**
 * A new Antigravity session: its launch read from its account, its host
 * started under the keeper, and agy started there, signed in and its
 * session opened. A launch the account cannot run is refused before any
 * process starts.
 */
export const spawnAgy = async (
  spec: SpawnPayload,
  ctx: HarnessContext,
  denials: { denied: readonly string[]; useInstead: Record<string, string> }
): Promise<HarnessSession> => {
  const own = await continuesOwn(spec, ctx);
  const accountId = spec.accountDir?.accountId;
  if (!(own || accountId)) {
    throw new Error(agyWords.needsAccount);
  }
  await atCloneRoot(ctx);
  // A conversation another store on this machine holds comes home first, as
  // a launch on an account it was just placed on finds it: moved with its
  // session (store-carry.ts), it is there already.
  if (!own && accountId && spec.resume) {
    await bringAgyConversation(spec.resume.sessionKey, accountId);
  }
  const skills = await skillWords(
    launchedWith(ctx.instanceId, spec.skills),
    ctx.cwd
  );
  const place = own ? undefined : await placeOf(spec, ctx);
  const launch = await runPromise(
    (own || !accountId
      ? agyOwnLaunch(ctx.instanceId, commandEnv(ctx))
      : agyHookHeld(accountId).pipe(
          Effect.flatMap((agy) =>
            agyLaunch(
              agy,
              accountId,
              ctx.instanceId,
              commandEnv(ctx),
              ctx.boundary !== undefined,
              place
            )
          )
        )
    ).pipe(Effect.mapError((refused) => new Error(refused.message)))
  );
  // A credential an earlier agy wrote to the account's store goes from it
  // (agy-scrub.ts), beside the launch: what agy opens of it then waits on
  // SQLite's own lock.
  if (!own && accountId) {
    scrubAgyStoreSoon(accountStore(accountId));
  }
  const fleet = await fleetOf(spec, ctx, own);
  const mcpServers = mcpServersOf(ctx, fleet);
  const client = await agyKeepers.current();
  const procId = procIdFor("agy", ctx.instanceId);
  await agyKeepers.replaceElsewhere(procId, client);
  const host = join(
    dirname(fileURLToPath(import.meta.url)),
    typeof __CAWCO_RELEASE__ === "boolean" ? "agy-host.js" : "agy-host.ts"
  );
  const hubUrl = readEnv(CAWCO_ENV.hubUrl);
  // In a Linux view of its folder, the host and its agy run inside it
  // (layer.ts), so agy's file tools read and write the folder as its
  // commands do.
  await client.spawnProc(
    procId,
    enterSpawn(ctx.workspace, {
      command: process.execPath,
      args: standalone ? ["agy-host"] : [host],
      cwd: ctx.cwd,
      // The host reaches CawCo's tools through this agent's gateway; agy's own
      // environment comes whole in the start, never from here.
      env: {
        [CAWCO_ENV.mcpPort]: String(mcpGatewayPort()),
        ...identityEnv(ctx),
        ...startedMcpEnv(fleet),
        ...(hubUrl ? { [CAWCO_ENV.hubUrl]: hubUrl } : {}),
      },
    })
  );
  const listed = await client.list();
  const proc = listed.procs.find((one) => one.procId === procId);
  if (!proc?.alive) {
    throw new Error("Antigravity's host did not start");
  }
  const session = new AgyRemoteSession(
    client,
    ctx,
    { epoch: listed.epoch, pid: proc.pid },
    {
      afterSeq: 0,
      mcp: StartedMcp.started(() => fleetOf(spec, ctx, own), fleet),
      ...(launch.version ? { installed: launch.version } : {}),
      ...(!own && accountId ? { accountId } : {}),
    }
  );
  try {
    await session.write({
      type: "start",
      spec: { ...spec, cwd: ctx.cwd },
      launch,
      ...(ctx.sessionCredential
        ? { sessionCredential: ctx.sessionCredential }
        : {}),
      mcpServers,
      denied: [...denials.denied],
      useInstead: denials.useInstead,
      clientVersion: runtimeVersion,
      // A work item's session: every command through its executor, every
      // file tool by its policy (agy-judge.ts), every fleet hook through its
      // shell prefix (agy-fleet-hooks.ts), on this build's gate.
      ...(ctx.boundary
        ? {
            workspace: {
              exec: ctx.boundary.exec,
              policy: ctx.boundary.policy,
              prefix: ctx.boundary.prefix,
            },
            gateForm: gateForm("agy"),
          }
        : {}),
    });
    // Answered once the host has started agy and opened the session, or
    // with why it could not.
    await session.request({ type: "snapshot" });
  } catch (error) {
    await session.stop().catch(() => undefined);
    throw error;
  }
  session.owes(skills);
  return session;
};

/** The state of session `instanceId`'s host, read apart from any session that follows it. */
export const agySnapshot = (instanceId: string): Promise<AgyHostState> =>
  hostSnapshot(
    agyKeepers,
    procIdFor("agy", instanceId),
    agyHostState,
    agyHostEvent
  );

/**
 * An Antigravity session's host, taken back after an agent restart: read
 * from the hub's mark, its unread sends said held, each ask it holds parked
 * again, and the agy it runs read against the machine's as it is now.
 */
export const adoptAgy = async (
  spec: SpawnPayload,
  ctx: HarnessContext,
  options: { afterSeq?: number; head: number }
): Promise<HarnessSession> => {
  const { instanceId } = spec;
  const proc = await agyKeepers.holding(procIdFor("agy", instanceId));
  if (!proc) {
    throw new Error(`Antigravity's host for ${instanceId} is gone`);
  }
  // The promise edge of the machine's agy, read as a start reads it.
  const installed = await runPromise(
    agyToStart().pipe(
      Effect.map((agy) => agy.version),
      Effect.orElseSucceed(() => undefined)
    )
  );
  const movedFrom = await movedGateway(proc.pid);
  const own = await continuesOwn(spec, ctx);
  const accountId = own ? undefined : spec.accountDir?.accountId;
  const session = new AgyRemoteSession(proc.client, ctx, proc, {
    ...(accountId ? { accountId } : {}),
    afterSeq: options.afterSeq ?? options.head,
    mcp: await StartedMcp.takenBack(() => fleetOf(spec, ctx, own), proc.pid),
    recoveryHead: options.head,
    ...(installed ? { installed } : {}),
    ...(movedFrom ? { movedFrom } : {}),
  });
  const state = agyHostState(await session.request({ type: "snapshot" }));
  session.sayHeld(state);
  session.parkAgain(state);
  session.owes(
    await skillWords(owedSkills(instanceId, new Set(state.held)), ctx.cwd)
  );
  return session;
};

/**
 * The denials a session's judge holds it to, in agy's names, each with the
 * tool to use instead where its denial (in Claude Code's names) names one.
 */
export const agyDenials = (
  names: readonly string[],
  useInstead: Readonly<Record<string, string>>
): { denied: string[]; useInstead: Record<string, string> } => ({
  denied: [...agyDeniedTools(names)],
  useInstead: agyInstead(useInstead),
});
