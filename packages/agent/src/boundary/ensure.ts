/**
 * The door every workspace boundary comes through, and everything that door
 * loops through. In file order:
 *
 * - ensuring one ({@link ensureNow}): started, kept, handed over or replaced;
 * - its hook armed ({@link armHook}): its judge, hook, shims, executor and
 *   doors written in this build's form;
 * - a new generation started ({@link start});
 * - its host or runner and its judge followed, each exit answered
 *   ({@link watchHost}, {@link watchJudge});
 * - the look at the older boundaries, each few seconds while there are any
 *   ({@link lookAtStale}): each handed over, closed, or replaced once idle;
 * - this agent's arming of its workspaces, as the handover decides it, and
 *   {@link ensureBoundary}, the door itself, which waits for that arming.
 *
 * They are one file because they call each other in a loop: ensuring a
 * boundary follows its host, whose exit ensures it again. What calls nothing
 * above it lives in boundary/'s other files, whose imports run one way
 * (Biome's `noImportCycles`).
 *
 * What a boundary is, which all of this keeps true:
 *
 * A delegation workspace's boundary, on the machine that holds it: the one
 * place every shell command of the workspace's work items runs. What a
 * command reads and writes is the workspace's policy (`workspace-policy.ts`),
 * the same one every harness's file tools are judged by, enforced from the
 * one translation of it (`boundary-policy.ts`):
 *
 * - Linux: one @anthropic-ai/sandbox-runtime (srt) sandbox per workspace,
 *   hosted by `boundary-host.ts` in library mode. Inside it a command reads
 *   nothing in the home dir but what the policy reads back, writes only the
 *   clone, its scratch dir, what every workspace shares and, through its
 *   view's overlays, the host stores it reaches (a write anywhere else,
 *   the read-denied home dir, `/tmp` and `/run` among them, fails at once
 *   with EROFS: `srtSettings` in boundary-policy.ts), sees and signals only
 *   the workspace's processes (its own pid namespace), shares no System V or
 *   POSIX IPC with the host (its own IPC namespace), and reaches the
 *   network only through srt's proxy, by way of the srt host's relay, which
 *   presents srt's token for every client (proxy-relay.ts): any public
 *   host, none of the owner's machines. Every host socket is out of sight.
 * - macOS: one `sandbox-exec` runner per workspace, under a Seatbelt profile
 *   written from the same policy: the home dir read-denied but for what the
 *   policy reads back, writes only where it writes. Seatbelt keeps its
 *   signals inside its own sandbox and refuses `launchctl`, and every
 *   process a runner starts answers, wherever it moves, to its workspace's
 *   and its generation's names, by which it is found and ended
 *   (boundary-policy.ts `MEMBERSHIP_PREFIX`, processes.ts `answering`). macOS has no
 *   private pid or port space to give it, and Chromium cannot start inside
 *   srt there until srt can allow it its `mach-register` names (srt #210,
 *   PR #598). `swift`, `xcodebuild` and `log` run through shims that keep them
 *   working inside (shims.ts `writeShims`).
 * - Inside another, on either: a daemon that itself runs in a workspace's
 *   boundary (a scratch fleet's) can put no other inside it. The outer one is
 *   the wall, and the runner is started bare within it, by a keeper that
 *   proves itself in there too (outer.ts; never for a daemon on a host).
 *
 * Both run the same runner (runner.ts `runnerText`), which takes every command of the
 * workspace over a FIFO and runs it inside: one network namespace on Linux,
 * so a dev server one command starts answers the next. Commands go in
 * through one executor, `~/.cawco/workspaces/<id>/exec [--session [--cwd-out
 * FILE] | --claude] COMMAND` (exec.ts `execScript`), that every harness runs its shell commands
 * through: claude by its shell prefix (`CLAUDE_CODE_SHELL_PREFIX`, the
 * workspace's `claude-prefix` script, hook-judge.ts `claudePrefixScript`), which the
 * CLI applies after its permission rules have judged the command as the
 * model wrote it; OpenCode by its plugin's `shell` tool, pi by its bash
 * tool's operations, the hub's commands by `runHubCommand`. A workspace holds no credential of any host: its git reaches
 * its clone's origin, on any host and over any transport, through the git
 * door (hub-git.ts), which signs in on the host with the host's own. Its
 * `gh` reaches GitHub's API through the workspace's GitHub door
 * (github-door.ts), which signs in on the host: no forge's token ever
 * enters a workspace (exec.ts `commandEnv`). The hub lands a workspace's
 * commits through the same door: its `git push` is a command the workspace's
 * agent runs through this executor (`runHubCommand`). `cawco tools` reaches the hub's tools through the
 * workspace's tool door (`tool-door.ts`).
 *
 * sessiond holds the boundary and the workspace's judge, so an agent restart
 * leaves them — and every process in the boundary — running, as it leaves the
 * sessions. One started in another form (another policy, runner, executor or
 * host), or held by a retiring session keeper (a keeper handover left it
 * there, core keepers.ts), is handed over ({@link handOver}): a boundary of
 * this build's form starts beside it on the current keeper, every new command
 * runs in the new one, and the older one runs on, untouched, until nothing
 * runs in it, then closes ({@link closeIdle}). One whose work still runs
 * anything is not handed over until that ends ({@link workLeft}): the new
 * one's pid namespace and network are others, where the delegate's next
 * command would find nothing of what it left running. Every boundary and judge
 * process is found and stopped on whichever keeper holds it. A boundary runs
 * only while something holds it (holding.ts `liveWhy`); one nothing has held for
 * a quiet spell (holding.ts `recentlyHeld`) closes with its judge, its clone and state left as
 * they are, and its next command starts it again (looks.ts `closeQuietly`). A
 * machine that
 * cannot hold a boundary refuses the work: a work item never runs without
 * one.
 *
 * No command holds a key or reaches a key agent: `~/.ssh` is under the
 * home dir's deny, the executor drops every agent socket's variable
 * (`AGENT_SOCKET_ENV`), and no host socket is reachable. A workspace reaches
 * another machine only through CawCo.
 */

