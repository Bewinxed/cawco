/**
 * A boundary's spills, accounts and places, the checks a machine passes before
 * it holds one, and the decisions each start, handover or refusal records.
 */

import { readFile, rm, stat, symlink } from "node:fs/promises";
import { join } from "node:path";
import { readUpdateState } from "@cawco/core/binary-installation";
import type { MachineCapability } from "@cawco/core/capabilities";
import { makeFolder } from "@cawco/core/folders";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { currentKeeper } from "@cawco/core/keepers";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import {
  workspaceAccountsFile,
  workspaceInstructionHoldsFile,
  workspaceSpillsFile,
} from "@cawco/core/paths/workspace";
import { runtimeVersion, standalone } from "@cawco/core/runtime";
import type { ProcSpec } from "@cawco/core/sessiond";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { workspaceIdKind } from "@cawco/core/workspace-id";
import { workspaceSpills } from "@cawco/core/workspace-policy";
import { Effect, RcMap, Scope } from "effect";
import { z } from "zod";
import { runPromise, runSync } from "../daemon-runtime";
import { spillAway } from "../first-session";
import { ensureView, type Layer, layerOf, viewArgv } from "../layer";
import { fromPromise } from "../rejected";
import { gateOf } from "./exec";
import { hostWorkspaceNeeds } from "./host-needs";
import { walls } from "./outer";
import { type Held, reported, stateDir, writeWhole } from "./state";

/**
 * Adds `dir` to the folders workspace `id`'s sessions save tool results in
 * ({@link workspaceSpillsFile}), once, and makes it ({@link keepSpill}):
 * srt binds a read allow back only where it exists as the sandbox starts,
 * and the harness writes its first saved result long after. Never taken
 * away while the workspace lives, as a session's transcript names its saved
 * results for as long as it is resumed.
 */
export const addSpill = async (id: string, dir: string): Promise<void> => {
  await keepSpill(dir);
  await addListed(id, workspaceSpillsFile(id), dir);
};

/**
 * Adds `harness` to the harnesses whose instruction files workspace `id`
 * holds read-only ({@link workspaceInstructionHoldsFile}), once, for the
 * workspace's whole life: its denies then hold them as they stand at each
 * start (core workspace-policy.ts `workspaceDenies`), and its boundary is
 * handed over the first time, its form changed with its policy.
 */
export const addInstructionHold = (
  id: string,
  harness: HarnessKind
): Promise<void> => addListed(id, workspaceInstructionHoldsFile(id), harness);

/** Adds `item` to the workspace's list record at `file` unless it is listed already. */
const addListed = async (
  id: string,
  file: string,
  item: string
): Promise<void> => {
  const listed = await reported(
    readRecord(file, z.array(z.string())).then((record = []) => record)
  );
  if (listed.includes(item)) {
    return;
  }
  await makeFolder(stateDir(id));
  await writeWhole(file, `${JSON.stringify([...listed, item])}\n`, 0o644);
};

/**
 * The entry that keeps a spill folder from being swept ({@link keepSpill}):
 * a link to `/dev/null`, which reads as empty wherever it is followed.
 */
const SPILL_KEEP = ".cawco-keep";

/**
 * Makes spill folder `dir` owner-only, as Claude Code makes its own, with
 * {@link SPILL_KEEP} in it. Claude Code's start-up retention sweep (2.1.302)
 * takes every empty session folder in its config dir away, a live session's
 * included: for each `projects/<slug>/<session id>/` it unlinks
 * `tool-results`' expired files and then `rmdir`s `tool-results`, the session
 * folder and the project folder, whatever their age (`T(L,n)`, `T(j,n)`,
 * `T(g,n)`, where `T` is `rmdir` of a directory). Twenty-one sessions starting
 * at once on one account took a folder away between srt resolving it and bwrap
 * binding it: "bwrap: Can't get type of source …/tool-results: No such file
 * or directory", and the boundary did not start. The sweep unlinks only the
 * files and empties only the directories it finds there and passes a link
 * by, so a folder holding the link stays, and its parents with it. The sweep
 * may take the folder between the `mkdir` and the link, so both are made
 * again until the link stands. The folder outlives its session by design:
 * what it holds is Claude Code's retention's to delete, and a workspace's
 * archive leaves it, as a retired workspace is cut again at the same path
 * and its session resumes there.
 */
