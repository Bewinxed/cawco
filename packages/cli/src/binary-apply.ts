/**
 * The update helper, and the one process that decides an update's trial. The
 * service manager runs it (not the agent it replaces), so it outlives the
 * restarts it performs; only one runs at a time (an exclusive lock file).
 *
 * An apply: copy the hub's database (on the hub's machine), write the trial
 * (`trial.json`), swap `current`, restart every unit that runs from it; once
 * the new build answers, hand the session keeper over to it (its keeper
 * starts beside the one before, which keeps every session it holds), and say
 * installed (the hub keeps this machine's new session starts only while it
 * says installing); then decide. Healthy for a minute, unbroken by any
 * fault of the build's own (the hub, the dashboard and this machine's agent
 * on the new build, started after the swap, the agent holding its session
 * keeper connection; a stretch the hub says nothing in pauses the minute, and
 * a part that started again in it begins the minute again, {@link CONFIRM_MS})
 * confirms it; not healthy by the trial's deadline ({@link TRIAL_WINDOW_S})
 * rolls it back. A rollback moves every link the apply
 * moved, restores the database copy, and restarts every unit, so the machine
 * runs one build when it ends. A confirmed build is never rolled back by
 * anything.
 *
 * The decision is written into the trial before it is carried out, and the
 * trial is removed only once it has been. A helper that dies leaves the trial
 * with no live lock; the next helper, `--resume`, finishes a decision already
 * written or decides again from now (the agent launches one within seconds,
 * the service wrapper at any unit's start). No session keeper is restarted or
 * signalled here: one is handed over to, beside the one before.
 */

import { Database } from "bun:sqlite";
import { existsSync, renameSync, rmSync, statSync } from "node:fs";
import {
  link as addName,
  appendFile,
  copyFile,
  readFile,
  rename,
  rm,
  symlink,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { holdAwake } from "@cawco/agent/awake-hold";
import { forgetPins, pinsBackFor } from "@cawco/agent/pin-record";
import { stopService } from "@cawco/agent/service-manager/install";
import {
  type KeeperJob,
  keeperJob,
  reloadKeeperJobs,
} from "@cawco/agent/service-manager/keeper-job";
import { SessiondClient } from "@cawco/agent/sessiond-client";
import { humanSize } from "@cawco/core/attachments";
import { AwakeTime } from "@cawco/core/awake-time";
import {
  binaryRoot,
  currentDirectory,
  installationPath,
  keeperPath,
  lockFilePath,
  prune,
  pruneLine,
  readInstallation,
  readKeeperVersion,
  readRunningManifest,
  readTrial,
  readUpdateState,
  recordInstall,
  type ServiceId,
  type TrialMarker,
  trialPath,
  trialUnits,
  updateStatePath,
  versionDirectory,
  versionExecutable,
  writeJsonAtomic,
} from "@cawco/core/binary-installation";
import {
  type BinaryUpdateState,
  failedForGood,
  failureAfterInstall,
  type RecordedFailure,
  type RollbackCause,
  rolledBack,
  UPDATE_TRIAL_MS,
} from "@cawco/core/binary-updates";
import { readWithin } from "@cawco/core/bounded";
import { failureSentence } from "@cawco/core/cli-failure";
import { timerMs } from "@cawco/core/clock";
import {
  DatabaseHeld,
  lockDatabase,
  releaseDatabase,
} from "@cawco/core/db-lock";
import { freeBytes } from "@cawco/core/free-bytes";
import {
  answers,
  currentKeeper,
  keeperEndpoint,
  keeperEndpoints,
  machineEndpoint,
  publishKeeper,
} from "@cawco/core/keepers";
import { machineId } from "@cawco/core/machine-id";
import { unknownMigrations } from "@cawco/core/migration-state";
import {
  markerIsLive,
  ownIdentity,
  ProcessMarkerSchema,
} from "@cawco/core/process-identity";
import {
  type ReleaseManifest,
  verifyManifest,
} from "@cawco/core/release-manifest";
import { runCaptured } from "@cawco/core/run-captured";
import { runtimeVersion } from "@cawco/core/runtime";
import {
  isDamagedRecord,
  parseRecord,
  readRecord,
  writeStateFile,
} from "@cawco/core/state-file";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { movedAside, SIDECARS, updaterFiles } from "@cawco/core/update-copies";
import { updatesWords } from "@cawco/core/words/updates";
import { z } from "zod";
import { recordApply } from "./apply-record";
import {
  type HealthProblem,
  HubStarts,
  type Probed,
  probeHealth,
  type Starts,
} from "./binary-health";
import { binaryLayout } from "./binary-install";
import { installedHubDbPath, type ServiceAction, service } from "./service";

/** How long a keeper handed over to gets to answer at its own endpoint. */
const HEALTH_MS = 45_000;
// @limit measured: an update's swap to a healthy hub, migrations included, p99 40.6 s, longest 168 s over 547 updates on build-box (apply.log, 2026-10-06 to 2026-11-26); three times the longest
const MIGRATION_CAP_MS = 504_000;
/** How long one service's turn with the service manager is given. */
const SERVICE_TIMEOUT_MS = 120_000;
/**
 * How long a build has to become healthy before it is rolled back (core
 * {@link UPDATE_TRIAL_MS}), counted from when it can be: from the end of the
 * restart onto it (or a resumed helper's start), again from where its hold
 * begins, and once more from the first break in that hold ({@link CONFIRM_MS}).
 * What the update does before each, writing and restarting the units, handing
 * the keeper over, takes a slow machine minutes that are not the build's.
 */
const TRIAL_WINDOW_S = timerMs(UPDATE_TRIAL_MS) / 1000;
/**
 * THE HOLD: how long the build must stay up to be confirmed, one minute with
 * no part of it (the hub, the dashboard, this machine's agent, its session
 * keeper) going down or starting again. Where the hub is another machine's,
 * its silence pauses the minute, and so does its starting again, for as long
 * as this machine's agent has to be back on it. WHAT A BUILD THAT DOESN'T
 * STAY UP COMES TO:
 *
 * - One restart costs no update, however late it comes. The minute begins
 *   again once the part is back, and the deadline moves out to a whole trial
 *   window from the restart, which is what a slow machine has to bring it
 *   back in.
 * - A build that keeps dying is rolled back. Every break begins the minute
 *   again, whichever part's it is, so parts that die in turn come to the same
 *   as one that does; and only the first break moves the deadline, so none
 *   pushes it on. The first break past it decides: some four or five minutes
 *   in, for a part that dies every 45 s.
 * - A part that dies less often than once a minute, or that leaves one quiet
 *   minute between its deaths, is confirmed, on purpose. In the minutes a
 *   trial has, it looks the same as a part that dies once an hour, or that
 *   died once. Telling those apart takes hours, with every update unsettled
 *   for as long, and a rollback then puts back a database hours old.
 */
const CONFIRM_MS = timerMs(60_000);
/**
 * How long the hub is given after this machine wakes before any answer
 * counts against the build: the trial's deadline stands at least this far
 * past the wake. Ours: the network comes back seconds after a wake (on
 * 2026-11-07 the Mac's first probe, 1 s after each wake, found no answer),
 * and a tailnet's path to its hub is set up again within a minute.
 */
const WAKE_GRACE_MS = timerMs(60_000);

const lockPath = lockFilePath;
const note = (line: string) =>
  appendFile(
    join(binaryRoot(), "apply.log"),
    `${new Date().toISOString()} ${process.pid} ${line}\n`
  );
/** A line for both records: the apply unit's journal, and `apply.log`. */
const say = async (line: string): Promise<void> => {
  console.log(`update: ${line}`);
  await note(line);
};
/** Why a trial is rolled back: the words it is filed under, and whether they are the hub's silence (cli binary-health.ts {@link HealthProblem}): both of one problem, never of two. */
type RollbackReason = Pick<HealthProblem, "hubSilent" | "said">;
/** How often an unchanged verification problem is said again while it is waited out. */
const VERIFY_REPEAT_MS = 10_000;
const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Exclusive-create the lock; a lock whose process is gone is stale and taken over. The build being applied is named in it, so `prune` keeps it. */
async function takeLock(version: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const identity = await ownIdentity();
      await writeStateFile(
        lockPath(),
        JSON.stringify({ ...identity, startedAt: Date.now(), version }),
        { exclusive: true, mode: 0o600 }
      );
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error;
      }
      const held = await readRecord(lockPath(), ProcessMarkerSchema).catch(
        async (damage: unknown) => {
          if (!isDamagedRecord(damage)) {
            throw damage;
          }
          // Every lock is written whole: a damaged one is from before a crash,
          // and names no process that could still hold it.
          await say(
            `${damage.message}: no process holds it, so it is taken over`
          );
        }
      );
      // Live only if that very process is still running: a killed helper's pid may be reused.
      if (held && (await markerIsLive(held))) {
        return false;
      }
      await rm(lockPath(), { force: true });
    }
  }
  return false;
}