import { randomBytes } from "node:crypto";
import { lstat, readdir, readFile, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { atMost } from "@cawco/core/at-most";
import { makeFolder } from "@cawco/core/folders";
import {
  type HandoverCommand,
  type HandoverEvent,
  type HandoverState,
  step as handoverStep,
  initialHandover,
  KEEPERS_ASK_AGAIN_MS,
  type ListedWorkspace,
} from "@cawco/core/handover";
import { outerWorkspace } from "@cawco/core/outer-workspace";
import {
  workspaceClaudeTmpDir,
  workspacePolicyFile,
  workspacesDir,
} from "@cawco/core/paths/workspace";
import { KindedError } from "@cawco/core/relaunch";
import { hostEnvironment } from "@cawco/core/session-env";
import type { ProcSpec } from "@cawco/core/sessiond";
import { listedPid } from "@cawco/core/signal";
import { readRecord } from "@cawco/core/state-file";
import { closedFolderWords } from "@cawco/core/words/closed-folders";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import {
  byWorkspaceIdKind,
  workspaceIdKind,
  workspaceIdKindOf,
} from "@cawco/core/workspace-id";
import { type Policy, resolveReal } from "@cawco/core/workspace-judge";
import { systemProgram } from "@cawco/core/workspace-needs";
import { workspacePolicy } from "@cawco/core/workspace-policy";
import { namedAndMore } from "@cawco/providers/names";
import { Deferred, Effect, Fiber, Schema } from "effect";
import { z } from "zod";
import { ensureGateToken } from "../browser/gate";
import { wholeToGoOn } from "../cut-short";
import { runFork, runPromise } from "../daemon-runtime";
import { isGitDir } from "../git-dir";
import { openGithubDoor } from "../github-door";
import { openGitDoor } from "../hub-git";
import {
  ensureView,
  folderLayerOf,
  layerOf,
  ownFolderSync,
  ownModules,
} from "../layer";
import { watchLockfiles } from "../lockfile-watch";
import { borrowFromPool } from "../object-pool";
import { boundaryProcId, isBoundaryOf } from "../proc-id";
import { within } from "../remove-folder";
import { dropRetiredModules, retireWorkspaceCache } from "../retired-cache";
import type { SessiondClient } from "../sessiond-client";
import { hasLeftDirs, listStandIns, rewriteLeftFiles } from "../stand-ins";
import { openToolDoor } from "../tool-door";
import { keepBorrowedObjects, keepPlaceFolder } from "../workspace-records";
import {
  behindGate,
  decided,
  keepSpills,
  type NarrowCause,
  ownKeeperOwed,
  readDecisions,
  reasonsOf,
  recordDecision,
  viewOfBoundary,
} from "./decisions";
import { execScript, gateOf, ready } from "./exec";
import { attachedIn, commandsNow, inUse, sawHeld } from "./holding";
import {
  bunRuntime,
  claudePrefixScript,
  hookScript,
  socketAddress,
} from "./hook-judge";
import { refuseShortOfWorkspace } from "./host-needs";
import { judgeFor, settling, whileArming } from "./judge-process";
import {
  keeperTakingOver,
  type Narrowed,
  narrowedCause,
  narrowedGenerations,
  supersededPorts,
  tellStopped,
  unknownGrant,
  type WorkProcess,
  workIn,
  workLeft,
} from "./narrowing";
import { nestedSeatbelt, walls } from "./outer";
import { makeDirs, ownInodes } from "./package-managers";
import { type Seen, snapshot } from "./place-guard";
import { formMoveWords, formOf, planOf } from "./plan";
import { policyWritten } from "./policy-news";
import { commandsEnded, drainable, ownWork, type Work } from "./processes";
import { HOST_FILES, HOST_GONE_STATUS } from "./protocol";
import { srtTmpOf } from "./runner";
import { endMembers, sandboxes } from "./sandboxes";
import { moveServers } from "./servers";
import {
  writeGitShim,
  writeGuardedGhConfig,
  writeHostOnlyShims,
  writeShims,
} from "./shims";
import {
  forgetRetiring,
  forgetStale,
  forgetStubbed,
  isStale,
  isStubbed,
  keptRunningOf,
  lookEvery,
  markKeptRunning,
  markRetiring,
  markStale,
  markStubbed,
  noteStubbedCommands,
  retiringNow,
  staleNow,
  stubbedNow,
} from "./staleness";
import {
  addNotice,
  type Boundary,
  claudePrefixOf,
  closeUnderWay,
  fifoOf,
  generationDir,
  gitSystemConfig,
  gitSystemConfigOf,
  type Held,
  heldProc,
  isClosing,
  isStarting,
  makeCommandsDir,
  moveOldNotice,
  procsHeld,
  READY,
  type Retiring,
  readHeld,
  readPlace,
  readRetiring,
  refusal,
  retiringFileOf,
  roOf,
  running,
  scratchOf,
  sessiond,
  startUnderWay,
  stateDir,
  withStart,
  writeWhole,
} from "./state";
import {
  cleanGeneration,
  settleGonePlace,
  stopBoundary,
  stopGeneration,
} from "./stop";
import { readyStores } from "./stores";
import { tell } from "./tell";
import {
  boundaryAlive,
  endKeepingListed,
  keepListed,
  stoppedAsGone,
  unwatchCloneOf,
  watchCloneOf,
} from "./watch";

/**
 * {@link ensureBoundary} with the hook already armed: the start-up rewrite's
 * own hand-over ({@link rearmOne}). A quiet close under way finishes first
 * (looks.ts `closeQuietly`), and this one starts the boundary again. Each ensure
 * is a use: the workspace's quiet time counts from it (holding.ts `liveAt`).
 */
export const ensureNow = (ref: WorkspaceRef): Promise<Boundary> => {
  sawHeld(ref.id, Date.now());
  const pending = startUnderWay(ref.id);
  if (pending) {
    return pending;
  }
  const started = (async () => {
    await closeUnderWay(ref.id);
    return await ensure(ref);
  })();
  return withStart(ref.id, started, started, () => {
    sawHeld(ref.id, Date.now());
  });
};

/**
 * Refuses a boundary for a workspace whose folder is not there to hold
 * (`why`), and closes each of its boundaries still running, on every keeper,
 * with everything in them: nothing runs in a path that is gone, and a
 * handover of one ({@link handOverStale}) or a restart ({@link restartStubbed}) is never tried again. Its records stay for its archive.
 */
export const refuseGone = async (
  ref: WorkspaceRef,
  why = `${ref.path} is not a folder`
): Promise<never> => {
  forgetStale(ref.id);
  forgetStubbed(ref.id);
  forgetRetiring(ref.id);
  const alive = (await procsHeld()).filter(
    (proc) => proc.alive && isBoundaryOf(proc.procId, ref.id)
  );
  await Promise.all(
    alive.map((proc) => proc.client.signal(proc.procId, "SIGKILL"))
  );
  await endMembers(ref.id);
  if (alive.length > 0) {
    console.info(
      `[workspace] ${ref.id}: ${why}, so its boundary ${alive.map((proc) => proc.pid).join(", ")} is closed`
    );
  }
  throw new KindedError("workspace-copy-broken", refusal(ref.id, why).message);
};

/**
 * The folder a boundary holds, ready for it: a place, whatever folder it is
 * over, which stays as the person keeps it, with its folder recorded as one a
 * sandbox writes ({@link keepPlaceFolder}) and what its repository borrows
 * recorded at its first hold ({@link keepBorrowedObjects}); a design folder
 * (core workspace-id.ts `design`), the folder the hub keeps for a design
 * artifact, which its stage runs over as it is, recorded by its tree
 * (stage-design.ts `keepDesign`) and no layer of anything; or a delegate's layer of its
 * folder (layer.ts): a folder there, and on Linux its view running, which
 * the srt host then enters (decisions.ts `viewOfBoundary`); a stage clone's
 * or pin's copy of a folder in no repository is a folder layer of the clone
 * form (layer.ts `layerOf`), a folder there and no more. A delegate's copy that
 * held a repository and whose `.git` is no repository any more (a deleted
 * clone a sandbox refilled with stand-ins, `stand-ins.ts`) has no boundary:
 * one would stand in there again; retirement takes it away. One that is not
 * there is refused, and its boundaries closed ({@link refuseGone}).
 */
const placeReady = async (ref: WorkspaceRef): Promise<void> => {
  const place = await stat(ref.path).catch(() => undefined);
  if (!place?.isDirectory()) {
    await refuseGone(ref);
    return;
  }
  switch (workspaceIdKind(ref.id)) {
    case "place":
      await keepPlaceFolder(ref);
      await keepBorrowedObjects(ref);
      return;
    case "design":
      return;
    case "clone":
      break;
  }
  const layer = await layerOf(ref.id, ref.path);
  if (!layer) {
    await refuseGone(ref, `${ref.path} holds no layer of a folder`);
    return;
  }
  if (layer.form === "overlay") {
    await ensureView(ref.id, layer);
    await wholeToGoOn(ref.id, layer);
    return;
  }
  const git = await lstat(join(ref.path, ".git")).catch(() => undefined);
  if (
    layer.kind === "repo" &&
    !(git && (await isGitDir(join(ref.path, ".git"))))
  ) {
    await refuseGone(
      ref,
      `${ref.path} is not a git clone any more: its .git is no repository`
    );
  }
  if (layer.modules === "linked") {
    ownModules(ref.id).catch((error: unknown) =>
      console.warn(
        `[workspace] ${ref.id}: its own clone of node_modules was not made, so it reads its folder's through the link: ${error instanceof Error ? error.message : String(error)}`
      )
    );
  }
};

/** What is closed in a workspace over the person's home, or over a folder that holds it, said with its first command: the system refuses a command in its own words alone. */
const sayClosed = async ({ id, path }: WorkspaceRef): Promise<void> => {
  const delegate = workspaceIdKind(id) === "clone";
  // A macOS copy lies elsewhere than the folder it is of.
  const of = delegate ? (await layerOf(id, path))?.folder : undefined;
  if (within(resolveReal(homedir()), resolveReal(of || path))) {
    await tell(id, closedFolderWords.notice(delegate));
  }
};

const ensure = async (ref: WorkspaceRef): Promise<Boundary> => {
  if (process.platform !== "linux" && process.platform !== "darwin") {
    throw refusal(
      ref.id,
      `workspace boundaries run on Linux and macOS, and this machine runs ${process.platform}`
    );
  }
  // Its walls; a workspace's checkout is refused before it is cut
  // (workspace.ts), and a stage before anything of it is made (stage.ts).
  await refuseShortOfWorkspace(
    byWorkspaceIdKind(ref.id, {
      clone: "delegate",
      design: "preview",
      place: "preview",
    }),
    "walls"
  );
  const nested = walls() === "seatbelt" ? nestedSeatbelt() : undefined;
  if (nested) {
    throw refusal(ref.id, nested);
  }
  await placeReady(ref);
  // Its door to the project's browser (browser/gate.ts), minted once and
  // kept in its state dir for the workspace's life.
  await ensureGateToken(ref.id);
  // Its scratch dir, one that stood before included: opened here for a
  // boundary already running as for one about to start (folders.ts).
  await makeFolder(scratchOf(ref.id));
  // Asked before the keeper is: the endpoint only ever moves on to this
  // build's keeper, so a keeper dialled after "not owed" is this build's.
  const owed = await ownKeeperOwed();
  const client = await sessiond();
  const held = await readHeld(ref.id);
  const holder = held ? await running(ref.id, held) : undefined;
  if (!(held && holder)) {
    await stopUnvouched(ref.id, held);
    // A cold start, before its first sandbox: a clone that holds objects
    // its origin's pool has lets them go and borrows them (object-pool.ts),
    // while nothing of it runs. A retiring boundary still alive leaves it
    // for the next.
    if (!(await boundaryAlive(ref.id))) {
      await borrowFromPool(ref);
    }
    if (!held) {
      await sayClosed(ref);
    }
    return start(client, ref);
  }
  // Access is never kept past its removal: a generation that grants what the
  // workspace's policy no longer does is stopped now with what runs in it,
  // said to the delegate, whatever runs there or whichever keeper is owed
  // the endpoint ({@link replaceNarrowed}).
  const policy = await workspacePolicy(ref);
  const narrowed = await narrowedGenerations(ref, held, policy);
  if (narrowed) {
    const runs = await replaceNarrowed(
      client,
      ref,
      held,
      narrowed,
      owed,
      "use"
    );
    if (narrowed.current.length > 0) {
      return runs;
    }
  }
  // One of an older form, one a retiring keeper holds, or one whose grant
  // this build cannot compare with its policy (narrowing.ts `compareGrant`) is
  // handed over to one of this build's form on the current keeper, as soon
  // as nothing runs in it.
  const unknown = await unknownGrant(ref, held, policy);
  if (unknown && saidUnknown.get(ref.id) !== held.pid) {
    saidUnknown.set(ref.id, held.pid);
    console.info(
      `[workspace] ${ref.id}: its boundary ${held.pid}'s grant cannot be compared with this build's policy (${unknown}), so it is not stopped as narrowed: it is kept as it is while its work runs, and handed over once that ends`
    );
  }
  if (
    unknown ||
    held.form !== (await formOf(ref)) ||
    holder.epoch !== client.epoch
  ) {
    return replaceOlder(client, ref, held, owed, unknown);
  }
  forgetStale(ref.id);
  // Written again each time: one an earlier agent started may have no hook
  // yet, or one that reaches cawco another way.
  return armHook(ref.id, held);
};

const replaceOlder = async (
  client: SessiondClient,
  ref: WorkspaceRef,
  held: Held,
  owed: boolean,
  grant: string | undefined
): Promise<Boundary> => {
  if (owed) {
    // The keeper the endpoint names now retires as soon as this build's
    // takes the endpoint: the boundary runs on as it is, armed, and is
    // handed over once, at the first look after this build's keeper is
    // the machine's ({@link handOverStale}).
    if (!isStale(ref.id)) {
      console.info(
        `[workspace] ${ref.id}: its boundary ${held.pid} (form ${held.form ?? "none"}) is handed over once this build's session keeper is the machine's`
      );
      await recordDecision(ref.id, {
        ...decided(held),
        decision: "kept",
        reasons: reasonsOf({ grant: grant ?? null, keeperOwed: true }),
        to: null,
      });
    }
    replaceSoon(ref);
    return armHook(ref.id, held);
  }
  if (process.platform === "linux" && (await hasLeftDirs(ref.path))) {
    // A boundary started beside it would bind the same mount point and
    // keep it; this one is replaced whole once nothing runs in it.
    forgetStale(ref.id);
    if (!isStubbed(ref.id)) {
      await recordDecision(ref.id, {
        ...decided(held),
        decision: "kept",
        reasons: reasonsOf({ grant: grant ?? null, leftDirs: true }),
        to: null,
      });
    }
    restartWhenIdle(ref);
    return armHook(ref.id, held);
  }
  // Every command after a handover runs in the new sandbox: its own pid
  // namespace, where nothing the work left running in this one can be seen
  // or signalled, and its own network, where nothing listens. A dev server
  // answered its previews but never its own next curl (5be5bfbb, 2026-10-15:
  // its server on 5222 "gone" at each turn after a handover), and a `setsid
  // nohup` loop was "gone" at the next turn (9b87c52b, 2026-10-19). So a
  // boundary whose work runs anything is kept as it is, armed, and handed
  // over at the first look after the last of it ends ({@link
  // handOverStale}); one nothing holds closes once quiet ({@link
  // sweepQuiet}), with what runs in it, and its next start is of this form.
  // Whether it is idle is read again behind the gate, and the handover
  // follows under the same gate ({@link handOverWhenIdle}): read with the
  // gate down, a command could start between an idle reading and the
  // handover (nightly f4b526231, 2026-10-21: twice an idle look, then "kept
  // as it is while its work runs a command (executor 6824)").
  const found = await workLeft(ref.id, held);
  const tried =
    found && ownWork(found)
      ? { kept: found }
      : await handOverWhenIdle(client, ref, held, grant);
  if ("fresh" in tried) {
    forgetStale(ref.id);
    return tried.fresh;
  }
  const work = tried.kept;
  replaceSoon(ref);
  if (keptRunningOf(ref.id)?.said !== work.words) {
    console.info(
      `[workspace] ${ref.id}: its boundary ${held.pid} (form ${held.form ?? "none"}) is kept as it is while its work ${work.words}, and handed over once that ends${await formMoveWords(ref, held)}`
    );
    await recordDecision(ref.id, {
      ...decided(held),
      decision: "kept",
      reasons: reasonsOf({
        commands: work.commands,
        grant: grant ?? null,
        listening: work.ports,
        processes: work.processes,
      }),
      to: null,
    });
  }
  markKeptRunning(ref.id, { said: work.words, commands: work.commands });
  return armHook(ref.id, held);
};

/**
 * Stops what this machine can no longer vouch for before a boundary starts,
 * never joining it: the boundary `held` names, which is no longer running as
 * it was started, and any other boundary process of the workspace that no
 * record names, on every keeper, each with everything it started. An older
 * boundary still running beside it is left alone, with everything in it
 * ({@link handOver}).
 */
const stopUnvouched = async (
  id: string,
  held: Held | undefined
): Promise<void> => {
  const older = await readRetiring(id);
  const kept = new Set(older.map((old) => boundaryProcId(id, old.gen)));
  const recorded = held && (await heldProc(boundaryProcId(id, held.gen)));
  if (held) {
    await stopBoundary(id, held);
    await cleanGeneration(id, held);
  }
  const unrecorded = (await procsHeld()).filter(
    (proc) =>
      proc.alive && isBoundaryOf(proc.procId, id) && !kept.has(proc.procId)
  );
  await Promise.all(
    unrecorded.map((proc) => proc.client.signal(proc.procId, "SIGKILL"))
  );
  const ended = [
    ...(recorded
      ? [
          `${recorded.procId} (pid ${recorded.pid}, its record naming pid ${held?.pid})`,
        ]
      : []),
    ...unrecorded.map((proc) => `${proc.procId} (pid ${proc.pid}, no record)`),
  ];
  if (ended.length > 0) {
    console.info(
      `[workspace] ${id}: before a boundary starts, what it cannot vouch for is killed: ${ended.join(", ")}`
    );
  }
  await endMembers(
    id,
    older.map((old) => old.gen)
  );
};

/**
 * Hands workspace `ref`'s boundary `held`, of an older form or on a retiring
 * keeper, over to one of this build's form ({@link handOver}) if nothing runs
 * in it, decided and done behind one gate ({@link behindGate}): its work is
 * read once with the gate up ({@link workLeft}), and with none left it is
 * handed over under the same gate, so no command starts in it between that
 * reading and the handover; each command that arrived meanwhile waits at the
 * gate and runs through the new one. Answers the new boundary, or the work
 * that keeps this one: a command running, a listener, a process a command
 * left. The agent's own servers keep nothing: they start again in the new
 * one (servers.ts `moveServers`), and the older one closes once they have
 * left it ({@link closeIdle}). `grant` is why its grant is not comparable, if
 * that is why.
 */
const handOverWhenIdle = (
  client: SessiondClient,
  ref: WorkspaceRef,
  held: Held,
  grant: string | undefined
): Promise<{ readonly fresh: Boundary } | { readonly kept: Work }> =>
  replacedWhenIdle(ref, held, async (servers) => {
    const fresh = await handOver(client, ref, held, grant);
    moveServers(servers);
    return fresh;
  });

/**
 * Behind workspace `ref`'s gate ({@link behindGate}), boundary `held`'s work
 * read once ({@link workLeft}), and with none of its own left the boundary
 * replaced (`replace`), handed the agent's servers that run in it to move
 * (servers.ts `moveServers`): they keep nothing as it is. Answers the new
 * boundary, or the work that keeps this one.
 */
const replacedWhenIdle = (
  ref: WorkspaceRef,
  held: Held,
  replace: (servers: readonly number[]) => Promise<Boundary>
): Promise<{ readonly fresh: Boundary } | { readonly kept: Work }> =>
  behindGate(ref.id, async () => {
    const work = await workLeft(ref.id, held);
    if (work && ownWork(work)) {
      return { kept: work };
    }
    return { fresh: await replace(work?.servers ?? []) };
  });

/**
 * Stops every generation of workspace `ref` whose access the workspace's
 * policy has narrowed since it started (`narrowed`, narrowing.ts `narrowing`), now,
 * as {@link restartIfIdle} stops one: the gate goes up, each is stopped with
 * everything in it, and, when the current one `held` was, a boundary of the
 * policy as it stands starts, on the keeper taking over when one is owed the
 * endpoint ({@link keeperTakingOver}). What their work still ran is said,
 * each process by its command and the pid its commands saw: in the agent's
 * log, and as a line the delegate's next command shows (state.ts `noticeOf`),
 * so it can start it again. Nothing it ran is lost silently, and no access
 * outlives its removal. Said in the log and recorded ({@link
 * recordDecision}) with `cause`, what looked. Answers the boundary that runs.
 */
export const replaceNarrowed = async (
  client: SessiondClient,
  ref: WorkspaceRef,
  held: Held,
  narrowed: Narrowed,
  owed: boolean,
  cause: NarrowCause
): Promise<Boundary> =>
  behindGate(ref.id, async () => {
    const stopping: Held[] = [
      ...(narrowed.current.length > 0 ? [held] : []),
      ...narrowed.older.map((one) => one.boundary),
    ];
    const why = [
      ...new Set([
        ...narrowed.current,
        ...narrowed.older.flatMap((one) => one.why),
      ]),
    ];
    const stopped: WorkProcess[] = [];
    for (const boundary of stopping) {
      stopped.push(...(await workIn(ref.id, boundary)));
      const stuck = await stopGeneration(ref.id, boundary);
      if (stuck) {
        throw new Error(stuck);
      }
      await rm(retiringFileOf(ref.id, boundary), { force: true });
    }
    const runs =
      narrowed.current.length > 0
        ? await (async () => {
            forgetStale(ref.id);
            return start(await keeperTakingOver(client, owed), ref);
          })()
        : await armHook(ref.id, held);
    const line = await tellStopped(ref.id, narrowedCause(why), stopped);
    console.info(
      `[workspace] ${ref.id}: its boundary ${stopping.map((one) => one.pid).join(", ")} (form ${held.form ?? "none"}) is stopped now, as its access narrowed, and ${runs.pid} runs: ${line ?? `nothing ran in it (${namedAndMore(why)})`}`
    );
    await recordDecision(ref.id, {
      cause,
      decision: "narrowed-stopped",
      narrowed: why,
      runs: decided(runs),
      stopped: stopping.map(decided),
      work: stopped.map((one) => one.pid),
    });
    return runs;
  });

/**
 * Hands workspace `ref`'s boundary `old`, of an older form, over to a new
 * one of this build's form, started beside it, behind the gate its caller
 * holds ({@link handOverWhenIdle}): an executor on its way in waits and then
 * runs through the new one. The older one is recorded before the new one
 * replaces its record, so no agent loses it, and runs on untouched with every
 * process in it; it closes once nothing runs in it ({@link closeIdle}). Said
 * in the log and recorded ({@link recordDecision}), with `grant`, why its
 * grant was not comparable, if that is why.
 */
const handOver = async (
  client: SessiondClient,
  ref: WorkspaceRef,
  old: Held,
  grant: string | undefined
): Promise<Boundary> => {
  const record = retiringFileOf(ref.id, old);
  const kept: Retiring = old;
  const moved = await formMoveWords(ref, old);
  await writeWhole(record, `${JSON.stringify(kept)}\n`, 0o644);
  const fresh = await start(client, ref).catch(async (error: unknown) => {
    await rm(record, { force: true });
    throw error;
  });
  console.info(
    `[workspace] ${ref.id}: its boundary ${old.pid} (form ${old.form ?? "none"}) is handed over to ${fresh.pid}; it closes once nothing runs in it${moved}`
  );
  await recordDecision(ref.id, {
    ...decided(old),
    decision: "handed-over",
    reasons: reasonsOf({ grant: grant ?? null }),
    to: decided(fresh),
  });
  closeWhenIdle(ref.id);
  return fresh;
};

/** The boundary each workspace's unknown grant was last said for ({@link ensure}): said once per boundary. */
const saidUnknown = new Map<string, number>();

/* ------------------------------------------------------------ */
/* A workspace's hook armed                                     */
/* ------------------------------------------------------------ */

/**
 * Starts the workspace's judge in this build's form and writes its hook for
 * `held` to ask it, its executor in this build's form for the boundary `held`
 * names, and the record of them, and serves its tool door. An executor only
 * hands commands in, so it is current from the next command on, whatever form
 * the boundary is. A running CLI reads its hook at every call, so it asks
 * the new judge from the next call on. On macOS also its shims. The
 * workspace's policy is written again too, as this machine stands now
 * (`workspacePolicy`): every harness reads it at each file tool call, so a
 * store, toolchain or account added since is in it from the next call on.
 */
export const armHook = (
  id: string,
  held: Omit<Held, "claudeTmp" | "hook" | "policy" | "prefix">
): Promise<Held> => whileArming(id, () => armHookNow(id, held));

/** Workspace `id`'s policy file's words: `policy` with its folder's layer, for every harness and judge that reads it. */
const policyText = async (id: string, policy: Policy): Promise<string> =>
  `${JSON.stringify(
    { ...policy, folder: await folderLayerOf(id) } satisfies Policy,
    null,
    2
  )}\n`;

/** Writes workspace `id`'s policy file as `text`, and says so to every session that is handed it (policy-news.ts). */
const writePolicy = async (id: string, text: string): Promise<void> => {
  const file = workspacePolicyFile(id);
  await writeWhole(file, text, 0o644);
  policyWritten(file);
};

/**
 * Workspace `id`'s policy file brought to `policy`, what the workspace may
 * read and write now, when it says anything else; whether it did. Left while
 * its hook is being armed, which writes the file as it stands then.
 */
export const bringPolicy = async (
  id: string,
  policy: Policy
): Promise<boolean> => {
  const [text, kept] = await Promise.all([
    policyText(id, policy),
    readFile(workspacePolicyFile(id), "utf8").catch(() => undefined),
  ]);
  if (text === kept || settling(id)) {
    return false;
  }
  await writePolicy(id, text);
  return true;
};

/** {@link armHook}'s writes and starts, counted as judge-process.ts `arming`. */
const armHookNow = async (
  id: string,
  held: Omit<Held, "claudeTmp" | "hook" | "policy" | "prefix">
): Promise<Held> => {
  const hook = join(stateDir(id), "hook");
  const prefix = claudePrefixOf(id);
  const policy = workspacePolicyFile(id);
  // The CLI makes its own `claude-<uid>` in it, 0700, and refuses a root it
  // does not own; inside the boundary it is read only, as the rest of `ro`.
  const claudeTmp = workspaceClaudeTmpDir(id);
  await makeFolder(claudeTmp, { mode: 0o700 });
  await writePolicy(
    id,
    await policyText(id, await workspacePolicy({ id, path: held.path }))
  );
  const { procId, socket } = await judgeFor(id, held, hook, policy);
  await watchJudge(id, procId);
  const judge = { socket, address: await socketAddress(id, socket) };
  await writeWhole(hook, hookScript(id, hook, judge), 0o755);
  const runtime = await bunRuntime(id);
  if (process.platform === "darwin") {
    await writeShims(id, runtime);
  }
  await writeGuardedGhConfig(id);
  await writeWhole(gitSystemConfigOf(id), gitSystemConfig(id), 0o644);
  await writeGitShim(id, held.path);
  await writeHostOnlyShims(id);
  // The copy of gh's token an earlier build's executor kept beside the
  // workspace: nothing reads it now, and a token is kept nowhere it is not used.
  await rm(join(stateDir(id), "gh-token"), { force: true });
  // The repository rule an earlier build wrote for the workspace's doors:
  // nothing reads it now.
  await rm(join(roOf(id), "upstream.json"), { force: true });
  // There before any command of it runs, one an earlier build cut included.
  await makeCommandsDir(id);
  await moveOldNotice(id);
  // Its host's pid as the keeper listed it at its start, and matched to
  // the keeper's list again before any boundary on record is armed.
  await writeWhole(
    held.exec,
    execScript(id, { ...held, pid: listedPid(held.pid) }),
    0o755
  );
  await writeWhole(prefix, claudePrefixScript(id, held.exec), 0o755);
  await openToolDoor(id);
  await openGitDoor({ id, path: held.path });
  await openGithubDoor({ id, path: held.path });
  await watchHost(id, held);
  const armed: Held = { ...held, claudeTmp, hook, policy, prefix };
  await writeWhole(
    join(stateDir(id), "boundary.json"),
    `${JSON.stringify(armed)}\n`,
    0o644
  );
  return armed;
};

/* ------------------------------------------------------------ */
/* A boundary of a new generation                               */
/* ------------------------------------------------------------ */

/**
 * Starts a boundary of a new generation for the workspace under sessiond and
 * writes its executor, which then runs every command through it. One that
 * fails to start is stopped and its files go, so a start tried again leaves
 * nothing of the last behind.
 */
export const start = async (
  client: SessiondClient,
  ref: WorkspaceRef
): Promise<Held> => {
  const gen = randomBytes(4).toString("hex");
  // The host's stores it reaches, laid over (Linux) or cloned (macOS),
  // before its package managers' configs name them and its plan reads them.
  await readyStores(ref);
  // Its lockfiles watched from here on, each change filling the host's
  // stores (lockfile-watch.ts).
  watchLockfiles(ref);
  await makeDirs(ref);
  await makeFolder(join(stateDir(ref.id), "boundaries"));
  // Its generation's dir is made here and nowhere else, and only by this
  // start: one already there is another start's, whose files this one
  // neither uses nor cleans away as it fails.
  const made = await makeFolder(generationDir(ref.id, gen), {
    exclusive: true,
  }).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "EEXIST") {
        return false;
      }
      throw error;
    }
  );
  if (!made) {
    throw refusal(
      ref.id,
      `its boundary generation ${gen} is already another start's`
    );
  }
  try {
    return await launch(client, ref, gen);
  } catch (error) {
    await stopBoundary(ref.id, { gen });
    await cleanGeneration(ref.id, { gen });
    throw error;
  }
};