const keepSpill = async (dir: string): Promise<void> => {
  const keep = join(dir, SPILL_KEEP);
  for (;;) {
    await makeFolder(dir, { mode: 0o700 });
    const kept = await symlink("/dev/null", keep).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === "EEXIST") {
          return true;
        }
        if (error.code === "ENOENT") {
          return false;
        }
        throw error;
      }
    );
    if (kept) {
      return;
    }
  }
};

/**
 * Makes every spill folder workspace `id`'s policy binds ({@link keepSpill}),
 * as its boundary starts: one a session was launched with long ago can be
 * gone since (Claude Code removes a session's folders with its transcript),
 * and srt passes over an allow that is not there, so its session's saved
 * results would not be read. Made as {@link addSpill} makes them, so the
 * boundary's form is the same. One in a store of conversations that is away
 * ({@link spillAway}) is not made, and is off the list: its session waits for
 * that store, and its start adds it again, which hands the boundary over to
 * one that reads it.
 */
export const keepSpills = async (id: string): Promise<void> => {
  const dirs = await reported(workspaceSpills(id));
  const away = new Set<string>();
  await Promise.all(
    dirs.map(async (dir) => {
      const why = await spillAway(dir, true);
      if (why === undefined) {
        await keepSpill(dir);
        return;
      }
      const stands = await stat(dir).then(
        () => true,
        () => false
      );
      if (!stands) {
        away.add(dir);
        console.info(
          `[workspace] ${id}: starts without the tool results in ${dir}: ${why}`
        );
      }
    })
  );
  if (away.size > 0) {
    await writeWhole(
      workspaceSpillsFile(id),
      `${JSON.stringify(dirs.filter((dir) => !away.has(dir)))}\n`,
      0o644
    );
  }
};

/**
 * Adds `account` to the accounts workspace `id`'s sessions run on
 * ({@link workspaceAccountsFile}), once. Never taken away: a session moved to
 * another account may still be running on the first until it relaunches,
 * and what each adds is only that account's links to the user layer.
 */
export const addAccount = (id: string, account: string): Promise<void> =>
  addListed(id, workspaceAccountsFile(id), account);

/**
 * Whether the machine's endpoint is still owed to this build's own keeper: on
 * a binary install, the keeper it names (core keepers.ts: the current one) is
 * not this build's, and this build's keeper has not failed to start
 * (`keeperFailedVersion`). An update restarts this agent first and hands the
 * keeper over only once the build answers (binary-apply.ts `settle`), and an
 * agent whose keeper is behind has a helper hand it over (binary-update.ts
 * `#advanceKeeper`); meanwhile the keeper the endpoint names is about to
 * retire, so a boundary replaced onto it would be replaced a second time. A
 * replacement waits for this build's keeper instead.
 */
export const ownKeeperOwed = async (): Promise<boolean> => {
  if (!standalone) {
    return false;
  }
  const current = await currentKeeper();
  if (
    !current ||
    (current.keeper.kind === "build" &&
      current.keeper.version === runtimeVersion)
  ) {
    return false;
  }
  return (await readUpdateState())?.keeperFailedVersion !== runtimeVersion;
};

/** What the log last said of this machine: its refusal, or nothing while it can hold a delegate's workspace. */
let saidNeeds = "";

/** Logs what this machine can hold (host-needs.ts) when it is not what was last said: a machine that can is said only after it could not. */
export const sayWorkspaceNeeds = (needs: MachineCapability): void => {
  const now = needs.reason ?? "";
  if (now === saidNeeds) {
    return;
  }
  saidNeeds = now;
  console.warn(
    `[workspace] ${now || "this machine can hold a delegate's workspace now"}`
  );
};

/** As the agent starts: what this machine needs before it can hold a delegate's workspace. */
export const checkBoundaryHost = async (): Promise<void> => {
  sayWorkspaceNeeds(await hostWorkspaceNeeds());
};

