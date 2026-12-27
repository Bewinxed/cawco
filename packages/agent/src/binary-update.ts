/**
 * The machine's side of binary updates: learn of a build from the hub, verify
 * and stage it, and apply it through a service-manager-owned helper once a
 * fence has drained what the restart would cut (`#drain`, below).
 * One code path, whether it runs on the update tick (auto-update on) or
 * because a person pressed "Install now".
 *
 * Nothing here ever goes backwards: every machine is offered the one build its
 * hub found (`/api/binary-updates/latest`), a build whose signed `sequence` is
 * not above the running one is never installed, and no machine installs a
 * build with fewer migrations than the hub's database holds. A machine may
 * run ahead of its hub (an install on a Mac first is the canary before the
 * hub takes a build); the guard is the wire-protocol overlap check, by which
 * a machine other than the hub's own installs only a build whose
 * `protocolRange` overlaps its hub's. One told to install a build its hub
 * does not speak yet waits for its hub (`waiting-for-hub`): the install
 * stands, and goes ahead by itself once the hub runs a build that does,
 * whichever of the hub's machine and this one took the release first.
 */
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { type BackoffPolicy, backoffStep } from "@cawco/core/backoff";
import {
  archiveRefused,
  type SignedRelease,
} from "@cawco/core/binary-distribution";
import {
  type BinaryInstallation,
  binaryRoot,
  helperIsLive,
  liveHelper,
  prune,
  pruneLine,
  readInstallation,
  readKeeperVersion,
  readRunningManifest,
  readTrial,
  readUpdateState,
  SERVICE_IDS,
  updateStatePath,
  versionExecutable,
  writeJsonAtomic,
} from "@cawco/core/binary-installation";
import {
  type BinaryUpdatePhase,
  type BinaryUpdatePolicy,
  type BinaryUpdateState,
  failedForGood,
  failureAfterInstall,
  hubWaitWords,
  type KeptProcess,
  mergeHolds,
  type RestartHold,
  type RestartReadiness,
  type RetiringKeeper,
  type UnmanagedReason,
  UPDATE_DRAIN_MS,
  unmanagedWords,
  waitedOut,
  waitingWords,
} from "@cawco/core/binary-updates";
import { BINARY_WRAPPER, writeWrapper } from "@cawco/core/binary-wrapper";
import { BEAT_MS, readWithin } from "@cawco/core/bounded";
import { timerMs } from "@cawco/core/clock";
import { lookUntil } from "@cawco/core/effect/poll";
import { makeFolder } from "@cawco/core/folders";
import { onInstallMoved } from "@cawco/core/install-watch";
import {
  answers,
  currentKeeper,
  type KeeperName,
  keeperEndpoints,
  keeperService,
  machineEndpoint,
  publishKeeper,
} from "@cawco/core/keepers";
import { machineId } from "@cawco/core/machine-id";
import type { UpdateReport } from "@cawco/core/protocol";
import { verifyManifest } from "@cawco/core/release-manifest";
import {
  type CUT_CODES,
  type CutCode,
  cutCode,
  downloadResumably,
  fileMatches,
} from "@cawco/core/resumable-download";
import { runtimeVersion, standalone } from "@cawco/core/runtime";
import { readRecord } from "@cawco/core/state-file";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { downloadWords } from "@cawco/core/words/downloads";
import { updatesWords } from "@cawco/core/words/updates";
import {
  dataOf,
  type HubAnswer,
  type HubClient,
  hubClient,
  reached,
} from "@cawco/hub/client";
import { Context, Effect, Fiber, Layer, Schedule, Schema } from "effect";
import { z } from "zod";
import { leaveRetiringKeepers } from "./boundary/control";
import { DaemonLinks } from "./daemon-links";
import { letGo, runFork, runPromise } from "./daemon-runtime";
import { provenFetch } from "./hub-proof";
import {
  type KeeperConnection,
  type UnansweredKeeper,
  withEachKeeper,
  withKeepers,
} from "./keepers";
import { pinsBackFor, runBinaryPins } from "./pin-record";
import { type Power, type PowerEvent, watchPower } from "./power";
import { fromPromise } from "./rejected";
import {
  lowerFence,
  raiseFence,
  restartReadiness,
  type SupervisorHolds,
} from "./restart";
import {
  KeeperKept,
  keeperJob,
  keeperJobsHere,
} from "./service-manager/keeper-job";
import {
  HELPER_START_MS,
  type HelperJob,
  helperJobSays,
  launchHelper,
  removeFinishedHelpers,
} from "./service-manager/transient-job";
import { heldSessions } from "./sessiond-client";
import {
  artifactOf,
  stageArchive,
  stagedWhole,
  thisTarget,
} from "./staged-build";

/** How often a machine asks its hub what it offers, told or not: what a push that never came is made up for by. */
const POLL_MS = 60_000;
/**
 * How often the updater tends the keepers, and looks whether an install has
 * lost its helper or a trial its decider ({@link BinaryUpdater}'s `#watch`).
 * What the helper writes is heard as it writes it (core install-watch.ts).
 */
const WATCH_MS = 10_000;
/**
 * A failure with no sequence that a later install outlived: builds before
 * `failedSequence` wrote `failedVersion` without it and never cleared it, so a
 * machine said a build from many installs ago failed (2026-11-17: the hub,
 * edge-runner and cloud-runner said 6829 failed, on 8198). Without its sequence its
 * order is not known, so the last landing decides: an install of another
 * build landed after it (a rollback or an undecided trial of the failed build
 * leaves the landing on that build). Dropped at the agent's load
 * ({@link outlivedFailure}); a failure written since carries its sequence
 * (unless its manifest could not be read).
 */
const unsequencedOutlived = (state: BinaryUpdateState): boolean =>
  state.failedVersion !== undefined &&
  state.failedSequence === undefined &&
  state.landed?.outcome === "installed" &&
  state.landed.version !== state.failedVersion;

/**
 * Whether the recorded failure no longer stands on this build, the one
 * `confirm()` ends (core binary-updates.ts `failureAfterInstall`) held at
 * every load against the running build's sequence (its signed manifest,
 * core binary-installation.ts `readRunningManifest`): a write of this
 * agent's that put back what the helper's confirm cleared is dropped again
 * at the next load. One case keeps it here that `confirm()` never sees: a
 * failure of this very build while its trial is open (a retry the hub's
 * silence may roll back again, counting on it, core `rolledBack`) or while
 * it runs unconfirmed (`unconfirmedVersion`, cli binary-apply.ts
 * `endUndecided`). A failure with no sequence goes by
 * {@link unsequencedOutlived}.
 */
const outlivedFailure = async (state: BinaryUpdateState): Promise<boolean> => {
  if (state.failedVersion === undefined) {
    return false;
  }
  if (state.failedSequence === undefined) {
    return unsequencedOutlived(state);
  }
  const deciding =
    state.failedVersion === runtimeVersion &&
    (state.unconfirmedVersion === runtimeVersion ||
      (await readTrial()) !== undefined);
  if (deciding) {
    return false;
  }
  // Read only with a sequenced failure to weigh: a load with none needs no manifest.
  const { sequence } = await readRunningManifest();
  return failureAfterInstall(state, sequence).failedVersion === undefined;
};

/**
 * The update state's fields earlier builds wrote that nothing reads now
 * ({@link BinaryUpdater}'s `#load`), read on their own: the state's schema
 * leaves out every key it does not declare as it reads (core
 * binary-installation.ts `readUpdateState`), so read through it they are
 * never there.
 */
const RETIRED_FIELDS = z.object({
  keeperOwed: z.unknown().optional(),
  unseen: z.unknown().optional(),
});
/** How many of the last commands' ids the state keeps, so one delivered again is not acted on twice. */
const COMMANDS_KEPT = 20;
/**
 * A failed download or verification of one build, tried again: from 2 min
 * (no sooner than a failed fetch is kept at the hub, core
 * binary-distribution.ts `FAILURE_KEPT_MS`), doubling to an hour, twelve
 * times; then the build waits for a command (the person's Update) or the
 * next build offered, and its failure stands on the machine's update state.
 */
const RETRIES: BackoffPolicy = {
  firstMs: 2 * MINUTE_MS,
  mostMs: HOUR_MS,
  giveUp: { afterTries: 12 },
};

/** How often a drain looks again. */
const DRAIN_POLL_MS = 1000;
/**
 * How long a drain gives the work in flight to end: the fleet's
 * {@link UPDATE_DRAIN_MS}, read through the clock the update's timed steps
 * read (core clock.ts), so the stage 2 proof runs it at the pace it runs the
 * others.
 */
const DRAIN_MS = timerMs(UPDATE_DRAIN_MS);
/** The updater's name for its fence on this agent ({@link raiseFence}). */
const FENCE = "update";

/** Each hold's pieces, by kind: what tells one piece of work from another. */
const holdKeys = (holds: readonly RestartHold[]): string[] =>
  holds.flatMap(({ reason, ids }) => ids.map((id) => `${reason}:${id}`));

/**
 * What replacing this machine's services would cut now: this agent's own
 * work, and with a full build on the hub's machine the tool calls its hub is
 * answering, from every machine, for the hub restarts too. A hub that cannot
 * say is no answer: nothing is applied blind.
 */
async function readReadiness(
  hub: string | undefined,
  supervisorHolds: SupervisorHolds
): Promise<RestartReadiness> {
  const local = restartReadiness(supervisorHolds);
  if (!hub) {
    return local;
  }
  // A hub that did not say in time is waited on (the next tick asks again),
  // never read as ready or as holding nothing.
  const theirs = await askHub(
    "what its restart would cut",
    5000,
    hub,
    (client) => client.api["binary-updates"]["hub-readiness"].get(),
    (answer) => {
      if (answer.error) {
        throw new Error(
          `The hub did not say what its restart would cut: ${answer.status}`
        );
      }
      return dataOf(answer);
    }
  );
  const holds = mergeHolds(local.holds, theirs.holds);
  return { ready: holds.length === 0, holds };
}

/**
 * The hub's wire protocol range, from its `/health` (undefined when it
 * answered without one), and whether its own machine's update of the build
 * it runs is still on trial (`trial`). Given the time the offer's read is given: a machine
 * added over SSH reaches its hub through the forward the hub holds to it,
 * which is gone while the hub restarts and comes back when the hub opens it
 * again. A hub that did not say, in time or at all, is
 * {@link HubUnreachable}: nothing is tried or marked failed, and the next
 * tick asks again (2026-10-23, a VPS after its hub's restart: "The hub did
 * not say its wire protocol (GET http://127.0.0.1:36201/health: no answer
 * within 3003ms)").
 */
async function readHubProtocol(hub: string): Promise<{
  protocol?: { max: number; min: number };
  trial: boolean;
}> {
  const health = await askHub(
    "with its wire protocol",
    20_000,
    hub,
    (client) => client.health.get(),
    (answer) => {
      if (answer.error) {
        throw new Error(`its /health answered ${answer.status}`);
      }
      return dataOf(answer);
    }
  ).catch((error: unknown) => {
    if (error instanceof HubUnreachable) {
      throw error;
    }
    throw new HubUnreachable(
      `the hub at ${hub} did not say its wire protocol: ${error instanceof Error ? error.message : String(error)}`
    );
  });
  return { protocol: health.build?.protocol, trial: health.trial === true };
}

/**
 * The hub's fence (hub restart-holds.ts): `raise` puts it up, `renew` raises
 * it again only while it stands (a beat that reaches the hub restarted under
 * it puts up nothing), `lower` takes it down.
 */
