/**
 * The machine's fleet convergence: the deltas the hub sends held on disk as
 * they arrive (fleet-ledger.ts), converged across every harness one pass at
 * a time (`#fleetTurn`), reported back, and probed on a
 * tick of its own. It never touches a session except to tell a live one to
 * take again what of the fleet it reads ({@link FleetConverger.healFleetMcp}),
 * through what its {@link FleetHost} lets it see.
 */

import { existsSync } from "node:fs";
import { detach } from "@cawco/core/detach";
import type { MachineSend } from "@cawco/core/envelopes";
import type {
  FleetAck,
  FleetConvergeFrame,
  FleetDelta,
  FleetHeld,
  FleetHoldings,
  FleetItemState,
  FleetItemStatus,
  FleetMcpServer,
  FleetSyncReport,
  FleetUnopened,
  PlacedFleetConfig,
} from "@cawco/core/fleet";
import {
  PLACED_SECTIONS,
  placedApart,
  worstFleetState,
} from "@cawco/core/fleet";
import { readingLines, shortDetail } from "@cawco/core/fleet-fault-reason";
import { rowItemId } from "@cawco/core/fleet-items";
import { secretValuesOf, withoutSecrets } from "@cawco/core/fleet-secrets";
import type { FleetReportFrame } from "@cawco/core/frames";
import { HOSTED_PREFIX } from "@cawco/core/gateway-paths";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { descriptorOf } from "@cawco/core/harness/kinds";
import { isRecord } from "@cawco/core/is-record";
import { makeLock } from "@cawco/core/keyed-lock";
import type { OwnTools } from "@cawco/core/own-tools";
import {
  claudeFleetSidecarFile,
  fleetHarnessSetFile,
} from "@cawco/core/paths/fleet";
import type { FleetMcpTakeAnswer } from "@cawco/core/session/controls";
import {
  CONTROL_FLEET_SETTINGS,
  CONTROL_MCP_FLEET_CHANGED,
  CONTROL_MCP_FLEET_HEAL,
} from "@cawco/core/session/controls";
import { FleetMcpTakeAnswerSchema } from "@cawco/core/stored-shapes";
import { fleetRulesWords } from "@cawco/core/words/fleet-rules";
import { Deferred, Effect, Exit, Fiber, Schedule } from "effect";
import { recordAgentState } from "./agent-state";
import { rearmMoved, recheckNarrowed } from "./boundary/looks";
import { userLayerHeld } from "./boundary/plan";
import { buildKey } from "./build";
import { runFork, runPromise } from "./daemon-runtime";
import { rulesDamaged, rulesSynced } from "./damaged-records";
import { harnessMcpUrl } from "./delegation";
import {
  applyFleetDenials,
  onDenialsRestored,
  readFleetDenials,
} from "./denied-tools";
import { feedbackHeard } from "./feedback-line";
import { placeFolder, probeToolchain, withStandingRows } from "./fleet";
import { basisMoved, type ConvergeBasis } from "./fleet-converged";
import { harnessSetStored } from "./fleet-harness-set";
import { FleetLedger, itemStatuses } from "./fleet-ledger";
import {
  mcpSetStored,
  signedOutOf,
  within,
  writeFleetMcpSet,
} from "./fleet-mcp-set";
import {
  FLEET_PARTS,
  type FleetMoves,
  type FleetPart,
  movesOf,
} from "./fleet-parts";
import {
  type FleetPlace,
  placedConfig,
  place as placeRowsAt,
  placesNow,
} from "./fleet-place";
import {
  keepOnlyPlaceSets,
  keepPlaceSet,
  placesUnread,
} from "./fleet-place-set";
import { laidOver } from "./fleet-report";
import {
  FleetRulesUnread,
  holdRules,
  onRulesWritten,
  restoreRules,
  rulesWhole,
} from "./fleet-rules-file";
import {
  unopenedServersIn,
  unopenedStatuses,
  unopenedWait,
} from "./fleet-unopened";
import { type HarnessSession, runControl } from "./harness";
import { harnesses, harness as harnessOf } from "./harnesses";
import { hostedEntry } from "./host-key";
import { isMachineAgent } from "./machine-agent";
import { type HostedConfig, mcpHost } from "./mcp-host";
import { placeInstalls, syncInstalls } from "./mcp-install";
import { resolveMcpLauncher } from "./mcp-launcher";
import { onFleetMcpMoved } from "./mcp-status";
import { fromPromise, type Rejected } from "./rejected";
import { errorText, warn } from "./session-log";

/** What the converger reads of the live sessions, and where its frames go. */
export interface FleetHost {
  /** The folder a live session runs in, as its spawn named it. */
  cwdOf: (instanceId: string) => string | undefined;
  /** An envelope on the daemon's hub socket. */
  emit: (envelope: MachineSend) => void;
  /** The harness process of each session this agent carries, by instance id. */
  sessions: ReadonlyMap<string, HarnessSession>;
}

/**
 * The key a row's resolved launch is kept under (`#launcherOf`), its item's
 * id: a project's row has one for all its places, so every place launches it
 * as its first did and a clone cut later resolves nothing again.
 */
const launchKeyOf = (row: FleetMcpServer): string =>
  rowItemId("mcp", row.name, row.placeId ? (row.projectId ?? "") : undefined);

/** Each placed copy that failed in `report`, in words: its section, its row and why. */
const failedPlaced = (report: FleetSyncReport): string[] =>
  Object.entries(placedApart(report).placed ?? {}).flatMap(([section, rows]) =>
    Object.entries(rows ?? {}).flatMap(([key, byPlace]) =>
      Object.values(byPlace)
        .filter((state) => state.state === "failed")
        .map((state) => `${section} ${key}: ${state.detail ?? "failed"}`)
    )
  );

/**
 * How often the machine's fleet probes run (`#healthTick`): every `claude`'s
 * version and the fleet content on its disk, which no converge reads.
 */
const HEALTH_MS = 10 * 60_000;

/** The parts that write the rules files sessions read (fleet-rules-file.ts). */
const RULES_PARTS: readonly FleetPart[] = [
  "mcp",
  "placedSkills",
  "hooks",
  "harnessConfig",
];

/**
 * What EVERY claimant agrees this machine holds, by hash.
 *
 * Intersected, never unioned: more than one harness converges the fleet's
 * skills, into more than one directory, so a hash one of them holds is not a
 * hash the machine holds. The hub leaves content out on the strength of this,
 * and the cost of being wrong is a harness stranded without files it needs.
 *
 * No claimants agree on nothing, which is the honest answer for a daemon whose
 * harnesses keep no copy: it is then sent everything.
 */
const agreedHashes = (
  claims: Record<string, string>[]
): Record<string, string> => {
  const [first, ...rest] = claims;
  if (!first) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(first).filter(([name, hash]) =>
      rest.every((claim) => claim[name] === hash)
    )
  );
};

export class FleetConverger {
  readonly #host: FleetHost;

  /** Once every rules file reads whole ({@link #rulesAtStart}). */
  readonly #rules = Deferred.makeUnsafe<void>();
  /** Why starts wait for the hub's rules, as a session says it; none while they don't. */
  #rulesOwed: string | undefined;