/** A boundary's own process started on `client`'s keeper: with walls of its own, or, inside another boundary (outer.ts), by a keeper that is itself inside that one. */
const startRunner = (
  client: SessiondClient,
  procId: string,
  spec: ProcSpec
): Promise<void> => {
  const outer = walls() === "outer" ? outerWorkspace() : undefined;
  return outer
    ? client.spawnWithin(outer, procId, spec)
    : client.spawnProc(procId, spec);
};

/** {@link start}'s generation `gen`, from its files to its record. */
const launch = async (
  client: SessiondClient,
  ref: WorkspaceRef,
  gen: string
): Promise<Held> => {
  // Linux's own sandbox, whose srt host this start makes ready for.
  const bwrap = walls() === "bwrap";
  // A place is a person's own folder, and so is the folder a Linux view
  // overlays (layer.ts): nothing of the boundary's is written into it from
  // here (no copied inodes, no stand-ins, no exclude lines). The srt host
  // makes the view's stand-ins inside it, into its upper.
  const own =
    workspaceIdKind(ref.id) === "clone" && ownFolderSync(ref.id, ref.path);
  const procId = boundaryProcId(ref.id, gen);
  // Only with no sandbox of the workspace running: a handover starts this
  // one beside an older one whose work runs on in the same clone.
  const alone = own && (await sandboxes(ref.id)).length === 0;
  if (alone && (await dropRetiredModules(ref.path))) {
    await addNotice(
      ref.id,
      `cawco: this workspace's node_modules linked into the package cache workspaces shared before, which is gone, so it was removed: install again, and the install links from the host's own stores.\n`
    );
  }
  if (bwrap) {
    const split = alone ? await ownInodes(ref.path) : 0;
    if (split > 0) {
      console.info(
        `[workspace] ${ref.id}: ${split} file(s) in its clone shared an inode with a file outside it, and each now has its own`
      );
    }
    const srtTmp = srtTmpOf(ref.id, gen);
    await rm(srtTmp, { recursive: true, force: true });
    await makeFolder(srtTmp, { mode: 0o700 });
  }
  // Linux: the host makes each missing deny path in a clone before the
  // sandbox starts.
  if (own) {
    await listStandIns(ref, bwrap);
  }
  // Every spill folder its policy binds is there as srt and bwrap look.
  await keepSpills(ref.id);
  const plan = await planOf(ref, gen);
  for (const [path, content, mode] of plan.files) {
    await writeWhole(path, content, mode ?? 0o644);
  }
  const fifo = fifoOf(ref.id, gen);
  const made = await Bun.$`${systemProgram("mkfifo")} ${fifo}`
    .env(hostEnvironment())
    .quiet()
    .nothrow();
  if (made.exitCode !== 0) {
    throw refusal(ref.id, `mkfifo failed: ${made.stderr.toString().trim()}`);
  }
  await startRunner(client, procId, {
    ...(await viewOfBoundary(ref, plan.spec)),
    workspace: true,
  });
  const readyAt = await ready(client, procId, READY, "the boundary").catch(
    (error: Error) => {
      throw refusal(ref.id, error.message);
    }
  );
  const proc = (await client.list()).procs.find(
    (candidate) => candidate.procId === procId
  );
  if (!proc?.alive) {
    throw refusal(ref.id, "the boundary exited right after it started");
  }
  // The host names its sandbox before it passes the ready line on.
  if (bwrap && !(await readPlace(ref.id, gen))) {
    throw refusal(
      ref.id,
      "its sandbox's processes could not be found as it started"
    );
  }
  const held: Omit<Held, "claudeTmp" | "hook" | "policy" | "prefix"> = {
    exec: join(stateDir(ref.id), "exec"),
    gen,
    pid: proc.pid,
    scratch: scratchOf(ref.id),
    path: ref.path,
    form: plan.form,
    parts: plan.parts,
  };
  if (bwrap && own && (await hasLeftDirs(ref.path))) {
    // Its host left a mount point where a dir stands in: an older boundary
    // beside it held one there (staleness.ts `stubbed`).
    restartWhenIdle(ref);
  }
  // The package cache workspaces shared before goes once no boundary of an
  // older build binds it.
  retireWorkspaceCache().catch((error: unknown) =>
    console.warn(
      `[workspace] the package cache workspaces shared before could not be removed: ${error instanceof Error ? error.message : String(error)}`
    )
  );
  // Followed from its ready line on, before armHook would follow it from now.
  await watchHost(ref.id, held, readyAt);
  // armHook writes the executor.
  return armHook(ref.id, held);
};

