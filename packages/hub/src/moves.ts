/**
 * Moving a project to a machine that has no checkout of it (Projects spec
 * §5.1 "A project runs on any machine"; core move.ts; the design in
 * `.design-foundations/plans/2026-10-09-project-move.md`): one job the hub
 * owns and records, carried like a continuation (server.ts
 * `advanceContinuation`). One advance function moves every job, whether it
 * was just asked for, its machine just came back, or the hub restarted under
 * it: where it stands is read from its record and from the machines, never
 * from memory. A machine that is away holds its step until it registers
 * again; anything else that goes wrong fails the step in the tool's own
 * words, and Retry runs that step again. Cancel stops the step in flight and
 * says what it left on disk.
 *
 * The steps run on the machines (agent move.ts); the hub decides, asks the
 * person when it must (the approval, through the same ask channel as every
 * permission: dashboards, push), and starts the session through
 * the same spawn every hub-started session takes.
 */

import { createHash } from "node:crypto";
import { posix } from "node:path";
import { ASK_USER_QUESTION } from "@cawco/core/ask-tools";
import type { CommandResult } from "@cawco/core/commands/controls";
import type { ControlReply } from "@cawco/core/control-replies";
import type { ControlArgs, ControlName } from "@cawco/core/control-table";
import type { HubEnvelope } from "@cawco/core/envelopes";
import type { ArrivingAsk, ParkedAsk } from "@cawco/core/frames";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { type HubRepoKey, hubRepoOfUrl } from "@cawco/core/hub-repo";
import { isRecord } from "@cawco/core/is-record";
import {
  type MachinePath,
  MachinePathRefused,
  machinePath,
} from "@cawco/core/machine-path";
import {
  CONTROL_MOVE_CANCEL,
  CONTROL_MOVE_CLONE,
  CONTROL_MOVE_INSPECT,
  CONTROL_MOVE_LFS,
  CONTROL_MOVE_PREPARE,
  CONTROL_MOVE_REMOTE_CREDENTIAL,
  CONTROL_MOVE_SNAPSHOT,
  MOVE_JOB_STEPS,
  type MoveAsk,
  type MoveError,
  type MoveEstimate,
  type MoveInspection,
  type MoveJob,
  type MoveLfsResult,
  type MoveProgressFrame,
  type MoveRemoteAuth,
  type MoveRequest,
  type MoveSnapshotResult,
  type MoveStage,
  type MoveStep,
  type MovesFrame,
  moveBranch,
  moveSize,
  type NamedMoveRequest,
} from "@cawco/core/move";
import { isOneOf } from "@cawco/core/one-of";
import type { SpawnPayload } from "@cawco/core/protocol";
import { runCaptured } from "@cawco/core/run-captured";
import { GIT_LOCALE, SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import type { PermissionResult } from "@cawco/core/session-messages";
import { shellQuote } from "@cawco/core/shell-quote";
import { deriveTitleFromFirstMessage } from "@cawco/core/title";
import { spawnWords } from "@cawco/core/words/spawn";
import { workPlaceWords } from "@cawco/core/words/work-place";
import type { NewFolderFrom } from "@cawco/core/work-place";
import { Effect, Schema } from "effect";
import { ElysiaStatus, problem } from "elysia";
import type { DbShape } from "./db";
import type { MoveHold, MoveRow, SettledMove } from "./db/moves";
import { checkoutOf, type PlaceRow, type ProjectRow } from "./db/projects";
import type { MoveState } from "./db/stored-types";
import { bareRepoPath } from "./git-remote";
import { MachineAway } from "./hub-shapes";
import type { HubLifetimeShape } from "./lifetime";
import { scratchPlaceRefusal } from "./project-place-scratch";
import { hubRemoteIdentity, isHubIdentity, normaliseRemote } from "./projects";
import type { SpawnProblem } from "./spawn-problems";

export interface MovesDeps {
  /** Every ask parked now, the ones kept across a hub restart included (server.ts `pending`). */
  readonly asks: () => ParkedAsk[];
  /**
   * A machine's control: its result, or {@link MachineAway} thrown when the
   * machine is not connected (or went while it answered), which a job waits
   * out; else the machine's own cause, thrown as its `MachineProblem`.
   */
  readonly call: <K extends ControlName>(
    machineId: string,
    method: K,
    args: ControlArgs<K>
  ) => Promise<ControlReply<K>>;
  readonly db: DbShape;
  /** The hub's git remote's repositories (git-remote.ts). */
  readonly gitRoot: string;
  readonly lifetime: HubLifetimeShape;
  readonly machineName: (machineId: string) => string;
  /**
   * Why a `harness` session on `machineId` can't start in `mode`, as every
   * start is refused (launches.ts `modeOf`: no mode nobody chose), or nothing.
   */
  readonly modeRefusal: (
    machineId: string,
    harness: HarnessKind,
    mode: string | undefined
  ) => string | undefined;
  /**
   * The started session's transcript opens on the move's ready line: kept
   * on its row and said now. Once per session, whatever the retries.
   */
  readonly movedHere: (
    instanceId: string,
    line: { at: number; moved: string; stayed?: string }
  ) => void;
  readonly online: (machineId: string) => boolean;
  /**
   * Parks an ask for the person (server.ts `parkForPerson`), kept across a
   * hub restart: its answer is read against the job's record (`answer`), so
   * the hub that comes back carries it out, and the ask rings once.
   */
  readonly park: (envelope: ArrivingAsk) => void;
  /** Whether an ask is parked now. */
  readonly parked: (requestId: string) => boolean;
  /** The project gained a checkout place on a machine. */
  readonly placesChanged: (machineId: string, projectId: string) => void;
  /** Every dashboard and app: one frame. */
  readonly publish: (frame: MovesFrame) => void;
  /** Runs a command on a machine (machine-commands.ts `runOnMachine`): the saved copy's remote is asked for its newest commit from the machine that will clone it, whose own git sign-in it is. */
  readonly run: (
    machineId: string,
    cwd: string,
    cmd: string,
    timeoutMs?: number
  ) => Promise<CommandResult>;
  /** Puts the first prompt into the started session (sends.ts `deliverSend`). */
  readonly send: (envelope: HubEnvelope<"send">) => void;
  /** Takes a parked ask off the ledger, answered or withdrawn. */
  readonly settle: (
    requestId: string,
    outcome: "answered" | "cancelled"
  ) => void;
  /**
   * Resolves once a place's repo step in flight, if any, has finished
   * (place-repo.ts `settled`): the plan reads the source as it settled.
   */
  readonly settled: (machineId: string, path: string) => Promise<void>;
  /** Starts the session as every hub-started session starts (spawns.ts `spawnSession`): the folder it runs in, or why it did not start. */
  readonly spawn: (
    machineId: string,
    payload: SpawnPayload
  ) => Promise<MachinePath | SpawnProblem>;
}

/** An outside remote is asked for its newest commit over the network. Our own call. */
const REMOTE_READ_MS = 30_000;
/** `git ls-remote --symref <url> HEAD`: the commit HEAD names, and its branch. */
const REMOTE_HEAD = /^([0-9a-f]{40}|[0-9a-f]{64})\tHEAD$/mu;
const REMOTE_BRANCH = /^ref: refs\/heads\/(\S+)\tHEAD$/mu;

/** How long a started or cancelled job is kept for a screen that was away. */
const SETTLED_KEPT_MS = 10 * 60 * 1000;
/** Progress is written to the record at most this often; frames go out at most every quarter second. */
const PROGRESS_KEPT_EVERY_MS = 2000;
const PUBLISH_EVERY_MS = 250;

const MOVE_IT = spawnWords.moveIt;
const DONT_MOVE = spawnWords.dontMove;

/** Whether a job stands at a stage it does work in. */
const isWorking = (stage: MoveStage): stage is MoveStep =>
  isOneOf(MOVE_JOB_STEPS, stage);

const sizeWords = moveSize;

/** A folder as the person reads it: under the machine's home as `~`. */
const shown = (path: string, home: string): string => {
  if (path === home) {
    return "~";
  }
  return home && path.startsWith(`${home}/`)
    ? `~${path.slice(home.length)}`
    : path;
};

/**
 * What stayed on the source, for the ready line: "your .env and ignored
 * files stay on gearbox", "your .env stays on gearbox", "ignored files stay
 * on gearbox"; nothing when nothing stayed.
 */
const stayedWords = (
  secrets: string[],
  ignores: boolean,
  source: string
): string | undefined => {
  const named =
    secrets.length > 1
      ? `${secrets.slice(0, -1).join(", ")} and ${secrets.at(-1)}`
      : secrets[0];
  if (named && ignores) {
    return `your ${named} and ignored files stay on ${source}`;
  }
  if (named) {
    return `your ${named} ${secrets.length > 1 ? "stay" : "stays"} on ${source}`;
  }
  return ignores ? `ignored files stay on ${source}` : undefined;
};

/** The approval's choice, as a question's answer carries it. */
const choiceOf = (result: PermissionResult, question: string): string => {
  if (result.behavior !== "allow") {
    return "";
  }
  const answers = isRecord(result.updatedInput)
    ? result.updatedInput.answers
    : undefined;
  const answer = isRecord(answers) ? answers[question] : undefined;
  const first: unknown = Array.isArray(answer) ? answer[0] : answer;
  return typeof first === "string" ? first : "";
};

/** A step's failure, split as the machine said it: its words, then the tool's last line. */
const errorOf = (stage: MoveStep, error: unknown): MoveError => {
  const text = error instanceof Error ? error.message : String(error);
  const [message, ...rest] = text.split("\n");
  const detail = rest.join("\n").trim();
  return {
    stage,
    message: message.trim() || "The step failed.",
    ...(detail ? { detail } : {}),
  };
};

const runGit = async (args: string[]): Promise<string | null> => {
  const ran = await runCaptured(["git", ...args], {
    env: { ...process.env, ...GIT_LOCALE },
  });
  return ran.code === 0 ? ran.stdout.trim() : null;
};

/**
 * A move's step or its cancel, let go on the hub's lifetime, failed; the
 * fork's name says which, and its log line the cause.
 */
class MoveJobFailed extends Schema.TaggedError<MoveJobFailed>()(
  "MoveJobFailed",
  { cause: Schema.Defect() }
) {}

export const createMoves = (deps: MovesDeps) => {
  const { db } = deps;
  /** Each job's progress as its machine last said, between the record's writes. */
  const live = new Map<
    string,
    {
      progress?: MoveJob["progress"];
      lfsFile?: MoveJob["lfsFile"];
      keptAt: number;
    }
  >();
  /** The jobs this process is moving right now: each advances once at a time. */
  const advancing = new Set<string>();

  // ── What screens see ────────────────────────────────────────────────────

  /** The words a job carries once it has them, as its record keeps them. */
  const KEPT_AS_IS = [
    "lfs",
    "error",
    "kept",
    "moved",
    "stayed",
    "stoppedAt",
  ] as const;

  /** The approval's parts: its words while it is a step, its parked ask while that waits. */
  const askParts = ({ state, stage }: MoveRow): Partial<MoveJob> => ({
    ...(state.ask ? { ask: state.ask } : {}),
    ...(stage === "approval" && state.askId && !state.approved
      ? { askId: state.askId }
      : {}),
  });

  /** The parts of a job a screen sees only while they are there. */
  const partsOf = (row: MoveRow): Partial<MoveJob> => {
    const { state, stage } = row;
    const parts: Partial<MoveJob> = askParts(row);
    if (state.snapshot && state.steps.includes("snapshot")) {
      const { branch, files } = state.snapshot;
      parts.snapshot = { branch, files };
    }
    for (const key of KEPT_AS_IS) {
      if (state[key] !== undefined) {
        Object.assign(parts, { [key]: state[key] });
      }
    }
    // Progress belongs to the step in flight: the machine's latest, else the record's.
    const now = live.get(row.id);
    const progress = now?.progress ?? state.progress;
    if (progress && (stage === "clone" || stage === "lfs")) {
      parts.progress = progress;
    }
    const lfsFile = now ? now.lfsFile : state.lfsFile;
    if (lfsFile && stage === "lfs") {
      parts.lfsFile = lfsFile;
    }
    return parts;
  };

  const jobOf = (row: MoveRow): MoveJob => {
    const { state } = row;
    return {
      id: row.id,
      projectId: row.projectId,
      projectName: db.project(row.projectId)?.name ?? row.projectId,
      stage: row.stage,
      steps: state.steps,
      sourceMachineId: state.sourceMachineId,
      sourcePath: state.sourcePath,
      targetMachineId: state.targetMachineId,
      targetPath: state.targetPath,
      targetInstanceId: state.targetInstanceId,
      bytes: state.bytes,
      from: state.from,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      ...partsOf(row),
    };
  };

  /** Every job, as every screen is handed it. */
  const table = (): MoveJob[] => db.moveRows().map(jobOf);

  let publishTimer: ReturnType<HubLifetimeShape["after"]> | undefined;
  let publishedAt = 0;
  /** One `moves` frame now, or (progress) at most every quarter second. */
  const publish = (soon = false): void => {
    if (!soon) {
      deps.lifetime.cancel(publishTimer);
      publishTimer = undefined;
      publishedAt = Date.now();
      deps.publish({ kind: "moves", moves: table() });
      return;
    }
    if (publishTimer) {
      return;
    }
    publishTimer = deps.lifetime.after(
      "moves published",
      Math.max(0, PUBLISH_EVERY_MS - (Date.now() - publishedAt)),
      () => publish(false)
    );
  };

  // ── The session's row ───────────────────────────────────────────────────

  /**
   * The session's row from the move's start (design §2a): on the board
   * under the id it starts under, `moving` while the project travels, named
   * as the session will be (its New session title, else its first prompt's
   * words). The start's spawn takes the same row on: one row, one id.
   */
  const holdRow = (row: MoveRow): void => {
    const { state, request } = row;
    const { harness } = request.spawn;
    // A copy that starts no session holds no row.
    if (!harness) {
      return;
    }
    db.holdMovingInstance({
      id: state.targetInstanceId,
      machineId: state.targetMachineId,
      cwd: state.targetPath,
      projectId: row.projectId,
      harness,
      model: request.spawn.model,
      permissionMode: request.spawn.permissionMode,
      title: request.spawn.title?.trim() || undefined,
      derivedTitle:
        deriveTitleFromFirstMessage(request.prompt ?? "") || undefined,
      at: row.createdAt,
    });
  };

  /**
   * The row follows its move until the start's spawn takes it on: `error`
   * while the move has failed, `moving` again on Retry, gone once cancelled.
   */
  const followRow = (row: MoveRow): void => {
    if (!row.request.spawn.harness) {
      return;
    }
    const id = row.state.targetInstanceId;
    if (row.stage === "cancelled") {
      db.dropMovingInstance(id);
    } else if (row.stage === "failed") {
      db.settleMovingInstance(
        id,
        "error",
        row.state.error?.message ?? "The move failed."
      );
    } else if (isWorking(row.stage)) {
      db.settleMovingInstance(id, "moving");
    }
  };

  /**
   * What still holds `instanceId`'s row, by the move's columns: a move the
   * hub runs (`move`: the move's to cancel, not a row to remove), or one
   * whose state does not read (`unread`: never woken, as the move can't
   * say it reached its start; the person may remove it). Undefined when
   * none does.
   */
  const holds = (instanceId: string): MoveHold | undefined =>
    db.moveHolding(instanceId);

  /**
   * Deletes a started or cancelled job once it has been kept a while: settled
   * by its stage, so a move whose state does not read (migration 0415) goes
   * too.
   */
  const forgetLater = (move: SettledMove): void => {
    deps.lifetime.after(
      "settled move forgotten",
      Math.max(0, move.updatedAt.getTime() + SETTLED_KEPT_MS - Date.now()),
      () => {
        if (db.deleteSettledMove(move.id)) {
          live.delete(move.id);
          publish();
        }
      }
    );
  };

  /**
   * Moves a job in its one record: its state as `change` makes it from what
   * the record holds now, and its stage. Tells every screen.
   */
  const update = (
    id: string,
    stage: MoveStage | undefined,
    change: (state: MoveState) => MoveState
  ): MoveRow | undefined => {
    const row = db.moveRow(id);
    if (!row) {
      return undefined;
    }
    const moved = db.updateMove(id, {
      ...(stage ? { stage } : {}),
      state: change(row.state),
    });
    if (moved && stage && stage !== row.stage) {
      live.delete(id);
      if (stage === "started" || stage === "cancelled") {
        forgetLater(moved);
      }
      followRow(moved);
    }
    publish();
    return moved;
  };

  // ── Where a job's steps run ─────────────────────────────────────────────

  /** The step a job is at, or failed at. */
  const stepOf = (row: MoveRow): MoveStage =>
    row.stage === "failed" ? (row.state.error?.stage ?? "start") : row.stage;

  /** Whether a job's target steps reach a remote whose credential the source holds. */
  const readsCredential = ({ state }: MoveRow, stage: MoveStage): boolean =>
    state.cloneCredential === true &&
    state.from.kind === "outside" &&
    (stage === "clone" || stage === "lfs");

  /** The machine a job's current step runs on. */
  const machineFor = (row: MoveRow): string => {
    const stage = stepOf(row);
    return stage === "approval" || stage === "snapshot"
      ? row.state.sourceMachineId
      : row.state.targetMachineId;
  };

  /**
   * Every machine a job's current step needs: the one it runs on, and the
   * source too while it holds the remote's credential the step reads.
   */
  const machinesFor = (row: MoveRow): string[] =>
    readsCredential(row, stepOf(row))
      ? [machineFor(row), row.state.sourceMachineId]
      : [machineFor(row)];

  /** Whether every machine a job's current step needs is here. */
  const allHere = (row: MoveRow): boolean =>
    machinesFor(row).every((machineId) => deps.online(machineId));

  /**
   * The remote's credential for one target step, read from the source now
   * and handed to that call alone: the job's record never holds it.
   */
  const remoteAuthFor = async (
    row: MoveRow,
    stage: MoveStep
  ): Promise<MoveRemoteAuth> =>
    readsCredential(row, stage)
      ? await deps.call(
          row.state.sourceMachineId,
          CONTROL_MOVE_REMOTE_CREDENTIAL,
          [row.state.sourcePath]
        )
      : {};

  /** A machine's inspection of `path`, as its type (core control-replies.ts): its large files, LFS and ignores are kept in the move's record. */
  const inspect = (machineId: string, path: string): Promise<MoveInspection> =>
    deps.call(machineId, CONTROL_MOVE_INSPECT, [path]);

  /** Whether the hub's repository `key` already holds `commit` on a branch. */
  const onHub = async (key: HubRepoKey, commit: string): Promise<boolean> => {
    const listed = await runGit([
      "-C",
      bareRepoPath(deps.gitRoot, key),
      "branch",
      "--contains",
      commit,
      "--format=%(refname)",
    ]);
    return Boolean(listed);
  };

  /**
   * Whether the folders `source` and `target` are one repository: the same
   * root commit, which every clone of it has on any machine and two
   * unrelated repositories never share (core hub-repo.ts).
   */
  const sameRepository = (
    source: MoveInspection,
    target: MoveInspection
  ): boolean => source.root !== null && source.root === target.root;

  interface Plan {
    estimate: MoveEstimate;
    project: ProjectRow;
    source?: { machineId: string; inspection: MoveInspection };
    target?: { machineId: string; inspection: MoveInspection };
  }

  const refusedPlan = (
    project: ProjectRow,
    path: string,
    refused: string
  ): Plan => ({
    project,
    estimate: {
      needed: true,
      bytes: 0,
      lfsBytes: 0,
      uncommittedFiles: 0,
      needsApproval: false,
      path,
      display: path,
      refused,
    },
  });

  /**
   * The checkout a move takes: the one New session names (`from`, a place
   * id), else the project's primary, as the shipped apps that name none
   * read it. Refused when `from` names none of the project's checkouts.
   */
  const sourceOf = (project: ProjectRow, from: string | undefined) => {
    if (from === undefined) {
      return checkoutOf(project);
    }
    return (
      project.places.find(
        (place) => place.id === from && place.kind === "checkout"
      ) ??
      problem(404, {
        code: "folder-not-in-project",
        detail: `That folder is no longer in ${project.name}. Pick another under Move from.`,
      })
    );
  };

  /** Why a project can't be read for a move at all: no source, or a machine away. */
  const sourceRefusal = (
    project: ProjectRow,
    sourcePlace: PlaceRow | undefined,
    targetMachineId: string
  ): string | undefined => {
    if (!sourcePlace) {
      return `${project.name} has no checkout to move from.`;
    }
    if (!deps.online(targetMachineId)) {
      return `${deps.machineName(targetMachineId)} is offline.`;
    }
    const source = deps.machineName(sourcePlace.machineId);
    return deps.online(sourcePlace.machineId)
      ? undefined
      : `${source} is offline, and ${project.name}'s work is there. Start it once ${source} is back.`;
  };

  /**
   * What the two folders say about a move: the source gone, the destination
   * already a clone of the source's repository (no move needed) or another
   * folder, or a decline the project remembers.
   */
  const foldersSay = (
    project: ProjectRow,
    source: { machineId: string; inspection: MoveInspection },
    target: { machineId: string; inspection: MoveInspection },
    needsApproval: boolean
  ): Partial<MoveEstimate> => {
    const sourceName = deps.machineName(source.machineId);
    const { inspection: there } = target;
    if (!source.inspection.exists) {
      return {
        refused: `${shown(source.inspection.path, source.inspection.home)} on ${sourceName} is gone.`,
      };
    }
    if (there.exists && !there.empty) {
      return sameRepository(source.inspection, there)
        ? { needed: false, bytes: 0, lfsBytes: 0 }
        : {
            refused: `${shown(there.path, there.home)} on ${deps.machineName(target.machineId)} is already a different folder. Pick another path.`,
          };
    }
    if (!(needsApproval && project.moveDeclinedAt)) {
      return {};
    }
    return {
      refused: source.inspection.isGit
        ? `${project.name} has big files you chose not to move, so it can't move. Start it on ${sourceName}.`
        : `${project.name} isn't a git repository, so it can't move. Start it on ${sourceName}.`,
    };
  };

  /**
   * The checkout among `theres` (the project's on the target) whose root
   * commit is `root`: each as recorded, one never recorded read on the
   * target now while it is here, and kept.
   */
  const sameOnTarget = async (
    root: string,
    targetMachineId: string,
    theres: readonly PlaceRow[]
  ): Promise<PlaceRow | undefined> => {
    const recorded = theres.find((place) => place.root === root);
    if (recorded || !deps.online(targetMachineId)) {
      return recorded;
    }
    const unread = theres.filter((place) => place.root === null);
    const read = await Promise.all(
      unread.map((place) => inspect(targetMachineId, place.path))
    );
    return unread.find((place, at) => {
      const checkout = read[at];
      if (checkout?.root) {
        db.setPlaceRoot(place.id, checkout.root);
      }
      return checkout?.root === root;
    });
  };

  /**
   * A source whose root was never recorded, read now: kept, and its
   * repository looked for on the target as a recorded one is.
   */
  const readNow = (
    sourcePlace: PlaceRow,
    read: MoveInspection,
    targetMachineId: string,
    theres: readonly PlaceRow[]
  ): Promise<PlaceRow | undefined> => {
    if (!read.root || sourcePlace.root) {
      return Promise.resolve(undefined);
    }
    db.setPlaceRoot(sourcePlace.id, read.root);
    return sameOnTarget(read.root, targetMachineId, theres);
  };

  /** No move: the project's checkout `there` on the target is the source's repository already. */
  const alreadyThere = (project: ProjectRow, there: PlaceRow): Plan => ({
    project,
    estimate: {
      needed: false,
      bytes: 0,
      lfsBytes: 0,
      uncommittedFiles: 0,
      needsApproval: false,
      path: there.path,
      display: there.path,
    },
  });

  /** Where the target's checkout goes: the folder asked for, else the source's name under home. */
  const targetPathOf = (
    targetMachineId: string,
    sourcePlace: PlaceRow,
    path: string | undefined
  ) => {
    const targetPath = db.machinePathOn(
      targetMachineId,
      path ?? `~/${posix.basename(sourcePlace.path)}`
    );
    if (targetPath instanceof MachinePathRefused) {
      return problem(400, { code: "target-path", detail: targetPath.message });
    }
    return (
      scratchPlaceRefusal(db.machineHome(targetMachineId), targetPath) ??
      targetPath
    );
  };

  /**
   * What moving the project's checkout `asked.from` (its primary when none
   * is named) to `targetMachineId` takes: whether it is needed, where it
   * goes, what it fetches, and why it can't, as the New session modal's
   * reading line says it. A checkout of the project on the target that is
   * the source's repository (the same root commit) needs no move; one of
   * another of its repositories is no reason not to move. Each checkout's
   * root is the one its machine last said ({@link PlaceRow.root}), so a
   * source whose machine is away still finds its repository on the target;
   * only a root never recorded is read live, the source's from its machine.
   */
  const plan = async (
    projectId: string,
    targetMachineId: string,
    asked: { from?: string; path?: string }
  ) => {
    const project = db.project(projectId);
    if (!project) {
      return problem(404, {
        code: "no-project",
        detail: `There is no project ${projectId}.`,
      });
    }
    const sourcePlace = sourceOf(project, asked.from);
    if (sourcePlace instanceof ElysiaStatus) {
      return sourcePlace;
    }
    // A folder asked for is where it goes, whatever else is checked out there.
    const theres = asked.path
      ? []
      : project.places.filter(
          (place) =>
            place.machineId === targetMachineId && place.kind === "checkout"
        );
    const known = sourcePlace?.root
      ? await sameOnTarget(sourcePlace.root, targetMachineId, theres)
      : undefined;
    if (known) {
      return alreadyThere(project, known);
    }
    const refused = sourceRefusal(project, sourcePlace, targetMachineId);
    if (refused || !sourcePlace) {
      return refusedPlan(project, asked.path ?? "", refused ?? "");
    }
    const targetPath = targetPathOf(targetMachineId, sourcePlace, asked.path);
    if (targetPath instanceof ElysiaStatus) {
      return targetPath;
    }
    // A plain folder being made a repository is read once it is one (or
    // stayed a folder): what the move asks never depends on which finished first.
    await deps.settled(sourcePlace.machineId, sourcePlace.path);
    const [sourceInspection, targetInspection] = await Promise.all([
      inspect(sourcePlace.machineId, sourcePlace.path),
      inspect(targetMachineId, targetPath),
    ]);
    const same = await readNow(
      sourcePlace,
      sourceInspection,
      targetMachineId,
      theres
    );
    if (same) {
      return alreadyThere(project, same);
    }
    const source = {
      machineId: sourcePlace.machineId,
      inspection: sourceInspection,
    };
    const target = { machineId: targetMachineId, inspection: targetInspection };
    const needsApproval =
      !sourceInspection.isGit || sourceInspection.bigFiles.length > 0;
    return {
      project,
      source,
      target,
      estimate: {
        needed: true,
        bytes: sourceInspection.bytes,
        lfsBytes: sourceInspection.lfs.bytes,
        uncommittedFiles: sourceInspection.uncommitted,
        needsApproval,
        path: targetInspection.path,
        display: shown(targetInspection.path, targetInspection.home),
        ...foldersSay(project, source, target, needsApproval),
      },
    };
  };

  /**
   * The approval as a parked question, "Don't move" or "Move it", on the
   * session's own row: it reads "Needs you" until the person answers.
   */
  const parkedAsk = (row: MoveRow): ArrivingAsk | undefined => {
    const { ask, askId, targetInstanceId: instanceId } = row.state;
    if (!(ask && askId)) {
      return undefined;
    }
    return {
      verb: "frames",
      machineId: row.state.targetMachineId,
      instanceId,
      requestId: askId,
      payload: {
        kind: "permission_request",
        instanceId,
        requestId: askId,
        harness: "claude",
        requestKind: "question",
        toolName: ASK_USER_QUESTION,
        raisedAt: row.createdAt.getTime(),
        input: {
          questions: [
            {
              question: ask.title,
              header: "Move",
              multiSelect: false,
              options: [
                { label: DONT_MOVE, description: "" },
                { label: MOVE_IT, description: ask.lines.join(" ") },
              ],
            },
          ],
        },
        // The pane's card reads the rest: the Details fold and the job.
        move: { jobId: row.id, details: ask.details },
      },
    };
  };

  const parkApproval = (row: MoveRow): void => {
    const ask = parkedAsk(row);
    if (ask?.requestId && !deps.parked(ask.requestId)) {
      deps.park(ask);
    }
  };

  // ── Starting a job ──────────────────────────────────────────────────────

  type Placed = Required<Plan>;

  /** A plan that can move, or the refusal that says why not. */
  const movable = (planned: Plan, request: MoveRequest) => {
    const { project, estimate: estimated, source, target } = planned;
    if (estimated.refused) {
      return problem(409, { code: "move-refused", detail: estimated.refused });
    }
    if (!(estimated.needed && source && target)) {
      return problem(409, {
        code: "already-there",
        detail: `${project.name} is already on ${deps.machineName(request.machineId)} at ${estimated.path}: start the session there.`,
      });
    }
    return { project, estimate: estimated, source, target };
  };

  /**
   * Where the clone comes from: the hub when the source's `origin` is one of
   * its repositories ({@link hubRepoOfUrl}) or it has none, else the
   * source's outside remote.
   */
  const fromOf = (source: MoveInspection): MoveJob["from"] => {
    if (!source.origin || hubRepoOfUrl(source.origin)) {
      return { kind: "hub" };
    }
    const remote = normaliseRemote(source.origin) ?? source.origin;
    return { kind: "outside", host: remote.split("/")[0] ?? remote };
  };

  /** The steps a move runs: each only when it applies. */
  const stepsFor = async (
    planned: Placed,
    from: MoveJob["from"]
  ): Promise<MoveStep[]> => {
    const { inspection: s } = planned.source;
    const { needsApproval } = planned.estimate;
    // The target can check out the source's HEAD only where the clone gets
    // it. A source with no origin has no hub repository until its snapshot
    // picks one (agent move.ts `snapshotRepo`).
    const hub = s.origin ? hubRepoOfUrl(s.origin) : undefined;
    const onCloneSource =
      s.head !== null &&
      (from.kind === "hub"
        ? hub !== undefined && (await onHub(hub, s.head))
        : s.pushed);
    const snapshot = needsApproval || s.uncommitted > 0 || !onCloneSource;
    return [
      ...(needsApproval ? (["approval"] as const) : []),
      ...(snapshot ? (["snapshot"] as const) : []),
      "clone",
      ...(s.lfs.files > 0 ? (["lfs"] as const) : []),
      "start",
    ];
  };

  /**
   * Step 2's lines, the owner's pick D ("Plain + details", move design's
   * Owner's picks): what happens to the folder, and how big files go. How
   * much it fetches is said once, by step 1's reading line; where it goes,
   * once, by the title the lines stand under ("Move … to {target}?"), so a
   * destination told apart from its namesakes ("(the second machine with
   * that name)") is not said twice.
   */
  const askLines = (s: MoveInspection, source: string): string[] => {
    const big = s.bigFiles;
    const bigBytes = big.reduce((sum, file) => sum + file.bytes, 0);
    const travels =
      big.length === 1
        ? `1 big file (${sizeWords(bigBytes)}) travels separately, so the move stays quick.`
        : `${big.length} big files (${sizeWords(bigBytes)}) travel separately, so the move stays quick.`;
    return [
      `CawCo saves the folder as it is now and copies it there. Your files on ${source} stay where they are.`,
      ...(big.length > 0 ? [travels] : []),
    ];
  };

  /** The Details fold: the git terms of each step "Move it" runs, in order. */
  const askDetails = (
    s: MoveInspection,
    t: MoveInspection,
    steps: MoveStep[],
    source: string
  ): string[] => {
    const gitInit = !s.isGit;
    const origin =
      s.origin && !hubRepoOfUrl(s.origin)
        ? (normaliseRemote(s.origin) ?? "its remote")
        : "hub";
    const firstCommit = [
      "git add -A",
      'git commit -m "The folder as it was when CawCo first moved it"',
    ];
    return [
      ...(gitInit ? ["git init"] : []),
      ...s.bigFiles.map((file) => `git lfs track --filename -- ${file.path}`),
      ...(gitInit ? firstCommit : []),
      ...(steps.includes("snapshot")
        ? [`git push <hub> +<snapshot>:refs/heads/${moveBranch(source)}`]
        : []),
      `git clone <${origin}> ${shown(t.path, t.home)}`,
      ...(steps.includes("lfs") ? ["git lfs pull"] : []),
    ];
  };

  /**
   * What "Move it" does, in words (the owner's pick D, "Plain + details"):
   * New session's step 2 and the approval card read the same. When the move
   * needs a yes, `key` names what the yes covers: the folder and the
   * destination, whether it becomes a repository, and which files go to LFS.
   */
  const askFor = (planned: Placed, steps: MoveStep[]): MoveAsk => {
    const { inspection: s, machineId: sourceMachineId } = planned.source;
    const { inspection: t, machineId: targetMachineId } = planned.target;
    const source = deps.machineName(sourceMachineId);
    const target = deps.machineName(targetMachineId);
    const big = s.bigFiles;
    const gitInit = !s.isGit;
    const lines = askLines(s, source);
    const details = askDetails(s, t, steps, source);
    const key = steps.includes("approval")
      ? createHash("sha256")
          .update(
            JSON.stringify([
              s.path,
              targetMachineId,
              t.path,
              gitInit,
              big.map((file) => file.path).sort(),
            ])
          )
          .digest("hex")
          // @limit measured: 32 hex characters are 128 bits of a hash; one machine's moves share the namespace, so two collide after about 2^64 names
          .slice(0, 32)
      : undefined;
    return {
      title: `Move ${shown(s.path, s.home)} to ${target}?`,
      lines,
      details,
      bigFiles: big,
      gitInit,
      ...(key ? { key } : {}),
    };
  };

  /** The modal's estimate: `GET /api/projects/:id/move-estimate`, with step 2's words when it can move. */
  const estimate = async (
    projectId: string,
    targetMachineId: string,
    asked: { from?: string; path?: string }
  ) => {
    const planned = await plan(projectId, targetMachineId, asked);
    if (planned instanceof ElysiaStatus) {
      return planned;
    }
    const { estimate: estimated, source, target } = planned;
    if (!(estimated.needed && source && target) || estimated.refused) {
      return estimated;
    }
    const placed: Placed = { ...planned, source, target };
    const from = fromOf(source.inspection);
    return {
      ...estimated,
      ask: askFor(placed, await stepsFor(placed, from)),
    };
  };

  /**
   * The snapshot a move with no snapshot step clones: the source's HEAD
   * `head`, on the hub repository its `origin` names when that is the hub's.
   */
  const unsnapped = (s: MoveInspection, head: string): MoveSnapshotResult => {
    const hub = s.origin ? hubRepoOfUrl(s.origin) : undefined;
    return {
      base: head,
      commit: head,
      branch: "",
      files: 0,
      sourceBranch: s.branch,
      ...(hub ? { hub } : {}),
    };
  };

  /** A new job's record; `approved` when the person said "Move it" in New session. */
  const stateFor = (
    planned: Placed,
    from: MoveJob["from"],
    steps: MoveStep[],
    ask: MoveAsk,
    approved: boolean
  ): MoveState => {
    const { inspection: s, machineId: sourceMachineId } = planned.source;
    const { inspection: t, machineId: targetMachineId } = planned.target;
    return {
      sourceMachineId,
      sourcePath: s.path,
      sourceHome: s.home,
      targetMachineId,
      // The folder the target's daemon resolved and inspected, absolute.
      targetPath: machinePath(
        t.home,
        t.path,
        deps.machineName(targetMachineId)
      ),
      targetHome: t.home,
      bigFiles: s.bigFiles,
      ...(s.root ? { root: s.root } : {}),
      snapshotBranch: moveBranch(deps.machineName(sourceMachineId)),
      steps,
      bytes: s.bytes,
      from,
      ...(from.kind === "outside" && s.origin ? { cloneUrl: s.origin } : {}),
      ...(from.kind === "outside" && s.originCredential
        ? { cloneCredential: true }
        : {}),
      ignoredSecrets: s.ignoredSecrets,
      ignores: s.ignores,
      ...(s.lfs.files > 0 ? { lfs: s.lfs } : {}),
      ...(steps.includes("approval")
        ? {
            ask,
            ...(approved ? { approved: true } : { askId: crypto.randomUUID() }),
          }
        : {}),
      // Nothing to snapshot: the target checks out the source's HEAD.
      ...(steps.includes("snapshot") || !s.head
        ? {}
        : { snapshot: unsnapped(s, s.head) }),
      targetInstanceId: crypto.randomUUID(),
      promptUuid: crypto.randomUUID(),
    };
  };

  /** A move: `POST /api/projects/:id/moves`. Answers the job once it is recorded. */
  const start = async (projectId: string, asked: MoveRequest) => {
    // Its session starts on the harness it names; one that names none is a
    // copy that starts no session, and nothing stands in for it.
    const { harness } = asked.spawn;
    // Its session's mode is settled as every start's is, before anything
    // moves: a move whose start could only be refused copies nothing.
    const unfit = harness
      ? deps.modeRefusal(asked.machineId, harness, asked.spawn.permissionMode)
      : undefined;
    if (unfit) {
      return problem(400, { code: "mode-refused", detail: unfit });
    }
    const request: NamedMoveRequest = asked;
    const plotted = await plan(projectId, request.machineId, {
      ...(request.from === undefined ? {} : { from: request.from }),
      ...(request.path === undefined ? {} : { path: request.path }),
    });
    if (plotted instanceof ElysiaStatus) {
      return plotted;
    }
    const planned = movable(plotted, request);
    if (planned instanceof ElysiaStatus) {
      return planned;
    }
    const { project, source, target } = planned;
    const from = fromOf(source.inspection);
    const steps = await stepsFor(planned, from);
    const ask = askFor(planned, steps);
    // A yes given in New session covers what the person read there, only.
    if (
      request.approved !== undefined &&
      ask.key !== undefined &&
      request.approved !== ask.key
    ) {
      return problem(409, {
        code: "move-changed",
        detail: `What moving ${project.name} does changed since you looked. Check it again.`,
      });
    }
    // The repository moved is linked by its origin: the target's clone,
    // whose origin it is, is known as the project by it. One with no origin
    // is linked once its snapshot names its hub repository.
    const identity = source.inspection.origin
      ? normaliseRemote(source.inspection.origin)
      : null;
    if (identity) {
      db.addProjectLink(project.id, identity);
    }
    const row = db.insertMove({
      id: crypto.randomUUID(),
      projectId: project.id,
      stage: steps[0],
      state: stateFor(
        planned,
        from,
        steps,
        ask,
        ask.key !== undefined && request.approved === ask.key
      ),
      request,
    });
    console.log(
      `[moves] ${row.id}: ${project.name} from ${deps.machineName(source.machineId)} to ${deps.machineName(target.machineId)} (${steps.join(" → ")})`
    );
    holdRow(row);
    publish();
    goOn(row.id);
    return jobOf(row);
  };

  // ── A copy of the saved code ────────────────────────────────────────────

  /** An outside remote, as the URL a machine's own git signs in to. */
  const remoteUrl = (link: string): string => `https://${link}.git`;

  /**
   * What a new folder of `project` is made from, when no folder of it is on
   * a machine that is online: its outside remote, the hub's repository, or
   * nothing for a project with no folder and no code saved anywhere. None
   * of them: its files are only on the machines named.
   */
  const savedCopyOf = async (
    project: ProjectRow
  ): Promise<
    | Exclude<NewFolderFrom, { kind: "machine" }>
    | { kind: "only-there"; machines: string[] }
  > => {
    const outside = project.links.find((link) => !isHubIdentity(link));
    if (outside) {
      return { kind: "outside", link: outside };
    }
    if (await hubTip({ projectId: project.id })) {
      return { kind: "hub" };
    }
    const checkouts = project.places.filter(
      (place) => place.kind === "checkout"
    );
    return checkouts.length === 0
      ? { kind: "empty" }
      : {
          kind: "only-there",
          machines: [...new Set(checkouts.map((place) => place.machineId))],
        };
  };

  /** The newest commit of the hub's repository `key` and its branch; undefined when it holds none. */
  const hubTip = async (key: HubRepoKey) => {
    const repo = bareRepoPath(deps.gitRoot, key);
    const commit = await runGit([
      "-C",
      repo,
      "rev-parse",
      "-q",
      "HEAD^{commit}",
    ]);
    return commit
      ? {
          commit,
          branch: await runGit(["-C", repo, "symbolic-ref", "--short", "HEAD"]),
        }
      : undefined;
  };

  /** An outside remote's newest commit and its branch, as `machineId`'s git reads it; its git's words when it can't. */
  const outsideTip = async (machineId: string, link: string) => {
    const read = await deps.run(
      machineId,
      "/",
      `${SAFE_GIT_SHELL}git ls-remote --symref ${shellQuote(remoteUrl(link))} HEAD`,
      REMOTE_READ_MS
    );
    const commit = REMOTE_HEAD.exec(read.stdout)?.[1];
    if (read.exitCode !== 0 || !commit) {
      const said = read.stderr.trim().split("\n").at(-1);
      return problem(409, {
        code: "saved-copy-unreached",
        detail: workPlaceWords.remoteUnread(
          deps.machineName(machineId),
          link,
          said || `exit ${read.exitCode}`
        ),
      });
    }
    return {
      commit,
      branch: REMOTE_BRANCH.exec(read.stdout)?.[1] ?? null,
    };
  };

  /** A folder on a machine a copy may be made at: not there, or empty; the refusal otherwise. */
  const freeFolder = async (machineId: string, raw: string) => {
    const path = db.machinePathOn(machineId, raw);
    if (path instanceof MachinePathRefused) {
      return problem(400, { code: "target-path", detail: path.message });
    }
    const scratch = scratchPlaceRefusal(db.machineHome(machineId), path);
    if (scratch) {
      return scratch;
    }
    const there = await inspect(machineId, path);
    return there.exists && !there.empty
      ? problem(409, {
          code: "saved-copy-taken",
          detail: workPlaceWords.somethingThere(
            shown(there.path, there.home),
            deps.machineName(machineId)
          ),
        })
      : there;
  };

  /**
   * A new folder of the project on `machineId`, cloned from its saved code
   * (the hub's repository, or its outside remote), no machine that holds a
   * folder of it needed: a move's job with no snapshot and no session, so
   * its progress, its retry and its cancel are a move's. What only those
   * machines hold stays there.
   */
  const startSaved = async (
    project: ProjectRow,
    from: Extract<NewFolderFrom, { kind: "hub" | "outside" }>,
    target: { machineId: string; path: string }
  ) => {
    const { machineId } = target;
    const there = await freeFolder(machineId, target.path);
    if (there instanceof ElysiaStatus) {
      return there;
    }
    const tip =
      from.kind === "hub"
        ? await hubTip({ projectId: project.id })
        : await outsideTip(machineId, from.link);
    if (tip instanceof ElysiaStatus) {
      return tip;
    }
    if (!tip) {
      return problem(409, {
        code: "saved-copy-none",
        detail: `${project.name} has no code saved to CawCo.`,
      });
    }
    const targetPath = machinePath(
      there.home,
      there.path,
      deps.machineName(machineId)
    );
    const remote =
      from.kind === "hub"
        ? {
            from: { kind: "hub" as const },
            hub: { hub: { projectId: project.id } },
          }
        : {
            from: {
              kind: "outside" as const,
              host: from.link.split("/")[0] ?? from.link,
            },
            cloneUrl: remoteUrl(from.link),
          };
    const source = checkoutOf(project);
    const row = db.insertMove({
      id: crypto.randomUUID(),
      projectId: project.id,
      stage: "clone",
      state: {
        sourceMachineId: source?.machineId ?? machineId,
        sourcePath: source?.path ?? targetPath,
        sourceHome: "",
        targetMachineId: machineId,
        targetPath,
        targetHome: there.home,
        bigFiles: [],
        snapshotBranch: "",
        steps: ["clone", "start"],
        bytes: 0,
        from: remote.from,
        ...("cloneUrl" in remote ? { cloneUrl: remote.cloneUrl } : {}),
        ignoredSecrets: [],
        ignores: false,
        snapshot: {
          base: tip.commit,
          commit: tip.commit,
          branch: "",
          files: 0,
          sourceBranch: tip.branch,
          ...("hub" in remote ? remote.hub : {}),
        },
        targetInstanceId: crypto.randomUUID(),
        promptUuid: crypto.randomUUID(),
      },
      request: { machineId, path: target.path, spawn: {} },
    });
    console.log(
      `[moves] ${row.id}: a new folder of ${project.name} on ${deps.machineName(machineId)} from ${from.kind === "hub" ? "the hub" : from.link}`
    );
    publish();
    goOn(row.id);
    return jobOf(row);
  };

  // ── The steps ───────────────────────────────────────────────────────────

  const nextStage = (state: MoveState, stage: MoveStep): MoveStage =>
    state.steps[state.steps.indexOf(stage) + 1] ?? "started";

  /** A clone's large files, and their step: a saved copy ({@link startSaved}) learns of them from its clone alone. */
  const largeFilesOf = (
    state: MoveState,
    lfs: MoveLfsResult
  ): Partial<MoveState> => {
    if (state.steps.includes("lfs")) {
      return { lfs };
    }
    return lfs.files > 0 ? { lfs, steps: ["clone", "lfs", "start"] } : {};
  };

  /** What a job's current step does, and what it learned. */
  const runStep = async (
    row: MoveRow,
    stage: MoveStep
  ): Promise<Partial<MoveState> | SpawnProblem> => {
    const { state } = row;
    const target = deps.machineName(state.targetMachineId);
    const hub = { projectId: row.projectId };
    switch (stage) {
      case "approval": {
        await deps.call(state.sourceMachineId, CONTROL_MOVE_PREPARE, [
          {
            jobId: row.id,
            path: state.sourcePath,
            bigFiles: state.bigFiles.map((file) => file.path),
          },
        ]);
        return {};
      }
      case "snapshot": {
        const kept = await deps.call(
          state.sourceMachineId,
          CONTROL_MOVE_SNAPSHOT,
          [
            {
              jobId: row.id,
              path: state.sourcePath,
              branch: state.snapshotBranch,
              hub,
              remote: state.from.kind,
            },
          ]
        );
        // A repository with no origin has the hub's as its remote from here.
        if (kept.hub) {
          db.addProjectLink(row.projectId, hubRemoteIdentity(kept.hub));
        }
        return { snapshot: kept };
      }
      case "clone": {
        if (!state.snapshot) {
          throw new Error(
            "There is no snapshot to clone: the source had no commit."
          );
        }
        const { made, ...lfs } = await deps.call(
          state.targetMachineId,
          CONTROL_MOVE_CLONE,
          [
            {
              jobId: row.id,
              path: state.targetPath,
              display: shown(state.targetPath, state.targetHome),
              machine: target,
              ...(state.cloneUrl ? { cloneUrl: state.cloneUrl } : {}),
              ...(await remoteAuthFor(row, stage)),
              lfs: state.steps.includes("lfs"),
              bytes: state.bytes,
              snapshot: state.snapshot,
            },
          ]
        );
        return {
          ...(made ? { made: true as const } : {}),
          ...largeFilesOf(state, lfs),
          progress: undefined,
        };
      }
      case "lfs": {
        if (!state.snapshot) {
          throw new Error(
            "There is no snapshot to fetch large files for: the source had no commit."
          );
        }
        const lfs = await deps.call(state.targetMachineId, CONTROL_MOVE_LFS, [
          {
            jobId: row.id,
            path: state.targetPath,
            machine: target,
            fromHub: state.from.kind === "hub",
            ...(await remoteAuthFor(row, stage)),
            snapshot: state.snapshot,
          },
        ]);
        return {
          lfs,
          progress: undefined,
          lfsFile: undefined,
        };
      }
      case "start":
        return await startSession(row);
      default:
        return {};
    }
  };

  /**
   * The last step: the target folder becomes a checkout place of the
   * project, made when the clone made it (a place filed before stays as it
   * was filed), the session starts there from the stored request, and its
   * first prompt goes to it. The words of what moved and what stayed are
   * kept.
   */
  const startSession = async (
    row: MoveRow
  ): Promise<Partial<MoveState> | SpawnProblem> => {
    const { state, request } = row;
    const { place, added } = db.addPlace({
      projectId: row.projectId,
      machineId: state.targetMachineId,
      path: state.targetPath,
      kind: "checkout",
      made: state.made === true,
    });
    if (state.root) {
      db.setPlaceRoot(place.id, state.root);
    }
    // The clone stands there: a start never makes its folder again.
    db.setPlaceFolder(place.id, true);
    if (added) {
      deps.placesChanged(place.machineId, row.projectId);
    }
    // A copy that names no harness starts no session: the folder is all it leaves.
    const { harness } = request.spawn;
    if (!harness) {
      return readyWords(row);
    }
    // Every Start spawns, and only the machine's answer says the session is
    // in place: a row's status is not that (a try that timed out may have
    // come up after, or not). A session that already began its conversation
    // is resumed, which a machine still carrying it answers at once; one
    // that has none starts fresh under its id.
    const [existing] = db.getInstancesByIds([state.targetInstanceId]);
    const sessionKey = existing?.sessionId;
    console.log(
      `[moves] ${row.id}: start spawns ${state.targetInstanceId}${sessionKey ? ` resuming ${sessionKey}` : ""}`
    );
    // Before the spawn: the line opens the transcript, ahead of its first prompt.
    const at = Date.now();
    const spawned = await deps.spawn(state.targetMachineId, {
      instanceId: state.targetInstanceId,
      requestId: crypto.randomUUID(),
      cwd: state.targetPath,
      projectId: row.projectId,
      ...request.spawn,
      harness,
      ...(sessionKey ? { resume: { sessionKey } } : {}),
    });
    if (spawned instanceof ElysiaStatus) {
      return spawned;
    }
    const ready = readyWords(row);
    if (ready.moved) {
      deps.movedHere(state.targetInstanceId, {
        at,
        moved: ready.moved,
        ...(ready.stayed ? { stayed: ready.stayed } : {}),
      });
    }
    sendPrompt(row);
    return ready;
  };

  /** The first prompt, as the person wrote it in New session: sent once, under the job's own id. */
  const sendPrompt = ({ state, request }: MoveRow): void => {
    const prompt = request.prompt?.trim() ?? "";
    const images = request.images ?? [];
    const attachments = request.attachments ?? [];
    if (!(prompt || images.length > 0 || attachments.length > 0)) {
      return;
    }
    deps.send({
      verb: "send",
      machineId: state.targetMachineId,
      instanceId: state.targetInstanceId,
      payload: {
        instanceId: state.targetInstanceId,
        ...(images.length > 0 ? { images } : {}),
        ...(attachments.length > 0 ? { attachments } : {}),
        message: {
          type: "user",
          uuid: state.promptUuid,
          message: { role: "user", content: prompt },
          parent_tool_use_id: null,
          origin: { kind: "human" },
        },
      },
    } satisfies HubEnvelope<"send">);
  };

  /** The ready line's words: what moved, and what stayed. */
  const readyWords = ({ state, projectId }: MoveRow): Partial<MoveState> => {
    const project = db.project(projectId)?.name ?? projectId;
    const target = deps.machineName(state.targetMachineId);
    const snapshot =
      state.steps.includes("snapshot") && state.snapshot
        ? ` · snapshot ${state.snapshot.branch}`
        : "";
    const stayed = stayedWords(
      state.ignoredSecrets,
      state.ignores,
      deps.machineName(state.sourceMachineId)
    );
    return {
      moved: `Moved ${project} to ${target}${snapshot}`,
      ...(stayed ? { stayed } : {}),
    };
  };

  /**
   * A job's steps from where its record stands, each only while its machine
   * is here. The approval waits on the person's answer; every other step
   * runs and moves the job on. Answers why its session did not start, when
   * the start step's spawn did not go.
   */
  const runSteps = async (id: string): Promise<SpawnProblem | undefined> => {
    for (;;) {
      const row = db.moveRow(id);
      if (!(row && isWorking(row.stage))) {
        return;
      }
      if (row.stage === "approval" && !row.state.approved) {
        parkApproval(row);
        return;
      }
      if (!allHere(row)) {
        return;
      }
      const { stage } = row;
      const learned = await runStep(row, stage);
      if (learned instanceof ElysiaStatus) {
        return learned;
      }
      if (db.moveRow(id)?.stage !== stage) {
        // A Cancel landed while the step ran; it stands.
        return;
      }
      update(id, nextStage({ ...row.state, ...learned }, stage), (state) => ({
        ...state,
        ...learned,
      }));
      console.log(`[moves] ${id}: ${stage} done`);
    }
  };

  /**
   * A step that threw, or a start that did not go (its problem's words):
   * nothing when the job settled meanwhile (a Cancel); a wait when its
   * machine went away; else the job fails at the step, in the error's own
   * words. True when it waits for its machine.
   */
  const stepFailed = (id: string, error: unknown): boolean => {
    const row = db.moveRow(id);
    if (!(row && isWorking(row.stage))) {
      return false;
    }
    if (error instanceof MachineAway || !allHere(row)) {
      console.log(`[moves] ${id}: ${row.stage} waits for its machine`);
      return true;
    }
    const failure = errorOf(row.stage, error);
    console.warn(
      `[moves] ${id}: ${row.stage} failed: ${failure.message}${failure.detail ? ` (${failure.detail})` : ""}`
    );
    update(id, "failed", (state) => ({ ...state, error: failure }));
    return false;
  };

  /** Moves a job as far as it can go: the one path every job takes. */
  const advance = async (id: string): Promise<void> => {
    if (advancing.has(id)) {
      return;
    }
    advancing.add(id);
    let away = false;
    try {
      const unstarted = await runSteps(id);
      if (unstarted) {
        away = stepFailed(id, unstarted.response.detail);
      }
    } catch (error) {
      away = stepFailed(id, error);
    } finally {
      advancing.delete(id);
      // A machine that went and came back registered while this unwound.
      const row = away ? db.moveRow(id) : undefined;
      if (row && allHere(row)) {
        goOn(id);
      }
    }
  };

  /** A job goes on by itself: its record is what anyone follows. */
  const goOn = (id: string): void => {
    deps.lifetime.fork(
      `move ${id}`,
      Effect.tryPromise({
        try: () => advance(id),
        catch: (cause) => new MoveJobFailed({ cause }),
      })
    );
  };

  // ── The person ──────────────────────────────────────────────────────────

  /** What a Cancel leaves on disk, in words. */
  const keptOf = (row: MoveRow): string => {
    const { state } = row;
    const target = deps.machineName(state.targetMachineId);
    const stage =
      row.stage === "failed" ? (state.error?.stage ?? "start") : row.stage;
    const hub =
      state.steps.includes("snapshot") && state.snapshot?.branch
        ? ` The snapshot ${state.snapshot.branch} stays on the hub.`
        : "";
    switch (stage) {
      case "approval":
      case "snapshot":
        return `Nothing was copied to ${target}.${hub}`;
      case "clone":
        return `Nothing was kept on ${target}: the partial clone is removed.${hub}`;
      case "lfs": {
        const fetched =
          live.get(row.id)?.progress?.bytes ?? state.progress?.bytes ?? 0;
        return fetched > 0
          ? `The clone and ${sizeWords(fetched)} of large files on ${target} are kept.`
          : `The clone on ${target} is kept.`;
      }
      case "cancelled":
      case "start":
      case "started":
        break;
    }
    return state.lfs
      ? `The clone and its large files on ${target} are kept.`
      : `The clone on ${target} is kept.`;
  };

  /**
   * Cancel: the step in flight stops on its machine (told at its next
   * register when it is away), what is done stays on disk and `kept` says
   * so. A job already starting its session is past stopping.
   */
  const cancel = (id: string, kept?: string) => {
    const row = db.moveRow(id);
    if (!row) {
      return problem(404, {
        code: "move-not-running",
        detail: "That move is not running.",
      });
    }
    if (row.stage === "started" || row.stage === "cancelled") {
      return problem(409, {
        code: "move-over",
        detail: `That move has already ${row.stage === "started" ? "started its session" : "been cancelled"}.`,
      });
    }
    if (row.stage === "start") {
      return problem(409, {
        code: "move-starting",
        detail: "The session is already starting; it can't be cancelled now.",
      });
    }
    const words = kept ?? keptOf(row);
    const machine = machineFor(row);
    const { askId } = row.state;
    const stoppedAt =
      row.stage === "failed" ? (row.state.error?.stage ?? "start") : row.stage;
    const moved = update(id, "cancelled", (state) => ({
      ...state,
      kept: words,
      stoppedAt,
      ...(deps.online(machine) ? {} : { stopOn: machine }),
    }));
    if (row.stage === "approval" && askId && deps.parked(askId)) {
      deps.settle(askId, "cancelled");
    }
    if (deps.online(machine)) {
      deps.lifetime.fork(
        `move ${id} cancel`,
        Effect.tryPromise({
          try: () => deps.call(machine, CONTROL_MOVE_CANCEL, [id]),
          catch: (cause) => new MoveJobFailed({ cause }),
        })
      );
    }
    console.log(`[moves] ${id}: cancelled at ${row.stage}: ${words}`);
    return jobOf(moved ?? row);
  };

  /** Retry: a failed job runs its failed step again, and on from there. */
  const retry = (id: string) => {
    const row = db.moveRow(id);
    if (!row) {
      return problem(404, {
        code: "move-not-running",
        detail: "That move is not running.",
      });
    }
    if (row.stage !== "failed" || !row.state.error) {
      return problem(409, {
        code: "move-not-failed",
        detail: "Only a move that failed can be retried.",
      });
    }
    const { stage } = row.state.error;
    const moved = update(id, stage, ({ error: _error, ...state }) => state);
    console.log(`[moves] ${id}: retrying ${stage}`);
    goOn(id);
    return jobOf(moved ?? row);
  };

  /**
   * The person's answer to a move's approval, when `requestId` is one: "Move
   * it" goes on; "Don't move" cancels and is remembered on the project; a
   * dismissed card cancels. False for every other ask.
   */
  const answer = (requestId: string, result: PermissionResult): boolean => {
    const row = db.moveAwaiting(requestId);
    if (!row?.state.ask) {
      return false;
    }
    deps.settle(requestId, "answered");
    const choice = choiceOf(result, row.state.ask.title);
    if (choice === MOVE_IT) {
      update(row.id, undefined, (state) => ({ ...state, approved: true }));
      console.log(`[moves] ${row.id}: the person said "Move it"`);
      goOn(row.id);
      return true;
    }
    if (choice === DONT_MOVE) {
      db.setProjectMoveDeclined(row.projectId, new Date());
    }
    // Its row waits on this approval, so the cancel has nothing to refuse;
    // were it to, the log says so.
    const cancelled = cancel(row.id, "Nothing moved.");
    if (cancelled instanceof ElysiaStatus) {
      console.warn(`[moves] ${row.id}: ${cancelled.response.detail}`);
    }
    return true;
  };

  // ── Machines ────────────────────────────────────────────────────────────

  /** A machine's progress for the step in flight on it. */
  const progress = (machineId: string, frame: MoveProgressFrame): void => {
    const row = db.moveRow(frame.jobId);
    if (
      !row ||
      row.stage !== frame.stage ||
      row.state.targetMachineId !== machineId
    ) {
      return;
    }
    const before = live.get(row.id);
    const now = {
      progress: { bytes: frame.bytes, total: frame.total },
      lfsFile: frame.file,
      keptAt: before?.keptAt ?? 0,
    };
    live.set(row.id, now);
    if (Date.now() - now.keptAt >= PROGRESS_KEPT_EVERY_MS) {
      now.keptAt = Date.now();
      db.updateMove(row.id, {
        state: { ...row.state, progress: now.progress, lfsFile: now.lfsFile },
      });
    }
    publish(true);
  };

  /** A machine registered: the jobs waiting on it go on, and a Cancel it missed reaches it. */
  const machineBack = (machineId: string): void => {
    for (const row of db.moveRowsOn(machineId)) {
      if (row.stage === "cancelled" && row.state.stopOn === machineId) {
        deps.lifetime.fork(
          `move ${row.id} cancel`,
          Effect.tryPromise({
            try: () => deps.call(machineId, CONTROL_MOVE_CANCEL, [row.id]),
            catch: (cause) => new MoveJobFailed({ cause }),
          })
        );
        db.updateMove(row.id, {
          state: { ...row.state, stopOn: undefined },
        });
      } else if (isWorking(row.stage) && machinesFor(row).includes(machineId)) {
        goOn(row.id);
      }
    }
  };

  /**
   * A move whose state, as a hub before migration 0415 stored it, does not
   * read goes no further: the session row it names says so in its error,
   * and stays held (never woken; the person may remove it).
   */
  const unreadRowsSay = (): void => {
    for (const move of db.movesUnread()) {
      db.settleMovingInstance(
        move.targetInstanceId,
        "error",
        spawnWords.form.moveUnread
      );
    }
  };

  /** Lets every settled move go later, by its stage: one whose state does not read too. */
  const forgetSettled = (): void => {
    for (const move of db.movesSettled()) {
      forgetLater(move);
    }
  };

  /**
   * At the hub's start: every job goes on from its record, its session's
   * row held as its stage says (a move begun before rows were held gets its
   * row now), and the settled ones are let go later.
   */
  const resume = (): void => {
    // A kept approval no job waits on any more (the hub stopped between a
    // move's end and its ask's) is settled: never left on a screen with
    // nothing to carry out its answer.
    for (const envelope of deps.asks()) {
      const jobId = envelope.payload.move?.jobId;
      if (jobId === undefined || !envelope.requestId) {
        continue;
      }
      const row = db.moveRow(jobId);
      const waits =
        row?.stage === "approval" &&
        !row.state.approved &&
        row.state.askId === envelope.requestId;
      if (!waits) {
        deps.settle(envelope.requestId, "cancelled");
      }
    }
    unreadRowsSay();
    forgetSettled();
    for (const row of db.moveRows()) {
      if (row.stage === "started" || row.stage === "cancelled") {
        continue;
      }
      holdRow(row);
      followRow(row);
      if (isWorking(row.stage)) {
        goOn(row.id);
      }
    }
  };

  return {
    answer,
    cancel,
    estimate,
    /** A folder on a machine as it stands: there or not, empty or not. */
    folderAt: inspect,
    holds,
    machineBack,
    progress,
    resume,
    retry,
    savedCopyOf,
    start,
    startSaved,
    table,
  };
};
