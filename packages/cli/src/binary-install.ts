/**
 * First setup of a binary install. The installer script has already verified
 * the release signature and the archive's checksum and placed the executable;
 * this registers it with the service manager, brings the machine up, and tells
 * the person what is missing and offers to install it.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { platform, tmpdir } from "node:os";
import { join } from "node:path";
import {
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
import type { MachineCapability } from "@cawco/core/capabilities";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { HARNESS_PLUGINS, HARNESS_TOOLS } from "@cawco/core/harness/kinds";
import { INSTALL_JOINED, INSTALL_STEP_PREFIX } from "@cawco/core/join";
import { machineId } from "@cawco/core/machine-id";
import { unknownMigrations } from "@cawco/core/migration-state";
import { hubDbPath } from "@cawco/core/paths/hub";
import { runtimeVersion } from "@cawco/core/runtime";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { systemProgram } from "@cawco/core/workspace-needs";
import { hubClient, refusalText, unwrap } from "@cawco/hub/client";
import { askYes, closeAsking } from "./ask";
import { awaitJoined } from "./await-joined";
import { keepJoinedHub } from "./joined-hub";
import { awaitFirstMachineReady, dashboardUrl, service } from "./service";

/**
 * Tools offered at install, by the ids the capability report names them by
 * (each harness's is its descriptor's `tool`): what CawCo uses, none of it
 * required to start.
 */
const OFFERED: readonly string[] = ["git", ...HARNESS_TOOLS];

export interface BinaryInstallOptions {
  /** Ask in this terminal before installing a missing tool. */
  ask: boolean;
  hubUrl: string;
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

/** Asks whether to run `id`'s install command: a yes runs it; a no, no answer, or no terminal says it was skipped. */
async function runAllowed(id: string): Promise<boolean> {
  const yes = await askYes("Run that command now? [y/N] ");
  switch (yes.kind) {
    case "answered":
      if (yes.value) {
        return true;
      }
      console.log(`${id}: skipped.`);
      return false;
    case "unanswered":
      console.log(
        yes.reason === "timeout"
          ? `${id}: skipped, nobody answered within ${secondsOf(yes.after)}s.`
          : `${id}: skipped, the terminal's input ended.`
      );
      return false;
    case "not asked":
      console.log(`${id}: skipped.`);
      return false;
    default:
      unhandled("read", yes);
  }
}

/** What a machine with no harness at all is told: that it needs one, and each one's install command. */
const noHarnessWords = (items: readonly MachineCapability[]): string => {
  const commands = items.flatMap((item) => {
    const plugin = HARNESS_PLUGINS.find((one) => one.tool === item.id);
    return plugin && item.installCommand
      ? [`  ${plugin.words.name}: ${item.installCommand}`]
      : [];
  });
  return [
    "No agent is installed on this machine. CawCo needs at least one to run anything.",
    ...(commands.length > 0
      ? ["To add one, run its command here:", ...commands]
      : []),
  ].join("\n");
};

/**
 * Says what is missing and offers each fix; a no, or no terminal, installs
 * nothing. A machine left with no harness at all is told so
 * ({@link noHarnessWords}).
 */
async function offerTools(ask: boolean): Promise<boolean> {
  let installed = false;
  try {
    const { anyHarnessInstalled, probeMachineCapabilities } =
      await import("@cawco/agent/machine-capabilities");
    const { items } = await probeMachineCapabilities();
    for (const item of items) {
      if (item.available) {
        console.log(
          `${item.id}: found${item.version ? ` ${item.version}` : ""}`
        );
        continue;
      }
      const command = item.installCommand;
      console.log(
        `${item.id}: not installed. ${item.reason ?? ""}${command && !item.reason?.includes(command) ? `\n  To install it: ${command}` : ""}`
      );
      if (!(command && ask && OFFERED.includes(item.id))) {
        continue;
      }
      if (!(await runAllowed(item.id))) {
        continue;
      }
      // A folder of its own, for the installer script the command downloads
      // before it runs it (core ToolInstallMethod `command`), gone after.
      const dir = await mkdtemp(join(tmpdir(), "cawco-install-"));
      const child = Bun.spawn([systemProgram("sh"), "-c", command], {
        env: process.env,
        cwd: dir,
        stdio: ["inherit", "inherit", "inherit"],
      });
      const exited = await child.exited;
      await rm(dir, { recursive: true, force: true });
      if (exited === 0) {
        installed = true;
      } else {
        console.error(
          `${item.id}: the install command failed. CawCo is installed.`
        );
      }
    }
    if (!(await anyHarnessInstalled())) {
      console.log(noHarnessWords(items));
    }
  } finally {
    closeAsking();
  }
  return installed;
}

async function bringUp(options: BinaryInstallOptions): Promise<void> {
  const note = (line: string) =>
    console.log(line.endsWith("…") ? `${INSTALL_STEP_PREFIX}${line}` : line);
  if (platform() === "linux") {
    await requireLinger(note);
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
  // An agent already running here (an earlier install whose files a failed
  // run removed, its unit left up) is left running by systemd's `enable
  // --now`: on the build it started with, and on a connection the hub may
  // be holding for the person. It is restarted once its unit names this
  // build. launchd's install boots a loaded agent out and bootstraps it again
  // (service.ts `loadLaunchAgent`); sessiond is never restarted here, its
  // restart ends every session.
  const agentRan = platform() === "linux" && (await systemdActive("agent"));
  await service("install", {
    ids:
      options.role === "hub"
        ? SERVICE_IDS
        : (["sessiond", "agent"] satisfies readonly ServiceId[]),
    mode: "prod",
    follow: false,
    force: false,
    whenIdle: false,
    note,
    // The installer's `keeper` link names this build: its keeper is the machine's from the start.
    binaryLayout: binaryLayout(runtimeVersion),
  });
  if (agentRan) {
    await service("restart", {
      ids: ["agent"],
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
    unwrap(
      await hubClient(options.hubUrl, fetch).api["binary-updates"].settings.put(
        options.policy
      ),
      (refusal) =>
        new Error(
          `The hub did not save the update settings: ${refusalText(refusal)}`
        )
    );
  } else {
    await awaitJoined(options.hubUrl);
  }
  if (await offerTools(options.ask)) {
    // Nothing runs a session yet, so the agent is restarted to report the new tools.
    await service("restart", {
      ids: ["agent"],
      mode: "prod",
      follow: false,
      force: true,
      whenIdle: false,
      note,
      binaryLayout: binaryLayout(runtimeVersion),
    });
  }
  console.log(`CawCo ${runtimeVersion} is installed.`);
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
    options.role === "hub" ? unknownMigrations(hubDbPath()) : undefined;
  if (unknown) {
    throw new Error(unknown);
  }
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
  const note = (line: string) =>
    console.log(line.endsWith("…") ? `${INSTALL_STEP_PREFIX}${line}` : line);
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