  constructor(host: FleetHost) {
    this.#host = host;
    this.#fleetReportOwed = false;
    this.#reconverge = false;
    this.#convergeOwed = false;
    this.#passing = false;
    const kept = (file: string, reason: string): void =>
      rulesDamaged(file, reason, "kept");
    restoreRules(kept);
    onDenialsRestored(kept);
    onRulesWritten((parts) => this.#rulesSynced(parts));
    // Ahead of every sync: one of a few parts would write the rest as none.
    holdRules(runPromise(Deferred.await(this.#rules)));
    detach(
      this.#fleetTurn(() => this.#rulesAtStart()),
      "rulesAtStart"
    );
  }

  /** What a start waits for: every rules file whole here; `owed` says why while that is the hub's to bring. */
  rules(): { owed?: string; whole: Promise<void> } {
    if (this.#rulesOwed && !this.#passing) {
      this.reconverge();
    }
    return {
      ...(this.#rulesOwed ? { owed: this.#rulesOwed } : {}),
      whole: rulesWhole(),
    };
  }

  /** Why a start of `harness` in `cwd` waits for a row the hub can't open; none when it doesn't (fleet-unopened.ts). */
  async rowsOwed(
    harness: HarnessKind,
    cwd: string
  ): Promise<string | undefined> {
    if (!harnessOf(harness)?.takesSettingsRows) {
      return;
    }
    await this.#ledger.loaded;
    return await unopenedWait(
      cwd,
      this.#ledger.policy?.unopened,
      this.#ledger,
      this.#ledger.config().projects
    );
  }

  /** Whether something the hub sent is held and not yet written where sessions read it: a start that waited for a row waits for that too. */
  converging(): boolean {
    return this.#convergeOwed || this.#passing || this.#convergeIds.size > 0;
  }

  /** Each rules file read, so one damaged since is written again though no session of this agent's asked for it: a harness's own process reads them too, and never writes. */
  async lookAtRules(): Promise<void> {
    await rulesWhole();
    await this.#rulesUnread();
  }

  /** The rules files that can't be read here, or were never written, each with why. */
  async #rulesUnread(): Promise<{ file: string; reason: string }[]> {
    const unread = (error: unknown): { file: string; reason: string }[] => {
      if (error instanceof FleetRulesUnread) {
        return [{ file: error.file, reason: error.reason }];
      }
      throw error;
    };
    const neverSent = {
      file: fleetHarnessSetFile(),
      reason: fleetRulesWords.neverSent,
    };
    const set = await harnessSetStored().then(
      (stored) => (stored ? [] : [neverSent]),
      unread
    );
    const mcp = await mcpSetStored().then(() => [], unread);
    const denials = await readFleetDenials();
    return [
      ...set,
      ...mcp,
      ...(await placesUnread()),
      ...(denials.kind === "known"
        ? []
        : [
            {
              file: claudeFleetSidecarFile(),
              reason:
                denials.kind === "unsynced"
                  ? fleetRulesWords.neverSent
                  : denials.reason,
            },
          ]),
    ];
  }

  /**
   * THE RULES ARE WHOLE BEFORE ANYTHING ASKS THEM. As the agent starts, each
   * file is read; one that can't be is written again from the fleet's rows
   * this machine keeps (fleet-ledger.ts), its last word from the hub. With
   * no rows either, the hub's welcome carries every one, and its converge
   * writes them; until then a start waits and says why ({@link rules}).
   */
  async #rulesAtStart(): Promise<void> {
    const unread = await this.#rulesUnread();
    if (unread.length === 0) {
      this.#rulesAreWhole();
      return;
    }
    await this.#ledger.loaded;
    const damaged = unread.filter(
      ({ reason }) => reason !== fleetRulesWords.neverSent
    );
    const { policy } = this.#ledger;
    if (this.#ledger.generation !== undefined && policy) {
      await applyFleetDenials({
        ...policy,
        unopenedServers: unopenedServersIn(policy.unopened),
      });
      const { thrown } = await this.#convergeParts({
        // The hooks and settings alone write the fleet's set, and start
        // nothing; a place's file holds every part's.
        parts: new Set<FleetPart>(
          unread.every(({ file }) =>
            [claudeFleetSidecarFile(), fleetHarnessSetFile()].includes(file)
          )
            ? ["hooks", "harnessConfig"]
            : RULES_PARTS
        ),
        projects: new Map(),
        wide: new Set(),
      });
      if (thrown) {
        warn(`the fleet's rules were not all written again: ${thrown}`);
      }
      if ((await this.#rulesUnread()).length === 0) {
        for (const { file, reason } of damaged) {
          rulesDamaged(file, reason, "kept");
        }
        this.#rulesAreWhole();
        return;
      }
    }
    for (const { file, reason } of damaged) {
      rulesDamaged(file, reason, "hub");
    }
    this.#rulesOwed =
      damaged.length > 0 ? fleetRulesWords.damaged : fleetRulesWords.neverSent;
    this.#reconverge = true;
  }

  #rulesAreWhole(): void {
    this.#rulesOwed = undefined;
    Deferred.doneUnsafe(this.#rules, Exit.void);
  }

  /** A sync has written the rules files: what waited for them goes on, and what it wrote stands for what was damaged. */
  async #rulesSynced(parts: ReadonlySet<FleetPart>): Promise<void> {
    if (this.#rulesOwed && (await this.#rulesUnread()).length === 0) {
      this.#rulesAreWhole();
    }
    if (!this.#rulesOwed && RULES_PARTS.every((part) => parts.has(part))) {
      rulesSynced();
    }
  }

  /** The fleet MCP heal passes, one session after another ({@link healFleetMcp}). */
  #healing: Promise<void> = Promise.resolve();
  /** The machine's fleet syncs and reads, one after another ({@link #fleetTurn}). */
  readonly #fleetQueue = makeLock();
  // These flags are declared `boolean` and set in the constructor: biome's
  // noUnnecessaryConditions reads `= false` as always false, and
  // noInferrableTypes refuses `: boolean = false`.
  /** A fleet report the hub is owed and not yet read ({@link reportFleet}). */
  #fleetReportOwed: boolean;
  /** What this agent holds of the fleet, as the hub's deltas carried it (fleet-ledger.ts). */
  readonly #ledger = new FleetLedger();
  /** The machine's last fleet report sent, which a clone's placement adds its place to ({@link placeClone}). */
  #lastReport: FleetSyncReport | undefined;
  /** The machine's probe ticks ({@link #healthSoon}), once its agent has taken a delta: they run for the agent's life. */
  #healthTicks: Fiber.Fiber<unknown, Rejected> | undefined;
  /** The items deltas moved or took away since the last converge began. */
  readonly #convergeIds = new Set<string>();
  /** A person's Sync: the next converge takes every item, changed or not. */
  #reconverge: boolean;
  /** A converge is queued and not yet begun: a delta meanwhile joins it ({@link convergeSoon}). */
  #convergeOwed: boolean;
  /** A converge pass runs now: a delta that moved nothing is converged once it ends. */
  #passing: boolean;
  /** Each harness whose converge threw in the last pass, in its words: every item of that pass failed with it. */
  #harnessFailures = new Map<HarnessKind, string>();
  /** Each delta's hold ({@link #holdDelta}), its write of the policy among it, run as it arrived and joined by its answer, by its request. */
  readonly #fleetDenials = new Map<string, Fiber.Fiber<void, unknown>>();
  readonly #mcpLauncherStates = new Map<string, FleetItemState>();
  /**
   * Asks each named live Claude session, one after another, to take again
   * what of the fleet it reads that moved: with `mcp`, every fleet server
   * it holds broken: failed, or connected with none of the tools the hub's
   * proxy lists (claude.ts `healFleetMcp`); with `settings`,
   * the fleet's hooks, Claude Code settings and denied tools as its folder
   * has them (claude.ts `#follow`), so a change reaches its
   * next tool call, as OpenCode's and pi's read the set at each call. At an
   * attach, which every session meets at an agent restart, both, so sessions
   * a past burst left without a server's tools heal with no new sign-in;
   * after a converge, each only as what it reads moved
   * ({@link convergeSoon}). One at a time, so a pass over a machine's
   * sessions is never a burst of its own. Nothing waits on it.
   */
  healFleetMcp(
    asks: readonly { instanceId: string; mcp: boolean; settings: boolean }[]
  ): void {
    this.#healing = this.#healing.then(async () => {
      for (const { instanceId, mcp, settings } of asks) {
        const session = this.#host.sessions.get(instanceId);
        if (!(session && harnessOf(session.harness)?.healsFleetMcp)) {
          continue;
        }
        if (mcp) {
          try {
            await runControl(session.controls, CONTROL_MCP_FLEET_HEAL, []);
          } catch (error) {
            warn(`fleet MCP heal of ${instanceId} failed: ${errorText(error)}`);
          }
        }
        if (settings) {
          try {
            await runControl(session.controls, CONTROL_FLEET_SETTINGS, []);
          } catch (error) {
            warn(
              `the fleet's hooks and settings did not reach ${instanceId}: ${errorText(error)}`
            );
          }
        }
      }
    });
  }
  /**
   * The live sessions what converge `moves` wrote reaches, and what of it
   * each reads: the fleet's servers every session, a project's placed
   * copies the sessions in its `places`; the fleet's hooks and settings
   * every session, a project's those in its places.
   */
  #reachedBy(
    moves: FleetMoves,
    places: readonly FleetPlace[]
  ): { instanceId: string; mcp: boolean; settings: boolean }[] {
    const movedAt = (parts: readonly FleetPart[]): string[] =>
      places
        .filter((one) => {
          const moved = moves.projects.get(one.projectId);
          return moved !== undefined && parts.some((part) => moved.has(part));
        })
        .map((one) => one.path);
    const mcpAt = movedAt(["mcp"]);
    const settingsAt = movedAt(["hooks", "harnessConfig"]);
    const wideMcp = moves.wide.has("mcp");
    const wideSettings =
      moves.wide.has("hook") || moves.wide.has("harnessConfig");
    return [...this.#host.sessions.keys()].flatMap((instanceId) => {
      const cwd = this.#host.cwdOf(instanceId);
      const inside = (paths: readonly string[]): boolean =>
        cwd !== undefined && paths.some((path) => within(cwd, path));
      const mcp = wideMcp || inside(mcpAt);
      const settings = wideSettings || inside(settingsAt);
      return mcp || settings ? [{ instanceId, mcp, settings }] : [];
    });
  }
  /**
   * Runs `work` once every fleet sync and read before it has answered: one at
   * a time on the machine, so no report the hub keeps is older than one it
   * was sent before it.
   */
  #fleetTurn<T>(work: () => Promise<T>): Promise<T> {
    return this.#fleetQueue.run(work);
  }
  /**
   * A delta held as it arrives (fleet-ledger.ts), in the order the hub sent
   * them: one of a generation the disk already keeps (sent again because its
   * answer went unheard) is answered and not applied again; any other's
   * items join what this agent holds, which is written to disk before the
   * agent answers (ACK means kept, before anything is applied). Its policy,
   * when it moved (or a welcome), begins to be written at once
   * (denied-tools.ts `applyFleetDenials`), and every spawn waits for that
   * write; the items it moved wait for the next converge
   * ({@link convergeSoon}).
   */
  async #holdDelta(delta: FleetDelta | undefined): Promise<void> {
    if (!delta || typeof delta.generation !== "number") {
      return;
    }
    await this.#ledger.loaded;
    if (this.#ledger.observed(delta)) {
      console.info(
        `[fleet] gen ${delta.generation} sent again: this machine keeps gen ${this.#ledger.generation} already, so it is answered and not applied again`
      );
      return;
    }
    // A welcome to an agent whose last converge was cut short (it stopped
    // mid-way): what that converge left owed converges with what it moved.
    const cutShort =
      delta.welcome &&
      this.#ledger.behind &&
      !this.#passing &&
      !this.#convergeOwed;
    const before = this.#ledger.policy?.unopened;
    const applied = this.#ledger.apply(delta);
    for (const id of cutShort ? this.#ledger.unconverged() : []) {
      this.#convergeIds.add(id);
    }
    for (const id of [...applied.changed, ...applied.removed]) {
      if (id !== "policy") {
        this.#convergeIds.add(id);
      }
    }
    this.#reconverge ||= delta.reconverge === true;
    // A build that has not converged every part yet (an update, a first
    // start) does, as the hub welcomes it: what an earlier build's rules
    // left behind is this one's to take away, though nothing moved at the
    // hub. So does one whose harnesses write the fleet elsewhere now: the
    // record says what was written where it last wrote.
    if (delta.welcome) {
      const moved = basisMoved(
        this.#ledger.convergedBasis,
        await convergeBasis()
      );
      if (moved) {
        console.info(`[fleet] ${moved}`);
        this.#reconverge = true;
      }
    }
    const { policy } = this.#ledger;
    if (policy) {
      feedbackHeard(policy.usabilityFeedback);
    }
    if (policy && (applied.policy || delta.welcome)) {
      this.#writePolicy(policy, applied.policy);
      this.#sayUnopened(before);
    }
    await this.#ledger.keep();
  }
  /** Each row the hub can't open, as this machine's fault; and one of `before` it opens again, whose copy here never stopped being in force. */
  #sayUnopened(before: FleetUnopened | undefined): void {
    const now = unopenedStatuses(this.#ledger.policy?.unopened, this.#ledger);
    const still = new Set(now.map(({ id }) => id));
    this.#converging(this.#ledger.generation ?? 0, [
      ...now,
      ...(before?.items ?? []).flatMap(({ id }) =>
        still.has(id) || !this.#ledger.has(id) || this.#convergeIds.has(id)
          ? []
          : [{ id, hash: this.#ledger.hashOf(id), state: "ok" as const }]
      ),
    ]);
  }
  /**
   * The fleet's denied tools written (denied-tools.ts `applyFleetDenials`,
   * which every spawn waits on while it runs), and said as the `policy`
   * item's converge when it `moved`. They go into CawCo's sidecar, which no
   * boundary reads, so a policy that moved hands no boundary over. The one
   * write a boundary reads is the user layer's `settings.json`, when what an
   * earlier version wrote there is taken out (denied-tools.ts
   * `dropWrittenDenials`): the boundaries in use are looked at for it then.
   */
  #writePolicy(
    policy: {
      deniedTools: readonly string[];
      deniedInstead: Readonly<Record<string, string>>;
      ownTools: OwnTools;
      unopened?: FleetUnopened;
    },
    moved: boolean
  ): void {
    const generation = this.#ledger.generation ?? 0;
    const hash = this.#ledger.hashOf("policy");
    const started = Date.now();
    applyFleetDenials({
      ...policy,
      unopenedServers: unopenedServersIn(policy.unopened),
    }).then(
      (cleanup) => {
        this.#ledger.policyWritten();
        if (moved) {
          this.healFleetMcp(
            [...this.#host.sessions.keys()].map((instanceId) => ({
              instanceId,
              mcp: false,
              settings: true,
            }))
          );
          this.#converging(generation, [
            { id: "policy", hash, state: "ok", ms: Date.now() - started },
          ]);
        }
        if (cleanup.state === "dropped") {
          rearmBoundaries(
            "the user layer's settings.json, with the denied tools an earlier version wrote there taken out"
          );
        }
      },
      (error: unknown) => {
        warn(`the fleet's policy was not written: ${errorText(error)}`);
        this.#converging(generation, [
          {
            id: "policy",
            hash,
            state: "failed",
            error: errorText(error),
            ms: Date.now() - started,
          },
        ]);
      }
    );
  }
  /**
   * A workspace's clone at `cwd`, cut for project `projectId`, given the
   * project's rows this agent holds (fleet-place.ts `place`), which the
   * disk keeps through a restart (fleet-ledger.ts): its skills and memory documents written into
   * the clone, its MCP servers, hooks and harness settings into the files
   * CawCo's sessions read for that folder. Before its boundary and first
   * session start (workspace.ts `createWorkspace`), after any converge
   * already under way, and with nothing asked of the hub: nothing else on
   * the machine is written, no session is told, no boundary looked at. Its
   * states go to the hub in the machine's report, beside the places it had.
   */
  placeClone(cwd: string, projectId: string): Promise<void> {
    return this.#fleetTurn(async () => {
      await this.#ledger.loaded;
      const rows = this.#ledger.config().projects[projectId];
      if (!rows) {
        return;
      }
      const copies = placeRowsAt(rows, cwd);
      const mcp = await this.#placeMcp(cwd, copies.mcp);
      const placed = await placeFolder(cwd, copies, Object.keys(mcp.taken));
      placed.mcp = mcp.states;
      const said = failedPlaced(placed);
      console.info(
        `[fleet] ${cwd}: project ${projectId}'s ${copies.skills.length} skill(s), ${copies.mcp.length} MCP server(s), ${copies.memory.length} memory document(s), ${copies.hooks.length} hook(s) and ${copies.harnessConfig.length} harness setting(s) placed from the rows it holds, as its workspace was cut${said.length > 0 ? `; not placed: ${said.join("; ")}` : ""}`
      );
      this.#reportPlaced(placed);
    });
  }
  /**
   * The MCP copies placed at `cwd` as this machine launches them
   * ({@link #launchRows}), each that launches in that place's own file
   * (fleet-place-set.ts) for the sessions in that folder. Answers the copies
   * it took and each enabled copy's state, by `<name>@<place id>`: applied
   * once in the file, else why it cannot launch.
   */
  async #placeMcp(
    cwd: string,
    rows: FleetMcpServer[]
  ): Promise<{
    states: Record<string, FleetItemState>;
    taken: Record<string, FleetMcpServer>;
  }> {
    const launched = await placeInstalls(async () => {
      const result = await Promise.all(
        rows.map(async (row) => ({
          row,
          launcher: row.enabled ? await this.#launcherOf(row) : undefined,
        }))
      );
      return {
        dirs: result.flatMap(({ launcher }) =>
          launcher && "dir" in launcher && launcher.dir ? [launcher.dir] : []
        ),
        result,
      };
    });
    const taken: Record<string, FleetMcpServer> = {};
    const states: Record<string, FleetItemState> = {};
    for (const { row, launcher } of launched) {
      if (!row.enabled) {
        continue;
      }
      const key = `${row.name}@${row.placeId ?? ""}`;
      const local = this.#launchRow(row, launcher, key);
      if (local.enabled) {
        taken[key] = local;
        states[key] = { state: "applied" };
      } else {
        states[key] = this.#mcpLauncherStates.get(key) ?? {
          state: "failed",
          cause: "unknown",
          detail: "it does not launch on this machine",
        };
      }
    }
    await keepPlaceSet(cwd, {
      mcp: Object.fromEntries(
        Object.values(taken).map((row) => [row.name, row.config])
      ),
      signedOut: signedOutOf(Object.values(taken)),
    });
    return { states, taken };
  }
  /**
   * A clone's placement (`placed`, keyed per place) sent to the hub in the
   * machine's report: the last one with each placed row's state at the
   * clone's place put in. None before the machine's first report, which
   * the disk keeps through a restart (fleet-converged.ts).
   */
  #reportPlaced(placed: FleetSyncReport): void {
    const last = this.#lastReport ?? this.#ledger.report;
    if (!last) {
      return;
    }
    const fresh = placedApart(placed).placed ?? {};
    const merged: NonNullable<FleetSyncReport["placed"]> = {
      ...last.placed,
    };
    for (const section of PLACED_SECTIONS) {
      for (const [key, byPlace] of Object.entries(fresh[section] ?? {})) {
        const rows = { ...merged[section] };
        rows[key] = { ...rows[key], ...byPlace };
        merged[section] = rows;
      }
    }
    const report: FleetSyncReport = { ...last, placed: merged, at: Date.now() };
    this.#lastReport = report;
    this.#ledger.reported(report);
    this.#sendReport(report, null);
  }
  /** The machine's fleet report to the hub: one a converge reached (its `generation`), or one read unasked (`null`), with the generation converged now. */
  #sendReport(report: FleetSyncReport, generation: number | null): void {
    this.#host.emit({
      verb: "frames",
      machineId: "",
      payload: {
        kind: "fleet_report",
        report,
        generation,
        convergedGeneration: this.#ledger.convergedGeneration,
      } satisfies FleetReportFrame,
    });
  }
  /** The machine's word on items as they move (core `FleetConvergeFrame`): of one the hub can't open, or this build doesn't know, that, whatever its copy came to. */
  #converging(generation: number, moved: FleetItemStatus[]): void {
    if (moved.length === 0) {
      return;
    }
    const faults = new Map(
      [
        ...unopenedStatuses(this.#ledger.policy?.unopened, this.#ledger),
        ...this.#ledger.unknown(),
      ].map((item) => [item.id, item])
    );
    const items = moved.map((item) => faults.get(item.id) ?? item);
    this.#host.emit({
      verb: "frames",
      machineId: "",
      payload: {
        kind: "fleet_converge",
        generation,
        items,
      } satisfies FleetConvergeFrame,
    });
  }
  /**
   * The items deltas moved, converged in one pass once the passes before it
   * are done ({@link #fleetTurn}): each said running as it begins and ok or
   * failed, in the harness's words, as it ends. A delta that comes while one
   * is queued joins it. Only the parts those items move are converged
   * (fleet-parts.ts), and only what read them is told: a live session takes
   * the fleet's servers or settings again only when they, or its own place's
   * copies, moved ({@link #reachedBy}), and the boundaries in use are looked
   * at only when the pass wrote a user layer file they bind one by one
   * (boundary/plan.ts `userLayerHeld`): every other path the fleet sync
   * writes lies in a dir a boundary binds whole, which shows it as it
   * changes. A delta that
   * moved nothing but the policy converges nothing; one a person asked for
   * (`reconverge`) converges every part.
   */
  convergeSoon(): void {
    const owed = this.#convergeIds.size > 0 || this.#reconverge;
    // Never from no rows: a converge of nothing would write no rules. What is
    // owed goes with the hub's welcome.
    if (this.#convergeOwed || !owed || this.#ledger.generation === undefined) {
      return;
    }
    this.#convergeOwed = true;
    this.#fleetTurn(async () => {
      this.#convergeOwed = false;
      this.#passing = true;
      const all = this.#reconverge;
      const ids = (all ? this.#ledger.ids() : [...this.#convergeIds]).filter(
        (id) => id !== "policy"
      );
      this.#convergeIds.clear();
      this.#reconverge = false;
      const moves = movesOf(ids, all);
      // Said item by item: the ones held; one taken away is said gone.
      const held = ids.filter((id) => this.#ledger.has(id));
      const generation = this.#ledger.generation ?? 0;
      this.#converging(
        generation,
        held.map((id) => ({
          id,
          hash: this.#ledger.hashOf(id),
          state: "running" as const,
        }))
      );
      const started = Date.now();
      const layerBefore = await userLayerHeld();
      const { report, thrown, places } = await this.#convergeParts(moves);
      if (thrown) {
        warn(`the fleet's gen ${generation} did not converge: ${thrown}`);
      }
      const statuses = itemStatuses(
        this.#ledger,
        held,
        report,
        Date.now() - started,
        thrown
      );
      // Every generation since converged too, when no delta since moved
      // anything: one that did is owed the next pass.
      this.#passing = false;
      const owedSince =
        this.#convergeOwed || this.#convergeIds.size > 0 || this.#reconverge;
      this.#ledger.converged(
        { all, ids },
        statuses,
        report,
        owedSince ? generation : (this.#ledger.generation ?? generation),
        all && !thrown ? await convergeBasis() : undefined
      );
      const ended = new Set(statuses.map(({ id }) => id));
      this.#converging(generation, [
        ...statuses,
        ...this.#ledger.unknown().filter(({ id }) => !ended.has(id)),
      ]);
      if (report) {
        this.#sendReport(report, generation);
      }
      this.healFleetMcp(this.#reachedBy(moves, places));
      if ((await userLayerHeld()) !== layerBefore) {
        rearmBoundaries("the user layer's files");
      }
    })
      .catch((error: unknown) =>
        warn(`the fleet converge failed: ${errorText(error)}`)
      )
      .finally(() => {
        this.#passing = false;
      });
  }
  /**
   * The parts `moves` moved converged over each project's rows at each of
   * its places here now (its checkouts, and the clones of its workspaces
   * this agent cut), and the file of every place gone since (an archived
   * clone, a checkout the hub no longer names) taken away with it. Answers
   * the report, what threw in each harness's words, and the places.
   */
  async #convergeParts(moves: FleetMoves): Promise<{
    places: FleetPlace[];
    report?: FleetSyncReport;
    thrown?: string;
  }> {
    let places: FleetPlace[] = [];
    try {
      const holding = this.#ledger.config();
      places = await placesNow(holding.projects);
      const placed = await withStandingRows(placedConfig(holding, places));
      const report = await this.#syncFleet(placed, moves.parts);
      if (PLACE_FILE_PARTS.some((part) => moves.parts.has(part))) {
        await keepOnlyPlaceSets(placed.places);
      }
      const failed = [...this.#harnessFailures].map(
        ([harness, error]) => `${harness}: ${shortDetail(error) ?? "failed"}`
      );
      return {
        places,
        report,
        ...(failed.length > 0 ? { thrown: failed.join("\n") } : {}),
      };
    } catch (error) {
      return { places, thrown: errorText(error) };
    }
  }
  /**
   * The machine's probes, read on a tick of their own and never by a
   * converge: every `claude` with its version (the report's `toolchain`)
   * and what the disk holds of the fleet's content (`have`). The first runs
   * as the machine's agent takes its first delta; each that reads something
   * other than the last report says is sent laid over it. The next waits
   * {@link HEALTH_MS} from the end of the last, so a tick queued behind a
   * long converge never stacks another behind it.
   */
  #healthSoon(): void {
    if (this.#healthTicks) {
      return;
    }
    this.#healthTicks = runFork(
      Effect.repeat(
        fromPromise(() => this.#healthTick()),
        Schedule.spaced(HEALTH_MS)
      )
    );
  }
  /** One look of the machine's probes, and at the servers that couldn't launch ({@link #launchAgain}), in the fleet's turn; never rejects: what fails is said. */
  #healthTick(): Promise<void> {
    return this.#fleetTurn(async () => {
      await this.#launchAgain();
      const [toolchain, have] = await Promise.all([
        probeToolchain(),
        fleetHoldings(),
      ]);
      const last = this.#lastReport ?? this.#ledger.report;
      const probed = toolchain.claude ? toolchain : undefined;
      if (
        !last ||
        (Bun.deepEquals(last.toolchain, probed) &&
          Bun.deepEquals(last.have, have))
      ) {
        return;
      }
      const report: FleetSyncReport = {
        ...last,
        ...(probed ? { toolchain: probed } : {}),
        have,
        at: Date.now(),
      };
      this.#lastReport = report;
      this.#ledger.reported(report);
      this.#sendReport(report, null);
    }).catch((error: unknown) =>
      warn(`the machine's fleet probes were not read: ${errorText(error)}`)
    );
  }
  /** What this agent holds of the fleet, for its register (core `FleetHeld`): read once the disk's is ({@link fleetLoaded}). */
  fleetHeld(): FleetHeld | undefined {
    return this.#ledger.held();
  }
  /** Once what the disk keeps of the fleet is read: a register waits for it, so it claims what this agent holds through a restart. */
  fleetLoaded(): Promise<void> {
    return this.#ledger.loaded;
  }
  /**
   * The machine's fleet report read again and sent to the hub unasked, when a
   * harness's reading of a fleet MCP server moved with no fleet change
   * ({@link onFleetMcpMoved}): the hub's row says what is true now, not what
   * the last sync met. One is owed at a time; a move heard while it waits its
   * turn is in the read it makes. Only the machine's agent reports for it.
   */
  reportFleet(): void {
    if (this.#fleetReportOwed) {
      return;
    }
    this.#fleetReportOwed = true;
    this.#fleetTurn(async () => {
      this.#fleetReportOwed = false;
      if (!(await isMachineAgent())) {
        return;
      }
      this.#sendReport(await this.#syncFleet(undefined), null);
    }).catch((error: unknown) =>
      warn(`the fleet report was not read again: ${errorText(error)}`)
    );
  }
  /** Each row's launch as last resolved, by its key, with the config it was resolved for ({@link #launcherOf}). */
  readonly #launched = new Map<
    string,
    {
      asked: string;
      launcher: Extract<
        Awaited<ReturnType<typeof resolveMcpLauncher>>,
        { config: unknown }
      >;
    }
  >();
  /**
   * A row's launch: the last one resolved for this config, while what it
   * launches is still on disk, else resolved now. A sync changes only what
   * changed: one that carries a row as it was (a place added, a skill
   * moved) resolves nothing for it again, so it runs no `npm view` for it
   * and no npm error then disables a row that launches (`exactVersion`
   * failing turned a working server `enabled: false` until the next sync).
   * A row whose config changed, or whose launch failed, is resolved again;
   * so is every row once per agent. One that can't launch is kept as such
   * ({@link #launchAgain}).
   */
  async #launcherOf(
    row: FleetMcpServer
  ): Promise<Awaited<ReturnType<typeof resolveMcpLauncher>>> {
    const { config } = row;
    const key = launchKeyOf(row);
    const asked = JSON.stringify(config);
    const kept = this.#launched.get(key);
    const launched = kept?.launcher;
    if (
      kept?.asked === asked &&
      launched &&
      (launched.dir === undefined || existsSync(launched.dir)) &&
      (!(
        "command" in launched.config && launched.config.command.startsWith("/")
      ) ||
        existsSync(launched.config.command))
    ) {
      return launched;
    }
    // One row's launch that throws (npm answering no JSON, an installs dir
    // that takes no file) is that row's failure, never the sync's.
    const launcher = await resolveMcpLauncher(config).catch(
      (error: unknown) => ({ failed: errorText(error) })
    );
    if ("config" in launcher) {
      this.#launched.set(key, { asked, launcher });
      this.#unlaunched.delete(key);
    } else {
      this.#launched.delete(key);
      this.#unlaunched.set(key, row);
    }
    return launcher;
  }
  /**
   * The rows that couldn't launch here when last asked, by their item's id
   * ({@link launchKeyOf}): no registry to install one from, or a command not
   * on the machine yet.
   */
  readonly #unlaunched = new Map<string, FleetMcpServer>();
  /**
   * Each row that couldn't launch, asked again; the ones that can now are
   * owed to the next converge, which gives them to the machine and to every
   * session that runs without them. Nothing else asks for them: no row moved
   * at the hub, so no delta brings a converge.
   */
  async #launchAgain(): Promise<void> {
    const asked = [...this.#unlaunched.values()];
    if (asked.length === 0) {
      return;
    }
    const back = await placeInstalls(async () => {
      const result = await Promise.all(
        asked.map(async (row) => ({
          row,
          launcher: await this.#launcherOf(row),
        }))
      );
      return {
        dirs: result.flatMap(({ launcher }) =>
          "dir" in launcher && launcher.dir ? [launcher.dir] : []
        ),
        result: result.flatMap(({ launcher, row }) =>
          "config" in launcher ? [row] : []
        ),
      };
    });
    for (const row of back) {
      this.#convergeIds.add(launchKeyOf(row));
    }
    if (back.length > 0) {
      console.info(
        `[fleet] ${back.map(({ name }) => name).join(", ")}: launches here now, and is given to the sessions`
      );
      this.convergeSoon();
    }
  }
  /**
   * The fleet's MCP rows and each project's placed copies as this machine
   * launches them (mcp-launcher.ts), each npx row's package installed first
   * (mcp-install.ts): a row that cannot launch here is disabled and says why
   * in its launcher state (a placed copy under `<name>@<place id>`), and a
   * shared fleet row goes to the gateway (`hosted`) with the harnesses
   * dialing it there. A project row's launch is resolved once for all its
   * places ({@link launchKeyOf}). The installs no row launches from any
   * more retire once no session uses them.
   */
  async #launchRows(
    incoming: PlacedFleetConfig,
    hosted: { name: string; config: HostedConfig }[]
  ): Promise<Pick<PlacedFleetConfig, "mcp" | "placedMcp">> {
    // Every row is asked below: one gone or turned off since is no longer owed.
    this.#unlaunched.clear();
    const resolveAll = (rows: FleetMcpServer[]) =>
      Promise.all(
        rows.map(async (row) => ({
          row,
          launcher: row.enabled ? await this.#launcherOf(row) : undefined,
        }))
      );
    const launched = await syncInstalls(
      async () => {
        const result = {
          mcp: await resolveAll(incoming.mcp),
          placedMcp: await resolveAll(incoming.placedMcp),
        };
        return {
          dirs: [...result.mcp, ...result.placedMcp].flatMap(({ launcher }) =>
            launcher && "dir" in launcher && launcher.dir ? [launcher.dir] : []
          ),
          result,
        };
      },
      () => [...this.#host.sessions.keys()]
    );
    return {
      mcp: launched.mcp.map(({ row, launcher }) =>
        this.#launchRow(row, launcher, row.name, hosted)
      ),
      placedMcp: launched.placedMcp.map(({ row, launcher }) =>
        this.#launchRow(row, launcher, `${row.name}@${row.placeId ?? ""}`)
      ),
    };
  }
  /** One row as {@link #launchRows} launches it, its launcher state kept under `key`; a shared fleet row onto `hosted`. */
  #launchRow(
    row: FleetMcpServer,
    launcher: Awaited<ReturnType<typeof resolveMcpLauncher>> | undefined,
    key: string,
    hosted?: { name: string; config: HostedConfig }[]
  ): FleetMcpServer {
    if (!launcher) {
      return row;
    }
    if (!("config" in launcher)) {
      this.#mcpLauncherStates.set(
        key,
        "failed" in launcher
          ? { state: "failed", cause: "unknown", detail: launcher.failed }
          : { state: "pending", detail: launcher.unavailable }
      );
      return { ...row, enabled: false };
    }
    const local = { ...row, config: launcher.config };
    if (!hosted) {
      return local;
    }
    if (local.shared && "command" in local.config) {
      hosted.push({ name: row.name, config: local.config });
      return {
        ...local,
        config: hostedEntry(
          harnessMcpUrl(`${HOSTED_PREFIX}${encodeURIComponent(row.name)}`)
        ),
      };
    }
    return local.proxied && "url" in local.config
      ? {
          ...local,
          config: {
            ...local.config,
            url: harnessMcpUrl(`/mcp/fleet/${encodeURIComponent(row.name)}`),
          },
        }
      : local;
  }
  /**
   * Converges the parts `parts` of the fleet across every harness that has
   * a profile (`syncFleet`), or reads what every harness has of it
   * (`fleetStatus`), merged into one report. A converge's is laid over the
   * machine's last report (fleet-report.ts `laidOver`): only its parts'
   * sections are new. Only a converge of the servers (`mcp`) launches the
   * fleet's servers and writes the set every session takes; only one of the
   * skills or plugins reads what the disk holds of them (`have`).
   */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: merges every existing fleet report field across harnesses, preserving per-harness ownership
  async #syncFleet(
    /** The fleet to converge onto: a sync; none, a status read. */
    incoming: PlacedFleetConfig | undefined,
    parts: ReadonlySet<FleetPart> = new Set(FLEET_PARTS)
  ): Promise<FleetSyncReport> {
    const which = incoming ? "syncFleet" : "fleetStatus";
    const servers = incoming !== undefined && parts.has("mcp");
    // The daemon's connection names a hub reachable from this machine.
    if (servers) {
      this.#mcpLauncherStates.clear();
    }
    // The fleet's shared servers, run once for the machine by its gateway
    // (mcp-host.ts): each harness dials the gateway for them.
    const hosted: { name: string; config: HostedConfig }[] = [];
    const config =
      incoming &&
      (servers
        ? { ...incoming, ...(await this.#launchRows(incoming, hosted)) }
        : incoming);
    if (config && servers) {
      mcpHost.configure(hosted);
      // What every CawCo session on Claude Code and pi loads from now on,
      // written before any harness converges: a session started while the
      // harnesses report takes this set (fleet-mcp-set.ts).
      await writeFleetMcpSet({
        servers: Object.fromEntries(
          config.mcp
            .filter((row) => row.enabled)
            .map((row) => [row.name, row.config])
        ),
        // The hub's own word that it holds no sign-in for a server: each
        // harness reports it needing one and starts it for no status read.
        signedOut: signedOutOf(config.mcp),
      });
      // Each place's copies into its own file, a place with none taking
      // none (fleet-place-set.ts).
      await Promise.all(
        config.places.map((cwd) => {
          const rows = config.placedMcp.filter(
            (row) => row.enabled && row.cwd === cwd
          );
          return keepPlaceSet(cwd, {
            mcp: Object.fromEntries(rows.map((row) => [row.name, row.config])),
            signedOut: signedOutOf(rows),
          });
        })
      );
    }
    type State = import("@cawco/core/fleet").FleetItemState;
    const mcp: FleetSyncReport["mcp"] = {};
    const mcpByHarness: NonNullable<FleetSyncReport["mcpByHarness"]> = {};
    // Read by the harness kinds a report's rows are keyed by, as strings.
    const mcpHarnesses: ReadonlySet<string> = new Set(
      harnesses()
        .filter((adapter) => adapter.capabilities.mcpStatus)
        .map((adapter) => adapter.kind)
    );
    const mcpFailures = new Map<HarnessKind, string>();
    // What a status line may not carry: the values of each server's secrets
    // (core fleet-secrets.ts), cut out where the line is made.
    const secretsByName = this.#mcpSecrets(incoming);
    const allSecrets = [...secretsByName.values()].flat();
    const withoutValues = (
      rows: Record<string, State>
    ): Record<string, State> =>
      Object.fromEntries(
        Object.entries(rows).map(([name, item]) => [
          name,
          item.detail
            ? {
                ...item,
                detail: withoutSecrets(
                  item.detail,
                  secretsByName.get(name) ?? []
                ),
              }
            : item,
        ])
      );
    const marketplaces: FleetSyncReport["marketplaces"] = {};
    const plugins: FleetSyncReport["plugins"] = {};
    const skills: Record<string, State> = {};
    // Merged rather than dropped. This rebuilds the machine's one word from
    // each harness's, and every field it does not name is a field the hub never
    // hears about — which is how the memory documents, the hooks and (once it
    // existed) `have` all went missing between a daemon that
    // reported them and a hub that had nowhere to read them from.
    const memoryDocs: Record<string, State> = {};
    const hooks: Record<string, State> = {};
    // The fleet's Claude Code settings, OpenCode plugins and pi extensions
    // (fleet-harness-config.ts): made ready once for every harness, each
    // row the worst of the harnesses' words on it.
    const harnessConfig: Record<string, State> = {};
    // Each harness's word on each hook: Claude Code's registration, and
    // whether OpenCode and pi run it, as the harness set holds it
    // (harness.ts `fleetHooks`), merged below as MCP servers are.
    const hooksByHarness: Partial<Record<HarnessKind, Record<string, State>>> =
      {};
    let memory: FleetSyncReport["memory"];
    // Merged the same way, and it has to be: the toolchain is what attributes a
    // CLI failure to a binary, and a field this rebuild does not name is a field
    // the hub never hears about.
    let toolchain: FleetSyncReport["toolchain"];
    // Every harness converges at once, each onto its own files (Claude Code's,
    // OpenCode's, pi's directories), and the reports merge in harness order
    // after: one whose server is slow to start or to fail (OpenCode waits 30s
    // for its server's first line) no longer holds the others' convergence
    // and the machine's whole report behind it.
    const settled = await Promise.all(
      harnesses().map(async (adapter) => {
        try {
          const report =
            incoming && config
              ? await adapter.syncFleet(
                  adapter.capabilities.mcpStatus ? config : incoming,
                  parts
                )
              : await adapter.fleetStatus();
          return { adapter, report } as const;
        } catch (error) {
          return { adapter, error } as const;
        }
      })
    );
    for (const outcome of settled) {
      const { adapter } = outcome;
      if ("error" in outcome) {
        const { error } = outcome;
        warn(`${which} on ${adapter.kind} failed: ${error}`);
        const short =
          shortDetail(withoutSecrets(String(error), allSecrets)) ?? "failed";
        mcpFailures.set(adapter.kind, short);
        mcpByHarness[adapter.kind] = Object.fromEntries(
          (config?.mcp ?? []).map((row) => [
            row.name,
            {
              state: "failed",
              cause: "unknown",
              detail: `${adapter.kind}: ${short}`,
            },
          ])
        );
        continue;
      }
      const { report } = outcome;
      mcpByHarness[adapter.kind] = withoutValues(report.mcp);
      Object.assign(marketplaces, report.marketplaces);
      Object.assign(plugins, report.plugins);
      // A skill lives in more than one harness's directory, so its row is
      // the worst of them: one harness's copy edited or missing is not
      // undone by another's that is fine.
      for (const [name, item] of Object.entries(report.skills ?? {})) {
        skills[name] = skills[name]
          ? worstFleetState([skills[name], item])
          : item;
      }
      // The memory and its documents too: each harness keeps its own copy
      // (Claude Code's CLAUDE.md, OpenCode's and pi's), and one edited on the
      // machine is drift whatever the others say. Taken as the last harness's
      // word, OpenCode's "applied" hid a hand-edited CLAUDE.md, so it was
      // never offered to compare or adopt (machine-away, 2026-10-22).
      for (const [path, item] of Object.entries(report.memoryDocs ?? {})) {
        memoryDocs[path] = memoryDocs[path]
          ? worstFleetState([memoryDocs[path], item])
          : item;
      }
      if (report.hooks) {
        hooksByHarness[adapter.kind] = report.hooks;
      }
      for (const [key, item] of Object.entries(report.harnessConfig ?? {})) {
        harnessConfig[key] = harnessConfig[key]
          ? worstFleetState([harnessConfig[key], item])
          : item;
      }
      if (report.memory) {
        memory = memory
          ? worstFleetState([memory, report.memory])
          : report.memory;
      }
      if (report.toolchain) {
        toolchain = { ...toolchain, ...report.toolchain };
      }
    }
    // OpenCode's and pi's sessions run the fleet's hooks from the harness
    // set and the places' files, which Claude Code's converge writes: each
    // says what it runs once every harness's converge has ended, read from
    // what was written rather than from what the fleet asked for.
    if (incoming && parts.has("hooks")) {
      for (const outcome of settled) {
        if (
          !("error" in outcome) &&
          descriptorOf(outcome.adapter.kind).hooks.runs === "cawco"
        ) {
          hooksByHarness[outcome.adapter.kind] =
            await outcome.adapter.fleetHooks();
        }
      }
    }
    // A hook's row is the worst of its harnesses' words, each harness's
    // said in its detail: one OpenCode or pi cannot run is unsupported for
    // that harness on this machine, never left out.
    for (const id of new Set(
      Object.values(hooksByHarness).flatMap((rows) => Object.keys(rows ?? {}))
    )) {
      const readings = Object.entries(hooksByHarness).flatMap(([kind, rows]) =>
        rows?.[id] ? [{ kind, item: rows[id] }] : []
      );
      const [only] = readings;
      hooks[id] =
        readings.length === 1 && only
          ? only.item
          : {
              ...worstFleetState(readings.map(({ item }) => item)),
              detail: readingLines(readings),
            };
    }
    const names = new Set([
      ...this.#mcpLauncherStates.keys(),
      ...Object.values(mcpByHarness).flatMap((rows) => Object.keys(rows ?? {})),
    ]);
    if (which === "syncFleet") {
      this.#harnessFailures = new Map(mcpFailures);
    }
    for (const [kind, detail] of mcpFailures) {
      mcpByHarness[kind] = Object.fromEntries(
        [...names].map((name) => [
          name,
          { state: "failed", cause: "unknown", detail },
        ])
      );
    }
    for (const [kind, report] of Object.entries(mcpByHarness)) {
      if (!mcpHarnesses.has(kind)) {
        continue;
      }
      for (const [name, state] of this.#mcpLauncherStates) {
        report[name] = withoutValues({ [name]: state })[name];
      }
    }
    for (const name of names) {
      const readings = Object.entries(mcpByHarness).flatMap(([kind, rows]) =>
        rows?.[name] ? [{ kind, item: rows[name] }] : []
      );
      const worst = worstFleetState(
        readings
          .filter((reading) => mcpHarnesses.has(reading.kind))
          .map((reading) => reading.item)
      );
      mcp[name] = {
        ...worst,
        detail: readingLines(readings),
      };
    }
    // Each project row's state said per place, as the hub keeps it.
    const fresh = placedApart({
      mcp,
      mcpByHarness,
      marketplaces,
      plugins,
      skills,
      memoryDocs,
      hooks,
      harnessConfig,
      ...(memory ? { memory } : {}),
      ...(toolchain ? { toolchain } : {}),
      ...(which === "fleetStatus" || parts.has("skills") || parts.has("plugins")
        ? { have: await fleetHoldings() }
        : {}),
      at: Date.now(),
    });
    if (which === "fleetStatus") {
      this.#lastReport = fresh;
      this.#ledger.reported(fresh);
      return fresh;
    }
    const report = laidOver(
      this.#lastReport ?? this.#ledger.report,
      fresh,
      parts
    );
    this.#lastReport = report;
    return report;
  }

  /** Each server's secret values by name, from the config in hand or else the rows held, which carry no files (fleet-ledger.ts `fileless`; core fleet-secrets.ts). */
  #mcpSecrets(incoming?: PlacedFleetConfig): Map<string, string[]> {
    const byName = new Map<string, string[]>();
    const held = incoming ? undefined : this.#ledger.fileless();
    for (const row of [
      ...(incoming?.mcp ?? held?.mcp ?? []),
      ...(incoming?.placedMcp ??
        Object.values(held?.projects ?? {}).flatMap((rows) => rows.mcp)),
    ]) {
      byName.set(row.name, [
        ...(byName.get(row.name) ?? []),
        ...secretValuesOf(row.config),
      ]);
    }
    return byName;
  }

  /** A control's answer, with the fleet MCP change's and heal's cut of secrets. */
  answerWithoutSecrets(method: string, result: unknown): unknown {
    return method === CONTROL_MCP_FLEET_CHANGED ||
      method === CONTROL_MCP_FLEET_HEAL
      ? this.#takenWithoutSecrets(result)
      : result;
  }

  /** A fleet MCP change's or heal's answer with each server's secret values cut from its words. */
  #takenWithoutSecrets(result: unknown): unknown {
    // An answer with no servers names none; one whose servers are not in
    // their shape is refused, never passed on with its secrets in it.
    if (!(isRecord(result) && "servers" in result)) {
      return result;
    }
    const taken: FleetMcpTakeAnswer = FleetMcpTakeAnswerSchema.parse(result);
    const byName = this.#mcpSecrets();
    return {
      ...taken,
      servers: taken.servers.map((server) => {
        const secrets = byName.get(server.name) ?? [];
        return {
          ...server,
          status: withoutSecrets(server.status, secrets),
          ...(server.error === undefined
            ? {}
            : { error: withoutSecrets(server.error, secrets) }),
        };
      }),
    };
  }

  /** The machine's fleet report, read in turn with every converge (`fleetStatus`). */
  status(): Promise<FleetSyncReport> {
    return this.#fleetTurn(() => this.#syncFleet(undefined));
  }

  /** A harness CLI was installed here: the next converge takes every item, as each harness already here did. */
  reconverge(): void {
    this.#reconverge = true;
    this.convergeSoon();
  }

  /**
   * A delta as it arrives, held in the order the hub sent it
   * ({@link #holdDelta}), its write of the policy kept for its answer by its
   * request ({@link denialsFor}).
   */
  takeDelta(requestId: string, delta: FleetDelta): void {
    // Begun now, so its policy write starts as the delta arrives; joined
    // by the delta's answer, which says its failure.
    this.#fleetDenials.set(
      requestId,
      runFork(fromPromise(() => this.#holdDelta(delta)))
    );
  }

  /**
   * The promise edge of a delta's hold, by its request: the policy write it
   * began as it arrived, handed once to the delta's answer, which waits on
   * it and refuses in its words when it failed.
   */
  denialsFor(requestId: string | undefined): Promise<void> | undefined {
    if (!requestId) {
      return undefined;
    }
    const held = this.#fleetDenials.get(requestId);
    this.#fleetDenials.delete(requestId);
    return held && runPromise(Fiber.join(held));
  }

  /**
   * A delta, held as it arrived and kept on disk (#holdDelta): answered
   * at once with the generation kept (ACK; READY for a welcome), its
   * policy and items applied after (#writePolicy, convergeSoon), each
   * said as it moves. Only the machine's agent holds the hub's link, and
   * so only it is sent one.
   */
  answerDelta(delta: FleetDelta): FleetAck {
    // What a workspace's policy reads may have moved with it (a
    // project's folder the hub moved away): every boundary this agent
    // holds is checked for a narrowed access.
    if (delta.recheck) {
      recheckNarrowed("folder-moved").catch(() => undefined);
    }
    if (delta.items.length > 0 || delta.reconverge) {
      console.info(
        `[fleet] sync from the hub: gen ${delta.generation}, ${delta.items.length} item(s)${delta.full ? " (all it holds)" : ""}${delta.welcome ? ", its welcome" : ""}${delta.reconverge ? ", converging every item" : ""}`
      );
    }
    // Every delta taken, as the hub hears it acknowledged.
    detach(
      recordAgentState("fleetSync", {
        full: Boolean(delta.full),
        items: delta.items.length,
        reconverge: Boolean(delta.reconverge),
        generation: delta.generation,
        welcome: Boolean(delta.welcome),
      }),
      "fleet sync record"
    );
    this.convergeSoon();
    this.#healthSoon();
    // A delta that moved nothing to converge, with no converge under
    // way, is converged as it is kept.
    if (!(this.#convergeOwed || this.#passing)) {
      const generation = this.#ledger.generation ?? delta.generation;
      this.#ledger.convergedTo(generation);
      // The end of a pass says what this build doesn't know; none runs here.
      this.#converging(generation, this.#ledger.unknown());
    }
    return {
      observedGeneration: this.#ledger.generation ?? delta.generation,
      convergedGeneration: this.#ledger.convergedGeneration,
    } satisfies FleetAck;
  }
}

/**
 * What this machine holds of the fleet's content on its disk now, read from
 * every harness that keeps a copy. One set per harness, INTERSECTED — never
 * unioned. Skills are written by more than one harness into more than one
 * directory (claude's, pi's), so a hash one of them
 * holds is not a hash the machine holds: leaving those bytes out would
 * strand every harness that still needs them. A harness that converges none
 * reads no set and is not counted, which is why opencode — which reads
 * claude's directory rather than keeping its own — does not veto every
 * skill on the machine. A harness whose read fails holds nothing, so the
 * hub sends everything rather than trust a copy nobody could read.
 */
async function fleetHoldings(): Promise<FleetHoldings> {
  const skillClaims: Record<string, string>[] = [];
  const pluginClaims: Record<string, string>[] = [];
  for (const adapter of harnesses()) {
    try {
      const held = await adapter.fleetHoldings();
      if (held.skills) {
        skillClaims.push(held.skills);
      }
      if (held.plugins) {
        pluginClaims.push(held.plugins);
      }
    } catch (error) {
      warn(`reading ${adapter.kind}'s fleet holdings failed: ${error}`);
      return { skills: {}, plugins: {} };
    }
  }
  return {
    skills: agreedHashes(skillClaims),
    plugins: agreedHashes(pluginClaims),
  };
}

/** The parts whose converge writes each place's file (fleet-place-set.ts). */
const PLACE_FILE_PARTS: readonly FleetPart[] = [
  "mcp",
  "placedSkills",
  "hooks",
  "harnessConfig",
];

/**
 * What a converge of every part runs as now: this agent's build, and where
 * each harness that converges the fleet writes it (harness.ts `fleetHome`).
 */
const convergeBasis = async (): Promise<ConvergeBasis> => ({
  build: await buildKey(),
  homes: Object.fromEntries(
    harnesses().map((adapter) => [adapter.kind, adapter.fleetHome()])
  ),
});

/**
 * A converge (or the policy's write) wrote `what`, a user layer file a
 * boundary binds one by one: each boundary in use whose form's user layer
 * part moved is handed over to one that has it (boundary/looks.ts
 * `rearmMoved`). Nothing waits on it.
 */
function rearmBoundaries(what: string): void {
  rearmMoved(`the fleet sync wrote ${what}, which a boundary reads`).catch(
    (error: unknown) =>
      warn(`the boundaries were not looked at again: ${errorText(error)}`)
  );
}