/** What a service-manager call that did not answer says, from how long it was given. */
const unansweredService = (what: string, after: number): string =>
  `${what}: the service manager did not answer within ${secondsOf(after)}s`;

/**
 * A restart or install through the service manager; one it did not answer in
 * time throws saying so. The services are done one after another, so the time
 * is each one's: let go part way, the rest would restart during the hold.
 */
const svc = async (
  action: Extract<ServiceAction, "install" | "restart" | "uninstall">,
  ids: readonly ServiceId[]
): Promise<void> => {
  const done = await readWithin(SERVICE_TIMEOUT_MS * ids.length, () =>
    service(action, {
      ids,
      mode: "prod",
      follow: false,
      // The fence has already answered; this is the service manager's turn.
      force: true,
      whenIdle: false,
      note: (line) => console.log(`update: ${line}`),
      // The hub's, the dashboard's and the agent's units: no keeper's is touched through here.
      binaryLayout: binaryLayout(runtimeVersion),
    })
  );
  switch (done.kind) {
    case "answered":
      return;
    case "unanswered":
      throw new Error(
        unansweredService(`${action} ${ids.join(", ")}`, done.after)
      );
    default:
      unhandled("read", done);
  }
};

/** Put a stopped service back: macOS reloads it, systemd restarts it. */
const startAgain = (ids: readonly ServiceId[]) =>
  process.platform === "darwin" ? svc("install", ids) : svc("restart", ids);

/** Points a link in the binary root at `versions/<version>`, atomically: relative, as the installer and the wrapper write it. */
async function pointLinkAt(link: string, version: string): Promise<void> {
  const temporary = `${link}.${process.pid}`;
  await rm(temporary, { force: true });
  await symlink(join("versions", version), temporary);
  await rename(temporary, link);
}
const pointCurrentAt = (version: string) =>
  pointLinkAt(currentDirectory(), version);

async function migrationRunning(db: string | undefined): Promise<boolean> {
  if (!db) {
    return false;
  }
  // Every marker is written whole: a damaged one is from before a crash, and
  // names no migration still running.
  const marker = await readRecord(`${db}.migrating`, ProcessMarkerSchema).catch(
    (error: unknown) => {
      if (!isDamagedRecord(error)) {
        throw error;
      }
    }
  );
  return marker ? await markerIsLive(marker) : false;
}

async function readStaged(version: string): Promise<ReleaseManifest> {
  const directory = versionDirectory(version);
  const signatureFile = join(directory, "release.signature.json");
  const { signature } = parseRecord(
    signatureFile,
    await readFile(signatureFile, "utf8"),
    z.object({ signature: z.string() })
  );
  // Checked over the file's own bytes, as the agent staged them: the signed
  // text and the line end its write adds.
  return verifyManifest(
    (await readFile(join(directory, "release.json"), "utf8")).trimEnd(),
    signature
  );
}

/**
 * Lays `state` over the state as it stands now, read at the write, never over
 * a copy taken when the helper started: the agent writes the same file while
 * an install or a keeper handover runs, and what it wrote meanwhile must not be
 * written back over.
 */
async function writeState(state: Partial<BinaryUpdateState>): Promise<void> {
  await writeJsonAtomic(updateStatePath(), {
    ...(await readUpdateState()),
    ...state,
    updatedAt: Date.now(),
  });
}

/** Applies a staged build, or (`keeperOnly`) hands the session keeper over to the running one. */
export async function applyBinary(
  version: string,
  keeperOnly: boolean
): Promise<void> {
  if (!(await takeLock(version))) {
    console.log("update: another update helper is running; nothing to do");
    return;
  }
  // From the swap to the verdict the machine stays up: a trial judges the
  // build, never the machine's sleep (`TrialWatch` reads what sleep it does).
  const release = keeperOnly
    ? () => undefined
    : await holdAwake(`the trial of ${version}`, say);
  try {
    await say(`start ${version} keeperOnly=${keeperOnly}`);
    await recordApply({ kind: "start", keeperOnly, version });
    await (keeperOnly ? handOverKeeperAlone(version) : applyBuild(version));
    await say(`end ${version}`);
  } catch (error) {
    // Refused before anything changed: say so rather than leave the state at
    // `installing`. Nothing was swapped, so what went on for the build goes
    // back for the build that runs.
    await say(`failed ${message(error)}`);
    const back =
      keeperOnly || (await readTrial())
        ? undefined
        : await putBackPins(version, runtimeVersion);
    await writeState({
      phase: "failed",
      error: back ? `${message(error)}; ${back}` : message(error),
    });
  } finally {
    release();
    await rm(lockPath(), { force: true });
  }
}

/**
 * How many resumed helpers in a row may fail to decide a trial before the
 * trial is ended undecided ({@link endUndecided}): 3. A resume is a fresh
 * process from the running build, launched again within seconds (agent
 * binary-update.ts `#keepDecider`, every `HELPER_START_MS`), so what fails it
 * three times over is no passing fault, and a fourth would fail alike.
 */
const RESUME_TRIES = 3;

/**
 * `--resume`: decides the open trial a helper left undecided (it died, or the
 * machine rebooted), or finishes the decision it had written. A resume that
 * fails is counted on the trial (`resumesFailed`); the {@link RESUME_TRIES}th
 * ends it ({@link endUndecided}), so no machine says installing, or holds
 * every newer build back behind the open trial, for good.
 */
export async function resumeBinary(): Promise<void> {
  const found = await readTrial();
  if (!found) {
    console.log("update: no trial is open; nothing to do");
    return;
  }
  if (!(await takeLock(found.version))) {
    console.log("update: another update helper is running; nothing to do");
    return;
  }
  const release = await holdAwake(`the trial of ${found.version}`, say);
  try {
    // Read again under the lock: the helper that held it may have decided meanwhile.
    const trial = await readTrial();
    if (!trial) {
      return;
    }
    await say(
      `resume ${trial.version}: the trial is open with no helper deciding it${trial.decision ? `; finishing its ${trial.decision}` : ""}`
    );
    await decide(trial, new AwakeTime().start());
    await say(`end ${trial.version}`);
  } catch (error) {
    await say(`resume failed ${message(error)}`);
    await countFailedResume(message(error));
  } finally {
    release();
    await rm(lockPath(), { force: true });
  }
}

/** A resume that failed, counted on the trial still open; the {@link RESUME_TRIES}th ends it. */
async function countFailedResume(why: string): Promise<void> {
  const trial = await readTrial();
  if (!trial) {
    return;
  }
  const failed = (trial.resumesFailed ?? 0) + 1;
  if (failed < RESUME_TRIES) {
    await writeJsonAtomic(trialPath(), { ...trial, resumesFailed: failed });
    return;
  }
  await endUndecided(trial, failed, why);
}

/**
 * A trial no helper could decide ends undecided: the state says failed with
 * the last resume's reason, the build is the failed one (as a rollback's is,
 * so auto-update does not take it again unasked) and the unconfirmed one
 * (`unconfirmedVersion`: a machine's row says it runs unconfirmed, not that
 * it did not install), and the trial goes. The machine stays on the build
 * `current` names, and the agent goes on to what its hub offers next.
 */
async function endUndecided(
  trial: TrialMarker,
  tries: number,
  why: string
): Promise<void> {
  const manifest = await readStaged(trial.version).catch(() => undefined);
  await writeState({
    phase: "failed",
    failedVersion: trial.version,
    failedSequence: manifest?.sequence,
    hubSilentTrials: undefined,
    unconfirmedVersion: trial.version,
    heldChildren: undefined,
    error: updatesWords.trialUndecided(trial.version, tries, why),
  });
  await rm(trialPath(), { force: true });
  await say(`ended ${trial.version} undecided after ${tries} resumes: ${why}`);
}

type KeeperMove =
  { outcome: "already" | "moved" } | { error: string; outcome: "failed" };

/**
 * A keeper's welcome at `endpoint`, within {@link HEALTH_MS}: one that starts
 * and answers. One whose process exits first did not start, and is not waited
 * on while its service manager starts it again to fail again.
 */
async function awaitWelcome(endpoint: string, job: KeeperJob): Promise<void> {
  const end = Date.now() + HEALTH_MS;
  let last = "it never answered";
  while (Date.now() < end) {
    try {
      const read = await SessiondClient.connect(endpoint);
      switch (read.kind) {
        case "answered":
          read.value.close();
          return;
        case "unanswered":
          last =
            read.reason === "timeout"
              ? `no welcome within ${read.after} ms`
              : "its connection ended before its welcome";
          break;
        default:
          unhandled("read", read);
      }
    } catch (error) {
      last = message(error);
    }
    const exited = await job.exited();
    if (exited) {
      throw new Error(`its keeper did not answer at ${endpoint}: ${exited}`);
    }
    await Bun.sleep(500);
  }
  throw new Error(
    `no welcome at ${endpoint} within ${HEALTH_MS / 1000}s (${last})`
  );
}