async function fenceHub(
  hub: string,
  fence: "raise" | "renew" | "lower"
): Promise<void> {
  await askHub(
    "its fence",
    5000,
    hub,
    (client) => client.api["binary-updates"]["hub-fence"].post({ fence }),
    (answer) => {
      if (answer.error) {
        throw new Error(`The hub did not take its fence: ${answer.status}`);
      }
    }
  );
}

let latest: BinaryUpdateState | undefined;
export const latestBinaryUpdate = (): BinaryUpdateState | undefined => latest;
const reportBinaryUpdate = (state: BinaryUpdateState): void => {
  latest = state;
};

/**
 * What a machine other than the hub's own waits for before it installs a
 * build speaking `offered` (`hubWait`): nothing when its hub's wire protocol
 * overlaps it, `behind` when the hub's does not or the hub names none (a
 * build from before the range), `unanswered` when the hub, which answered
 * for its offer, did not say ({@link readHubProtocol}), and `trial` when it
 * speaks it but its own machine has not yet confirmed the build it runs: a
 * hub that rolls back must never leave this machine ahead of it on a
 * protocol it does not speak. Each a wait, said on the machine's row, never
 * a failed attempt.
 */
async function hubWaitFor(
  hub: string,
  offered: { max: number; min: number }
): Promise<BinaryUpdateState["hubWait"]> {
  let hubSays: Awaited<ReturnType<typeof readHubProtocol>>;
  try {
    hubSays = await readHubProtocol(hub);
  } catch (error) {
    if (!(error instanceof HubUnreachable)) {
      throw error;
    }
    console.info(`[update] ${error.message}; the install waits for the hub`);
    return "unanswered";
  }
  const { protocol, trial } = hubSays;
  if (!protocol || offered.min > protocol.max || offered.max < protocol.min) {
    return "behind";
  }
  return trial ? "trial" : undefined;
}

/** One session keeper as it answered: its held sessions, what it speaks, and every live child it holds. */
interface KeeperReading {
  capabilities: readonly string[];
  /** The pids of its live children, as its register lists them: what its unit's stop may reach besides the keeper. */
  children: number[];
  current: boolean;
  endpoint: string;
  /** Its sessions: what an update the new agent cannot speak to it would wait on. */
  held: number;
  keeper: KeeperName;
  /** Every live child, a session, a workspace's boundary or an OpenCode server: what it must be rid of before it goes. */
  live: number;
}

const readingOf = ({
  client,
  current,
  endpoint,
  keeper,
}: KeeperConnection): KeeperReading => ({
  capabilities: client.capabilities,
  children: client.procs.filter((proc) => proc.alive).map((proc) => proc.pid),
  current,
  endpoint,
  held: heldSessions(client.procs),
  keeper,
  live: client.procs.filter((proc) => proc.alive).length,
});

/** Every session keeper there, current and retiring, as each answered; one that could not be read makes it unknown ({@link withKeepers}). */
const readKeepers = (): Promise<KeeperReading[]> =>
  withKeepers((keepers) => Promise.resolve(keepers.map(readingOf)));

/**
 * Each session keeper there by its own reading ({@link withEachKeeper}):
 * those that answered, and those that could not be read, each left as it is.
 */
const readEachKeeper = (): Promise<{
  answered: KeeperReading[];
  unanswered: UnansweredKeeper[];
}> =>
  withEachKeeper((answered, unanswered) =>
    Promise.resolve({ answered: answered.map(readingOf), unanswered })
  );

/**
 * How long a retiring keeper must hold nothing, over two looks of the
 * updater's watch, before it is removed: past the two seconds a keeper gives
 * what an ended child started before it kills it. 20 s.
 */
const RETIRING_EMPTY_MS = timerMs(20_000);

/**
 * A failed updater step, said in the log: a filesystem error's message names
 * its path. What runs on a timer ends here, never as an unhandled rejection.
 */
const logFailure = (error: unknown): void => {
  console.error(
    `[update] ${error instanceof Error ? error.message : String(error)}`
  );
};

/**
 * `work`, let go (daemon-runtime.ts `letGo`): begun once the caller has
 * returned, as a timer of 0 began it, its failure said in the log
 * ({@link logFailure}).
 */
const tickLetGo = (work: () => Promise<unknown>): void => {
  letGo(
    "update",
    Effect.yieldNow.pipe(
      Effect.andThen(fromPromise(work)),
      Effect.catch((error) => Effect.sync(() => logFailure(error)))
    )
  );
};

/**
 * `work` every `ms`, the first `ms` from now, at a fixed rate: a run that
 * takes longer than `ms` is followed at once, and runs never pile up. Its
 * failure is said in the log and the next runs at its time.
 */
const everyFixed = (
  ms: number,
  work: () => Promise<unknown>
): Fiber.Fiber<unknown> =>
  runFork(
    Effect.sleep(ms).pipe(
      Effect.andThen(
        Effect.repeat(
          fromPromise(work).pipe(
            Effect.catch((error) => Effect.sync(() => logFailure(error)))
          ),
          Schedule.fixed(ms)
        )
      )
    )
  );

/** Deletes the builds nothing keeps (core binary-installation.ts `prune`), and says in the journal what went and what stayed, and `when`; never rejects. */
const pruneAndSay = (when: string): Promise<void> =>
  prune()
    .then((report) =>
      console.info(`[update] pruned ${when}: ${pruneLine(report)}`)
    )
    .catch(logFailure);

/** An updater failure's fields: its words, and the failure it came of. */
const updateFailure = {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
};

/** An updater failure's fields from an `Error`'s arguments, so it is thrown as one is. */
const updateFailureOf = (message: string, options?: ErrorOptions) => ({
  message,
  ...(options?.cause === undefined ? {} : { cause: options.cause }),
});

/**
 * The hub could not be reached at all: no answer, not an answer that refused.
 * Nothing is tried or written on it; the command stands, and the next tick
 * asks again.
 */
class HubUnreachable extends Schema.TaggedError<HubUnreachable>()(
  "HubUnreachable",
  updateFailure
) {
  constructor(message: string, options?: ErrorOptions) {
    super(updateFailureOf(message, options));
  }
}

/**
 * Of the cut codes ({@link CUT_CODES}), the ones that say no hub is there at
 * all (a restart, or its name gone from the network), rather than a
 * connection cut mid-answer: a download stops on them and waits for the hub,
 * where a cut is gone on from at once.
 */
const HUB_GONE: ReadonlySet<string> = new Set([
  "ECONNREFUSED",
  "ENETUNREACH",
  "ENETDOWN",
  "EHOSTUNREACH",
  "EHOSTDOWN",
  "ENOTFOUND",
] satisfies readonly CutCode[]);

/**
 * `request` to the hub at `hub`, sent as this machine (hub-proof.ts
 * `provenFetch`: a hub that requires paired devices answers what machines
 * read and report to an admitted machine alone), its response read by
 * `take`, all of it given `ms` to answer. A hub that did not answer in time, or refused or dropped the
 * connection before its answer was whole ({@link CUT_CODES}), is
 * {@link HubUnreachable} ("the hub did not answer <what> within N s"), never
 * an answer that refused.
 */
const askHub = async <A extends HubAnswer, T>(
  what: string,
  ms: number,
  hub: string,
  request: (client: HubClient) => Promise<A>,
  take: (answer: A) => T
): Promise<T> => {
  const read = await readWithin(ms, async (signal) =>
    take(
      reached(
        await request(
          hubClient(hub, (url, init) => provenFetch(url, { ...init, signal }))
        )
      )
    )
  ).catch((error: unknown) => {
    const code = cutCode(error);
    if (code === undefined) {
      throw error;
    }
    throw new HubUnreachable(
      updatesWords.hubDropped(new URL(hub).origin, code, what)
    );
  });
  switch (read.kind) {
    case "answered":
      return read.value;
    case "unanswered":
      throw new HubUnreachable(
        `the hub did not answer ${what} within ${ms / 1000} s; nothing was done on it, and it is asked again on the next tick`
      );
    default:
      unhandled("read", read);
  }
};

/**
 * The hub's update settings, as the update loop reads them each check: the
 * policy, or the status the hub refused with. Sent as this machine
 * ({@link askHub}): door-callers proves it arrives as one.
 */
const readUpdateSettings = (
  hub: string
): Promise<{ policy: BinaryUpdatePolicy } | { status: number }> =>
  askHub(
    "with its update settings",
    10_000,
    hub,
    (client) => client.api["binary-updates"].settings.get(),
    (answer) =>
      answer.error ? { status: answer.status } : { policy: dataOf(answer) }
  );

/**
 * An attempt at an offered build failed (its download, its verification, the
 * drain, or its helper's start): recorded with its retry time, and the command
 * that asked for it stands, so the build is tried again on the retry schedule.
 */
class AttemptFailed extends Schema.TaggedError<AttemptFailed>()(
  "AttemptFailed",
  updateFailure
) {
  constructor(message: string, options?: ErrorOptions) {
    super(updateFailureOf(message, options));
  }
}

/**
 * THE MACHINE SLEPT UNDER AN ATTEMPT: an interruption, never a failure. A
 * sleep announced, or found once it ended (power.ts), between the drain and
 * the helper's launch ends the attempt: what went on for the build goes
 * back, no failure is recorded and no retry delay begins
 * (`update-failures.json`), the command that asked for it stands, and the
 * build is tried again once the machine has been awake
 * {@link MIN_AWAKE_MS} since it woke ({@link BinaryUpdater}'s `#awakeLongEnough`).
 */
class UpdateInterrupted extends Schema.TaggedError<UpdateInterrupted>()(
  "UpdateInterrupted",
  updateFailure
) {
  constructor(message: string, options?: ErrorOptions) {
    super(updateFailureOf(message, options));
  }
}

/**
 * How long a machine is awake since it last woke before an install starts
 * on it (power.ts `awakeMs`): a Mac that woke for a moment (a lid opened
 * for a glance, a wake for the network) sleeps again within it, and an
 * install it started was frozen there for minutes at a time (the MacBook,
 * 2026-11-19: answers 293–360 s late, "binary-pins did not answer within
 * 5 minutes"). 5 min, our call.
 */
const MIN_AWAKE_MS = 5 * MINUTE_MS;

/** What an interrupted attempt says: what slept, and what comes of it. */
const interruptedWords = (version: string, event: PowerEvent): string =>
  `the update to ${version} was interrupted: this machine ${event === "sleep" ? "went to sleep" : "slept"} during it. Nothing failed, and it is tried again once the machine has been awake ${MIN_AWAKE_MS / MINUTE_MS} min since it woke`;

const Failure = z.object({
  count: z.number(),
  error: z.string(),
  /** Its retries gave up ({@link RETRIES}): only a command tries it again. */
  gaveUp: z.literal(true).optional(),
  nextAt: z.number(),
  version: z.string(),
});
type Failure = z.infer<typeof Failure>;
const failuresPath = () => join(binaryRoot(), "update-failures.json");
async function readFailure(version: string): Promise<Failure | undefined> {
  const saved = Failure.safeParse(
    await Bun.file(failuresPath())
      .json()
      .catch(() => undefined)
  );
  return saved.success && saved.data.version === version
    ? saved.data
    : undefined;
}
async function recordFailure(version: string, error: string): Promise<void> {
  const before = await readFailure(version);
  const count = (before?.count ?? 0) + 1;
  const step = backoffStep(RETRIES, count, 0);
  await writeJsonAtomic(failuresPath(), {
    version,
    count,
    error,
    ...(step.kind === "gave-up" ? { gaveUp: true as const } : {}),
    nextAt: Date.now() + (step.kind === "wait" ? timerMs(step.ms) : 0),
  } satisfies Failure);
}