/**
 * The view a Linux boundary's srt host runs in (layer.ts): its spec entered
 * into the workspace's view namespace, so srt's binds of each host store are
 * the view's overlay over it, and, in a folder's view, its binds of the
 * folder the view's overlay over that. Every Linux workspace has one, a
 * place's and a design folder's included; nothing on macOS, nor inside another
 * boundary (outer.ts), where no namespace can be made.
 */
export const viewOfBoundary = async (
  ref: WorkspaceRef,
  spec: ProcSpec
): Promise<ProcSpec> => {
  if (walls() !== "bwrap") {
    return spec;
  }
  const pid = await ensureView(ref.id, await folderViewOf(ref));
  const [command, ...args] = viewArgv(pid, spec.cwd ?? "/", [
    spec.command,
    ...spec.args,
  ]);
  return { ...spec, command, args };
};

/**
 * The folder layer workspace `ref`'s view lays over its folder: a clone's
 * layer of the `overlay` form (layer.ts); none for any other workspace,
 * whose view lays its overlays over the host's stores alone.
 */
export const folderViewOf = async (
  ref: WorkspaceRef
): Promise<Layer | undefined> => {
  if (workspaceIdKind(ref.id) !== "clone") {
    return;
  }
  const layer = await layerOf(ref.id, ref.path);
  return layer?.form === "overlay" ? layer : undefined;
};

/** The file in a workspace's state dir that holds its {@link BoundaryDecision}s. */
const DECISIONS_FILE = "boundary-decisions.json";

/** How many of a workspace's latest decisions its {@link DECISIONS_FILE} keeps. Ours: an update, a narrowing and the closes after them, with room. */
const DECISIONS_KEPT = 32;

/** A boundary generation as a decision names it. */
const DecidedBoundary = z.object({
  /** Its form (plan.ts `formOf`); null when it has none. */
  form: z.string().nullable(),
  gen: z.string(),
  /** Its srt host (Linux) or runner (macOS). */
  pid: z.number(),
});

type DecidedBoundary = z.infer<typeof DecidedBoundary>;

/** Why an update decision ({@link BoundaryDecision}) went as it did: each names what held then, the rest none. */
const UpdateReasons = z
  .object({
    /** Its work's commands running, by pid (processes.ts `workRunning`). */
    commands: z.array(z.number()).readonly(),
    /** Why its grant cannot be compared with this build's policy (narrowing.ts `unknownGrant`); null when it can. */
    grant: z.string().nullable(),
    /** Kept until this build's session keeper is the machine's ({@link ownKeeperOwed}). */
    keeperOwed: z.boolean(),
    /** It holds an srt mount point where a dir stands in (staleness.ts `stubbed`): replaced whole once nothing runs in it. */
    leftDirs: z.boolean(),
    /** The ports its work listens on (narrowing.ts `workPorts`). */
    listening: z.array(z.number()).readonly(),
    /** Every process of its work, by pid (processes.ts `workProcesses`). */
    processes: z.array(z.number()).readonly(),
  })
  .readonly();

type UpdateReasons = z.infer<typeof UpdateReasons>;

/** Why the agent looked for a narrowed access (looks.ts `recheckNarrowed`), or `use`: a use of the boundary (ensure.ts `ensure`). */
const NarrowCause = z.enum([
  "accounts",
  "folder-moved",
  "look",
  "project",
  "use",
]);

export type NarrowCause = z.infer<typeof NarrowCause>;

/** The deciding agent's pid (`agent`) and when, in ms since the epoch (`at`), which every decision carries. */
const Decided = { agent: z.number(), at: z.number() };