/**
 * How long a build's `binary-units` is given: 4 minutes. With `--services` on
 * a Mac it may load the hub's, the dashboard's and the agent's LaunchAgents
 * again, each waited out of launchd for up to 60 s after its bootout (cli
 * service.ts `BOOTOUT_WAIT_MS`) and then bootstrapped: three of those, and on
 * Linux a daemon-reload and a socket's restart, each a service manager call
 * within {@link SERVICE_TIMEOUT_MS}.
 */
const BINARY_UNITS_MS = 4 * 60_000;

/**
 * `cawco binary-units` (with `args`) from `version`'s own executable: units as
 * that build writes them, never as the build running this helper does. What
 * it said, on one line. One that has not ended within
 * {@link BINARY_UNITS_MS} is stopped and throws saying so: the install goes
 * on to its verdict, never waits on it.
 */
async function binaryUnits(
  version: string,
  args: readonly string[] = []
): Promise<string> {
  const what = `${version}'s binary-units${args.length > 0 ? ` ${args.join(" ")}` : ""}`;
  const ran = await readWithin(BINARY_UNITS_MS, (signal) =>
    runCaptured([versionExecutable(version), "binary-units", ...args], {
      env: process.env,
      signal,
    })
  );
  if (ran.kind !== "answered") {
    throw new Error(updatesWords.didNotEnd(what, secondsOf(ran.after)));
  }
  const { code, stderr: err, stdout: out } = ran.value;
  if (code !== 0) {
    throw new Error(
      `binary-units exited ${code}: ${failureSentence(err) ?? out.trim()}`
    );
  }
  return out.trim().replaceAll("\n", "; ") || "the units are current";
}

/**
 * The build the keeper goes to writes its keeper's own unit (or plist) and
 * the agent's. A build from before keepers ran side by side writes no unit of
 * its own for its keeper, and is refused here: it has no keeper to hand over to.
 */
async function writeKeeperUnits(
  version: string,
  file: string
): Promise<string> {
  const said = await binaryUnits(version);
  if (!(await Bun.file(file).exists())) {
    throw new Error(
      `${version} wrote no ${file}: a build from before keepers ran side by side has no keeper of its own to hand over to`
    );
  }
  return said;
}

/**
 * The hub's, the dashboard's and the agent's units and the dashboard's socket
 * as `version` writes them (service.ts `refreshServices`), before the units
 * restart onto it, so they start on what it names. Never throws: a refresh
 * that failed is said, and the restart and the trial go on.
 */
async function refreshServiceUnits(version: string): Promise<void> {
  try {
    await say(
      `units ${version}: ${await binaryUnits(version, ["--services"])}`
    );
  } catch (error) {
    await say(`units ${version}: ${message(error)}`);
  }
}

/**
 * Whether build `version` runs its previews in a server of their own
 * (`cawco preview`, hub preview-server/main.ts): its help names the verb. A
 * build from before it serves them from its hub, and finds the preview
 * server holding their ports.
 */
async function runsPreviewServer(version: string): Promise<boolean> {
  const ran = await readWithin(BINARY_UNITS_MS, (signal) =>
    runCaptured([versionExecutable(version), "--help"], {
      env: process.env,
      signal,
    })
  );
  return ran.kind === "answered" && ran.value.stdout.includes("cawco preview");
}

/**
 * THE ONE KEEPER HANDOVER, and the one place the keeper's pin
 * (`<root>/keeper`) is written. The keeper of `to` starts beside the current
 * one, in a job of its own, from its own build's unit; once it answers at its
 * own endpoint it becomes the machine's: the `keeper` link names it, the
 * machine's endpoint names it (a checkout's keeper's own socket there moves to
 * its checkout name in the same instant), and its job starts with the machine where
 * the one before's no longer does. The keeper before is not signalled: it
 * runs on with every session it holds, each through its own connection, and
 * the agent removes it once it holds nothing (binary-update.ts
 * `#tendKeepers`). A keeper of `to` that does not answer is removed before
 * anything else changes, so the current keeper stays the machine's with
 * everything it holds; one that was already running (a retiring keeper of
 * `to`, made current again) is never removed here. The service manager is
 * reloaded once, after the new keeper is enabled and every other retired:
 * the update's one reload (keeper-job.ts `reloadKeeperJobs`).
 */
async function handOverKeeper(to: string): Promise<KeeperMove> {
  const machine = machineEndpoint();
  const before = await currentKeeper(machine);
  if (
    before?.keeper.kind === "build" &&
    before.keeper.version === to &&
    (await readKeeperVersion()) === to
  ) {
    return { outcome: "already" };
  }
  if (!(await Bun.file(versionExecutable(to)).exists())) {
    throw new Error(`The build ${to} is not on this machine`);
  }
  const keeper = { kind: "build", version: to } as const;
  const endpoint = keeperEndpoint(keeper, machine);
  const job = keeperJob(keeper);
  if (!job) {
    throw new Error(
      `No service manager CawCo installs into runs here (${process.platform})`
    );
  }
  const listening = await answers(endpoint);
  // Whether a failed start may take this keeper's job away: only when the
  // endpoint answered that nothing listens on it.
  let keepJob: boolean;
  switch (listening.kind) {
    case "answered":
      keepJob = listening.value;
      break;
    case "unanswered":
      await say(
        `keeper ${to}: ${endpoint} did not answer a connect within ${listening.after} ms; its job is kept if this start fails`
      );
      keepJob = true;
      break;
    default:
      unhandled("read", listening);
  }
  try {
    await say(`keeper ${to}: units: ${await writeKeeperUnits(to, job.file)}`);
    await recordApply({ kind: "keeper-units", version: to });
    await job.start();
    await awaitWelcome(endpoint, job);
  } catch (error) {
    if (!keepJob) {
      // A keeper that never answered holds no session: nothing in its unit is a child of its.
      await job
        .remove({ children: [] })
        .catch((removing: unknown) =>
          say(
            `keeper ${to}: its job could not be removed: ${message(removing)}`
          )
        );
    }
    return {
      outcome: "failed",
      error: `${to}'s process that keeps this machine's sessions running did not start: ${message(error)}`,
    };
  }
  await say(
    `keeper ${to}: answers at ${endpoint}; the machine's endpoint names it now${before ? `, and ${before.keeper.version}'s keeper keeps what it holds` : ""}`
  );
  // The endpoint first, setting a checkout's keeper's socket aside under the
  // build the link names before it moves; then the link. A helper that stops
  // between the two leaves the endpoint naming this build's keeper with the
  // link on the one before, which the agent hands over again: `to`'s keeper,
  // answering already, is made the link's.
  await publishKeeper(
    endpoint,
    before?.keeper.kind === "checkout" ? before.keeper.version : undefined
  );
  await pointLinkAt(keeperPath(), to);
  await job.enable();
  // Every other keeper on the machine starts with it no more: the one before,
  // and one a handover that stopped half-way left enabled.
  for (const other of await keeperEndpoints(machine)) {
    if (other.endpoint === endpoint) {
      continue;
    }
    await keeperJob(other.keeper)
      ?.retire()
      .catch((error: unknown) =>
        say(
          `keeper ${other.keeper.version}: it still starts with the machine: ${message(error)}`
        )
      );
  }
  // The update's one reload of the service manager (keeper-job.ts
  // `reloadKeeperJobs`): the agent's unit requires this keeper from here on
  // and none before it, so a retiring keeper's removal stops it alone.
  await reloadKeeperJobs().catch((error: unknown) =>
    say(
      `keeper ${to}: the service manager did not reload (${message(error)}); a retiring keeper is reloaded for as it is removed`
    )
  );
  return { outcome: "moved" };
}

/** A handover that threw is a handover that failed: said, and the keeper before is the machine's. */
const handOver = (to: string): Promise<KeeperMove> =>
  handOverKeeper(to).catch((error): KeeperMove => ({
    outcome: "failed",
    error: message(error),
  }));

/**
 * What the update state says about the keeper after a handover: the build it
 * runs, and a keeper that could not start. A handover that went through
 * clears the error only when a keeper's failure was what it said: a handover
 * runs whatever else the state is saying (a newer build waiting, a download
 * that failed), and that keeps its words.
 */