/**
 * What still runs from `version`'s folder, in words, or nothing: this agent,
 * the current session keeper, or a retiring one (its endpoint beside the
 * machine's, `machine`). A folder a running process was started from is
 * never staged over ({@link BinaryUpdater}'s `#waitsForRunning`).
 */
async function runsFrom(
  version: string,
  machine: string = machineEndpoint()
): Promise<string | undefined> {
  if (version === runtimeVersion) {
    return updatesWords.runsFromAgent;
  }
  const keepers = await keeperEndpoints(machine);
  const found = keepers.find(({ keeper }) => keeper.version === version);
  if (found) {
    return found.current
      ? updatesWords.runsFromCurrentKeeper
      : updatesWords.runsFromRetiringKeeper;
  }
  if (version === (await readKeeperVersion())) {
    return updatesWords.runsFromLinkedKeeper;
  }
  return undefined;
}

/** The build an attempt is staging or applying, while it does: live work that keeps this computer awake (awake.ts). */
let updating: string | undefined;

/** `work`, an attempt at `version`, with the update said to be running while it runs. */
const whileUpdating = async (
  version: string,
  work: () => Promise<void>
): Promise<void> => {
  updating = version;
  try {
    await work();
  } finally {
    updating = undefined;
  }
};

/** The update this agent is staging or applying, in the words awake.ts says it by. */
export const updateRunning = (): string[] =>
  updating ? [`the update to ${updating}`] : [];

/**
 * The update helper (`cawco binary-apply`, given `args`), as a job of the
 * service manager so it outlives the restarts it performs. It is this build,
 * by its own folder, never through `current`, which the helper moves.
 */
const launchApplyHelper = (args: readonly string[]): Promise<HelperJob> =>
  launchHelper([versionExecutable(runtimeVersion), ...args]);