/**
 * What the agent decided of one of a workspace's boundaries, as it says the
 * same in its log and from the same values: the log line is for people, this
 * record for what checks the agent (the end-to-end tests, probe specs). Each carries the
 * deciding agent's pid (`agent`) and when, in ms since the epoch (`at`).
 *
 * - `kept`, `handed-over`, `replaced`: of a boundary not of this build's
 *   form, on a retiring keeper, or whose grant is not comparable (ensure.ts `replaceOlder`): kept as it is, handed over to one started beside it
 *   (ensure.ts `handOver`), or replaced by one once nothing ran in it (ensure.ts `restartIfIdle`), with `reasons` and the boundary that took its place
 *   (`to`).
 * - `older-closed`: an older generation beside the current one closed
 *   (ensure.ts `closeIdle`): nothing ran in it (`idle`), it was gone, or a newer
 *   generation listens on every port its work listened on (`superseded`).
 * - `narrowed-stopped`: the generations whose access narrowed are stopped
 *   (ensure.ts `replaceNarrowed`), and the boundary that runs after (`runs`).
 * - `quiet-closed`: nothing held the workspace, and every generation closed
 *   (looks.ts `closeQuietly`).
 * - `closed-for-good`: every generation closed with what still ran in its
 *   clone, the workspace going or settled (control.ts `stopWorkspaceBoundary`).
 * - `host-restarted`: its srt host stopped its sandbox, with everything in
 *   it, and started it again, a path it guards (`path`) changed on the host
 *   (boundary-host.ts `guard`), as the host records it (ensure.ts `recordHostRestarts`); `inner` the init of the sandbox it stopped.
 * - `restarted-unasked`: the boundary ended with nothing of the agent's
 *   ending it, and was started again (`to`, ensure.ts `restartUnasked`).
 * - `left-down`: it ended unasked again within ensure.ts `UNASKED_RESTART_MS`
 *   of being started again, and is left down.
 */
const BoundaryDecisionSchema = z.discriminatedUnion("decision", [
  DecidedBoundary.extend({
    ...Decided,
    decision: z.enum(["kept", "handed-over", "replaced"]),
    reasons: UpdateReasons,
    /** The boundary that took its place; null while it is kept. */
    to: DecidedBoundary.nullable(),
  }).readonly(),
  DecidedBoundary.extend({
    ...Decided,
    decision: z.literal("older-closed"),
    /** The ports a newer generation took over, when `superseded`. */
    ports: z.array(z.number()).readonly(),
    why: z.enum(["gone", "idle", "superseded"]),
  }).readonly(),
  z
    .object({
      ...Decided,
      cause: NarrowCause,
      decision: z.literal("narrowed-stopped"),
      /** What its access lost (narrowing.ts `narrowedBy`). */
      narrowed: z.array(z.string()).readonly(),
      /** The boundary that runs after: a new one when the current was stopped, else the current one. */
      runs: DecidedBoundary,
      stopped: z.array(DecidedBoundary).readonly(),
      /** The processes of their work that were stopped with them, by pid. */
      work: z.array(z.number()).readonly(),
    })
    .readonly(),
  z
    .object({
      ...Decided,
      closed: z.array(DecidedBoundary).readonly(),
      decision: z.literal("quiet-closed"),
      judges: z.number(),
      /** Why it closed now, in the log's words. */
      why: z.string(),
    })
    .readonly(),
  z
    .object({
      ...Decided,
      closed: z.array(DecidedBoundary).readonly(),
      decision: z.literal("closed-for-good"),
    })
    .readonly(),
  DecidedBoundary.extend({
    ...Decided,
    decision: z.literal("host-restarted"),
    /** When the host restarted it, by its own clock (ms since the epoch): what tells one restart from another. */
    hostAt: z.number(),
    inner: z.number().nullable(),
    path: z.string(),
  }).readonly(),
  DecidedBoundary.extend({
    ...Decided,
    decision: z.literal("restarted-unasked"),
    to: DecidedBoundary,
  }).readonly(),
  DecidedBoundary.extend({
    ...Decided,
    decision: z.literal("left-down"),
  }).readonly(),
]);

type BoundaryDecision = z.infer<typeof BoundaryDecisionSchema>;

/** A {@link BoundaryDecision} as its decider writes it: the agent and the time are added. */
type Deciding = BoundaryDecision extends infer One
  ? One extends BoundaryDecision
    ? Omit<One, "agent" | "at">
    : never
  : never;

/** Boundary `held` as a decision names it. */
export const decided = (
  held: Pick<Held, "form" | "gen" | "pid">
): DecidedBoundary => ({
  form: held.form ?? null,
  gen: held.gen,
  pid: held.pid,
});