async function keeperState(
  move: KeeperMove,
  version: string
): Promise<Partial<BinaryUpdateState>> {
  const sessiondVersion = await readKeeperVersion();
  if (move.outcome === "failed") {
    return { sessiondVersion, keeperFailedVersion: version, error: move.error };
  }
  const keeperSaid = (await readUpdateState())?.keeperFailedVersion;
  return {
    sessiondVersion,
    keeperFailedVersion: undefined,
    ...(keeperSaid ? { error: undefined } : {}),
  };
}

/**
 * The keeper by itself (`--keeper-only`): hand it over to the running build
 * and say what became of it. It finishes an update already announced when its
 * build landed, so it announces nothing of its own; a machine that waited on
 * its keeper the way builds before this one did waits no more.
 */
async function handOverKeeperAlone(version: string): Promise<void> {
  const move = await handOver(version);
  await say(
    `keeper ${version}: ${move.outcome}${move.outcome === "failed" ? ` (${move.error})` : ""}`
  );
  await say(`pruned: ${pruneLine(await prune())}`);
  const waited = (await readUpdateState())?.phase === "waiting-sessions";
  await writeState({
    ...(await keeperState(move, version)),
    ...(waited ? { phase: "installed", heldChildren: undefined } : {}),
  });
}

/** A file's size in bytes, 0 when it is not there. */
const sizeOf = (path: string): number =>
  statSync(path, { throwIfNoEntry: false })?.size ?? 0;

/** What SQLite's `PRAGMA quick_check` says of the database at `path`: `ok` when it is sound. */
function quickCheck(path: string): string {
  // Read-write and never written: a read-only open of a WAL database with no
  // `-shm` beside it is refused on macOS's SQLite.
  const handle = new Database(path, { readwrite: true });
  try {
    return handle
      .query<{ quick_check: string }, []>("PRAGMA quick_check")
      .all()
      .map((row) => row.quick_check)
      .join("; ");
  } finally {
    handle.close();
  }
}

/**
 * Throws, before anything is copied or swapped, when the disk the hub's
 * database is on has less free than twice the database (its file and WAL):
 * room for the copy made now, and for the copy a rollback puts beside the
 * database before it swaps it in ({@link putBackup}).
 */
async function requireRoom(db: string, version: string): Promise<void> {
  const needed = 2 * (sizeOf(db) + sizeOf(`${db}-wal`));
  const free = await freeBytes(dirname(db));
  if (free < needed) {
    throw new Error(
      updatesWords.noRoomForDatabaseCopy(
        version,
        humanSize(needed),
        humanSize(free)
      )
    );
  }
}

/**
 * Every file of `kind` (core update-copies.ts `updaterFiles`) but `kept`'s and its sidecars',
 * removed, each said with its size. Called only once `kept` is written whole
 * and SQLite checks it `ok`: one of each is kept, and there is never a moment
 * with none.
 */
async function dropOlder(
  db: string,
  kind: "pre" | "migrated",
  kept: string
): Promise<void> {
  const folder = dirname(db);
  for (const { file, name } of updaterFiles(db, kind)) {
    if (file === basename(kept)) {
      continue;
    }
    const path = join(folder, name);
    const size = sizeOf(path);
    await rm(path, { force: true });
    await say(updatesWords.olderCopyRemoved(path, humanSize(size)));
  }
}

/**
 * `VACUUM INTO` a copy of the hub database beside it, named for the build it
 * belongs to: one read transaction, so the copy is the database as one commit
 * left it while the hub goes on writing. The hub keeps its file in WAL (hub
 * db/wal.ts): the read sees every commit up to its start, in the WAL or the
 * file, never waits on the hub's writes, and the copy is one file in
 * rollback-journal mode, whole by itself. It is written under another name
 * first and takes the copy's only once SQLite checks it `ok`, so a copy that
 * fails (no room, a bad read) throws before anything is swapped and leaves
 * the copy before it in place; once it stands, the copies before it go
 * ({@link dropOlder}). A journal left beside the copy's name is removed
 * first: opened beside this one, SQLite would play it in.
 */
async function backUpDatabase(db: string, previous: string): Promise<string> {
  const copy = `${db}.pre-${previous}.bak`;
  const writing = `${db}.copying`;
  const clear = () => {
    rmSync(writing, { force: true });
    rmSync(`${writing}-journal`, { force: true });
  };
  clear();
  try {
    const handle = new Database(db, { readonly: true });
    try {
      handle.run(`VACUUM INTO '${writing.replaceAll("'", "''")}'`);
    } finally {
      handle.close();
    }
    const check = quickCheck(writing);
    if (check !== "ok") {
      throw new Error(`The database copy ${writing} is not sound: ${check}`);
    }
  } catch (error) {
    clear();
    throw error;
  }
  rmSync(`${copy}-journal`, { force: true });
  renameSync(writing, copy);
  await dropOlder(db, "pre", copy);
  return copy;
}

async function applyBuild(version: string): Promise<void> {
  const installed = await readInstallation();
  if (!installed) {
    throw new Error("This machine has no binary installation");
  }
  if (await readTrial()) {
    throw new Error(
      "An update's trial is still open; it is decided before another build is applied"
    );
  }
  const manifest = await readStaged(version);
  const running = await readRunningManifest();
  if (manifest.sequence <= running.sequence) {
    throw new Error(
      `Refusing build ${version}: its sequence ${manifest.sequence} is not above the running ${running.sequence}`
    );
  }
  const previous = installed.installedVersion;
  const units = trialUnits(installed.role);
  // Every update of the hub copies its database, and a rollback puts the
  // copy back: a build can leave rows its predecessor cannot read with or
  // without a migration of its own.
  // The database the hub's unit opens, never one resolved from this helper's
  // own environment (the agent's, which names none): a machine whose hub
  // runs on a CAWCO_DB_PATH copies that file.
  const db = installed.role === "hub" ? await installedHubDbPath() : undefined;
  if (db) {
    await requireRoom(db, version);
  }
  await writeState({ phase: "installing", heldChildren: undefined });
  const backup = db ? await backUpDatabase(db, previous) : undefined;
  if (backup) {
    await say(`database copy ${backup}`);
  }
  const awake = new AwakeTime().start();
  const swappedAt = Math.floor(awake.now() / 1000);
  const trial: TrialMarker = {
    version,
    previous,
    role: installed.role,
    swappedAt,
    decideBy: swappedAt + TRIAL_WINDOW_S,
    ...(backup && db ? { dbBackup: backup, dbPath: db } : {}),
  };
  // From here the trial is open, and only a decision closes it.
  await writeJsonAtomic(trialPath(), trial);
  try {
    await pointCurrentAt(version);
    await writeJsonAtomic(installationPath(), {
      ...installed,
      installedVersion: version,
    });
    // The units as the new build writes them, then the restart onto them: a
    // socket whose addresses moved is rebound in the refresh (its dashboard
    // stopped), and the restart starts the dashboard on it.
    await refreshServiceUnits(version);
    await say(`swap ${previous} -> ${version}; restarting ${units.join(", ")}`);
    await recordApply({
      kind: "swap",
      error: null,
      from: previous,
      restarting: units,
      version,
    });
    // The keeper is left alone: it is the one piece that holds sessions, and
    // it is handed over only once the new build has answered.
    await svc("restart", units);
  } catch (error) {
    // What did not happen shows in the verification: the build is not healthy.
    await say(`swap ${version}: ${message(error)}`);
    await recordApply({
      kind: "swap",
      error: message(error),
      from: previous,
      restarting: [],
      version,
    });
  }
  await decide(trial, awake);
}

/**
 * Carries the trial to its end: the decision it already holds, or the one the
 * verification makes now, on `awake`, the clock made at the swap or at a
 * resumed helper's start. Either way the build has a whole window from here:
 * its units have just been restarted, or are starting with the helper.
 */
async function decide(start: TrialMarker, awake: AwakeTime): Promise<void> {
  let trial = start;
  if (!trial.decision) {
    trial = {
      ...trial,
      decideBy: Math.floor(awake.now() / 1000) + TRIAL_WINDOW_S,
    };
    await writeJsonAtomic(trialPath(), trial);
    const problem = await settle(trial, awake).finally(() => awake.stop());
    trial = (await readTrial()) ?? trial;
    trial = problem
      ? {
          ...trial,
          decision: "roll-back",
          reason: problem.said,
          ...(problem.hubSilent ? { hubSilent: true as const } : {}),
        }
      : { ...trial, decision: "confirm" };
    await writeJsonAtomic(trialPath(), trial);
    await say(
      problem
        ? `decide ${trial.version}: roll back (${problem.said})${causeWords(rollbackCause(trial), trial)}`
        : `decide ${trial.version}: confirm`
    );
  }
  await (trial.decision === "confirm" ? confirm(trial) : rollBack(trial));
}

