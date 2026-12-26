/**
 * First setup of a binary install. The installer script has already verified
 * the release signature and the archive's checksum and placed the executable;
 * this registers it with the service manager and brings the machine up. That
 * is the whole of the install: the script takes back what it made when this
 * fails, and nothing after it (welcome.ts) can undo it.
 */

import { appendFileSync, existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { platform } from "node:os";
import {
  refuseOthers,
  requireLinger,
  systemdActive,
} from "@cawco/agent/service-manager/install";
import {
  type BinaryInstallation,
  binaryRoot,
  currentDirectory,
  currentExecutable,
  installationPath,
  readInstallation,
  recordInstall,
  SERVICE_IDS,
  type ServiceId,
  updateStatePath,
  versionExecutable,
  writeJsonAtomic,
} from "@cawco/core/binary-installation";
import type {
  BinaryUpdatePolicy,
  BinaryUpdateState,
} from "@cawco/core/binary-updates";
import { writeWrapper } from "@cawco/core/binary-wrapper";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { hubKept, isLoopbackHost, keepListens } from "@cawco/core/hub-listens";
import { INSTALL_JOINED, INSTALL_STEP_PREFIX } from "@cawco/core/join";
import { keeperService } from "@cawco/core/keepers";
import { machineId } from "@cawco/core/machine-id";
import { unknownMigrations } from "@cawco/core/migration-state";
import { hubDbPath, hubUpdatePolicyPath } from "@cawco/core/paths/hub";
import { runtimeVersion } from "@cawco/core/runtime";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { BinaryUpdatePolicySchema } from "@cawco/core/stored-shapes";
import { awaitJoined } from "./await-joined";
import { keepJoinedHub } from "./joined-hub";
import { hasScreen } from "./screen";
import { awaitFirstMachineReady, dashboardUrl, service } from "./service";

/**
 * What setup says as it goes: into the install's log when it has one, else to
 * the terminal, each step marked for the hub that reads them (core join.ts).
 */
export const noteTo =
  (log: string | undefined) =>
  (line: string): void => {
    if (log) {
      appendFileSync(log, `${line}\n`);
      return;
    }
    console.log(line.endsWith("…") ? `${INSTALL_STEP_PREFIX}${line}` : line);
  };

export interface BinaryInstallOptions {
  hubUrl: string;
  /** The install's log, which takes every line but what the person needs. */
  log?: string;
  policy: BinaryUpdatePolicy;
  releaseHost?: string;
  role: BinaryInstallation["role"];
}

/** A binary install's units, with the keeper's for `keeper`'s build, run from its folder. */
export const binaryLayout = (keeper: string) => ({
  root: currentDirectory(),
  executable: currentExecutable(),
  wrapper: `${binaryRoot()}/run`,
  keeper: { version: keeper, executable: versionExecutable(keeper) },
});

/**
 * What a new hub on this machine answers, written before any of its services
 * starts, since each binds by it (core hub-listens.ts): `HOST` as the person
 * gave it, else this computer alone where they are at its screen, and its
 * networks where they are not (over SSH, or no screen): `localhost` there is
 * no use to them, and every browser pairs. A machine that keeps a hub already
 * keeps what it answers, with a record or from before there was one.
 */
const settleListens = (): void => {
  if (hubKept()) {
    return;
  }
  const host = process.env.HOST;
  const here = host === undefined ? hasScreen() : isLoopbackHost(host);
  keepListens(here ? "here" : "network");
};

/**
 * The fleet's update policy as a hub made now starts with it: on unless the
 * person said no (`CAWCO_AUTO_UPDATE=0`). Written before the hub starts, as
 * a hub that requires paired devices takes it from nobody else. A hub this
 * machine kept keeps its own, unless the person says otherwise now.
 */
const settleUpdates = async (
  policy: BinaryUpdatePolicy,
  kept: boolean
): Promise<void> => {
  const path = hubUpdatePolicyPath();
  const said = process.env[CAWCO_ENV.autoUpdate];
  const before = await readRecord(path, BinaryUpdatePolicySchema);
  if (kept && said === undefined && before !== undefined) {
    return;
  }
  await writeStateFile(
    path,
    `${JSON.stringify({
      channel: before?.channel ?? policy.channel,
      autoUpdate:
        said === undefined ? policy.autoUpdate && !kept : said === "1",
    } satisfies BinaryUpdatePolicy)}\n`,
    { mode: 0o600 }
  );
};

async function bringUp(options: BinaryInstallOptions): Promise<void> {
  const note = noteTo(options.log);
  if (platform() === "linux") {
    await requireLinger(note);
  }
  if (options.role === "hub") {
    // Its database is what tells a hub this machine kept from one made now.
    const kept = existsSync(hubDbPath());
    settleListens();
    await settleUpdates(options.policy, kept);
  }
  // The wrapper every unit starts through; afterwards only a confirmed build replaces it.
  await writeWrapper(binaryRoot());
  await writeJsonAtomic(installationPath(), {
    role: options.role,
    root: binaryRoot(),
    ...(options.role === "hub" ? { dashboardUrl: dashboardUrl() } : {}),
    hubUrl: options.hubUrl,
    installedVersion: runtimeVersion,
    ...(options.releaseHost ? { releaseHost: options.releaseHost } : {}),
  } satisfies BinaryInstallation);
  // The first build in this machine's install order (core `prune` keeps it
  // and the one installed after it); a reinstall puts its build at the end.
  await recordInstall(runtimeVersion);
  await writeJsonAtomic(updateStatePath(), {
    phase: "none",
    installedVersion: runtimeVersion,
    channel: options.policy.channel,
    updatedAt: Date.now(),
    hostsHub: options.role === "hub",
  } satisfies BinaryUpdateState);
  await keepJoinedHub(options.hubUrl);
  // The agent's unit names its hub from this.
  process.env[CAWCO_ENV.hubUrl] = options.hubUrl;
  // A service already running here (an earlier install whose files are gone,
  // its units left up) is left running by systemd's `enable --now`: on the
  // build and the data it started with, the agent on a connection the hub
  // may be holding for the person. It is restarted once its unit names this
  // build. launchd's install boots a loaded job out and bootstraps it again
  // (service.ts `loadLaunchAgent`); sessiond is never restarted here, its
  // restart ends every session.
  const ids =
    options.role === "hub"
      ? SERVICE_IDS
      : (["sessiond", "agent"] satisfies readonly ServiceId[]);
  const ran: ServiceId[] = [];
  if (platform() === "linux") {
    for (const id of ids) {
      if (id !== "sessiond" && (await systemdActive(id))) {
        ran.push(id);
      }
    }
  }
  await service("install", {
    ids,
    mode: "prod",
    follow: false,
    force: false,
    whenIdle: false,
    note,
    // The installer's `keeper` link names this build: its keeper is the machine's from the start.
    binaryLayout: binaryLayout(runtimeVersion),
  });
  if (ran.length > 0) {
    await service("restart", {
      ids: ran,
      mode: "prod",
      follow: false,
      force: true,
      whenIdle: false,
      note,
      binaryLayout: binaryLayout(runtimeVersion),
    });
  }
  if (options.role === "hub") {
    await awaitFirstMachineReady(options.hubUrl, note);
  } else {
    await awaitJoined(options.hubUrl);
  }
  note(`CawCo ${runtimeVersion} is installed.`);
  if (options.role === "agent") {
    console.log(`${INSTALL_JOINED}${await machineId()}`);
  }
}

export async function setupBinary(
  options: BinaryInstallOptions
): Promise<void> {
  // A hub database holding a migration this build does not have, which its hub would not
  // open (core migration-state.ts): said before anything is written, so an
  // install already here, and its hub, run on as they were.
  const unknown =
    options.role === "hub" ? await unknownMigrations(hubDbPath()) : undefined;
  if (unknown) {
    throw new Error(unknown);
  }
  // This build's keeper is a service of its own name, and what replaces it ends its sessions.
  await refuseOthers([
    ...SERVICE_IDS,
    keeperService({ kind: "build", version: runtimeVersion }),
  ]);
  try {
    await bringUp(options);
  } catch (error) {
    // A half-installed machine must not read as installed to the next run.
    await rm(installationPath(), { force: true });
    throw error;
  }
}

/** Moves an installed machine to another hub: the agent is re-pointed and restarted, no build is installed. */
export async function rejoinBinary(hubUrl: string): Promise<void> {
  const installed = await readInstallation();
  if (!installed) {
    throw new Error("This machine has no binary installation");
  }
  await refuseOthers(["agent"]);
  const note = noteTo(undefined);
  await writeJsonAtomic(installationPath(), { ...installed, hubUrl });
  await keepJoinedHub(hubUrl);
  // The agent's unit names its hub, so the unit is rewritten before the agent restarts.
  process.env[CAWCO_ENV.hubUrl] = hubUrl;
  // Only the agent's unit is written: no keeper's is touched.
  const layout = binaryLayout(installed.installedVersion);
  const options = {
    ids: ["agent"] as const,
    mode: "prod" as const,
    follow: false,
    force: true,
    whenIdle: false,
    note,
    binaryLayout: layout,
  };
  await service("install", options);
  await service("restart", options);
  await awaitJoined(hubUrl);
  console.log(`${INSTALL_JOINED}${await machineId()}`);
}