/* ------------------------------------------------------------ */
/* A boundary's host and a workspace's judge, followed          */
/* ------------------------------------------------------------ */

/** Each boundary's srt host or Seatbelt runner followed ({@link watchHost}), by its proc id, with the connection it is followed on. */
const watchedHosts = new Map<string, SessiondClient>();

/** One restart in a host's record (protocol.ts `HOST_FILES.restarts`): when the host did it by its own clock, the init of the sandbox it stopped and the path that changed. */
const HostRestart = z.object({
  at: z.number(),
  inner: z.unknown().optional(),
  path: z.unknown().optional(),
});

/**
 * Records each restart of generation `held`'s sandbox its srt host recorded
 * (protocol.ts `HOST_FILES.restarts`) that workspace `id`'s decisions do not hold
 * yet, as a `host-restarted` decision (decisions.ts `BoundaryDecision`).
 */
const recordHostRestarts = async (
  id: string,
  held: Pick<Held, "form" | "gen" | "pid">
): Promise<void> => {
  const text = await readFile(
    join(generationDir(id, held.gen), HOST_FILES.restarts),
    "utf8"
  ).catch(() => "[]");
  let restarts: unknown;
  try {
    restarts = JSON.parse(text);
  } catch {
    return;
  }
  if (!Array.isArray(restarts)) {
    return;
  }
  const known = new Set(
    (await readDecisions(id)).flatMap((one) =>
      one.decision === "host-restarted" && one.gen === held.gen
        ? [one.hostAt]
        : []
    )
  );
  for (const entry of restarts) {
    const one = HostRestart.safeParse(entry);
    if (!one.success || known.has(one.data.at)) {
      continue;
    }
    const { at, inner, path } = one.data;
    known.add(at);
    await recordDecision(id, {
      ...decided(held),
      decision: "host-restarted",
      hostAt: at,
      inner: typeof inner === "number" ? inner : null,
      path: typeof path === "string" ? path : "",
    });
  }
};