/**
 * The trial from the restart to its verdict, in the order the machine needs it.
 * The update is installing (the hub keeps this machine's new session starts)
 * only until the new build answers and its keeper has been handed over to;
 * then the state says installed, with what became of the keeper, and starts
 * go through while the build is watched for the rest of its trial. The
 * verdict is the problem that decides a rollback, or `undefined` to confirm.
 * A keeper that cannot start is no verdict on the build: the keeper before
 * stays the machine's, untouched, and the state says so.
 */
async function settle(
  start: TrialMarker,
  awake: AwakeTime
): Promise<RollbackReason | undefined> {
  const hubStarts = new HubStarts(() => awake.awakeNow());
  const up = await verify(start, 0, awake, hubStarts);
  if (up) {
    return up;
  }
  let trial = (await readTrial()) ?? start;
  if (!trial.keeperDone) {
    const move = await handOver(trial.version);
    await say(
      `keeper ${trial.version}: ${move.outcome}${move.outcome === "failed" ? ` (${move.error})` : ""}`
    );
    trial = { ...trial, keeperDone: true };
    await writeJsonAtomic(trialPath(), trial);
    const manifest = await readStaged(trial.version);
    await writeState({
      // A build that installed says no earlier failure; a keeper that could not start says its own.
      error: undefined,
      ...(await keeperState(move, trial.version)),
      phase: "installed",
      heldChildren: undefined,
      installedVersion: trial.version,
      availableVersion: trial.version,
      channel: manifest.channel,
      notes: manifest.notes,
      landed: {
        at: Date.now(),
        outcome: "installed",
        version: trial.version,
        notes: manifest.notes,
      },
    });
    await say(`installed ${trial.version}; the trial goes on to its verdict`);
  }
  return verify(trial, CONFIRM_MS, awake, hubStarts);
}

/**
 * What decided a rollback, for the failed-version rule (core
 * binary-updates.ts `rolledBack`): the hub's silence after this machine
 * slept during the trial is the sleep's, not the hub's or the build's.
 */
const rollbackCause = (trial: TrialMarker): RollbackCause => {
  if (!trial.hubSilent) {
    return "own";
  }
  return (trial.sleptMs ?? 0) > 0 ? "slept" : "hub-silent";
};

/** The decide line's words on what a rollback's cause makes of it. */
const causeWords = (cause: RollbackCause, trial: TrialMarker): string => {
  switch (cause) {
    case "own":
      return "";
    case "hub-silent":
      return "; the hub's silence, not the build's";
    case "slept":
      return `; the hub's silence after this machine slept ${secondsOf(trial.sleptMs ?? 0)}s of the trial, not the build's, and no try of it`;
    default:
      unhandled("rollback cause", cause);
  }
};

/**
 * Whether the trial build is healthy (see probeHealth, with the agent holding
 * its keeper connection) for `holdMs` (0: the first time it answers), unbroken
 * by a problem of its own, a part of it starting again included; a stretch the
 * hub says nothing in pauses the count:
 * `undefined` when it is, the problem that kept it from health when it is not
 * healthy at its deadline ({@link TrialWatch}'s `#kept`). A running migration
 * moves the deadline, up to {@link MIGRATION_CAP_MS}.
 *
 * Every verification says what it waits on and how it ends, in the journal
 * and in `apply.log`: each new answer as it changes (and again every 10s while
 * it does not), each migration that moves the deadline, and the verdict with
 * its time and attempt count. A rollback's reason is then in the log of the
 * unit that decided it, not only in the update state.
 *
 * ITS CLOCK IS THIS MACHINE'S AWAKE TIME (`awake`, core awake-time.ts). A
 * sleep read before an answer is weighed moves the deadline out by its
 * length, and to at least {@link WAKE_GRACE_MS} past the wake, so the probes
 * the network was not back for count against nothing; the hold counts awake
 * time only. The sleep is written on the trial (`sleptMs`) and said. A clock
 * set back takes the deadline back with it, and the moment of the swap every
 * part must have started after.
 */
async function verify(
  start: TrialMarker,
  holdMs: number,
  awake: AwakeTime,
  hubStarts: HubStarts
): Promise<RollbackReason | undefined> {
  const installation = await readInstallation();
  if (!installation) {
    return {
      said: "This machine has no binary installation",
      hubSilent: false,
    };
  }
  const id = await machineId();
  const watch = new TrialWatch(start, holdMs, awake);
  if (holdMs) {
    await watch.allowWindow();
  }
  await say(
    `verify ${start.version}: probing ${installation.hubUrl} every 1s; ${holdMs ? `healthy for ${holdMs / 1000}s confirms` : "waiting for it to answer"}, not healthy at ${new Date((watch.trial.decideBy ?? 0) * 1000).toISOString()} rolls back`
  );
  for (;;) {
    const stuck = await watch.followMigration();
    if (stuck) {
      return { said: stuck, hubSilent: false };
    }
    const verdict = await watch.weigh(
      await probeHealth({
        installation: { ...installation, role: watch.trial.role },
        machineId: id,
        sinceMs: watch.trial.swappedAt * 1000 - awake.setBackMs,
        ...watch.probeBy(),
        version: watch.trial.version,
        requireCustody: true,
        hubStarts,
      })
    );
    if (verdict.done) {
      return verdict.problem;
    }
    await Bun.sleep(1000);
  }
}

/** The timing inside a problem, which changes every attempt while what it says does not. */
const TIMING = / (?:after|in) \d+ms/gu;

/** One problem heard, and the awake time it stood: from the look before it to its own. */
interface Stood {
  from: number;
  problem: HealthProblem;
  to: number;
}

/** Problems that are one: the same part, silent or not. What came back inside them may change from attempt to attempt. */
const sameProblem = (a: HealthProblem, b: HealthProblem): boolean =>
  a.part === b.part && a.hubSilent === b.hubSilent;

/** What a part of the build is called in a line a person reads. */
const PART: Record<keyof Starts, string> = {
  agent: "this machine's agent",
  dashboard: "the dashboard",
  hub: "the hub",
  keeper: "the process that keeps this machine's sessions running",
};

/** The part that started again between two healthy answers, when one did: both say which start of it runs, and not the same one. The keeper is named before the agent, which its service manager restarts with it. */
const startedAgain = (was: Starts, now: Starts): keyof Starts | undefined =>
  (["hub", "keeper", "agent", "dashboard"] as const).find(
    (part) =>
      was[part] !== undefined &&
      now[part] !== undefined &&
      was[part] !== now[part]
  );

/** One verification's running account: the trial as it stands, the streak, the problems since it was last healthy, and what was last said. */
class TrialWatch {
  trial: TrialMarker;
  readonly #awake: AwakeTime;
  readonly #holdMs: number;
  readonly #started: number;
  /** The clock's sleep this watch has moved the deadline for. */
  #sleptSeen: number;
  /** How far the clock was set back that this watch has moved the deadline for. */
  #setBackSeen: number;
  #attempts = 0;
  /**
   * The healthy streak: how long it has held, when the last healthy answer
   * came, and whether the hub has fallen silent since. A stretch the hub
   * says nothing in (cli binary-health.ts `hubSilent`: no answer, no
   * connection, an answer not about the row, a hub just started again that
   * has not heard from this machine yet) is the hub's, never the
   * build's: it pauses the streak, and from the last healthy answer to the
   * next counts neither toward the hold nor against it. A problem that is
   * the build's own ends the streak, and so does a part that started again
   * since (`starts`), which no probe need have found down ({@link #again}):
   * either is a break in the hold ({@link #breaks}).
   */
  #streak:
    | { heldMs: number; lastAt: number; paused: boolean; starts: Starts }
    | undefined;
  /** How many times the hold has been broken. */
  #broken = 0;
  /** How many times a part of the build was seen to have started again in the hold, and the last of them as it was said. */
  #startedAgain: { last?: HealthProblem; times: number } = { times: 0 };
  /**
   * What stood between the build and health since it last was healthy (or
   * since this verification began), oldest first, no further back than
   * {@link CONFIRM_MS}: what {@link #kept} finds a rollback's reason in.
   */
  #stood: Stood[] = [];
  /** When this watch last heard anything of the build, in awake time. */
  #heardAt: number;
  #lastSaid: { at: number; problem: string } | undefined;
  #migrating = false;

  constructor(trial: TrialMarker, holdMs: number, awake: AwakeTime) {
    this.trial = trial;
    this.#holdMs = holdMs;
    this.#awake = awake;
    this.#started = awake.awakeNow();
    this.#heardAt = this.#started;
    this.#sleptSeen = awake.sleptMs;
    this.#setBackSeen = awake.setBackMs;
  }