export class BinaryUpdater {
  #state: BinaryUpdateState = {
    phase: "none",
    installedVersion: runtimeVersion,
    channel: "stable",
    updatedAt: Date.now(),
    hostsHub: false,
  };
  /** Whether this machine runs the hub: it then considers the channel's newest build, not its hub's. */
  #hostsHub = false;
  #policy: BinaryUpdatePolicy = { channel: "stable", autoUpdate: false };
  #staged: string | undefined;
  /**
   * `commanded`: a person asked for a build, so it applies at the first moment
   * allowed; `version`, the build they were shown, when they named one. Held in
   * memory only: a command acts on this process's passes and on no other.
   * `fresh`: the command has not been attempted yet, so its attempt is made
   * now, inside a failed attempt's retry delay too; once attempted, a
   * command that stands through a failure is retried on the schedule like
   * any other (2026-10-24: Install now on every machine answered "The
   * operation timed out." from the last failure and tried nothing, its
   * retry 18 minutes off).
   */
  readonly #flags: { commanded: boolean; fresh: boolean; version?: string } = {
    commanded: false,
    fresh: false,
  };
  /** The build the hub offered on the last pass, and whether it is newer than the running one; unset while a pass has read no offer. */
  #offered: { newer: boolean; version: string } | undefined;
  #running: Promise<void> | undefined;
  /** The build an attempt last waited on and what still runs from it ({@link runsFrom}), said once. */
  #deferredFor: string | undefined;
  /** The pass every {@link POLL_MS}, and the watch every {@link WATCH_MS}, once started: interrupted at {@link stop}. */
  #ticks: Fiber.Fiber<unknown>[] = [];
  /** Lets the update state's file go unheard ({@link #helperWrote}), at {@link stop}. */
  #unhear: () => void = () => undefined;
  /** When this updater was made: no helper an agent before this one launched is younger. */
  readonly #startedAt = Date.now();
  /** When this agent last launched a helper to resume an open trial. */
  #resumedAt = 0;
  /** When this agent last launched a helper to hand the keeper to its build. */
  #handedAt = 0;
  /** This agent's one prune as it started, once begun ({@link #pruneAtStart}). */
  #startPrune: Promise<void> | undefined;
  /**
   * The fence this updater holds, while it stands: on this agent, and on the
   * hub when its restart is part of the update (the hub's url then), raised
   * again on each beat (`beat`) so it stands however long the drain, the
   * install and the helper's restart take, and falls one quiet spell after
   * this agent is gone. Lowered on every way out but the restart it was
   * raised for.
   */
  #fence:
    | { readonly beat: Fiber.Fiber<unknown>; hub: string | undefined }
    | undefined;
  /**
   * The helper this agent handed an install to, until it takes the lock or
   * the install says otherwise: when, its job, and the command that asked
   * for the install (`version`: the build it named), which stands again if
   * the helper never takes over ({@link #settleLostHelper}).
   */
  #launched:
    { at: number; command?: { version?: string }; job: HelperJob } | undefined;
  /**
   * The work that outlasted the last drain auto-update ran, by {@link holdKeys}.
   * While any of it still runs, no fence goes up again for it: the work is
   * long, and a fence raised every tick would refuse every session's new tool
   * calls for most of each minute.
   */
  readonly #outlasted = new Set<string>();
  readonly #report: (state: BinaryUpdateState) => void;
  /** This machine's sleep and wake (power.ts), heard from {@link start}: an install waits for the machine to be awake, and a sleep under one interrupts it. */
  #power: Power | undefined;
  /** The build an install last waited on the machine's wake for, said once. */
  #heldForWake: string | undefined;
  /** What the agent's supervisor holds a restart for (restart.ts). */
  readonly #supervisorHolds: SupervisorHolds;

  constructor(
    report: (state: BinaryUpdateState) => void,
    supervisorHolds: SupervisorHolds
  ) {
    this.#report = report;
    this.#supervisorHolds = supervisorHolds;
  }

  get state(): BinaryUpdateState {
    return this.#state;
  }

  /**
   * Starts only on a binary install. A machine with none (a source checkout,
   * a build installed some other way) or whose installation record does not
   * read says so as its state ({@link #unmanage}), so its hub lists it with
   * why it takes no update, and runs no pass.
   */
  async start(): Promise<void> {
    let installation: BinaryInstallation | undefined;
    try {
      installation = await readInstallation();
    } catch (error) {
      this.#unmanage(
        "unreadable",
        error instanceof Error ? error.message : String(error)
      );
      return;
    }
    if (!installation) {
      this.#unmanage(standalone ? "elsewhere" : "source");
      return;
    }
    this.#hostsHub = installation.role === "hub";
    this.#power = watchPower();
    console.info(`[update] updating the binary install at ${binaryRoot()}`);
    this.#ticks = [
      everyFixed(POLL_MS, () => this.tick()),
      everyFixed(WATCH_MS, () => this.#watch()),
    ];
    // Before the first pass reads the state: what is written after that read is heard.
    this.#unhear = onInstallMoved(updateStatePath(), () => this.#helperWrote());
    // The first pass reads the state file and reports it: one that does not
    // read is that pass's failure, reported and written whole again, never
    // an updater that stopped before it said anything.
    await this.tick();
  }

  /** This machine takes no update by this route, for `reason`: its state says so, held in memory alone, and no pass runs. */
  #unmanage(reason: UnmanagedReason, error?: string): void {
    this.#state = {
      ...this.#state,
      phase: "unmanaged",
      unmanaged: reason,
      ...(error === undefined ? {} : { error }),
      updatedAt: Date.now(),
    };
    console.info(`[update] ${unmanagedWords(reason, error)}`);
    this.#report(this.#state);
  }

  stop(): void {
    this.#unhear();
    for (const ticks of this.#ticks.splice(0)) {
      runFork(Fiber.interrupt(ticks));
    }
  }

  /** The hub's push: act on the changed policy without holding the hub's call. */
  configure(): BinaryUpdateState {
    tickLetGo(() => this.tick());
    return this.#state;
  }

  /**
   * This agent registered with its hub (daemon.ts, at every register ack):
   * the hub restarted, or this agent reconnected. A machine waiting for its
   * hub looks again now rather than at its next tick, for a hub that
   * restarted may run the build it waits for.
   */
  hubRegistered(): void {
    if (this.#state.phase === "waiting-for-hub") {
      tickLetGo(() => this.tick());
    }
  }

  /**
   * Returns a machine waiting to install, on its work in flight or on its
   * hub, to `available`: the person changed their mind. A drain under way
   * sees it at its end and installs nothing.
   */
  async cancel(): Promise<BinaryUpdateState> {
    this.#flags.commanded = false;
    // Nor does the command stand again should the helper it went to never take over.
    if (this.#launched) {
      this.#launched = { ...this.#launched, command: undefined };
    }
    this.#outlasted.clear();
    if (this.#running) {
      // The drain's own state is in memory; the file says `ready` meanwhile.
      return this.#state;
    }
    await this.#load();
    if (
      this.#state.phase === "ready" ||
      this.#state.phase === "waiting-for-hub"
    ) {
      await this.#set({
        phase: "available",
        hubWait: undefined,
        waitingOn: undefined,
        waitingSince: undefined,
      });
    }
    return this.#state;
  }

  /**
   * The command behind "Install now": stage the offered build, then apply it.
   * A command is acted on once: its id is kept in the state, on disk, and the
   * same command delivered again (a request a browser or proxy sent twice, or
   * one that reaches this machine after it restarted) is answered and not
   * acted on. A command that names a build applies that build only; one that
   * names none takes what is offered now. A build that failed and was rolled
   * back is applied again only this way.
   */
  async installNow(
    command: { commandId?: string; version?: string } = {}
  ): Promise<UpdateReport> {
    const from = this.#state.installedVersion;
    const { unmanaged, error } = this.#state;
    if (unmanaged) {
      return {
        from,
        built: false,
        changed: [],
        installed: false,
        pulled: "nothing",
        restarted: [],
        skipped: unmanagedWords(unmanaged, error),
      };
    }
    const id = command.commandId ?? crypto.randomUUID();
    if (this.#state.commands?.includes(id)) {
      return {
        from,
        to: this.#state.availableVersion,
        built: false,
        changed: [],
        installed: false,
        pulled: "nothing",
        restarted: [],
        skipped: `command ${id} was already acted on; it is not acted on again`,
      };
    }
    await this.#set({
      commands: [...(this.#state.commands ?? []), id].slice(-COMMANDS_KEPT),
    });
    this.#flags.commanded = true;
    this.#flags.fresh = true;
    this.#flags.version = command.version;
    // A pass already in flight began before the command: let it end, then run one that sees it.
    if (this.#running) {
      console.info(
        `[update] Install now (command ${id}) arrived during an update pass, which takes it; one more pass follows`
      );
    }
    await this.#running;
    await this.tick();
    const offered = this.#offered;
    const installed = this.#state.phase === "installing";
    return {
      from,
      to: offered?.version,
      built: false,
      changed: SERVICE_IDS.filter((one) => one !== "sessiond"),
      installed,
      pulled: offered ? `signed release ${offered.version}` : "nothing",
      restarted: [],
      ...(installed ? {} : { skipped: this.#notInstalled(command.version) }),
    };
  }

  /** Why the pass a command ran installed nothing, in the words the command's answer carries. */
  #notInstalled(named: string | undefined): string {
    const offered = this.#offered;
    const { availableVersion, error, hubWait, phase, waitingOn } = this.#state;
    if (named !== undefined && offered && offered.version !== named) {
      return `the hub offers ${offered.version}, not ${named}, the build this install named`;
    }
    if (phase === "waiting-for-hub" && availableVersion) {
      return hubWaitWords(availableVersion, hubWait ?? "behind");
    }
    if (waitingOn?.length) {
      return waitingWords(waitingOn);
    }
    if (phase === "failed" && error) {
      return error;
    }
    if (!offered) {
      return "the hub's offer was not read; the agent's log says why";
    }
    if (!offered.newer) {
      return `${offered.version}, the build the hub offers, is not newer than the running ${this.#state.installedVersion}`;
    }
    return `update is ${phase}`;
  }

  async #load(): Promise<void> {
    // Fields earlier builds wrote that nothing reads now are not carried on:
    // `keeperOwed`, written by builds whose keeper waited for its sessions to
    // end (no keeper move is owed now, #advanceKeeper), and `unseen`, the
    // notice's old seen flag (seen is the hub's record of `landed:` ids since
    // 542c392aa). A state that held either is written back without it, so
    // the update helper, which lays its writes over the file, does not bring
    // it back; the hub stores what the agent reports.
    const [saved, retired] = await Promise.all([
      readUpdateState(),
      readRecord(updateStatePath(), RETIRED_FIELDS),
    ]);
    const outlived = saved !== undefined && (await outlivedFailure(saved));
    this.#state = {
      ...(saved ?? this.#state),
      ...(outlived
        ? {
            failedVersion: undefined,
            failedSequence: undefined,
            hubSilentTrials: undefined,
          }
        : {}),
      installedVersion: runtimeVersion,
      hostsHub: this.#hostsHub,
    };
    if (outlived || (retired && Object.keys(retired).length > 0)) {
      await writeJsonAtomic(updateStatePath(), this.#state);
    }
    this.#report(this.#state);
  }

  async #set(update: Partial<BinaryUpdateState>): Promise<void> {
    const next = { ...this.#state, ...update };
    this.#state = {
      ...next,
      // The helper's alone to write, at any moment of a pass (cli binary-apply.ts `answerCrash`).
      crashed: (await readUpdateState())?.crashed,
      // How far a download is, while it runs, and never after.
      download: next.phase === "downloading" ? next.download : undefined,
      hubFetch: next.phase === "downloading" ? next.hubFetch : undefined,
      hostsHub: this.#hostsHub,
      updatedAt: Date.now(),
    };
    await writeJsonAtomic(updateStatePath(), this.#state);
    this.#report(this.#state);
  }

  /** {@link #set}, only when a value it names changes: every write moves `updatedAt`, which the board reads as news. */
  async #setChanged(update: Partial<BinaryUpdateState>): Promise<boolean> {
    const changed = Object.entries(update).some(
      ([key, value]) => !Bun.deepEquals(Reflect.get(this.#state, key), value)
    );
    if (changed) {
      await this.#set(update);
    }
    return changed;
  }

  /** The keeper watchdog restarted a wedged keeper: the dashboard says so once. */
  async noteKeeperRestart(
    restart: NonNullable<BinaryUpdateState["keeperRestart"]>
  ): Promise<void> {
    await this.#set({ keeperRestart: restart });
  }

  /**
   * The keeper watchdog leaves wedged keeper `version` as it is while its
   * unit holds `kept` (agent keeper-watchdog.ts), or (`kept` undefined) no
   * longer does: it answers again, or its restart goes ahead. Written to the
   * state at once, not at the updater's next look (#tendKeepers, which names
   * a keeper that gives no welcome `notAnswering`): the current keeper's as
   * `sessiondKept`, a retiring one's on its `retiringKeepers` entry,
   * `sessions` the children it held when it went quiet.
   */
  async noteKeeperKept(
    version: string,
    current: boolean,
    sessions: number,
    kept: KeptProcess[] | undefined
  ): Promise<void> {
    if (kept) {
      this.#wedgedKept.set(version, { current, kept, sessions });
    } else if (!this.#wedgedKept.delete(version)) {
      return;
    }
    const said = (this.#state.retiringKeepers ?? []).map(
      ({ version: name, sessions: held, notAnswering }) => ({
        version: name,
        sessions: held,
        ...(notAnswering ? { notAnswering } : {}),
      })
    );
    const unsaid = [...this.#wedgedKept]
      .filter(
        ([name, wedged]) =>
          !(wedged.current || said.some((one) => one.version === name))
      )
      .map(([name, wedged]) => ({ version: name, sessions: wedged.sessions }));
    await this.#setChanged(this.#keepersSaid([...said, ...unsaid]));
  }

  /** A look at the state's file is to come: one that moves meanwhile asks for no other. */
  #hearing: "to-come" | undefined;

  /**
   * The state's file was written: the helper's word is taken up now
   * ({@link #takeUpHelper}), after a pass in flight, which owns the state
   * while it runs. This agent's own writes are heard too, and move nothing.
   */
  #helperWrote(): void {
    if (this.#hearing) {
      return;
    }
    this.#hearing = "to-come";
    tickLetGo(async () => {
      while (this.#running) {
        await this.#running;
      }
      this.#hearing = undefined;
      await this.#takeUpHelper();
    });
  }

  /**
   * Takes up what the update helper wrote. A phase that moved is told to the
   * hub at once: while it says installing the hub keeps this machine's new
   * session starts, and none waits past the install's end for a beat.
   */
  async #takeUpHelper(): Promise<void> {
    if (this.#running) {
      return;
    }
    const { phase } = this.#state;
    await this.#load();
    if (this.#state.phase === "installing") {
      await this.#settleLostHelper();
    } else {
      // The install ended, or its helper gave up before it restarted this
      // agent and said so: the fence raised for it has nothing to wait for.
      this.#launched = undefined;
      if (this.#fence) {
        await this.#lowerFence();
      }
    }
    if (this.#state.phase !== phase) {
      // A hub that is not there hears it from the next register.
      await this.#tellHub().catch(logFailure);
    }
  }

  /**
   * Every ten seconds: take up what the helper wrote; see that an open trial
   * has a decider; on a build no trial is deciding, keep the service wrapper
   * as this build writes it; hand the session keeper to this build; and tend
   * the retiring keepers.
   */
  async #watch(): Promise<void> {
    await this.#takeUpHelper();
    await this.#keepDecider();
    await ownWrapper();
    await this.#advanceKeeper();
    await this.#tendKeepers();
  }

  /**
   * AN INSTALL NO HELPER TOOK OVER HAS FAILED, AND IS TRIED AGAIN. The state
   * says installing, yet no helper holds the lock and no trial is open,
   * {@link HELPER_START_MS} after the install was handed to its helper by
   * this agent, or, when an agent before it handed it over, after this one
   * started (#startedAt), which is later than that launch: the helper never
   * ran, was ended before it took its lock, or found another's and left.
   * Never from the state's `updatedAt`: every keeper the watch says moves it
   * (#sayKeepers, {@link noteKeeperKept}), and a machine whose keepers
   * changed within each ten seconds stayed installing with no helper for as
   * long as they did (2026-10-31, 36 minutes).
   * Nothing was applied. The state says failed, with what the service manager
   * says of the helper's job; the failure is recorded with its retry time, and
   * the command that asked for the install stands again, so the build is
   * tried again on the retry schedule. Nothing here asks the hub: a machine
   * whose hub does not answer says it all the same.
   */
  async #settleLostHelper(): Promise<void> {
    const launched = this.#launched;
    if (await helperIsLive()) {
      // It took over: from here the state is the helper's to move.
      this.#launched = undefined;
      return;
    }
    if (
      Date.now() - (launched?.at ?? this.#startedAt) < HELPER_START_MS ||
      (await readTrial())
    ) {
      return;
    }
    const says = launched ? await helperJobSays(launched.job) : undefined;
    // A pass that began meanwhile owns the state; the next watch looks again.
    if (this.#running || this.#state.phase !== "installing") {
      return;
    }
    const version = this.#state.availableVersion;
    const error = `The update helper${launched ? ` (${launched.job.name})` : ""} did not take over the install of ${version ?? "the build"} within ${HELPER_START_MS / 1000} s${says ? `: ${says}` : ""}`;
    console.warn(`[update] ${error}; it is tried again`);
    this.#launched = undefined;
    // Nothing was applied: what went on for the build goes back.
    const back = version ? await putBackPins(version) : undefined;
    const said = back ? `${error}; ${back}` : error;
    await this.#lowerFence();
    if (version) {
      await recordFailure(version, said);
    }
    if (launched?.command) {
      this.#flags.commanded = true;
      this.#flags.version = launched.command.version;
    }
    await this.#set({ phase: "failed", error: said });
  }

  /** Each retiring keeper's first look at which it held nothing, by its endpoint. */
  readonly #emptySince = new Map<string, number>();
  /** Each keeper job's first look at which no keeper ran from it, by its service name. */
  readonly #idleJobSince = new Map<string, number>();
  /** The last refusal said for each keeper job kept for what its unit holds ({@link KeeperKept}), by its service name: said again only when it changes. */
  readonly #keptSaid = new Map<string, string>();
  /** What keeps each retiring keeper whose removal was refused ({@link KeeperKept}), by its build. */
  readonly #retireKept = new Map<string, KeptProcess[]>();
  /** What keeps each wedged keeper the watchdog leaves as it is ({@link noteKeeperKept}), by its build. */
  readonly #wedgedKept = new Map<
    string,
    { current: boolean; kept: KeptProcess[]; sessions: number }
  >();

  /**
   * The keepers' part of the state: each retiring keeper with what keeps it,
   * when anything does (the watchdog's word first: a wedged keeper is not
   * retired either), and what keeps the current keeper, wedged.
   */
  #keepersSaid(
    retiring: Omit<RetiringKeeper, "kept">[]
  ): Pick<BinaryUpdateState, "retiringKeepers" | "sessiondKept"> {
    const current = [...this.#wedgedKept.values()].find(
      (wedged) => wedged.current
    );
    return {
      retiringKeepers:
        retiring.length > 0
          ? retiring.map((keeper): RetiringKeeper => {
              const kept =
                this.#wedgedKept.get(keeper.version)?.kept ??
                this.#retireKept.get(keeper.version);
              return kept ? { ...keeper, kept } : keeper;
            })
          : undefined,
      sessiondKept: current?.kept,
    };
  }

  /**
   * A keeper job's stop that failed: a refusal for what its unit holds is
   * said once for as long as it holds the same, and tried again on the next
   * look; any other failure is said every time.
   */
  #stopFailed(service: string, error: unknown): void {
    if (!(error instanceof KeeperKept)) {
      logFailure(error);
      return;
    }
    if (this.#keptSaid.get(service) === error.message) {
      return;
    }
    this.#keptSaid.set(service, error.message);
    console.warn(
      `[update] an old session keeper is kept: ${error.message}; it is tried again on each look`
    );
  }

  /**
   * THE KEEPERS BESIDE THE CURRENT ONE GO WHEN THEY HOLD NOTHING
   * (#retireKeepers), AND THE STATE SAYS EACH ONE STILL RETIRING, with the
   * live children it holds (`retiringKeepers`), on every watch. While an
   * update helper runs nothing is done to any keeper, for keepers are its to
   * hand over then; what is retiring is said all the same, so from the moment
   * a handover makes the new keeper the machine's the state says the keeper
   * before is handing over with what it holds, not a trial later. The keeper
   * of the build the helper applies is not said to be retiring while it
   * runs: it answers before the machine's endpoint names it, arriving.
   */
  async #tendKeepers(): Promise<void> {
    const helper = await liveHelper();
    if (!helper) {
      await this.#retireKeepers();
    }
    const { answered, unanswered } = await readEachKeeper();
    const retiring = ({
      current,
      keeper,
    }: {
      current: boolean;
      keeper: KeeperName;
    }) =>
      !(
        current ||
        (keeper.kind === "build" && keeper.version === helper?.version)
      );
    for (const { endpoint, live } of answered) {
      this.#lastLive.set(endpoint, live);
    }
    await this.#sayKeepers([
      ...answered.filter(retiring).map(({ keeper, live }) => ({
        version: keeper.version,
        sessions: live,
      })),
      ...unanswered.filter(retiring).map(({ endpoint, keeper }) => ({
        version: keeper.version,
        sessions: this.#lastLive.get(endpoint) ?? 0,
        notAnswering: true as const,
      })),
    ]);
  }

  /** Each keeper's live children as it last answered, by its endpoint: what the state says of it while it does not. */
  readonly #lastLive = new Map<string, number>();

  /**
   * Each retiring keeper that has held no live child for
   * {@link RETIRING_EMPTY_MS} is removed (its job ends and leaves the machine;
   * service-manager/keeper-job.ts), and what no process runs any more is pruned. One holding
   * anything is never signalled, and neither is one whose unit holds a
   * process that is not its own: its stop is refused ({@link KeeperKept}),
   * said, and tried again on the next look. The machine's endpoint is made to name the
   * keeper the `keeper` link names, once that one answers, should a handover
   * have stopped between the two. Only while no update helper runs.
   *
   * EACH KEEPER IS TENDED BY ITS OWN READING ({@link readEachKeeper}). A
   * keeper that gives no welcome is left exactly as it is, never read as
   * holding nothing, and the state names it not answering; every other is
   * removed on what it alone says. One reading of every keeper at once held
   * all of them: while any one was not read, none was removed, and a keeper
   * the watchdog leaves wedged (keeper-watchdog.ts, its unit holding a
   * process not its own) kept every other old keeper for good.
   */
  async #retireKeepers(): Promise<void> {
    const { answered: keepers, unanswered } = await readEachKeeper();
    const link = await readKeeperVersion();
    const named = keepers.find(
      ({ keeper }) => keeper.kind === "build" && keeper.version === link
    );
    for (const { endpoint } of unanswered) {
      this.#emptySince.delete(endpoint);
    }
    // The machine's endpoint names no keeper that is there (a symlink left
    // dangling, a path removed): it names the link's again. One that names a
    // keeper that is there, answering or not, is left alone, even ahead of
    // the link: that is a handover half-done, which the next one finishes
    // (#advanceKeeper), or a keeper the watchdog's to tend.
    if (
      named &&
      ![...keepers, ...unanswered].some((keeper) => keeper.current)
    ) {
      await publishKeeper(named.endpoint).then(
        () =>
          console.info(
            `[update] the machine's keeper endpoint names ${named.keeper.version}'s keeper again`
          ),
        logFailure
      );
    }
    const retiring = keepers.filter(
      (keeper) => !(keeper.current || keeper === named)
    );
    if (retiring.length > 0) {
      // Workspace boundaries a retiring keeper runs move to the current one as each is idle.
      await leaveRetiringKeepers().catch(logFailure);
    }
    let removed = false;
    for (const kept of this.#retireKept.keys()) {
      if (
        ![...retiring, ...unanswered].some(
          ({ keeper }) => keeper.version === kept
        )
      ) {
        this.#retireKept.delete(kept);
      }
    }
    for (const keeper of retiring) {
      if (keeper.live > 0) {
        this.#emptySince.delete(keeper.endpoint);
        this.#retireKept.delete(keeper.keeper.version);
        continue;
      }
      const since = this.#emptySince.get(keeper.endpoint) ?? Date.now();
      this.#emptySince.set(keeper.endpoint, since);
      if (Date.now() - since < RETIRING_EMPTY_MS) {
        continue;
      }
      try {
        await keeperJob(keeper.keeper)?.remove({ children: keeper.children });
        await rm(keeper.endpoint, { force: true });
        this.#emptySince.delete(keeper.endpoint);
        this.#keptSaid.delete(keeperService(keeper.keeper));
        this.#retireKept.delete(keeper.keeper.version);
        removed = true;
        console.info(
          `[update] the retiring session keeper ${keeper.keeper.version} holds nothing and is gone`
        );
      } catch (error) {
        if (error instanceof KeeperKept) {
          this.#retireKept.set(keeper.keeper.version, [...error.foreign]);
        }
        this.#stopFailed(keeperService(keeper.keeper), error);
      }
    }
    // What a keeper that is gone left: a file nothing answers on now. Asked at
    // the removal, not from the reading above: a keeper started since (by a
    // helper that began meanwhile) answers from the moment its file is there.
    await Promise.all(
      (await keeperEndpoints())
        .filter((found) => !found.current)
        .map(async (found) => {
          const live = await answers(found.endpoint);
          switch (live.kind) {
            case "answered":
              if (!live.value) {
                await rm(found.endpoint, { force: true });
              }
              break;
            case "unanswered":
              console.info(
                `[update] ${found.endpoint} did not answer a connect within ${live.after} ms; it is kept, as whether a keeper holds it is not known`
              );
              break;
            default:
              unhandled("read", live);
          }
        })
    );
    if (
      await this.#removeIdleJobs(
        [...keepers, ...unanswered].map(({ keeper }) => keeper),
        link
      )
    ) {
      removed = true;
    }
    if (removed) {
      await this.#keeperWent();
    }
  }

  /** A retiring keeper is gone: its build goes unless something else keeps it, and an attempt that waited for it is made now ({@link #waitsForRunning}). */
  async #keeperWent(): Promise<void> {
    await pruneAndSay("as a retiring keeper went");
    if (this.#deferredFor) {
      tickLetGo(() => this.tick());
    }
  }

  /**
   * A KEEPER'S JOB GOES WITH ITS KEEPER. A unit or plist no keeper runs from,
   * and not the machine's keeper's, says nothing true: one an earlier build's
   * update helper wrote (`cawco binary-units`) for a keeper it then left where
   * it was, a handover's whose keeper never started, or one whose keeper ended
   * by itself. It is removed once it has been so for {@link RETIRING_EMPTY_MS}.
   * Kept: every keeper there, answering or not (`there`), the build the
   * `keeper` link names, and the keeper the machine's endpoint names (one its
   * service manager is starting again). Whether anything was removed.
   */
  async #removeIdleJobs(
    there: KeeperName[],
    link: string | undefined
  ): Promise<boolean> {
    const machine = await currentKeeper();
    const kept = new Set(
      [
        ...there,
        ...(link ? [{ kind: "build", version: link } as const] : []),
        ...(machine ? [machine.keeper] : []),
      ].map(keeperService)
    );
    let removed = false;
    for (const job of await keeperJobsHere()) {
      if (kept.has(job.service) || (await job.pid()) !== undefined) {
        this.#idleJobSince.delete(job.service);
        continue;
      }
      const since = this.#idleJobSince.get(job.service) ?? Date.now();
      this.#idleJobSince.set(job.service, since);
      if (Date.now() - since < RETIRING_EMPTY_MS) {
        continue;
      }
      try {
        // No keeper runs from it: nothing in its unit is a keeper's child.
        await job.remove({ children: [] });
        this.#idleJobSince.delete(job.service);
        this.#keptSaid.delete(job.service);
        removed = true;
        console.info(
          `[update] ${job.name}: no session keeper runs from it, and it is removed`
        );
      } catch (error) {
        this.#stopFailed(job.service, error);
      }
    }
    return removed;
  }

  /**
   * The retiring keepers in the state, each with what keeps it, and what
   * keeps the current one ({@link #keepersSaid}): written only when they
   * changed, and never over a pass's state that only memory holds. Laid over
   * the state as the file holds it at the write: an update helper writes the
   * file while it hands a keeper over and decides its trial (its `installed`
   * among it), and what it wrote is never written back over.
   */
  async #sayKeepers(retiring: Omit<RetiringKeeper, "kept">[]): Promise<void> {
    if (this.#running) {
      return;
    }
    await this.#load();
    if (this.#running) {
      return;
    }
    await this.#setChanged(this.#keepersSaid(retiring));
  }

  /**
   * An open trial with no live helper has lost its decider (killed, or the
   * machine went down mid-trial): this agent launches one, `--resume`, from its
   * own build, which is running and so can start. The service wrapper does the
   * same at any unit's start, for an agent that cannot stay up.
   */
  async #keepDecider(): Promise<void> {
    const trial = await readTrial();
    if (
      !trial ||
      (await helperIsLive()) ||
      Date.now() - this.#resumedAt < HELPER_START_MS
    ) {
      return;
    }
    this.#resumedAt = Date.now();
    console.warn(
      `[update] the trial of ${trial.version} is open and no helper is deciding it; starting one`
    );
    await launchApplyHelper(["binary-apply", "--resume"]).catch((error) =>
      console.error(
        `[update] ${error instanceof Error ? error.message : error}`
      )
    );
  }

  /**
   * One pass of load, check and (when allowed) stage and apply; callers share
   * a pass in flight. Never rejects: a pass that fails, even to record its
   * failure, logs it and the next tick runs.
   */
  tick(): Promise<void> {
    if (this.#state.phase === "unmanaged") {
      return Promise.resolve();
    }
    this.#running ??= this.#pass()
      .then(() => this.#pruneAtStart())
      .finally(() => {
        this.#running = undefined;
      });
    return this.#running;
  }

  /**
   * THE AGENT PRUNES ONCE AS IT STARTS, BY THIS BUILD'S RULE (core
   * binary-installation.ts `prune`), at the end of its first pass that finds
   * the build it runs from confirmed: no trial is open, no update helper is
   * applying or rolling back, and its trial did not end undecided
   * (`unconfirmedVersion`). Every other prune runs at an update's end, by the
   * helper of the build that was running, whose rule may be older: a machine
   * whose helper knew only `versions/` kept every runtime folder it had (on
   * 2026-11-17 build-box held 475, 76 GB, after 0.1.13-nightly.8241
   * was applied by 8236's helper), and is cleared here with no further
   * update. Inside a pass, so no pass stages a build while it runs (a staged
   * folder is kept by its phase only once the pass writes it, `#stage`). A
   * build a live process runs from or holds open stays (`keptBuilds`).
   * Never rejects: what fails is said, and a reading that failed is tried
   * again at the next pass.
   */
  async #pruneAtStart(): Promise<void> {
    try {
      if (
        this.#startPrune ||
        this.#state.unconfirmedVersion === runtimeVersion ||
        (await readTrial()) !== undefined ||
        (await helperIsLive())
      ) {
        return;
      }
    } catch (error) {
      logFailure(error);
      return;
    }
    this.#startPrune = pruneAndSay("at start");
    await this.#startPrune;
  }

  async #pass(): Promise<void> {
    try {
      // Every pass, not only at start: the helper restarts this agent while it
      // still holds its lock, so the start-up sweep always skips the job of the
      // update that just landed.
      await removeFinishedHelpers();
      await this.#load();
      await this.#check();
    } catch (error) {
      // A command stands through a failed attempt, which is tried again on
      // the retry schedule, and through a hub that did not answer, before
      // which nothing was tried; a refusal of what the hub offers (a build
      // of another channel, settings it refused) spends it. A hub that does
      // not speak the build's wire protocol yet is no error: the pass ends
      // waiting for it (#takeUp), the command standing.
      if (!(
        error instanceof AttemptFailed ||
        error instanceof HubUnreachable ||
        error instanceof UpdateInterrupted
      )) {
        this.#flags.commanded = false;
      }
      await this.#lowerFence();
      if (error instanceof UpdateInterrupted) {
        // No failure: the file still says what it said before the drain
        // (`ready`), and the hub, told `installing` by the drain, hears it
        // now, so it sends this machine's starts again.
        console.info(`[update] ${error.message}`);
        await this.#load().catch(logFailure);
        await this.#tellHub().catch(() => undefined);
        return;
      }
      if (error instanceof HubUnreachable) {
        // Nothing was tried, and the state reaches a person only through the
        // hub that did not answer: what the file says (a rollback and its
        // reason, after an update restarted this agent before its hub) stays,
        // and what was said in memory alone (a drain's or a launch's
        // `installing`, #tellHubUnwritten) goes back to it.
        console.warn(`[update] ${error.message}`);
        await this.#load().catch(logFailure);
        return;
      }
      logFailure(error);
      await this.#set({
        phase: "failed",
        error: error instanceof Error ? error.message : String(error),
      }).catch(logFailure);
    }
  }

  /**
   * What the hub offers this machine, signature checked, and what the hub's
   * database holds. Every machine is offered the same build: the one the hub
   * found on the channel (`latest`, which a check refreshes), so an install
   * asked for right after a check takes the build that check named, on the
   * hub's machine and every other alike. On a machine other than the hub's
   * own, also what it waits for before it may install it (`hubWait`).
   */
  async #offer(installation: BinaryInstallation): Promise<{
    dbSchemaVersion?: number;
    hubWait: BinaryUpdateState["hubWait"];
    release: SignedRelease;
  }> {
    const hub = installation.hubUrl;
    const body = await askHub(
      "with the build it offers",
      20_000,
      hub,
      (client) => client.api["binary-updates"].latest.get(),
      (answer) => {
        // A hub that failed to answer its offer (its release host's read
        // failed, it is starting up) is no answer: the command stands and
        // the next tick asks again. A refusal (no build, a damaged policy)
        // is its answer, and settles it.
        if (answer.status >= 500) {
          throw new HubUnreachable(
            `the hub did not offer a build (latest: ${answer.status}); nothing was done on it, and it is asked again on the next tick`
          );
        }
        if (answer.error) {
          throw new Error(
            `The hub has no build to offer (latest: ${answer.status})`
          );
        }
        return dataOf(answer);
      }
    );
    // The hub carries the manifest as the JSON of its signed text, read here
    // with no schema between: its compact form is that text again.
    const manifest = verifyManifest(
      JSON.stringify(body.manifest),
      body.signature
    );
    if (manifest.channel !== this.#policy.channel) {
      throw new Error("The hub offered a build from another channel");
    }
    // The hub's machine replaces its hub with the build; every other machine
    // runs it beside the hub as it is, so their wire protocols must overlap.
    return {
      release: { manifest, signature: body.signature },
      dbSchemaVersion: body.dbSchemaVersion,
      hubWait:
        installation.role === "hub"
          ? undefined
          : await hubWaitFor(hub, manifest.protocol),
    };
  }

  async #check(): Promise<void> {
    this.#offered = undefined;
    const installation = await readInstallation();
    if (!installation) {
      return;
    }
    const settings = await readUpdateSettings(installation.hubUrl).catch(
      (error: unknown) => {
        if (error instanceof HubUnreachable) {
          throw error;
        }
        throw new HubUnreachable(
          `the hub at ${installation.hubUrl} did not answer: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    );
    if (!("policy" in settings)) {
      throw new Error(`The hub's update settings answered ${settings.status}`);
    }
    this.#policy = settings.policy;
    const { release, dbSchemaVersion, hubWait } =
      await this.#offer(installation);
    const running = await readRunningManifest();
    // A release with no build for this machine's platform is nothing newer: no offer, no failure, no retry.
    const newer =
      release.manifest.sequence > running.sequence &&
      release.manifest.artifacts.some((row) => row.target === thisTarget());
    this.#offered = { newer, version: release.manifest.version };
    // Only a change is written: every write moves `updatedAt`, which the board reads as news.
    if (this.#state.channel !== this.#policy.channel) {
      await this.#set({ channel: this.#policy.channel });
    }
    // A helper is applying a build, or deciding one whose state already says
    // installed: nothing else stages, applies, moves the keeper or counts
    // anything now. An install no helper took over is the watch's to settle
    // (#settleLostHelper).
    if (this.#state.phase === "installing" || (await readTrial())) {
      return;
    }
    const schemaOk =
      dbSchemaVersion === undefined ||
      release.manifest.schemaVersion >= dbSchemaVersion;
    if (!(newer && schemaOk)) {
      // Never a build that is not newer, and never one older than the data.
      await this.#settleNothingNewer(this.#policy.channel !== running.channel);
      return;
    }
    await this.#takeUp(release, installation, hubWait);
  }

  /**
   * A newer build is offered: the state says it is available (or, while a
   * failed attempt at it waits out its delay, failed, and why), and a command
   * or auto-update attempts it: staged, then applied. An attempt that fails
   * is recorded with its retry time ({@link AttemptFailed}).
   *
   * A BUILD ROLLED BACK FOR ITS HUB'S SILENCE IS TAKEN UP AGAIN. Auto-update
   * never takes up a build rolled back for its own fault; one whose trial
   * ended only because the hub gave no answer for this machine's row is
   * taken up again here, which runs only once the hub has answered for its
   * settings and its offer, up to core `HUB_SILENT_TRIALS` trials in a row
   * (`failedForGood`).
   *
   * AN INSTALL THE HUB CANNOT SPEAK TO YET WAITS FOR THE HUB. On a machine
   * other than the hub's own, an attempt at a build whose wire protocol its
   * hub does not speak, or while its hub does not say which it speaks
   * (`hubWait`), tries nothing: the state says `waiting-for-hub`, the command
   * stands, and the build is tried again on the next tick, and at once when
   * the agent registers with its hub again ({@link hubRegistered}), which a
   * hub's restart into its new build makes it do.
   */
  async #takeUp(
    release: SignedRelease,
    installation: BinaryInstallation,
    hubWait: BinaryUpdateState["hubWait"]
  ): Promise<void> {
    const { version, notes } = release.manifest;
    this.#spendCommandFor(version);
    const failedBefore = this.#state.failedVersion === version;
    // A build rolled back for its hub's silence alone is taken up again on
    // this pass, which the hub answered (core HUB_SILENT_TRIALS bounds it).
    const attempt =
      this.#flags.commanded ||
      (this.#policy.autoUpdate && !failedForGood(this.#state, version));
    if (attempt && hubWait) {
      const moved = await this.#setChanged({
        phase: "waiting-for-hub",
        hubWait,
        availableVersion: version,
        notes,
        error: undefined,
        heldChildren: undefined,
        waitingOn: undefined,
        unconfirmedVersion: undefined,
      });
      // What it waits for reaches the machine's row now, not at the next
      // beat: a hub's trial is over in less than a beat's interval, and a
      // row still saying `behind` through it says the wrong wait.
      if (moved) {
        await this.#tellHub().catch(logFailure);
      }
      return;
    }
    const failure = attempt ? await this.#retryDelayed(version) : undefined;
    const waiting = failure !== undefined;
    if (
      !["installing", "waiting-sessions", "ready"].includes(this.#state.phase)
    ) {
      let said: Partial<BinaryUpdateState> = failedBefore
        ? { phase: "failed-rolled-back" }
        : { phase: "available", error: undefined };
      if (failure) {
        said = { phase: "failed", error: failure.error };
      }
      await this.#setChanged({
        ...said,
        hubWait: undefined,
        availableVersion: version,
        notes,
        // A newer build taken up is the next update: an undecided trial's word ends.
        unconfirmedVersion: undefined,
      });
    }
    if (!attempt || waiting) {
      return;
    }
    if (await this.#waitsForRunning(release)) {
      return;
    }
    this.#flags.fresh = false;
    await this.#attempt(release, installation);
  }

  /**
   * One attempt at the offered build: staged, then applied. A hub that went
   * away under it waits for the hub, and a sleep under it is interrupted
   * ({@link UpdateInterrupted}): neither is a failure, so nothing is
   * recorded and no retry delay begins. Anything else is recorded with its
   * retry time ({@link AttemptFailed}).
   */
  async #attempt(
    release: SignedRelease,
    installation: BinaryInstallation
  ): Promise<void> {
    const { version } = release.manifest;
    try {
      await whileUpdating(version, async () => {
        await this.#stage(release, installation);
        await this.#apply(release);
      });
    } catch (error) {
      if (error instanceof HubUnreachable) {
        await this.#waitForHubCut();
        throw error;
      }
      if (error instanceof UpdateInterrupted) {
        throw error;
      }
      const said = error instanceof Error ? error.message : String(error);
      await recordFailure(version, said);
      throw new AttemptFailed(said, { cause: error });
    }
  }

  /**
   * Whether an attempt at `release` waits for what still runs from its build
   * ({@link runsFrom}): a build a process runs from is never staged over. One
   * whose folder is the whole of what the release signed is not staged again
   * ({@link stagedWhole}), so nothing waits: a build pressed again after its
   * rollback, whose keeper still runs from it. Otherwise it waits for a
   * session keeper, and the attempt is made as the watch takes that away
   * (#retireKeepers). The wait is said once and recorded nowhere: no retry
   * delay is spent on it.
   */
  async #waitsForRunning(release: SignedRelease): Promise<boolean> {
    const { version } = release.manifest;
    const runs = await runsFrom(version);
    if (!runs || (await stagedWhole(release))) {
      this.#deferredFor = undefined;
      return false;
    }
    if (this.#deferredFor !== `${version} ${runs}`) {
      this.#deferredFor = `${version} ${runs}`;
      console.info(
        `[update] ${version} is tried again once ${runs} is gone; nothing failed`
      );
    }
    return true;
  }

  /**
   * The failed attempt at `version` whose retry delay has not passed, when
   * one holds the next attempt back. A command not yet attempted is never
   * held: the schedule is the automatic retries'. Its own attempt's failure
   * is recorded as any other, and the schedule after it holds.
   */
  async #retryDelayed(version: string): Promise<Failure | undefined> {
    if (this.#flags.commanded && this.#flags.fresh) {
      return undefined;
    }
    const failure = await readFailure(version);
    return failure && (failure.gaveUp || Date.now() < failure.nextAt)
      ? failure
      : undefined;
  }

  /**
   * The hub went away under an attempt (a restart into its new build): no
   * failure. A download it cut leaves no `downloading` behind: the machine
   * waits for its hub, which its next register answers at once
   * ({@link hubRegistered}).
   */
  async #waitForHubCut(): Promise<void> {
    if (this.#state.phase === "downloading") {
      await this.#set({
        phase: "waiting-for-hub",
        hubWait: "unanswered",
        error: undefined,
      });
    }
  }

  /** A command for a build other than the one offered now is spent: it named that build only. */
  #spendCommandFor(offered: string): void {
    if (this.#flags.version !== undefined && this.#flags.version !== offered) {
      this.#flags.commanded = false;
      this.#flags.version = undefined;
    }
  }

  /** Nothing is newer: say `none`, or that a channel change waits for that channel's next release. */
  async #settleNothingNewer(waitsForChannel: boolean): Promise<void> {
    this.#staged = undefined;
    this.#flags.commanded = false;
    this.#outlasted.clear();
    const target = waitsForChannel ? "waiting-for-channel" : "none";
    // A finished install stays `installed` until the next update, except that a change of channel is what
    // the machine is now waiting on.
    const settles: BinaryUpdatePhase[] = [
      "failed",
      "available",
      "downloading",
      "ready",
      "waiting-for-channel",
      "waiting-for-hub",
      "none",
      ...(waitsForChannel ? (["installed"] as const) : []),
    ];
    // A trial no helper could decide stays said while its build runs: nothing
    // newer is no news about it (`unconfirmedVersion`).
    const unconfirmed =
      this.#state.phase === "failed" &&
      this.#state.unconfirmedVersion === runtimeVersion;
    if (
      !unconfirmed &&
      this.#state.phase !== target &&
      settles.includes(this.#state.phase)
    ) {
      await this.#set({
        phase: target,
        availableVersion: undefined,
        hubWait: undefined,
        notes: undefined,
        waitingOn: undefined,
        waitingSince: undefined,
        error: undefined,
      });
    }
  }

  /**
   * Download through the hub, verify, extract into a partial folder of its
   * own, then put it in place. A build whose folder is whole already, as a
   * rollback leaves the one it rolled back while its keeper still runs from
   * it, is staged as it stands ({@link stagedWhole}).
   */
  async #stage(
    release: SignedRelease,
    installation: BinaryInstallation
  ): Promise<void> {
    const { manifest } = release;
    if (this.#staged === manifest.version && this.#state.phase === "ready") {
      return;
    }
    if (await stagedWhole(release)) {
      this.#staged = manifest.version;
      await this.#set({ phase: "ready", error: undefined, hubWait: undefined });
      return;
    }
    const archive = await this.#download(
      manifest.version,
      artifactOf(release),
      installation.hubUrl
    );
    try {
      await stageArchive(release, archive);
    } finally {
      await rm(archive, { force: true });
    }
    this.#staged = manifest.version;
    await this.#set({ phase: "ready" });
  }

  /**
   * The build's archive, read from the hub into a partial file of this
   * machine's own and verified against the signed manifest: its path. The
   * progress rule is the hub's leg's (core resumable-download.ts): no
   * deadline on the body, only a stall abandons an attempt, and the next
   * one asks the hub for the rest, which it serves from the file it holds.
   * A partial a download that gave up left is gone on from by the next
   * attempt; one of any other build is deleted first.
   *
   * While the hub still fetches the build from its release host it answers
   * 503 with `Retry-After` and how far it is (core binary-distribution.ts
   * `archiveRefused`): the machine says the hub's progress, waits the
   * hub's `Retry-After` and asks again, its own attempt standing, until the
   * hub holds the archive or says its fetch failed (502, said with the
   * hub's words as this attempt's failure). A hub that refuses the
   * connection is gone (a restart): no failure, the partial kept for the
   * next register ({@link HubUnreachable}).
   */
  async #download(
    version: string,
    artifact: SignedRelease["manifest"]["artifacts"][number],
    hub: string
  ): Promise<string> {
    const downloads = join(binaryRoot(), "downloads");
    const partial = join(downloads, `${artifact.archive}.partial`);
    await makeFolder(downloads);
    await Promise.all(
      (await readdir(downloads))
        .filter((name) => name !== `${artifact.archive}.partial`)
        .map((name) => rm(join(downloads, name), { force: true }))
    );
    // A new attempt: what the last one said is not this one's.
    await this.#set({
      phase: "downloading",
      error: undefined,
      hubWait: undefined,
      download: { received: Bun.file(partial).size, total: artifact.size },
      hubFetch: undefined,
    });
    const what = downloadWords.fromHub(artifact.archive);
    let saidAt = 0;
    const say = (
      progress: Pick<BinaryUpdateState, "download" | "hubFetch">
    ): void => {
      const { received = 0, total = 0 } =
        progress.download ?? progress.hubFetch ?? {};
      // Written and reported at most every two seconds, and at the end.
      if (Date.now() - saidAt < 2000 && received < total) {
        return;
      }
      saidAt = Date.now();
      this.#set(progress).catch(logFailure);
    };
    try {
      await downloadResumably({
        // The archive is the hub's, read as this machine (hub-proof.ts).
        ask: async ({ headers, timeout }) => {
          const answer = reached(
            await hubClient(hub, (url, init) =>
              provenFetch(url, { ...init, timeout })
            )
              .api["binary-updates"].artifacts({ version })({
                archive: artifact.archive,
              })
              .getBytes({ headers })
          );
          const { status } = answer;
          return answer.error === null
            ? { body: answer.data, headers: answer.response.headers, status }
            : archiveRefused(
                {
                  headers: answer.response.headers,
                  status,
                  value: answer.error.value,
                },
                (hubFetch) => {
                  saidAt = 0;
                  say({ hubFetch });
                }
              );
        },
        partial,
        size: artifact.size,
        what,
        log: (line) => console.info(`[update] ${line}`),
        onProgress: (download) => say({ download, hubFetch: undefined }),
        ends: (error) => HUB_GONE.has(cutCode(error) ?? ""),
      });
    } catch (error) {
      const code = cutCode(error);
      if (code) {
        throw new HubUnreachable(
          updatesWords.hubDropped(new URL(hub).origin, code, `with ${what}`),
          { cause: error }
        );
      }
      throw error;
    }
    if (!(await fileMatches(partial, artifact.size, artifact.sha256))) {
      await rm(partial, { force: true });
      throw new Error(downloadWords.mismatch(`build ${version}`));
    }
    return partial;
  }

  /**
   * Says `installing` to the hub now, not at the next heartbeat: from this
   * moment the hub keeps new session starts for this machine instead of
   * sending them to an agent that is about to restart. If the hub cannot be
   * told, nothing is installed.
   */
  async #tellHub(): Promise<void> {
    const installation = await readInstallation();
    if (!installation) {
      return;
    }
    await askHub(
      "for the update state",
      10_000,
      installation.hubUrl,
      async (client) =>
        client.api["binary-updates"]
          .machines({ machineId: await machineId() })
          .state.put(this.#state),
      (answer) => {
        if (answer.error) {
          throw new Error(
            `The hub did not take the update state: ${answer.status}`
          );
        }
      }
    );
  }

  /**
   * `update` said in memory and to the hub ({@link #tellHub}), not written:
   * what the file says is what this agent comes back to, and what a pass
   * that ends on a hub that did not answer puts back ({@link #pass}).
   */
  async #tellHubUnwritten(update: Partial<BinaryUpdateState>): Promise<void> {
    this.#state = { ...this.#state, ...update, updatedAt: Date.now() };
    this.#report(this.#state);
    await this.#tellHub();
  }

  /** Runs only from `ready`: the one state in which a build is staged and nothing is applying. */
  async #apply(release: SignedRelease): Promise<void> {
    if (this.#state.phase !== "ready") {
      return;
    }
    const unspoken = (await readKeepers()).filter(
      (keeper) =>
        keeper.held > 0 &&
        !keeper.capabilities.includes(release.manifest.sessiondProtocol)
    );
    if (unspoken.length > 0) {
      // The new agent could not speak to a keeper that holds sessions: the
      // whole machine's update waits, and nothing is ended to make room.
      await this.#set({
        phase: "waiting-sessions",
        heldChildren: unspoken.reduce((sum, keeper) => sum + keeper.held, 0),
        waitingOn: undefined,
        waitingSince: undefined,
      });
      return;
    }
    const { version } = release.manifest;
    if (!this.#awakeLongEnough(version)) {
      return;
    }
    // On the hub's machine the update restarts the hub as well.
    const installation = await readInstallation();
    await this.#replace(
      installation?.role === "hub" ? installation.hubUrl : undefined,
      version,
      () => launchApplyHelper(["binary-apply", version])
    );
  }

  /**
   * Whether this machine has been awake {@link MIN_AWAKE_MS} since it last
   * woke, no sleep announced since (power.ts): only then does an install
   * of `version` begin. The wait is said once and recorded nowhere: the
   * build stays `ready`, and the next tick looks again.
   */
  #awakeLongEnough(version: string): boolean {
    const power = this.#power;
    if (!power) {
      return true;
    }
    const asleep = power.asleep();
    const awakeMs = power.awakeMs();
    if (!asleep && awakeMs >= MIN_AWAKE_MS) {
      this.#heldForWake = undefined;
      return true;
    }
    if (this.#heldForWake !== version) {
      this.#heldForWake = version;
      console.info(
        `[update] ${version} installs once this machine has been awake ${MIN_AWAKE_MS / MINUTE_MS} min since it last woke (${asleep ? "a sleep was announced and no wake since" : `awake ${Math.round(awakeMs / 1000)} s`}); nothing failed`
      );
    }
    return false;
  }

  /**
   * Replaces this machine's services once {@link #drain} allows. The fence
   * stays up until the helper restarts them, and comes down if the helper
   * cannot be started, or gives up before restarting anything ({@link #watch});
   * it falls one quiet spell after this agent is gone in any case. Under it the build's pinned harnesses go on
   * first ({@link putOnPins}); every way out before the helper takes over
   * puts them back ({@link putBackPins}). A sleep heard from the drain to
   * the launch (power.ts) is one such way out, and no failure
   * ({@link UpdateInterrupted}).
   */
  async #replace(
    hub: string | undefined,
    version: string,
    launch: () => Promise<HelperJob>
  ): Promise<void> {
    // A sleep from the drain until the helper is launched interrupts the
    // attempt ({@link UpdateInterrupted}): the pins step is let go at once,
    // its installs with it (pin-record.ts `runBinaryPins`).
    const interrupt = new AbortController();
    const unhear = this.#power?.onChange((event) => {
      if (event !== "wake") {
        interrupt.abort(
          new UpdateInterrupted(interruptedWords(version, event))
        );
      }
    });
    try {
      await this.#replaceAwake(hub, version, launch, interrupt.signal);
    } finally {
      unhear?.();
    }
  }

  /** {@link #replace} under its watch for a sleep (`interrupted`). */
  async #replaceAwake(
    hub: string | undefined,
    version: string,
    launch: () => Promise<HelperJob>,
    interrupted: AbortSignal
  ): Promise<void> {
    const cut = await this.#drain(hub);
    if (!cut) {
      return;
    }
    try {
      await this.#raiseFence(hub);
      interrupted.throwIfAborted();
      await putOnPins(version, interrupted);
      // The pins went on and the machine slept since: the swap waits for it to be awake.
      interrupted.throwIfAborted();
      await this.#raiseFence(hub);
      const installing: Partial<BinaryUpdateState> = {
        phase: "installing",
        heldChildren: undefined,
        waitingOn: undefined,
        waitingSince: undefined,
        cut: cut.length > 0 ? cut : undefined,
      };
      // THE FILE SAYS INSTALLING ONLY ONCE NOTHING BUT THE LAUNCH STANDS
      // BETWEEN IT AND THE HELPER. The hub is told first: a hub that cannot
      // be told (restarting into its own new build) ends the pass with the
      // file still `ready` and no helper, and the next tick tries again. A
      // file written first said installing with no helper behind it
      // (2026-10-31, a Mac on 6314: installing 6317 for 36 minutes, 6322 not
      // taken up). Written before the launch, never after: a helper that
      // fails at once writes `failed` over it, not under it.
      await this.#tellHubUnwritten(installing);
      await this.#set(installing);
      const job = await launch();
      console.info(
        `[update] the update helper for ${this.#state.availableVersion} is started: ${job.name}${this.#flags.commanded ? ", on Install now" : ""}`
      );
      // The command is the helper's now; it stands again only if the helper never takes over.
      this.#launched = {
        at: Date.now(),
        command: this.#flags.commanded
          ? { version: this.#flags.version }
          : undefined,
        job,
      };
      this.#flags.commanded = false;
      this.#outlasted.clear();
    } catch (error) {
      // Nothing was swapped: what went on for the build goes back first.
      const back = await putBackPins(version);
      await this.#lowerFence();
      if (interrupted.aborted) {
        const reason: unknown = interrupted.reason;
        const said =
          reason instanceof UpdateInterrupted
            ? reason.message
            : interruptedWords(version, "slept");
        throw new UpdateInterrupted(back ? `${said}; ${back}` : said, {
          cause: error,
        });
      }
      if (back) {
        throw new Error(
          `${error instanceof Error ? error.message : String(error)}; ${back}`,
          { cause: error }
        );
      }
      throw error;
    }
  }

  /**
   * THE GATE: whether this machine's services may be replaced now. Answers
   * what the restart will cut (empty: nothing), or undefined for not now, the
   * state then saying what it waits on. Turns are not work in flight: the
   * keeper runs them through the restart, and the next agent takes them over.
   *
   * Check, raise, check. The fence goes up first, on this agent and on the
   * hub when the hub restarts too, so nothing new that a restart would cut
   * starts from here, and the hub is told the machine is installing, so it
   * keeps new session starts. The work already in flight then gets
   * {@link DRAIN_MS} to end. Nothing left: replace. Something left: a
   * person's Install now, or an auto-update that has waited
   * {@link RESTART_WAIT_CAP_MS}, replaces anyway and the state records what it cut;
   * otherwise the fence comes down and a later tick looks again. Work that
   * outlasted a drain gets no new fence until it has ended
   * ({@link #outlasted}): a long call is waited out, not fenced every minute.
   */
  async #drain(hub: string | undefined): Promise<RestartHold[] | undefined> {
    const before = this.#state.phase;
    const capped = (): boolean =>
      this.#state.waitingSince !== undefined &&
      waitedOut(this.#state.waitingSince);
    if (await this.#cancelled(before)) {
      return undefined;
    }
    if (!(this.#flags.commanded || capped())) {
      const now = await readReadiness(hub, this.#supervisorHolds);
      if (holdKeys(now.holds).some((key) => this.#outlasted.has(key))) {
        await this.#waitOn(before, now.holds);
        return undefined;
      }
    }
    this.#outlasted.clear();
    try {
      await this.#raiseFence(hub);
      // Never written: an agent that dies mid-drain comes back `ready`, not
      // `installing` with no helper.
      await this.#tellHubUnwritten({ phase: "installing" });
      // The work in flight looked at now, and every DRAIN_POLL_MS after
      // until it is gone or DRAIN_MS has passed: the last look's holds.
      const looked = await runPromise(
        lookUntil(
          {
            every: DRAIN_POLL_MS,
            deadlineMs: DRAIN_MS,
            until: (now: RestartReadiness) => now.ready,
          },
          fromPromise(() => readReadiness(hub, this.#supervisorHolds))
        )
      );
      const reading = looked.kind === "found" ? looked.value : looked.last;
      if (await this.#cancelled(before)) {
        return undefined;
      }
      if (reading.ready || this.#flags.commanded || capped()) {
        return reading.holds;
      }
      for (const key of holdKeys(reading.holds)) {
        this.#outlasted.add(key);
      }
      await this.#lowerFence();
      await this.#waitOn(before, reading.holds);
      // The hub hears now, not at the next heartbeat, that the machine takes starts again.
      await this.#tellHub().catch(() => undefined);
      return undefined;
    } catch (error) {
      await this.#lowerFence();
      throw error;
    }
  }

  /**
   * A person's cancel came in during the pass (or the drain): nothing is
   * installed, a fence raised for it comes down, and a ready build goes back
   * to `available`. Never with auto-update on, which a cancel does not stop.
   */
  async #cancelled(before: BinaryUpdateState["phase"]): Promise<boolean> {
    if (this.#flags.commanded || this.#policy.autoUpdate) {
      return false;
    }
    const fenced = this.#fence !== undefined;
    await this.#lowerFence();
    await this.#set({
      phase: before === "ready" ? "available" : before,
      waitingOn: undefined,
      waitingSince: undefined,
    });
    if (fenced) {
      // The hub was told `installing`: it takes this machine's starts again now.
      await this.#tellHub().catch(() => undefined);
    }
    return true;
  }

  /** What the update waits on, written only when it changed: every write moves `updatedAt`, which the board reads as news. */
  async #waitOn(
    phase: BinaryUpdateState["phase"],
    holds: RestartHold[]
  ): Promise<void> {
    const waitingSince = this.#state.waitingSince ?? Date.now();
    if (
      this.#state.phase !== phase ||
      this.#state.waitingSince !== waitingSince ||
      !Bun.deepEquals(this.#state.waitingOn, holds)
    ) {
      await this.#set({ phase, waitingOn: holds, waitingSince });
    }
  }

  /** Raises this updater's fence, here and on `hub`, and holds it up on each beat until it is lowered. */
  async #raiseFence(hub: string | undefined): Promise<void> {
    raiseFence(FENCE);
    if (this.#fence) {
      this.#fence.hub = hub;
    } else {
      this.#fence = { beat: everyFixed(BEAT_MS, () => this.#holdFence()), hub };
    }
    if (hub) {
      await fenceHub(hub, "raise");
    }
  }

  /** One beat of the fence held up: raised again here, and renewed on the hub, which may be restarting under it. */
  async #holdFence(): Promise<void> {
    const held = this.#fence;
    if (!held) {
      return;
    }
    raiseFence(FENCE);
    if (held.hub) {
      await fenceHub(held.hub, "renew").catch(() => undefined);
    }
  }

  /** Never throws: it runs on the way out of a failure. A hub fence it cannot lower falls one quiet spell after its last raise. */
  async #lowerFence(): Promise<void> {
    const raised = this.#fence;
    this.#fence = undefined;
    if (raised) {
      runFork(Fiber.interrupt(raised.beat));
    }
    lowerFence(FENCE);
    if (raised?.hub) {
      await fenceHub(raised.hub, "lower").catch(() => undefined);
    }
  }

  /**
   * THE KEEPER FOLLOWS THE BUILD THIS AGENT RUNS, AND WAITS ON NOTHING. When
   * the current keeper is not this build's own, the update helper hands it over (`binary-apply
   * <version> --keeper-only`): this build's keeper starts beside it and takes
   * every new session, and the one before keeps the sessions it holds until
   * each ends or sleeps (#tendKeepers). Nothing restarts, so nothing is
   * drained, fenced or cut, and no setting holds it back: the build it
   * follows was installed under the update policy already, and a newer one
   * on offer, or a hub that does not answer, holds nothing back: the keeper
   * follows the build that runs, and a handover asks nothing of the hub. Not
   * to a build whose keeper could not start (`keeperFailedVersion`), and not
   * while an update owns the machine: a pass deciding whether to apply one,
   * an install, or a trial (each hands the keeper to its own build), or any
   * helper.
   */
  async #advanceKeeper(): Promise<void> {
    if (
      this.#running ||
      this.#state.phase === "installing" ||
      (await readTrial())
    ) {
      return;
    }
    const current = await currentKeeper();
    const linked = await readKeeperVersion();
    if (
      current?.keeper.kind === "build" &&
      current.keeper.version === runtimeVersion &&
      linked === runtimeVersion
    ) {
      // Only a change is written: every write moves `updatedAt`, which the board reads as news.
      if (
        this.#state.phase === "waiting-sessions" ||
        this.#state.sessiondVersion !== runtimeVersion
      ) {
        await this.#set({
          ...(this.#state.phase === "waiting-sessions"
            ? { phase: "installed", heldChildren: undefined }
            : {}),
          sessiondVersion: runtimeVersion,
        });
      }
      return;
    }
    if (
      this.#state.keeperFailedVersion === runtimeVersion ||
      !current ||
      Date.now() - this.#handedAt < HELPER_START_MS ||
      (await helperIsLive())
    ) {
      return;
    }
    this.#handedAt = Date.now();
    console.info(
      `[update] the session keeper ${current.keeper.version} is handed over to ${runtimeVersion}'s`
    );
    await launchApplyHelper(["binary-apply", runtimeVersion, "--keeper-only"]);
  }
}