/** How soon after one unasked start a second is not made ({@link restartUnasked}). Ours: a minute is longer than any start, and short enough that a later crash is started again. */
const UNASKED_RESTART_MS = 60_000;

/** When each workspace's boundary was last started again unasked ({@link restartUnasked}). */
const unaskedAt = new Map<string, number>();

/**
 * Follows workspace `id`'s boundary `held`, its srt host on Linux and its
 * Seatbelt runner on macOS, on whichever keeper holds it. Says in the
 * agent's log each line it says after it is ready: on Linux above all a
 * sandbox the host starts again because a guarded path changed on the host,
 * which ends everything in the workspace (`boundary-host.ts`). Its stderr
 * the keeper drains unread, so these lines are the one record of it.
 * From `afterSeq` (its ready line, so nothing is missed between the start and
 * this), or from now for a boundary an earlier agent started. A watch lives
 * on its keeper connection, so a new connection watches again. A host that
 * exits unasked has its boundary started again ({@link restartUnasked}).
 */
const watchHost = async (
  id: string,
  held: Pick<Held, "gen" | "path" | "pid">,
  afterSeq?: number
): Promise<void> => {
  const procId = boundaryProcId(id, held.gen);
  const proc = await heldProc(procId);
  if (!proc || watchedHosts.get(procId) === proc.client) {
    return;
  }
  const { client } = proc;
  watchedHosts.set(procId, client);
  watchCloneOf(id, held);
  keepListed(id, held);
  let stop = (): void => undefined;
  stop = client.subscribe(
    procId,
    {
      line: (event) => {
        const text = event.data.trim();
        if (text && text !== READY) {
          console.info(
            `[workspace] ${id}: its boundary ${held.pid} says: ${text}`
          );
          // Each restart the host says it records first (its `restarts`
          // file); the agent's record of it follows, from that record.
          recordHostRestarts(id, held).catch((error: unknown) => {
            console.warn(
              `[workspace] ${id}: its boundary ${held.pid}'s restarts could not be recorded: ${error instanceof Error ? error.message : String(error)}`
            );
          });
        }
      },
      exit: (exitCode, signal, pid) => {
        // Whatever ended it, the agent's own close or the host's own exit
        // (its sandbox ended, an OOM kill): the one record of the latter.
        console.info(
          `[workspace] ${id}: its boundary ${held.pid} (${procId}) exited, ${signal ? `killed by ${signal}` : `status ${exitCode ?? "unknown"}`}`
        );
        if (watchedHosts.get(procId) === client) {
          watchedHosts.delete(procId);
        }
        stop();
        unwatchCloneOf(procId);
        endKeepingListed(procId);
        client.release(procId, pid);
        // A macOS boundary the agent stopped as its folder went exits as the
        // host's gone exit does ({@link watchCloneOf}).
        if (exitCode === HOST_GONE_STATUS || stoppedAsGone(procId)) {
          // Its folder is gone: no start would hold it ({@link placeReady}).
          settleGonePlace({ id, path: held.path }).catch((error: unknown) => {
            console.warn(
              `[workspace] ${id}: its boundary ${held.pid} closed as its folder ${held.path} went, and the place could not be settled: ${error instanceof Error ? error.message : String(error)}`
            );
          });
          return;
        }
        restartUnasked(id, held).catch((error: unknown) => {
          console.warn(
            `[workspace] ${id}: its boundary ${held.pid} ended unasked and could not be started again: ${error instanceof Error ? error.message : String(error)}`
          );
        });
      },
    },
    afterSeq
  );
};

/**
 * A BOUNDARY THAT ENDS UNASKED IS STARTED AGAIN WHILE ITS RECORD STANDS, on
 * Linux and macOS alike. Its srt host or Seatbelt runner exited, and nothing
 * of the agent's ended it: no close or start of
 * the workspace's is under way (state.ts `closing`, state.ts `starting`), and its
 * record (`boundary.json`) still names this generation, which every close
 * takes away and every replacement names anew. Its sessions' commands would
 * otherwise each be refused until the workspace's next session
 * (exec.ts `stoppedLine`): a sandbox that ended (its runner gone, an OOM
 * kill), its host or runner signalled, its host's own close. The start
 * stops what the generation before left (on macOS, what answers to its
 * name, which outlives its runner there: {@link stopUnvouched}). The
 * executor waits for the new one (exec.ts `execScript`). A clone gone is refused at the start, as
 * any start refuses it. One that ends unasked again within {@link
 * UNASKED_RESTART_MS} of its last such start is left down, said: a sandbox
 * that cannot stay up is not started in a loop, and the workspace's next
 * session starts it.
 */