  /** The deadline stands a whole {@link TRIAL_WINDOW_S} from now at least. */
  async allowWindow(): Promise<void> {
    const decideBy = Math.ceil(this.#awake.now() / 1000 + TRIAL_WINDOW_S);
    if (decideBy > (this.trial.decideBy ?? 0)) {
      this.trial = { ...this.trial, decideBy };
      await writeJsonAtomic(trialPath(), this.trial);
    }
  }

  /**
   * The deadline the next probe's requests end by, once a problem stands to
   * decide the trial with. With none (the build's last answer was healthy, or
   * none was asked for yet) each request gets its whole quiet spell: a
   * healthy build's hold runs past the deadline, and one slow answer there
   * is no fault of its.
   */
  probeBy(): { byMs?: number } {
    return this.#stood.length === 0 || this.trial.decideBy === undefined
      ? {}
      : { byMs: this.trial.decideBy * 1000 };
  }

  /** Awake time since this verification began. */
  #elapsed(): string {
    return `${((this.#awake.awakeNow() - this.#started) / 1000).toFixed(1)}s`;
  }

  /**
   * A sleep of `ms` just read: the deadline moves out by it, and to at least
   * {@link WAKE_GRACE_MS} past now, and the trial says how long it slept. A
   * healthy streak is paused: its next healthy answer goes on from where it
   * stood, the sleep counted neither way.
   */
  async #slept(ms: number): Promise<void> {
    const nowS = this.#awake.now() / 1000;
    const decideBy = Math.ceil(
      Math.max(
        (this.trial.decideBy ?? nowS) + ms / 1000,
        nowS + WAKE_GRACE_MS / 1000
      )
    );
    this.trial = {
      ...this.trial,
      decideBy,
      sleptMs: (this.trial.sleptMs ?? 0) + ms,
    };
    await writeJsonAtomic(trialPath(), this.trial);
    if (this.#streak) {
      this.#streak.paused = true;
    }
    this.#lastSaid = undefined;
    await say(
      `verify ${this.trial.version}: this machine slept ${secondsOf(ms)}s at ${this.#elapsed()} of awake time; the deadline moves to ${new Date(decideBy * 1000).toISOString()}, the hub given ${WAKE_GRACE_MS / 1000}s after the wake`
    );
  }

  /** The clock was set back by `ms`: the deadline goes back with it, so the build keeps the time it had left. */
  async #setBack(ms: number): Promise<void> {
    const { decideBy } = this.trial;
    if (decideBy !== undefined) {
      this.trial = { ...this.trial, decideBy: Math.ceil(decideBy - ms / 1000) };
      await writeJsonAtomic(trialPath(), this.trial);
    }
    await say(
      `verify ${this.trial.version}: this machine's clock was set back ${secondsOf(ms)}s at ${this.#elapsed()}; the deadline goes back with it`
    );
  }

  /**
   * The hold is broken: a part of the build went down, or started again. The
   * first time, the deadline moves out to a whole window from now, for the
   * part to come back in and hold ({@link CONFIRM_MS}).
   */
  async #breaks(): Promise<void> {
    this.#broken += 1;
    if (this.#broken === 1) {
      await this.allowWindow();
    }
  }

  /** A running migration moves the deadline; one past its cap is the answer. */
  async followMigration(): Promise<string | undefined> {
    const running = await migrationRunning(this.trial.dbPath);
    if (running !== this.#migrating) {
      this.#migrating = running;
      await say(
        running
          ? `verify ${this.trial.version}: the hub is migrating its database; the deadline moves with it (at most ${MIGRATION_CAP_MS / 1000} seconds)`
          : `verify ${this.trial.version}: the migration ended at ${this.#elapsed()}`
      );
    }
    if (!running) {
      return undefined;
    }
    if (this.#awake.awakeNow() > this.#started + MIGRATION_CAP_MS) {
      return `The hub's migration did not end in ${MIGRATION_CAP_MS / 1000} seconds`;
    }
    const decideBy = Math.floor(this.#awake.now() / 1000) + TRIAL_WINDOW_S;
    if (decideBy - (this.trial.decideBy ?? 0) >= 10) {
      this.trial = { ...this.trial, decideBy };
      await writeJsonAtomic(trialPath(), this.trial);
    }
    return undefined;
  }

  /** One probe's answer, weighed: done with the problem that decides it, or done healthy, or not done. */
  async weigh(
    probed: Probed
  ): Promise<{ done: boolean; problem?: HealthProblem }> {
    this.#attempts += 1;
    // Read before the answer: one that came in just after a wake was asked
    // of a network that was not back yet. The beat may have read it first.
    this.#awake.look();
    const slept = this.#awake.sleptMs - this.#sleptSeen;
    if (slept > 0) {
      this.#sleptSeen = this.#awake.sleptMs;
      await this.#slept(slept);
    }
    const setBack = this.#awake.setBackMs - this.#setBackSeen;
    if (setBack > 0) {
      this.#setBackSeen = this.#awake.setBackMs;
      await this.#setBack(setBack);
    }
    switch (probed.kind) {
      case "healthy":
        return this.#healthy(probed.starts);
      case "problem":
        this.#stands(probed.problem);
        return this.#unhealthy(probed.problem);
      case "cut":
        return (await this.#decided(probed.said)) ?? { done: false };
      default:
        unhandled("probe", probed);
    }
  }

  /** `problem` stood from the last word heard of the build until now. */
  #stands(problem: HealthProblem): void {
    const now = this.#awake.awakeNow();
    this.#stood = [
      ...this.#stood.filter((one) => one.to > now - CONFIRM_MS),
      { from: this.#heardAt, problem, to: now },
    ];
    this.#heardAt = now;
  }

  /**
   * The problem that kept the build from being confirmed: of those that stood
   * in the last {@link CONFIRM_MS}, the time it had to be healthy for, the
   * one that stood longest (the later of two that stood as long), as it was
   * last said. A trial whose problem changed part way is so named by what it
   * was left with: the hub that took a minute to start, long up, is no reason
   * for the agent that then never registered, and neither is one bad answer
   * at the very end for what held until then. The hub's silence stands for
   * none of a build that started again more than once in the hold: a start is
   * the part's own word, whatever its hub was doing.
   */
  #kept(): HealthProblem | undefined {
    const since = this.#awake.awakeNow() - CONFIRM_MS;
    let longest: { ms: number; problem: HealthProblem } | undefined;
    for (const { problem } of this.#stood) {
      const ms = this.#stood
        .filter((one) => sameProblem(one.problem, problem))
        .reduce(
          (sum, one) => sum + Math.max(0, one.to - Math.max(one.from, since)),
          0
        );
      if (!longest || ms >= longest.ms) {
        longest = { ms, problem };
      }
    }
    const { last, times } = this.#startedAgain;
    return longest?.problem.hubSilent && times > 1 ? last : longest?.problem;
  }

  /**
   * The verdict once the deadline is past: what kept the build from health
   * ({@link #kept}), with `last`, what the last probe came to, beside it in
   * the log where that is something else. The hub's silence decides as any
   * problem does: a rollback that is no verdict on the build (core
   * binary-updates.ts `HUB_SILENT_TRIALS`).
   */
  async #decided(
    last: string
  ): Promise<{ done: true; problem: HealthProblem } | undefined> {
    const problem =
      this.#awake.now() / 1000 > (this.trial.decideBy ?? 0)
        ? this.#kept()
        : undefined;
    if (!problem) {
      return undefined;
    }
    const beside =
      last === problem.said ? "" : `; the last probe, no reason of it: ${last}`;
    await say(
      `verify ${this.trial.version}: not healthy at its deadline, ${this.#elapsed()} after ${this.#attempts} attempts: ${problem.said}${beside}`
    );
    return { done: true, problem };
  }

  async #unhealthy(
    problem: HealthProblem
  ): Promise<{ done: boolean; problem?: HealthProblem }> {
    const { version } = this.trial;
    const streak = this.#streak;
    if (!problem.hubSilent) {
      if (streak) {
        await this.#breaks();
      }
      this.#streak = undefined;
    } else if (streak && !streak.paused && this.#holdMs) {
      streak.paused = true;
      await say(
        `verify ${version}: the hub fell silent at ${this.#elapsed()} with ${(streak.heldMs / 1000).toFixed(1)}s of ${this.#holdMs / 1000}s held; the hold waits for it`
      );
    }
    const decided = await this.#decided(problem.said);
    if (decided) {
      return decided;
    }
    const gist = problem.said.replace(TIMING, "");
    const said = this.#lastSaid;
    if (
      !said ||
      said.problem !== gist ||
      this.#awake.awakeNow() - said.at >= VERIFY_REPEAT_MS
    ) {
      this.#lastSaid = { at: this.#awake.awakeNow(), problem: gist };
      await say(
        `verify ${version}: attempt ${this.#attempts} at ${this.#elapsed()}: ${problem.said}`
      );
    }
    return { done: false };
  }

  /**
   * `part` of the build started again since the last healthy answer: it was
   * not up for the time between them, whatever both answers said, so the hold
   * is broken ({@link #breaks}) and begins again from now. Past the deadline
   * it decides the trial. What the update restarts itself has started before
   * the hold begins ({@link settle}).
   */
  async #again(
    part: keyof Starts,
    streak: { heldMs: number },
    starts: Starts
  ): Promise<{ done: boolean; problem?: HealthProblem }> {
    const { version } = this.trial;
    const held = Math.round(streak.heldMs / 1000);
    const problem: HealthProblem = {
      part,
      hubSilent: false,
      said: `${PART[part]} didn't stay up: it started again ${held}s into the ${this.#holdMs / 1000}s it has to hold`,
    };
    this.#stands(problem);
    this.#startedAgain = {
      last: problem,
      times: this.#startedAgain.times + 1,
    };
    await this.#breaks();
    const decided = await this.#decided(problem.said);
    if (decided) {
      return decided;
    }
    // The build is up on this very answer: nothing stands against it now, and
    // the next probe is waited on in full (`probeBy`).
    this.#stood = [];
    this.#streak = {
      heldMs: 0,
      lastAt: this.#awake.awakeNow(),
      paused: false,
      starts,
    };
    this.#lastSaid = undefined;
    await say(
      `verify ${version}: ${problem.said}, at ${this.#elapsed()}; the hold begins again`
    );
    return { done: false };
  }

  async #healthy(
    starts: Starts
  ): Promise<{ done: boolean; problem?: HealthProblem }> {
    const { version } = this.trial;
    const streak = this.#streak;
    const again = streak && startedAgain(streak.starts, starts);
    if (again) {
      return await this.#again(again, streak, starts);
    }
    const now = this.#awake.awakeNow();
    this.#stood = [];
    this.#heardAt = now;
    if (streak === undefined) {
      this.#streak = { heldMs: 0, lastAt: now, paused: false, starts };
      this.#lastSaid = undefined;
      await say(
        `verify ${version}: healthy at ${this.#elapsed()}, attempt ${this.#attempts}${this.#holdMs ? `; confirming once it has held for ${this.#holdMs / 1000}s` : ""}`
      );
    } else if (streak.paused) {
      // The silent stretch, from the last healthy answer to this one, is the hub's.
      await say(
        `verify ${version}: the hub answered again at ${this.#elapsed()}, ${((now - streak.lastAt) / 1000).toFixed(1)}s after its last healthy answer, counted for nothing; ${(streak.heldMs / 1000).toFixed(1)}s of ${this.#holdMs / 1000}s held`
      );
      this.#streak = { ...streak, lastAt: now, paused: false };
      this.#lastSaid = undefined;
    } else {
      this.#streak = {
        ...streak,
        heldMs: streak.heldMs + now - streak.lastAt,
        lastAt: now,
      };
    }
    if ((this.#streak?.heldMs ?? 0) < this.#holdMs) {
      return { done: false };
    }
    if (this.#holdMs) {
      await say(
        `verify ${version}: healthy for ${this.#holdMs / 1000}s at ${this.#elapsed()}, attempt ${this.#attempts}`
      );
    }
    return { done: true };
  }
}