/**
 * `version` will not run after all: what went on for it goes back on for
 * this build. Never throws: it runs on the way out of a failure, which it
 * adds its own to, as the words it answers.
 */
function putBackPins(version: string): Promise<string | undefined> {
  return pinsBackFor(version, runtimeVersion, {
    back: (what) => {
      console.info(`[update] ${version} did not go on: ${what} went back`);
    },
    failed: (sentence) => {
      console.error(`[update] ${sentence}`);
    },
  });
}

/**
 * THE HARNESSES THE BUILD PINS GO ON BEFORE IT DOES, AS THE FLEET CHOSE:
 * `cawco binary-pins`, run from the staged build itself, so its own catalog
 * says what it pins, how a copy here got here and whose it is (pin-record.ts
 * `runBinaryPins`, tools.ts `putOnFleetPins`: CawCo's own copies, while the
 * fleet updates them). After the drain, under the install's fence, so
 * nothing new starts on a harness between its install and the swap, and
 * before the helper is launched. What it left (a person's own copy, the
 * fleet asking first, an install that failed) is said here and the build
 * goes on: its agent reports the copy to the hub, which updates it or tells
 * the person. A `binary-pins` that fails outright (its build would not
 * start) ends the attempt with its sentence: nothing is swapped, what
 * already went on goes back, and the build is tried again on the retry
 * schedule.
 */
