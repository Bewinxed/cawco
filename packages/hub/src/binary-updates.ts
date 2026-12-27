/**
 * The fleet's update policy and the signed builds the hub hands to machines.
 * Only the hub talks to the release host. It offers every machine, its own and
 * each other, one build: the channel's newest as it last found it (a check
 * finds it again), so an install asked for after a check takes the build that
 * check named. Each machine verifies what it is given against the embedded
 * release key.
 *
 * So a machine may run ahead of its hub, and that is meant: a build
 * installed on a Mac before the hub takes it is the canary, caught there
 * before it can crash-loop the hub. The guard is the wire-protocol overlap
 * check: a machine other than the hub's own installs only a build whose
 * `protocolRange` overlaps the hub's (agent binary-update.ts `#offer`).
 *
 * A BUILD THAT KEEPS CRASHING ON ONE MACHINE IS OFFERED TO NO OTHER
 * ({@link createBinaryUpdates}'s `offerable`): while any machine's update
 * state says so (core `crashed`), every machine is offered the build before
 * it, which is nothing newer to one that runs it, until a newer build is out.
 *
 * The hub keeps every route a published nightly's agent calls, `/release`
 * among them (scripts/openapi.ts holds it to them).
 */
import { Database } from "bun:sqlite";
import { dirname } from "node:path";
import {
  ARCHIVE_ASK_AGAIN_S,
  type ArchiveFetching,
  archiveFor,
  assetBase,
  discoverRelease,
  type LocatedRelease,
  NoReleaseError,
  type SignedRelease,
  storedRelease,
} from "@cawco/core/binary-distribution";
import {
  hubReleasesDir,
  installedBefore,
  readInstallation,
  readTrial,
  trialPath,
} from "@cawco/core/binary-installation";
import type {
  BinaryUpdateChannels,
  BinaryUpdatePolicy,
  BinaryUpdateState,
  ChannelRelease,
} from "@cawco/core/binary-updates";
import { detach } from "@cawco/core/detach";
import { makeFolderSync } from "@cawco/core/folders";
import { onInstallMoved } from "@cawco/core/install-watch";
import { hubUpdatePolicyPath } from "@cawco/core/paths/hub";
import type { BuildInfo, DamagedHubRecord } from "@cawco/core/protocol";
import { runtimeVersion } from "@cawco/core/runtime";
import {
  isDamagedRecord,
  readRecordSync,
  writeStateFileSync,
} from "@cawco/core/state-file";
import {
  BinaryUpdatePolicySchema,
  BinaryUpdateStateSchema,
} from "@cawco/core/stored-shapes";
import { unhandled } from "@cawco/core/unhandled";
import { damagedHubRecordWords } from "@cawco/core/words/damaged";
import { downloadWords } from "@cawco/core/words/downloads";
import { Elysia, problem, t } from "elysia";
import { z } from "zod";
import { byteRoutes } from "./byte-routes";
import { hidden } from "./hidden";
import { fenceHub, hubRestartReadiness } from "./restart-holds";

/** How long a discovered release is served before the host is asked again. */
const RELEASE_TTL_MS = 15 * 60_000;

interface Options {
  /** Returns a machine waiting to install (on work in flight, or on its keeper) to `available`. */
  cancel: (machineId: string) => Promise<unknown>;
  /** Tell an online machine its policy changed; resolves when it answered. */
  configure: (
    machineId: string,
    policy: BinaryUpdatePolicy
  ) => Promise<unknown>;
  dbPath: string;
  /** Each machine's update state as it last said it, and when it was last heard from (db `keptBinaryUpdates`). */
  kept: () => {
    lastSeenAt: number | null;
    machineId: string;
    state: BinaryUpdateState;
  }[];
  /** Every machine whose agent holds a link to the hub now. */
  online: () => OnlineMachine[];
  /** Records what a machine says its update state is, ahead of its next heartbeat. */
  setState: (machineId: string, state: BinaryUpdateState) => void;
  states: () => ReadonlyMap<string, BinaryUpdateState>;
}