/**
 * The build stays: its landing and its keeper's outcome were written when it
 * answered ({@link settle}); a recorded failure it outlives ends (core
 * `failureAfterInstall`); it joins the install order, the trial ends, and
 * the prune keeps it and the one installed before it (and on the hub's
 * machine, their archives), with every build a live process still runs from.
 */
async function confirm(trial: TrialMarker): Promise<void> {
  // Here and not when the state says installed: a trial of the failed build
  // that rolls back again counts on the failure it had (core `rolledBack`).
  const { sequence } = await readStaged(trial.version);
  await writeState(
    failureAfterInstall((await readUpdateState()) ?? {}, sequence)
  );
  // In the install order before the trial goes: a helper that stops between
  // the two resumes the confirm and records it again, to the same order.
  await recordInstall(trial.version, trial.previous);
  await rm(trialPath(), { force: true });
  await say(`confirmed ${trial.version}`);
  // What went on for it before the swap stays on.
  await forgetPins();
  await say(`pruned: ${pruneLine(await prune())}`);
}

/**
 * The previous build back, on every unit: the update says installing again
 * while it restarts them (the hub keeps this machine's new starts), `current`
 * and the installation point at the previous build, the database copy replaces
 * the database the trial left (which is kept beside it with its journal or
 * WAL, until a later rollback's replaces it, {@link putBackup}; a copy that
 * cannot go in is said, and the build rolled back to runs on the database the
 * trial left, or, where the trial migrated it, its hub stays stopped saying
 * so), and every unit that runs from `current` is restarted, so none is left on the
 * build that failed. A keeper handed over to the build that failed is handed
 * over again, to the build rolled back to, which keeps the sessions the failed
 * build's keeper started where they run until each ends or sleeps: the keeper
 * follows the build the machine runs, and no session is cut for it.
 * The build is then the failed one (core binary-updates.ts `rolledBack`):
 * for good when its own fault decided the rollback; when only the hub's
 * silence did, auto-update takes it up again once the hub answers, up to
 * `HUB_SILENT_TRIALS` trials in a row.
 */
async function rollBack(start: TrialMarker): Promise<void> {
  let trial = start;
  const installed = await readInstallation();
  if (!installed) {
    throw new Error("This machine has no binary installation");
  }
  const units = trialUnits(trial.role);
  await writeState({ phase: "installing" });
  await pointCurrentAt(trial.previous);
  await writeJsonAtomic(installationPath(), {
    ...installed,
    installedVersion: trial.previous,
  });
  await say(`roll back ${trial.version} -> ${trial.previous}: current moved`);
  // The copy goes back, or the rollback goes on without it: either way the
  // units restart below, so the build rolled back to runs, on the copy or on
  // the database the trial left (its hub stops on that only when the trial
  // migrated it, core migration-state.ts), and the state says which.
  const { dbBackup, dbPath } = trial;
  let notPutBack: string | undefined;
  if (dbBackup && dbPath && !trial.dbRestored) {
    try {
      trial = await dropEarlierAside(dbPath, trial);
      const aside = await restoreDatabase(dbPath, dbBackup, trial.version);
      trial = { ...trial, dbRestored: true };
      await writeJsonAtomic(trialPath(), trial);
      await dropOlderAsides(dbPath, aside);
    } catch (error) {
      notPutBack = updatesWords.databaseNotPutBack(
        dbPath,
        message(error),
        dbBackup,
        trial.previous,
        (await unknownMigrations(dbPath)) !== undefined
      );
      await say(`roll back ${trial.version}: ${notPutBack}`);
    }
  }
  // Before the units restart, so the agent rolled back to starts beside its own.
  const pinsBack = await putBackPins(trial.version, trial.previous);
  // The units as the build rolled back to writes them. A build from before
  // the refresh refuses `--services`, which is said, and its units stay as
  // the failed build wrote them.
  await refreshServiceUnits(trial.previous);
  // A build from before the preview server serves its previews from its
  // hub: the preview server's unit goes, so it holds none of their ports.
  let restarting = units;
  if (units.includes("preview") && !(await runsPreviewServer(trial.previous))) {
    restarting = units.filter((id) => id !== "preview");
    try {
      await svc("uninstall", ["preview"]);
      await say(
        `roll back ${trial.version}: ${trial.previous} serves its previews from its hub: the preview server's unit is gone`
      );
    } catch (error) {
      await say(
        `roll back ${trial.version}: the preview server's unit stays: ${message(error)}`
      );
    }
  }
  try {
    await svc("restart", restarting);
    await say(`roll back ${trial.version}: restarted ${restarting.join(", ")}`);
  } catch (error) {
    await say(`roll back ${trial.version}: restart: ${message(error)}`);
  }
  if ((await readKeeperVersion()) === trial.version) {
    const back = await handOver(trial.previous);
    await say(
      `roll back ${trial.version}: keeper to ${trial.previous}: ${back.outcome}${back.outcome === "failed" ? ` (${back.error})` : ""}`
    );
  }
  const manifest = await readStaged(trial.version).catch(() => undefined);
  const cause = rollbackCause(trial);
  const failed = rolledBack(
    (await readUpdateState()) ?? {},
    { version: trial.version, sequence: manifest?.sequence },
    cause
  );
  await writeState({
    phase: "failed-rolled-back",
    installedVersion: trial.previous,
    sessiondVersion: await readKeeperVersion(),
    ...failed,
    availableVersion: trial.version,
    ...(manifest ? { channel: manifest.channel, notes: manifest.notes } : {}),
    error: [
      trial.reason ?? "The new build did not become healthy",
      trial.dbPath === undefined || trial.dbRestored !== true
        ? notPutBack
        : updatesWords.databasePutBack(movedAside(trial.dbPath, trial.version)),
      rollbackWords(cause, failed, trial),
      pinsBack,
    ]
      .filter(Boolean)
      .join("; "),
    landed: { at: Date.now(), outcome: "rolled-back", version: trial.version },
  });
  await rm(trialPath(), { force: true });
  await say(`rolled back ${trial.version}`);
  await say(`pruned: ${pruneLine(await prune())}`);
}