/** {@link UpdateReasons}: `given` holds, the rest none. */
export const reasonsOf = (given: Partial<UpdateReasons>): UpdateReasons => ({
  commands: [],
  grant: null,
  keeperOwed: false,
  leftDirs: false,
  listening: [],
  processes: [],
  ...given,
});

/** Each workspace's decision write under way: one at a time, so none is lost ({@link recordDecision}). */
const decisionWrites = makeKeyedLock<string>();

/**
 * Adds `entry` to workspace `id`'s {@link DECISIONS_FILE}, its
 * {@link DECISIONS_KEPT} latest kept, the file written whole or not at all.
 * A write that fails is said, never thrown: the record follows the agent,
 * never steers it.
 */
export const recordDecision = (id: string, entry: Deciding): Promise<void> =>
  decisionWrites
    .run(id, () => appendDecision(id, entry))
    .catch((error: unknown) => {
      console.warn(
        `[workspace] ${id}: its ${DECISIONS_FILE} could not be written: ${error instanceof Error ? error.message : String(error)}`
      );
    });

/** Every entry of workspace `id`'s {@link DECISIONS_FILE} as stored, of whatever shape; none when there are none or the file does not parse. */
const storedDecisions = async (id: string): Promise<unknown[]> => {
  const text = await readFile(join(stateDir(id), DECISIONS_FILE), "utf8").catch(
    () => "[]"
  );
  try {
    const read: unknown = JSON.parse(text);
    return Array.isArray(read) ? read : [];
  } catch {
    return [];
  }
};

/** Workspace `id`'s decisions as recorded ({@link DECISIONS_FILE}), oldest first, those of a shape this build reads; none when there are none or they do not parse. */
export const readDecisions = async (id: string): Promise<BoundaryDecision[]> =>
  (await storedDecisions(id)).flatMap((entry) => {
    const decision = BoundaryDecisionSchema.safeParse(entry);
    return decision.success ? [decision.data] : [];
  });

/** {@link recordDecision}'s write itself: every stored entry (an entry of another shape is kept as it is), `entry` added, written whole. */
const appendDecision = async (id: string, entry: Deciding): Promise<void> => {
  const path = join(stateDir(id), DECISIONS_FILE);
  const all = [
    ...(await storedDecisions(id)),
    { ...entry, agent: process.pid, at: Date.now() },
  ].slice(-DECISIONS_KEPT);
  await writeWhole(path, `${JSON.stringify(all)}\n`, 0o644);
};

/** Each workspace's gate's writes, up and down, one at a time in the order asked ({@link behindGate}): a step after a gate's way down puts it up again only once it is down. */
const gateWrites = makeKeyedLock<string>();

/**
 * Each workspace's gate this agent holds up, counted: written at its first
 * holder, removed once its last lets go, and taken again from the start by
 * a step after that ({@link behindGate}).
 */
const gates = runSync(
  RcMap.make({
    lookup: (id: string) =>
      Effect.acquireRelease(
        gateWrites.withLock(
          id,
          fromPromise(() => writeStateFile(gateOf(id), String(process.pid)))
        ),
        () =>
          gateWrites.withLock(
            id,
            fromPromise(() => rm(gateOf(id), { force: true })).pipe(
              Effect.catch((error) =>
                Effect.logWarning(
                  `[workspace] ${id}: its replacing gate was not taken down: ${error.message}`
                )
              )
            )
          )
      ),
  }).pipe(Scope.provide(Scope.makeUnsafe()))
);

/**
 * Runs `step` with workspace `id`'s gate up ({@link gateOf}): an executor that
 * looks at it meanwhile waits, then runs through whichever boundary is
 * current once it is down (exec.ts `execScript`). Counted: a step inside
 * another (the start-up rewrite's ensure, ensure.ts `rearmOne`, handing a
 * boundary over) leaves it up for the outer one, and it comes down once the
 * last of them ends, never while one still runs.
 */
export const behindGate = <T>(id: string, step: () => Promise<T>): Promise<T> =>
  // The promise edge of a step behind the gate (ensure.ts, looks.ts, stop.ts).
  runPromise(
    RcMap.get(gates, id).pipe(
      Effect.andThen(fromPromise(() => step())),
      Effect.scoped
    )
  );