/**
 * A machine's entry on the update list: its state, and for a machine that
 * is offline, the last state its agent said, `offline`, and when the hub
 * last heard from it (null when never).
 */
type ListedUpdate = BinaryUpdateState & {
  lastSeenAt?: number | null;
  offline?: true;
};

/** A machine whose agent holds a link to the hub, as its update list reads it. */
interface OnlineMachine {
  /** The build its agent said at register, when it said one. */
  build?: BuildInfo;
  hostsHub: boolean;
  machineId: string;
}

/** How many migrations the hub's database has applied. */
function databaseSchemaVersion(dbPath: string): number {
  const db = new Database(dbPath, { readonly: true });
  try {
    const counted = db
      .query<{ n: number }, []>(
        "SELECT count(*) AS n FROM __drizzle_migrations"
      )
      .get();
    if (!counted) {
      throw new Error(`${dbPath} counted no migrations`);
    }
    return counted.n;
  } finally {
    db.close();
  }
}

/** Build `version`'s release as this machine holds it, and where its archives come from. */
async function heldRelease(version: string): Promise<LocatedRelease> {
  const release = await storedRelease(version);
  const installation = await readInstallation();
  return {
    ...release,
    assetBaseUrl: assetBase(release.manifest, installation?.releaseHost),
  };
}

/** The builds this machine holds: the one the hub runs, and the one before it. None of a hub that runs from a checkout. */
const heldReleases = async (): Promise<LocatedRelease[]> => {
  const versions = [runtimeVersion, await installedBefore(runtimeVersion)];
  const found = await Promise.all(
    versions
      .filter((version) => version !== undefined)
      .map((version) => heldRelease(version).catch(() => undefined))
  );
  return found.filter((release) => release !== undefined);
};

/** The policy a hub with no record yet starts with, and the one Reset writes. */
const FIRST_POLICY: BinaryUpdatePolicy = {
  channel: "stable",
  autoUpdate: false,
};

/**
 * The policy at `path`: the first one on a hub with none yet, or what is
 * wrong with it. A damaged record does not stop the hub: updates are off,
 * every route that needs the policy says why (409), and nothing reads the
 * damaged file as the first policy. Reset writes a fresh one.
 */
const loadPolicy = (
  path: string
): { policy: BinaryUpdatePolicy } | { damaged: DamagedHubRecord } => {
  try {
    const kept = readRecordSync(path, BinaryUpdatePolicySchema);
    if (kept === undefined) {
      // Said at every start without one: a lost record shows in the journal
      // the moment the hub runs on the first policy in its place.
      console.info(
        `[updates] no update policy at ${path}: running the first policy (${FIRST_POLICY.channel}, auto-update off) until one is saved`
      );
      return { policy: FIRST_POLICY };
    }
    return { policy: { channel: kept.channel, autoUpdate: kept.autoUpdate } };
  } catch (error) {
    if (!isDamagedRecord(error)) {
      throw error;
    }
    const damaged = { file: error.file, reason: error.reason };
    console.warn(
      `[updates] ${damagedHubRecordWords("update policy", damaged)}`
    );
    return { damaged };
  }
};