async function putOnPins(
  version: string,
  /** Aborts at a sleep: `binary-pins` is ended with its installs, and the attempt is interrupted. */
  interrupted: AbortSignal
): Promise<void> {
  const said = await runBinaryPins(version, undefined, interrupted);
  if (said) {
    console.info(`[update] before ${version}: ${said}`);
  }
}

/**
 * The service wrapper is this build's own once no trial is open: the update
 * helper has confirmed it, so the script that will recover the next update's
 * trial is one a confirmed build wrote, never the build on trial.
 */
async function ownWrapper(): Promise<void> {
  const installation = await readInstallation();
  if (
    !installation ||
    installation.installedVersion !== runtimeVersion ||
    (await readTrial())
  ) {
    return;
  }
  const path = join(binaryRoot(), "run");
  if ((await readFile(path, "utf8").catch(() => "")) !== BINARY_WRAPPER) {
    await writeWrapper(binaryRoot());
    console.info(`[update] ${path} is ${runtimeVersion}'s wrapper now`);
  }
}

/** This agent's updater ({@link BinaryUpdater}). */
export class BinaryUpdates extends Context.Service<
  BinaryUpdates,
  BinaryUpdater
>()("BinaryUpdates") {}

/**
 * The updater: the one object that owns the update tick, the "Install now"
 * command and the policy the hub pushes, since updates arrive only as signed
 * builds from the hub. Made as the agent's layer is built (agent-layer.ts),
 * after the supervisor whose holds it reads, and started in its scope; its
 * start is interrupted and its ticks stopped as that scope closes.
 */
export const BinaryUpdatesLayer = Layer.effect(BinaryUpdates)(
  Effect.gen(function* () {
    const { supervising } = yield* DaemonLinks;
    const updater = yield* Effect.acquireRelease(
      Effect.sync(
        () =>
          new BinaryUpdater(reportBinaryUpdate, () =>
            supervising.current?.restartHolds()
          )
      ),
      (made) => Effect.sync(() => made.stop())
    );
    yield* Effect.forkScoped(fromPromise(() => updater.start()));
    return updater;
  })
);