const restartUnasked = async (
  id: string,
  held: Pick<Held, "gen" | "path" | "pid">
): Promise<void> => {
  if (isClosing(id) || isStarting(id)) {
    return;
  }
  const now = await readHeld(id).catch(() => undefined);
  if (now?.gen !== held.gen) {
    return;
  }
  const last = unaskedAt.get(id);
  if (last !== undefined && Date.now() - last < UNASKED_RESTART_MS) {
    console.warn(
      `[workspace] ${id}: its boundary ${held.pid} ended unasked again within ${UNASKED_RESTART_MS / 1000}s of being started again, so it is left down; the workspace's next session starts it`
    );
    await recordDecision(id, {
      ...decided({ form: now?.form, gen: held.gen, pid: held.pid }),
      decision: "left-down",
    });
    return;
  }
  unaskedAt.set(id, Date.now());
  console.info(
    `[workspace] ${id}: its boundary ${held.pid} ended unasked while its record stands, so it starts again`
  );
  const fresh = await ensureBoundary({ id, path: held.path });
  console.info(
    `[workspace] ${id}: its boundary ${held.pid} is started again as ${fresh.pid}`
  );
  const record = await readHeld(id).catch(() => undefined);
  await recordDecision(id, {
    ...decided({ form: now?.form, gen: held.gen, pid: held.pid }),
    decision: "restarted-unasked",
    to: decided({
      form: record?.form,
      gen: record?.gen ?? "",
      pid: fresh.pid,
    }),
  });
};

/** The judges whose exit this agent watches, by their sessiond id, each with the connection it watches on. */
const watchedJudges = new Map<string, SessiondClient>();

/**
 * Starts the workspace's judge again when it exits while the workspace is
 * still held, by arming its hook again ({@link armHook}): a crashed judge
 * would refuse every call. One that left because a newer judge took over, or
 * the workspace closed, finds the current one running, or no workspace. A
 * watch lives on its sessiond connection, so a new connection watches again.
 */
const watchJudge = async (id: string, procId: string): Promise<void> => {
  const client = await sessiond();
  if (watchedJudges.get(procId) === client) {
    return;
  }
  watchedJudges.set(procId, client);
  let stop = (): void => undefined;
  stop = client.subscribe(procId, {
    line: () => undefined,
    exit: (code, signal, pid) => {
      watchedJudges.delete(procId);
      stop();
      client.release(procId, pid);
      // Counted as arming from its exit until it is started again, as the
      // handover decides ({@link armStep}).
      whileArming(id, async () => {
        const held = await readHeld(id);
        if (held) {
          console.warn(
            `[workspace] ${id}: its judge ${procId} exited (${signal ?? `code ${code}`}); arming its hook again`
          );
        }
        armStep({ kind: "judge-exit", id, held: held !== undefined });
        await rearming.get(id);
      }).catch((error: unknown) => {
        console.warn(
          `[workspace] ${id}: its judge could not be started again: ${error instanceof Error ? error.message : String(error)}`
        );
      });
    },
  });
};

/* ------------------------------------------------------------ */
/* The look at the older boundaries                             */
/* ------------------------------------------------------------ */

/** Replaces workspace `ref`'s boundary once nothing runs in it (staleness.ts `stubbed`). */
const restartWhenIdle = (ref: WorkspaceRef): void => {
  markStubbed(ref);
  lookSoon();
};

/** The look at the older boundaries under way ({@link lookAtStale}): one at a time. */
let staleLook: Promise<void> | undefined;

/** The look at the older boundaries under way, if any. */
export const lookUnderWay = (): Promise<void> | undefined => staleLook;

/** A look at the older boundaries: the one under way, or one begun now. Never throws: what fails is said. */
export const lookOnce = (): Promise<void> => {
  staleLook ??= sayingWhatFails().finally(() => {
    staleLook = undefined;
  });
  return staleLook;
};