export function createBinaryUpdates(options: Options) {
  // The archive cache: the one derivation of it (core binary-installation.ts),
  // which the update helper's prune trims to the builds this machine keeps.
  const root = hubReleasesDir();
  // The policy beside the database, apart from the cache, which holds builds alone.
  const policyPath = hubUpdatePolicyPath();
  let held = loadPolicy(policyPath);
  // `at`: when the look that found it began, for RELEASE_TTL_MS.
  let current: { at: number; release: LocatedRelease } | undefined;
  let checking: Promise<LocatedRelease> | undefined;
  // One rule orders every look and every forget: each takes the next turn,
  // and a look sets `current` only when its turn is later than `settled`,
  // the turn of the last look that set it or the last forget. So a look begun
  // before a later look answered, or before the policy changed or a refresh
  // forgot `current`, never sets it.
  let turns = 0;
  let settled = 0;
  /** `current` dropped: no look begun before now sets it, and the next poll begins its own. */
  const forget = () => {
    current = undefined;
    checking = undefined;
    turns += 1;
    settled = turns;
  };

  /** What a route that needs the policy answers while its record is damaged. */
  const refused = (): string =>
    "damaged" in held
      ? damagedHubRecordWords("update policy", held.damaged)
      : "The update policy reads whole.";
  /** The policy; only routes that refused a damaged record first reach this. */
  const policyNow = (): BinaryUpdatePolicy => {
    if ("damaged" in held) {
      throw new Error(refused());
    }
    return held.policy;
  };
  const savePolicy = (policy: BinaryUpdatePolicy) => {
    makeFolderSync(dirname(policyPath), { mode: 0o700 });
    writeStateFileSync(policyPath, `${JSON.stringify(policy)}\n`, {
      mode: 0o600,
    });
    held = { policy };
  };
  /** One look at the release host, begun now; what it finds becomes `current` by the turn rule above. */
  const look = async (): Promise<LocatedRelease> => {
    turns += 1;
    const turn = turns;
    const at = Date.now();
    const installation = await readInstallation();
    const release = await discoverRelease(
      policyNow().channel,
      installation?.releaseHost
    );
    if (turn > settled) {
      settled = turn;
      current = { at, release };
    }
    return release;
  };
  /** A machine's poll: joins a look already under way. */
  const discover = (): Promise<LocatedRelease> => {
    if (!checking) {
      const begun: Promise<LocatedRelease> = look().finally(() => {
        // A forget may have let a newer look begin meanwhile; that one stays.
        if (checking === begun) {
          checking = undefined;
        }
      });
      checking = begun;
    }
    return checking;
  };
  // What each channel's newest release is, one entry per channel, served for RELEASE_TTL_MS like
  // `current`; null where the host has none.
  const channelCache = new Map<
    BinaryUpdatePolicy["channel"],
    { at: number; release: ChannelRelease | null }
  >();
  let channelsCheckedAt = 0;
  const discoverChannel = async (
    channel: BinaryUpdatePolicy["channel"]
  ): Promise<void> => {
    const installation = await readInstallation();
    try {
      const { manifest } = await discoverRelease(
        channel,
        installation?.releaseHost
      );
      channelCache.set(channel, {
        at: Date.now(),
        release: {
          version: manifest.version,
          sequence: manifest.sequence,
          notes: manifest.notes,
        },
      });
    } catch (error) {
      if (!(error instanceof NoReleaseError)) {
        throw error;
      }
      channelCache.set(channel, { at: Date.now(), release: null });
    }
  };
  const channels = async (refresh: boolean): Promise<BinaryUpdateChannels> => {
    if (refresh) {
      forget();
      channelCache.clear();
    }
    const stale = (["stable", "nightly"] as const).filter((channel) => {
      const cached = channelCache.get(channel);
      return !cached || Date.now() - cached.at >= RELEASE_TTL_MS;
    });
    if (stale.length > 0) {
      await Promise.all(stale.map(discoverChannel));
      channelsCheckedAt = Date.now();
    }
    return {
      channels: {
        stable: channelCache.get("stable")?.release ?? null,
        nightly: channelCache.get("nightly")?.release ?? null,
      },
      checkedAt: channelsCheckedAt,
    };
  };
  const newest = async (): Promise<LocatedRelease> =>
    current && Date.now() - current.at < RELEASE_TTL_MS
      ? current.release
      : await discover();

  /** Whether a machine says build `version` kept crashing on it, connected now or as it last said. */
  const crashedSomewhere = (version: string): boolean =>
    [
      ...options.states().values(),
      ...options.kept().map(({ state }) => state),
    ].some(({ crashed }) => crashed?.version === version);

  /**
   * The build every machine may take: the newest, unless it keeps crashing
   * somewhere; then the newest this machine holds that doesn't, the one the
   * hub runs or ran before it. A hub that holds neither (it runs from a
   * checkout) has no other to offer, and offers the newest.
   */
  const offerable = async (): Promise<LocatedRelease> => {
    const found = await newest();
    if (!crashedSomewhere(found.manifest.version)) {
      return found;
    }
    const sound = (await heldReleases()).find(
      ({ manifest }) => !crashedSomewhere(manifest.version)
    );
    return sound ?? found;
  };

  /** The build offered to every machine, signed, with the database's schema; none while the policy record is damaged. */
  const offer = async () => {
    if ("damaged" in held) {
      return;
    }
    const found = await offerable();
    return {
      manifest: found.manifest,
      signature: found.signature,
      dbSchemaVersion: databaseSchemaVersion(options.dbPath),
    } satisfies SignedRelease & { dbSchemaVersion: number };
  };

  /**
   * The state of an online machine whose agent reported none: its build as
   * its register said, on the fleet's channel (the first policy's while the
   * policy record is damaged), as of its agent's start.
   */
  const unreported = (machine: OnlineMachine): BinaryUpdateState => ({
    phase: "unmanaged",
    unmanaged: "unreported",
    installedVersion: machine.build?.version ?? "",
    channel: ("damaged" in held ? FIRST_POLICY : held.policy).channel,
    hostsHub: machine.hostsHub,
    updatedAt: machine.build?.startedAt ?? 0,
  });

  /** Every online machine told its policy, which each takes as its cue to look at what the hub offers now; a machine that does not take it looks at its own next poll. */
  const tellMachines = (why: string): void => {
    const policy = policyNow();
    for (const { machineId } of options.online()) {
      options.configure(machineId, policy).catch((error: unknown) => {
        console.warn(
          `[updates] ${machineId} did not take ${why}: ${error instanceof Error ? error.message : String(error)}`
        );
      });
    }
  };

  /**
   * As this hub's own update is kept or undone, every machine looks again: one
   * that was to install a build waited for that (agent binary-update.ts
   * `hubWaitFor`, `trial`). Heard as the trial's file goes; a hub that starts
   * with none tells them once, for one may have asked it in the moment before.
   * The answer lets it go unheard.
   */
  const tellAsTrialEnds = (): (() => void) => {
    let open = true;
    const tellOnce = async (): Promise<void> => {
      if (!open || (await readTrial())) {
        return;
      }
      unhear();
      if (!("damaged" in held)) {
        tellMachines("the end of this hub's update");
      }
    };
    const unhearFile = onInstallMoved(trialPath(), () =>
      detach(tellOnce(), "the end of this hub's update")
    );
    const unhear = () => {
      open = false;
      unhearFile();
    };
    detach(tellOnce(), "the end of this hub's update");
    return unhear;
  };

  /** A new policy, written whole, and every online machine told. */
  const adopt = async (policy: BinaryUpdatePolicy) => {
    savePolicy(policy);
    forget();
    await Promise.all(
      options
        .online()
        .map(({ machineId }) => options.configure(machineId, policy))
    );
    return policy;
  };

  /** Look for the newest build and have every online machine look now: what the check route answers. */
  const check = async () => {
    if ("damaged" in held) {
      return problem(409, {
        code: "update-policy-damaged",
        detail: refused(),
      });
    }
    // A look of its own, begun after the ask: one a poll began earlier
    // (before a release was published, as ship's announce asks right
    // after) would answer what the host held then.
    const found = await look();
    // Every online machine looks now, as it does when the policy changes,
    // rather than at its next poll a minute on; each one's answer reaches the
    // person through its own update state. The check answers what the hub
    // found without waiting on them: a machine the hub still counts online
    // that does not answer (asleep, its lid shut, restarting) held every
    // check for its 30 s timeout, past ship's announce, and looks at its own
    // next poll anyway.
    tellMachines("the check's look");
    return {
      version: found.manifest.version,
      sequence: found.manifest.sequence,
      channel: found.manifest.channel,
      notes: found.manifest.notes,
    };
  };

  // A damaged policy record: every route that needs the policy answers 409
  // with its words (`refused`), and Reset is the way out.
  const routes = new Elysia()
    .get("/api/binary-updates/settings", () =>
      "damaged" in held
        ? problem(409, { code: "update-policy-damaged", detail: refused() })
        : held.policy
    )
    .put(
      "/api/binary-updates/settings",
      {
        body: t.Object({
          channel: t.Union([t.Literal("stable"), t.Literal("nightly")]),
          autoUpdate: t.Boolean(),
        }),
      },
      ({ body }) =>
        "damaged" in held
          ? problem(409, { code: "update-policy-damaged", detail: refused() })
          : adopt(body)
    )
    // Reset: the one way out of a damaged policy record. A fresh record (the
    // policy a new hub starts with) written whole, every online machine told,
    // and updates on again. Refused while the record reads whole.
    .post("/api/binary-updates/settings/reset", () => {
      if (!("damaged" in held)) {
        return problem(409, {
          code: "update-policy-record-reads",
          detail:
            "The update policy record reads whole, so there is nothing to reset.",
        });
      }
      console.info(`[updates] ${held.damaged.file} reset: updates are on`);
      return adopt(FIRST_POLICY);
    })
    // Every online machine, each with its state: one whose agent reported
    // none (a build from before agents reported it, or an updater that
    // stopped before it did) is listed as `unreported`, never left out.
    // Every machine offline (asleep, gone, its agent restarting) whose agent
    // said one is listed too, with the last it said, `offline` and when the
    // hub last heard from it: a hub's restart keeps it (db `binaryUpdate`).
    .get("/api/binary-updates/machines", () => {
      const online = options.online();
      const live = new Set(online.map((machine) => machine.machineId));
      return {
        machines: Object.fromEntries([
          ...online.map((machine): [string, ListedUpdate] => [
            machine.machineId,
            options.states().get(machine.machineId) ?? unreported(machine),
          ]),
          ...options
            .kept()
            .filter((kept) => !live.has(kept.machineId))
            .map((kept): [string, ListedUpdate] => [
              kept.machineId,
              { ...kept.state, offline: true, lastSeenAt: kept.lastSeenAt },
            ]),
        ]),
      };
    })
    .post("/api/binary-updates/check", () => check())
    .get("/api/binary-updates/channels", () => channels(false))
    .post("/api/binary-updates/channels", () => channels(true))
    // A machine tells the hub it is installing before it starts, so no start is
    // sent to it in the seconds before its next heartbeat would have said so.
    .put(
      "/api/binary-updates/machines/:machineId/state",
      { body: t.Any() },
      ({ params, body }) => {
        const state = BinaryUpdateStateSchema.safeParse(body);
        if (!state.success) {
          return problem(400, {
            code: "binary-update-state-unread",
            detail: `The machine's update state is not one: ${z.prettifyError(state.error)}`,
          });
        }
        options.setState(params.machineId, state.data);
        return { ok: true };
      }
    )
    .post(
      "/api/binary-updates/machines/:machineId/cancel",
      async ({ params }) => {
        await options.cancel(params.machineId);
        return { ok: true };
      }
    )
    // The hub's own machine, before its update restarts this hub: what the
    // restart would cut (the tool calls held open here, from every machine),
    // and the fence that refuses new ones until it happens, held up by the
    // machine's beats (restart-holds.ts `fenceHub`).
    .get("/api/binary-updates/hub-readiness", hidden, () =>
      hubRestartReadiness()
    )
    .post(
      "/api/binary-updates/hub-fence",
      {
        ...hidden,
        body: t.Object({
          fence: t.Union([
            t.Literal("raise"),
            t.Literal("renew"),
            t.Literal("lower"),
          ]),
        }),
      },
      ({ body }) => fenceHub(body.fence)
    )
    // What every machine considers: the channel's newest, and the database's
    // schema, so none installs a build older than the hub's data. `release`
    // answers the same: builds up to nightly 4670 ask it on every machine but
    // the hub's own, and through it alone can they take this one.
    .get(
      "/api/binary-updates/release",
      async () =>
        (await offer()) ??
        problem(409, { code: "update-policy-damaged", detail: refused() })
    )
    .get(
      "/api/binary-updates/latest",
      async () =>
        (await offer()) ??
        problem(409, { code: "update-policy-damaged", detail: refused() })
    );
  // A build's archive, read by the machines that update to it: its own app,
  // the one here with a byte route.
  const archiveRoutes = new Elysia()
    .use(byteRoutes)
    .get(
      "/api/binary-updates/artifacts/:version/:archive",
      { bytesOut: true },
      async ({ params, set }) => {
        const candidates = await heldReleases();
        if (current) {
          candidates.push(current.release);
        }
        const found = candidates.find(
          (row) =>
            row.manifest.version === params.version &&
            row.manifest.artifacts.some((a) => a.archive === params.archive)
        );
        const artifact = found?.manifest.artifacts.find(
          (a) => a.archive === params.archive
        );
        if (!(found && artifact)) {
          return problem(404, {
            code: "build-not-one-hub",
            detail: "This build is not one the hub offers",
          });
        }
        // Answered at once, never held open on the release host: a machine
        // whose fetch waited on a silent hub was cut by its own idle timer
        // (Bun's default, five minutes: 2026-10-24, "[update] The operation
        // timed out.") while the hub's download ran on.
        const archive = await archiveFor(found, artifact.target, root, (line) =>
          console.warn(`[updates] ${line}`)
        );
        switch (archive.kind) {
          case "held":
            // Elysia answers a Range ask of a file body itself (206 and
            // its Content-Range): a machine's download goes on from where
            // its last attempt stopped.
            // Bun's own answer says it on a 416 too; Elysia's does not.
            set.headers["accept-ranges"] = "bytes";
            return Bun.file(archive.path);
          case "fetching": {
            // Not yet: a 503 with `Retry-After` is the machine's wait, its
            // own attempt standing (core binary-distribution.ts
            // `archiveRefused`), and the problem's `fetching` member says
            // how far the hub is. The member sits at the body's top level,
            // where every agent ever shipped reads it: 2026-11-16, nightly
            // 8193, this answer's progress was a JSON string inside
            // `detail`, no agent read it as a wait, and the hub's own
            // machine and cloud-runner each spent their five attempts in ten
            // seconds and failed while the hub was 0.0 MB into its fetch.
            const { fetching } = {
              fetching: { received: archive.received, total: archive.total },
            } satisfies ArchiveFetching;
            set.headers["retry-after"] = String(ARCHIVE_ASK_AGAIN_S);
            return problem(503, {
              code: "refused",
              detail: downloadWords.hubStillFetching(
                params.archive,
                fetching.received,
                fetching.total,
                ARCHIVE_ASK_AGAIN_S
              ),
              fetching,
            });
          }
          case "failed":
            return problem(502, {
              code: "hub-could-not-fetch",
              detail: `The hub could not fetch this build from its release host: ${archive.error}`,
            });
          default:
            unhandled("archive", archive);
        }
      }
    );
  /**
   * The build the fleet is offered, by its channel and version: the one
   * every join leaves its machine on, by any route (core install-script.ts
   * `join`). None
   * while the policy record is damaged, or while the release host does not
   * answer, and the words that say why.
   */
  const offered = async (): Promise<
    | { channel: BinaryUpdatePolicy["channel"]; version: string }
    | { refused: string }
  > => {
    if ("damaged" in held) {
      return { refused: refused() };
    }
    const { channel } = held.policy;
    try {
      return { channel, version: (await offerable()).manifest.version };
    } catch (error) {
      return {
        refused: `This hub could not find the newest ${channel} build to install: ${error instanceof Error ? error.message : String(error)}. Check that the hub reaches its release host, then Retry.`,
      };
    }
  };
  return { archiveRoutes, check, offered, routes, tellAsTrialEnds };
}