/** What a rollback the hub's silence decided says of the build's next try ({@link rolledBack}), and one a sleep lost that it slept; nothing for the build's own fault. */
function rollbackWords(
  cause: RollbackCause,
  failed: RecordedFailure,
  trial: TrialMarker
): string | undefined {
  const { version } = trial;
  switch (cause) {
    case "own":
      return undefined;
    case "slept":
      return updatesWords.sleptThroughTrial(
        version,
        Math.max(1, Math.round((trial.sleptMs ?? 0) / 60_000))
      );
    case "hub-silent":
      return failedForGood(failed, version)
        ? updatesWords.hubSilentTooOften(version, failed.hubSilentTrials ?? 0)
        : updatesWords.triedAgainOnceHubAnswers(version);
    default:
      unhandled("rollback cause", cause);
  }
}

/**
 * The harnesses that went on for `version` before the swap (binary-update.ts
 * `putOnPins`) put back for `runs` (pin-record.ts `pinsBackFor`). What did
 * not go back is said in the log, and answered for the state's error.
 */
function putBackPins(
  version: string,
  runs: string
): Promise<string | undefined> {
  return pinsBackFor(version, runs, {
    back: (what) =>
      say(`${version} does not run: ${what} went back on for ${runs}`),
    failed: say,
  });
}

/** One stop of the hub's unit, said; one that failed or did not answer is said and waited past by the lock. */
async function stopHub(version: string): Promise<void> {
  await readWithin(SERVICE_TIMEOUT_MS, () => stopService("hub"))
    .then((stopped) => {
      switch (stopped.kind) {
        case "answered":
          return say(`roll back ${version}: hub stopped for the database`);
        case "unanswered":
          return say(
            `roll back ${version}: ${unansweredService("stopping the hub", stopped.after)}`
          );
        default:
          unhandled("read", stopped);
      }
    })
    .catch((error) =>
      say(`roll back ${version}: stopping the hub: ${message(error)}`)
    );
}

/**
 * The hub stopped, and kept off its database: the helper takes the hub's own
 * lock (core db-lock.ts), which it gets only once no hub process holds it, so
 * the hub that was stopped is gone. While the helper holds it, a hub any unit
 * starts (the dashboard's and the agent's units want the hub's, so their
 * restarts start it again after a stop; launchd's KeepAlive) refuses the
 * database before it opens it. A hub still holding it is stopped again; one
 * still there after {@link SERVICE_TIMEOUT_MS} throws, and the database is
 * left as it is: the rollback goes on without the copy ({@link rollBack}).
 */
async function holdDatabase(db: string, version: string): Promise<void> {
  const end = Date.now() + SERVICE_TIMEOUT_MS;
  for (;;) {
    await stopHub(version);
    try {
      await lockDatabase(db);
      return;
    } catch (error) {
      if (!(error instanceof DatabaseHeld)) {
        throw error;
      }
      if (Date.now() > end) {
        throw new Error(
          `the hub still holds ${db} ${SERVICE_TIMEOUT_MS / 1000}s after it was stopped, so its copy is not put back under it`,
          { cause: error }
        );
      }
      await say(
        `roll back ${version}: a hub process still holds the database; it is stopped again`
      );
    }
    await Bun.sleep(250);
  }
}

/**
 * The hub is stopped, gone and held off while its database is swapped
 * ({@link holdDatabase}); the copy goes in ({@link putBackup}); the hub's lock
 * is let go, and the restart that follows starts the hub on the copy, or, when
 * the copy did not go in (this throws why), on the database as the trial left
 * it. The database the trial left, moved aside.
 */
async function restoreDatabase(
  db: string,
  backup: string,
  version: string
): Promise<string> {
  await holdDatabase(db, version);
  try {
    return await putBackup(db, backup, version);
  } finally {
    await releaseDatabase(db);
    // launchd's job was booted out by the stop: loaded again whether or not
    // the copy went in, so the restart that follows has a hub to start.
    if (process.platform === "darwin") {
      await startAgain(["hub"]);
    }
  }
}

/**
 * Once the database a rollback moved aside is checked `ok`, the ones earlier
 * rollbacks moved aside go ({@link dropOlder}); one that is not `ok` keeps
 * them, and says so. Never throws: the rollback is done.
 */
async function dropOlderAsides(db: string, aside: string): Promise<void> {
  try {
    const check = quickCheck(aside);
    if (check !== "ok") {
      await say(
        `${aside} is not sound (${check}), so the databases earlier rollbacks moved aside are kept`
      );
      return;
    }
    await dropOlder(db, "migrated", aside);
  } catch (error) {
    await say(
      `the databases earlier rollbacks moved aside are kept: ${message(error)}`
    );
  }
}

/**
 * The database an earlier rollback of this same build moved aside, removed
 * before this one's is: {@link putBackup} takes a file already there for its
 * own, half done, so the database this trial left went nowhere, and with it
 * the sessions started in it (hub db/undone-trial.ts). Once per rollback
 * (`asideCleared`, on the trial it answers), so a helper that resumes never
 * removes its own.
 */
async function dropEarlierAside(
  db: string,
  trial: TrialMarker
): Promise<TrialMarker> {
  if (trial.asideCleared) {
    return trial;
  }
  const { version } = trial;
  const aside = movedAside(db, version);
  if (existsSync(aside) && !sameFile(db, aside)) {
    for (const suffix of ["", ...SIDECARS]) {
      await rm(`${aside}${suffix}`, { force: true });
    }
    await say(`roll back ${version}: ${aside} of an earlier trial was removed`);
  }
  const cleared = { ...trial, asideCleared: true };
  await writeJsonAtomic(trialPath(), cleared);
  return cleared;
}

/** Whether two paths name one file (a hard link's two names). */
const sameFile = (a: string, b: string): boolean => {
  const one = statSync(a, { throwIfNoEntry: false });
  const other = statSync(b, { throwIfNoEntry: false });
  return (
    one !== undefined &&
    other !== undefined &&
    one.dev === other.dev &&
    one.ino === other.ino
  );
};

/**
 * The copy in place of the database the trial left, which is moved aside to
 * `<db>.migrated-<version>` with every file SQLite keeps beside it, and with
 * no moment at which `db` holds nothing. The hub is held off the database
 * while this runs ({@link holdDatabase}).
 *
 * 1. The copy goes in beside the database, `<db>.restoring`, and SQLite
 *    checks it `ok`. A copy that cannot be put there (no room) or is not
 *    sound throws, and `db` is as it was.
 * 2. The database gets its moved-aside name as a second name (a hard link),
 *    then its sidecars move to that name: a hub its unit killed mid-write
 *    (SIGTERM is the kernel's, hub lifetime.ts) leaves a hot journal, a WAL
 *    holds committed writes not yet checkpointed, and either is only good
 *    beside the file it belongs to.
 * 3. The copy takes the database's name, in one rename.
 *
 * A helper that resumes this finds the moved-aside name already the
 * database's own (step 2 was begun) and goes on; one that finds it another
 * file's (a helper of a build before this one moved it aside, and what is at
 * `db` is no copy of ours) leaves it as it is, and what is beside `db` goes.
 * {@link backUpDatabase} wrote the copy as one file in rollback-journal mode,
 * with no WAL of its own to lose; the hub converts it to WAL as it opens it.
 */
async function putBackup(
  db: string,
  backup: string,
  version: string
): Promise<string> {
  const aside = movedAside(db, version);
  const restoring = `${db}.restoring`;
  try {
    await copyFile(backup, restoring);
    const check = quickCheck(restoring);
    if (check !== "ok") {
      throw new Error(`${restoring} is not sound: ${check}`);
    }
  } catch (error) {
    await rm(restoring, { force: true });
    throw error;
  }
  if (!existsSync(aside) && existsSync(db)) {
    await addName(db, aside);
  }
  const ours = sameFile(db, aside);
  for (const suffix of SIDECARS) {
    const from = `${db}${suffix}`;
    if (!existsSync(from)) {
      continue;
    }
    await (ours && !existsSync(`${aside}${suffix}`)
      ? rename(from, `${aside}${suffix}`)
      : rm(from, { force: true }));
  }
  await rename(restoring, db);
  await say(
    `roll back ${version}: database restored from ${backup}; the database the trial left is ${aside}`
  );
  return aside;
}