/** One look at the older boundaries, what fails said: an `async` function, so nothing it runs can throw past the timer that called it. */
const sayingWhatFails = async (): Promise<void> => {
  try {
    await lookAtStale();
  } catch (error) {
    console.warn(
      `[workspace] the older boundaries could not be looked at: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/** Looks at the older boundaries each staleness.ts `STALE_LOOK_MS` while there are any ({@link lookAtStale}). */
const lookSoon = (): void =>
  lookEvery(() => {
    if (!staleLook) {
      lookOnce();
    }
  });

/** Hands workspace `ref`'s boundary, of an older form, over at the next look. */
export const replaceSoon = (ref: WorkspaceRef): void => {
  markStale(ref);
  lookSoon();
};

/** Closes workspace `id`'s older boundaries as nothing runs in each any more. */
export const closeWhenIdle = (id: string): void => {
  markRetiring(id);
  lookSoon();
};

/**
 * Closes every older boundary of workspace `id` that nothing runs in any
 * more, that is no longer running, or whose work a newer generation took
 * over ({@link supersededPorts}), with every process in it, and cleans its
 * files; one that still runs something of its own is left as it is. The
 * agent's own servers in one start again in the current generation
 * (servers.ts `moveServers`), and it waits for them; one whose servers no
 * stage of this agent runs closes with them. Answers whether any is left.
 */
const closeIdle = async (seen: Seen[], id: string): Promise<boolean> => {
  const now = process.platform === "linux" ? await sandboxes(id) : [];
  let left = false;
  for (const old of await readRetiring(id)) {
    const fate = await olderFate(seen, id, old, now);
    if ("left" in fate) {
      left = true;
      continue;
    }
    // Read again as it closes: what a Codex session's exec-server there
    // starts passes no gate, so one may have begun since `seen`.
    const begun = fate.why === "idle" ? await workLeft(id, old) : undefined;
    if (begun && ownWork(begun)) {
      left = true;
      continue;
    }
    await stopBoundary(id, old);
    await cleanGeneration(id, old);
    await rm(retiringFileOf(id, old), { force: true });
    console.info(
      `[workspace] ${id}: its older boundary ${old.pid} (form ${old.form ?? "none"}) ${fate.closed}`
    );
    await recordDecision(id, {
      ...decided(old),
      decision: "older-closed",
      ports: fate.taken,
      why: fate.why,
    });
  }
  return left;
};

/** What {@link closeIdle} makes of one older boundary: left as it is, or closed, said and recorded as why. */
type OlderFate =
  | { readonly left: true }
  | {
      readonly closed: string;
      readonly taken: readonly number[];
      readonly why: "gone" | "idle" | "superseded";
    };

/**
 * {@link closeIdle}'s reading of workspace `id`'s older boundary `old`, off
 * `seen` and the sandboxes that run now (`now`). The agent's servers in it
 * start again in the current generation first (servers.ts `moveServers`).
 */
const olderFate = async (
  seen: Seen[],
  id: string,
  old: Held,
  now: Awaited<ReturnType<typeof sandboxes>>
): Promise<OlderFate> => {
  if (!(await running(id, old))) {
    return { closed: "is gone", taken: [], why: "gone" };
  }
  const work = await workLeft(id, old, seen);
  if (!work) {
    return {
      closed: "has nothing left running in it and is closed",
      taken: [],
      why: "idle",
    };
  }
  // The older one waits for the servers a stage still runs to move.
  const moving = moveServers(work.servers);
  if (!ownWork(work)) {
    return moving > 0
      ? { left: true }
      : {
          closed: `runs only servers no stage of this agent runs (${work.words}), and is closed with them`,
          taken: [],
          why: "idle",
        };
  }
  // A command still running there keeps it, whatever its work listens on and
  // whoever listens there since (processes.ts `workRunning`).
  const ports =
    work.commands.length > 0
      ? undefined
      : await supersededPorts(seen, old, now);
  if (!ports) {
    return { left: true };
  }
  // What still runs there is the delegate's: it is said to it.
  const line = await tellStopped(
    id,
    `a newer boundary of this workspace listens on every port its older one's work listened on (${ports.join(", ")}), so the older one was closed`,
    await workIn(id, old)
  );
  return {
    closed: `is closed with what runs in it: a newer generation listens on every port its work listened on (${ports.join(", ")})${line ? `; said to the delegate: ${line}` : ""}`,
    taken: ports,
    why: "superseded",
  };
};

/**
 * Each staleness.ts `STALE_LOOK_MS`: hands over every running boundary of an older
 * form ({@link ensureBoundary}), then closes every older boundary nothing
 * runs in any more ({@link closeIdle}), reading the processes once for all
 * of them, after the handovers. A workspace leaves the first set once its
 * boundary is handed over, current, or no longer running, and the second
 * once no older boundary of it is left.
 */
const lookAtStale = async (): Promise<void> => {
  await handOverStale();
  if (retiringNow().length > 0) {
    await closeRetiring();
  }
  if (stubbedNow().length > 0) {
    await restartStubbed();
  }
};

/**
 * Replaces each staleness.ts `stubbed` workspace's boundary when nothing runs in it:
 * no older boundary beside it, no command past its gate, nothing in its
 * sandbox but what was there when its runner was ready. As a look at a kept
 * boundary does ({@link handOverStale}): one idle, or running commands alone,
 * each new since the look before, has the gate put up first; those past it
 * are let end ({@link commandsEnded}), the next ones wait at it, and it is
 * read and replaced under the same gate ({@link restartIfIdle}), each
 * waiting command then running through the new one. A session's commands a
 * second apart would leave a look with the gate down little moment between
 * them. A command seen at the look before runs long and is waited for with
 * the gate down; so are a listener and a process a command left. A workspace
 * with no boundary running, or no such mount point left, is forgotten: its
 * next start makes the stand-in. Not while this build's keeper is owed the
 * machine's endpoint ({@link ownKeeperOwed}): the new one starts on the
 * keeper that stays.
 */
const restartStubbed = async (): Promise<void> => {
  if (await ownKeeperOwed()) {
    return;
  }
  for (const entry of stubbedNow()) {
    const { ref } = entry;
    try {
      const held = await readHeld(ref.id);
      // On every keeper: the current one, and a retiring one still running one.
      const alive = (await procsHeld())
        .filter((proc) => proc.alive && isBoundaryOf(proc.procId, ref.id))
        .map((proc) => proc.procId);
      if (!held || alive.length === 0 || !(await hasLeftDirs(ref.path))) {
        forgetStubbed(ref.id);
        continue;
      }
      if (
        alive.some((procId) => procId !== boundaryProcId(ref.id, held.gen)) ||
        isStarting(ref.id)
      ) {
        // An older boundary closes first, once idle ({@link closeIdle}).
        continue;
      }
      const work = await workLeft(ref.id, held);
      if (work && ownWork(work) && !drainable(work, entry.commands)) {
        noteStubbedCommands(entry, work.commands);
        continue;
      }
      // The wait is outside `starting`: an ensure under way meanwhile, a
      // tool call's from a command past the gate, never waits on it.
      await behindGate(ref.id, async () => {
        const past = await commandsEnded(ref.id, held);
        if (past.length > 0) {
          noteStubbedCommands(entry, past);
          return;
        }
        // Read again: what waited may have replaced it meanwhile.
        const now = await readHeld(ref.id);
        if (isStarting(ref.id) || now?.gen !== held.gen) {
          return;
        }
        const restart = restartIfIdle(ref, now);
        // An ensure meanwhile gets the boundary that runs once it settles.
        const runs = restart.then((settled) =>
          "fresh" in settled ? settled.fresh : now
        );
        // Its failure is said below; an ensure awaiting it gets it too.
        runs.catch(() => undefined);
        const tried = await withStart(ref.id, runs, restart);
        if ("kept" in tried) {
          noteStubbedCommands(entry, tried.kept.commands);
        }
      });
    } catch (error) {
      console.warn(
        `[workspace] ${ref.id}: its boundary could not be started again around its harness config yet: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
};

/**
 * {@link restartStubbed}'s one workspace, behind the gate: its work read once
 * ({@link workLeft}: the commands past the gate, never one waiting at it, and
 * what its sandbox runs), and with none left a new boundary on the current
 * keeper, the one before stopped on whichever keeper runs it. The agent's own
 * servers keep nothing: each is ended first and started again in the new one
 * (servers.ts `moveServers`), whose start it waits for. Answers the new
 * boundary, or the work that keeps this one.
 */
const restartIfIdle = (
  ref: WorkspaceRef,
  held: Held
): Promise<{ readonly fresh: Boundary } | { readonly kept: Work }> =>
  replacedWhenIdle(ref, held, async (servers) => {
    moveServers(servers);
    const stuck = await stopGeneration(ref.id, held);
    if (stuck) {
      throw new Error(stuck);
    }
    const fresh = await start(await sessiond(), ref);
    forgetStubbed(ref.id);
    console.info(
      `[workspace] ${ref.id}: its boundary ${held.pid} held an srt mount point where a dir stands in, had nothing running and is replaced by ${fresh.pid}`
    );
    await recordDecision(ref.id, {
      ...decided(held),
      decision: "replaced",
      reasons: reasonsOf({ leftDirs: true }),
      to: decided(fresh),
    });
    return fresh;
  });

/**
 * Hands over each staleness.ts `stale` boundary that still runs. Not while this
 * build's keeper is owed the machine's endpoint ({@link ownKeeperOwed}): each
 * waits for it, so its one handover lands on the keeper that stays.
 */
const handOverStale = async (): Promise<void> => {
  if (staleNow().length === 0 || (await ownKeeperOwed())) {
    return;
  }
  for (const ref of staleNow()) {
    if (isStarting(ref.id)) {
      continue;
    }
    try {
      const held = await readHeld(ref.id);
      if (!(held && (await running(ref.id, held)))) {
        forgetStale(ref.id);
        continue;
      }
      // One kept while its work runs ({@link replaceOlder}) is only looked
      // at, not ensured: an ensure is a use, and its quiet time must run.
      // A narrowing meanwhile is the narrowing look's (looks.ts `recheckNarrowed`).
      const kept = keptRunningOf(ref.id);
      if (!kept) {
        await ensureBoundary(ref);
        continue;
      }
      const work = await workLeft(ref.id, held);
      if (work && ownWork(work) && !drainable(work, kept.commands)) {
        markKeptRunning(ref.id, { ...kept, commands: work.commands });
        continue;
      }
      // Idle, or its commands alone, each new since the look before: a
      // session's, a second apart, leave a look little moment between them,
      // and one starting while the ensure reads it again kept it (nightly
      // f4b526231, 2026-10-21: kept "while its work runs a command" for 60 s
      // after its listener stopped). So the gate goes up first: those past
      // it are let end, the next ones wait at it, and the ensure reads it
      // and hands it over under the same gate ({@link handOverWhenIdle}).
      // An ensure under way meanwhile, a tool call's, never waits on it.
      await behindGate(ref.id, async () => {
        const past = await commandsEnded(ref.id, held);
        if (past.length > 0) {
          markKeptRunning(ref.id, { ...kept, commands: past });
          return;
        }
        await ensureBoundary(ref);
      });
    } catch (error) {
      console.warn(
        `[workspace] ${ref.id}: its older boundary could not be handed over yet: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
};

const closeRetiring = async (): Promise<void> => {
  const seen = await snapshot();
  for (const id of retiringNow()) {
    if (isStarting(id)) {
      continue;
    }
    try {
      if (!(await closeIdle(seen, id))) {
        forgetRetiring(id);
      }
    } catch (error) {
      console.warn(
        `[workspace] ${id}: its older boundary could not be closed yet: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
};

/* ------------------------------------------------------------ */
/* This agent's arming of its workspaces                        */
/* ------------------------------------------------------------ */

/**
 * Writes one workspace's hook and its script again, in this build's form,
 * and serves its tool door: whether it was armed. A running boundary of an
 * older form is handed over here, behind the gate, and its handover arms the
 * new one ({@link handOver}); while this build's keeper is still owed the
 * machine's endpoint (an update's agent starts before its keeper does), it is
 * armed as it is and handed over once that keeper is the machine's (decisions.ts `ownKeeperOwed`); one whose handover fails is armed as it is and tried again
 * at each look ({@link replaceSoon}). An older boundary an
 * earlier agent left running beside the current one is closed once nothing
 * runs in it ({@link closeWhenIdle}). Never throws: what fails is said.
 */
const rearmOne = async (id: string): Promise<boolean> => {
  const said = (what: string) => (error: unknown) => {
    console.warn(
      `[workspace] ${id}: ${what}: ${error instanceof Error ? error.message : String(error)}`
    );
  };
  if ((await readRetiring(id)).length > 0) {
    closeWhenIdle(id);
  }
  const held = await readHeld(id).catch(
    said("its boundary hook could not be written again")
  );
  if (!held) {
    return false;
  }
  // A gate an agent left as it died names no process this one waits for.
  await rm(gateOf(id), { force: true });
  const ref = { id, path: held.path };
  // A person's own folder gets no stand-ins, and nothing is listed in its
  // exclude; nor does the folder a Linux view overlays (layer.ts), whose
  // stand-ins are in its upper: only a folder of the workspace's own does.
  const own = workspaceIdKindOf(id) === "clone" && ownFolderSync(id, ref.path);
  if (own && process.platform === "linux") {
    // Before anything is armed: each mount point a running sandbox left
    // where a file stands in holds that file's stand-in now, in place; one
    // where a dir stands in goes with its boundary, once nothing runs in it
    // (`stand-ins.ts`).
    const dirsLeft = await rewriteLeftFiles(ref).catch((error: unknown) => {
      said("the mount points its sandbox left could not be rewritten")(error);
      return false;
    });
    if (dirsLeft) {
      restartWhenIdle(ref);
    }
  }
  // Only CawCo's stand-ins in the clone's `info/exclude`: the fixed names
  // an earlier build wrote there go, and a user's own files show again.
  if (own) {
    await listStandIns(ref, false).catch(
      said("its clone's stand-ins could not be listed in its info/exclude")
    );
  }
  const form = await formOf(ref).catch(
    said("its boundary's form could not be checked")
  );
  // An older form, or a grant this build cannot compare with its policy
  // (narrowing.ts `compareGrant`): ensured now, so it is handed over once idle.
  const outdated =
    form !== undefined &&
    (held.form !== form ||
      (await workspacePolicy(ref)
        .then((policy) => unknownGrant(ref, held, policy))
        .catch(() => undefined)) !== undefined);
  if (outdated && (await running(id, held))) {
    // Handed over now, behind the gate: a command waits at the gate and runs
    // through the new boundary rather than through one of another form.
    try {
      await behindGate(id, () => ensureNow(ref));
      return true;
    } catch (error) {
      said("its older boundary could not be handed over yet")(error);
      replaceSoon(ref);
    }
  }
  try {
    await armHook(id, held);
    return true;
  } catch (error) {
    said("its boundary hook could not be written again")(error);
    return false;
  }
};

/**
 * How many workspaces are armed at once at start-up. Our call: each is a few
 * small writes and a keeper round trip or two, and a machine holds hundreds
 * of workspace folders; one at a time took 78 s for 421 on build-box
 * (2026-10-10), against the update's 180 s window to register.
 */
const REARM_CONCURRENCY = 16;

/**
 * THIS AGENT'S ARMING, AS THE HANDOVER DECIDES IT (core handover.ts): the
 * start-up reading of its workspaces, and which of them are armed now,
 * started again, or left until a session there needs them. This module only
 * reads the workspaces and the keepers, arms, and runs what the reducer says.
 */
let armState = initialHandover();

/** Each workspace's arming under way or done, by id ({@link hookArmed}): the fiber it runs on, which never fails. */
const rearming = new Map<string, Fiber.Fiber<void>>();

/** Done each time the start-up reading moves, for a gate waiting on it; a fresh one then waits for the next move. */
let readingMoved = Deferred.makeUnsafe<void>();

/** The workspaces the last whole reading found, with the clone each runs in. */
let readRefs = new Map<string, WorkspaceRef>();

const armLimit = atMost(REARM_CONCURRENCY);

/**
 * A SESSION START IN A WORKSPACE IS REFUSED BY NAME WHILE THE AGENT'S
 * START-UP READING IS NOT WHOLE: until it is, no workspace is known armed or
 * not, and a keeper that could not be read is never read as holding nothing.
 * Its reading is tried again every {@link KEEPERS_ASK_AGAIN_MS}, and the
 * refusal lasts until one is whole.
 */
class ArmingBlocked extends Schema.TaggedError<ArmingBlocked>()(
  "ArmingBlocked",
  { message: Schema.String, workspace: Schema.String }
) {
  constructor(workspace: string, why: string) {
    super({
      workspace,
      message: `Sessions in this workspace can't start yet: this machine's workspaces could not be read at its start (${why}). Nothing was changed; they're read again every ${KEEPERS_ASK_AGAIN_MS / 1000} s, and a start goes once a reading is whole.`,
    });
  }
}

/** Where the start-up reading stands now. */
export const armPhase = (): HandoverState["arming"] => armState.arming;

/** Each workspace's arming as the last whole reading left it. */
export const armedWorkspaces = (): HandoverState["workspaces"] =>
  armState.workspaces;

/** Workspace `id`'s arming under way or done, if any ({@link hookArmed}). */
export const armingOf = (id: string): Promise<void> | undefined => {
  const arming = rearming.get(id);
  // The promise edge of the arming's fiber (control.ts, looks.ts).
  return arming && runPromise(Fiber.join(arming));
};

/** Every workspace's arming under way or done, now. */
export const allArming = (): Promise<void>[] =>
  // The promise edge of each arming's fiber (looks.ts).
  [...rearming.values()].map((arming) => runPromise(Fiber.join(arming)));

/** Settles the next time the start-up reading moves. */
export const nextReading = (): Promise<void> =>
  // The promise edge of the reading's next move (control.ts).
  runPromise(Deferred.await(readingMoved));

/** One step of the arming, its commands run in order. */
export const armStep = (event: HandoverEvent): void => {
  const before = armState.arming;
  const stepped = handoverStep(armState, event);
  armState = stepped.state;
  for (const command of stepped.commands) {
    obeyArming(command);
  }
  if (armState.arming !== before) {
    Deferred.doneUnsafe(readingMoved, Effect.void);
    readingMoved = Deferred.makeUnsafe<void>();
  }
};

const obeyArming = (command: HandoverCommand): void => {
  switch (command.kind) {
    case "arm-read":
      readWorkspaces().then(
        ({ listed, refs }) => {
          readRefs = refs;
          armStep({ kind: "arm-listed", workspaces: listed });
        },
        (error: unknown) =>
          armStep({
            kind: "arm-unread",
            why: error instanceof Error ? error.message : String(error),
            now: Date.now(),
          })
      );
      return;
    case "arm":
      // Let go: armOne says what fails and never rejects; its fiber is kept
      // for whatever waits on the arming.
      rearming.set(
        command.id,
        runFork(Effect.promise(() => armOne(command.id, command.how)))
      );
      return;
    case "say":
      console.warn(command.words);
      return;
    case "wake": {
      const { at } = command;
      setTimeout(
        () => armStep({ kind: "tick", now: Math.max(Date.now(), at) }),
        Math.max(0, at - Date.now())
      );
      return;
    }
    case "announce":
    case "arm-listed":
    case "custody-complete":
    case "fail-owed":
    case "hold":
    case "park":
    case "publish":
    case "read-keeper":
    case "register-lapsed":
    case "register":
    case "release-owed":
    case "send-verdict":
    case "settle":
    case "start":
      return;
  }
};

/**
 * Arms one workspace as the handover says: its hook rewritten in this
 * build's form ({@link rearmOne}), its boundary started again where a
 * session's process runs with none, or its judge started again after it
 * exited ({@link armHook}). What fails is said here and by the arming
 * itself; the workspace is armed as far as it went.
 */
const armOne = async (
  id: string,
  how: "hook" | "revive" | "judge"
): Promise<void> => {
  try {
    if (how === "hook") {
      await armLimit(() => rearmOne(id));
    } else if (how === "judge") {
      const held = await readHeld(id);
      if (held) {
        await armHook(id, held);
      }
    } else {
      const ref = readRefs.get(id);
      if (ref) {
        await armLimit(() => ensureNow(ref));
      }
    }
  } catch (error) {
    console.warn(
      `[workspace] ${id}: ${
        how === "revive"
          ? "a session's process runs in it with no boundary, and its boundary could not be started again"
          : "its judge could not be started again"
      }: ${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    armStep({ kind: "armed", id });
  }
};

/**
 * Waits until workspace `id`'s hook is in this build's form, arming it now
 * when the start left it for later. Every session there waits on it before
 * it is adopted or launched (`#adoptClaimed`, {@link ensureBoundary}), and
 * on its own workspace's alone. While the start-up reading is blocked it
 * refuses by name ({@link ArmingBlocked}).
 */
export const hookArmed = (id: string): Promise<void> =>
  // The promise edge of the wait for a workspace's arming (session.ts).
  runPromise(
    Effect.gen(function* () {
      for (;;) {
        const phase = armState.arming;
        if (phase.kind === "blocked") {
          return yield* new ArmingBlocked(id, phase.why);
        }
        if (phase.kind !== "listing") {
          break;
        }
        yield* Deferred.await(readingMoved);
      }
      armStep({ kind: "arm-need", id });
      const arming = rearming.get(id);
      if (arming) {
        yield* Fiber.join(arming);
      }
    })
  );

/**
 * One reading of the workspaces for the handover's arming: each one's
 * boundary running on some keeper, whether a session's process or a command
 * is in it, and, where none runs, whether a session's process runs in its
 * clone. Throws when the folders or the keepers cannot be read whole: a
 * keeper that could not be read makes the reading unknown (keepers.ts
 * `notKnown`), never a keeper read as holding nothing.
 *
 * EVERY WORKSPACE A SESSION'S PROCESS RUNS IN HAS ITS JUDGE, WHATEVER BECAME
 * OF THAT SESSION'S ATTACH: one whose boundary no keeper runs, with a clone a
 * keeper still holds a Claude Code or pi process in ({@link attachedIn}), has
 * a hook naming a judge that is gone, which refuses every call the process
 * makes (b895ec57, 2026-10-16: closed as quiet while its session's attach
 * had failed, its process still running on the keeper before the update). A
 * place has no clone record, and is armed as its session starts.
 */
const readWorkspaces = async (): Promise<{
  listed: ListedWorkspace[];
  refs: Map<string, WorkspaceRef>;
}> => {
  const ids = await readdir(workspacesDir()).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        return [];
      }
      throw error;
    }
  );
  const live = (await procsHeld()).filter((proc) => proc.alive);
  const commands = await commandsNow(live);
  const listed: ListedWorkspace[] = [];
  const refs = new Map<string, WorkspaceRef>();
  for (const id of ids) {
    if (live.some((proc) => isBoundaryOf(proc.procId, id))) {
      const held = await readHeld(id).catch(() => undefined);
      if (held) {
        // Its folder watched whether or not it is armed now: a folder
        // deleted under an idle boundary closes it too (macOS).
        watchCloneOf(id, held);
      }
      listed.push({
        id,
        boundary: true,
        inUse: held !== undefined && inUse(id, held.path, live, commands),
        cli: false,
      });
      continue;
    }
    // A clone and a design folder are recorded by their `create.json`; a place has none.
    const created =
      workspaceIdKindOf(id) === "place"
        ? undefined
        : await readRecord(
            join(stateDir(id), "create.json"),
            z.object({ path: z.string().optional() })
          ).catch(() => undefined);
    const cli =
      created?.path !== undefined &&
      attachedIn(id, created.path, live, commands);
    if (cli && created?.path) {
      refs.set(id, { id, path: created.path });
    }
    listed.push({ id, boundary: false, inUse: false, cli });
  }
  return { listed, refs };
};

/**
 * The workspace's boundary, running: the one already held, or a new one
 * (after a reboot or a sessiond restart), once the workspace's hook is in
 * this build's form ({@link hookArmed}): every spawn, restore, wake and
 * command in a workspace comes through here. Throws — with the reason — when
 * this machine cannot hold one.
 */
export const ensureBoundary = async (ref: WorkspaceRef): Promise<Boundary> => {
  await hookArmed(ref.id);
  return ensureNow(ref);
};
