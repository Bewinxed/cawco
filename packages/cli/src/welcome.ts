/**
 * `cawco binary-welcome`: what the installer runs once CawCo is installed and
 * up (core install-script.ts), and so nothing here can undo that: a person
 * who stops it, or a step of it that fails, leaves CawCo in place.
 *
 * It asks one thing, and only of a machine with no agent at all, since CawCo
 * runs nothing without one: whether to install Claude Code. Every other
 * agent is added from the dashboard. Then it takes the person to CawCo
 * (open.ts).
 */
import { closeSync, openSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readKeeperVersion } from "@cawco/core/binary-installation";
import type { MachineCapability } from "@cawco/core/capabilities";
import { HARNESS_PLUGINS } from "@cawco/core/harness/kinds";
import { INSTALL_CODE_ENV } from "@cawco/core/install";
import { unhandled } from "@cawco/core/unhandled";
import { systemProgram } from "@cawco/core/workspace-needs";
import { askYes, closeAsking } from "./ask";
import { binaryLayout, noteTo } from "./binary-install";
import { openDashboard } from "./open";
import { service } from "./service";

/** The agent offered on a machine that has none: the one every machine a hub adds is brought (core HARNESS_PLUGINS, its first). */
const [OFFERED] = HARNESS_PLUGINS;

export interface WelcomeOptions {
  /** Ask in this terminal. */
  ask: boolean;
  /** The install's log, which takes what an agent's installer prints. */
  log?: string;
  /** Whether the hub is this machine's: the person is taken to it. */
  opens: boolean;
  /** Whether to say where the cawco command is when PATH lacks it: an installer from before says it itself. */
  saysPath: boolean;
}

/** Whether the person says yes to {@link OFFERED}: Enter is yes, and no answer is no. */
const wanted = async (): Promise<boolean> => {
  try {
    const answer = await askYes(
      `CawCo needs an agent to work with, and this machine has none. Install ${OFFERED.words.name}? [Y/n] `,
      true
    );
    switch (answer.kind) {
      case "answered":
        return answer.value;
      case "unanswered":
      case "not asked":
        return false;
      default:
        return unhandled("read", answer);
    }
  } finally {
    closeAsking();
  }
};

/** `command` run in a folder of its own, for an installer it downloads before it runs it (core ToolInstallMethod `command`): its exit. */
const runInstaller = async (
  command: string,
  log: string | undefined
): Promise<number> => {
  const dir = await mkdtemp(join(tmpdir(), "cawco-install-"));
  const out = log ? openSync(log, "a") : undefined;
  try {
    return await Bun.spawn([systemProgram("sh"), "-c", command], {
      cwd: dir,
      env: process.env,
      stdio: ["ignore", out ?? "inherit", out ?? "inherit"],
    }).exited;
  } finally {
    if (out !== undefined) {
      closeSync(out);
    }
    await rm(dir, { recursive: true, force: true });
  }
};

/** What a machine with no agent is told when it is left with none. */
const noAgent = (command: string | undefined): string =>
  `CawCo needs an agent to run anything. Add one from CawCo${command ? `, or install ${OFFERED.words.name} here:\n  ${command}` : "."}`;

/** {@link OFFERED} installed where the person wants it, and this machine's agent restarted to report it; what is left to say. */
const offerAgent = async ({
  ask,
  items,
  log,
}: Pick<WelcomeOptions, "ask" | "log"> & {
  items: readonly MachineCapability[];
}): Promise<void> => {
  const command =
    items.find((item) => item.id === OFFERED.tool)?.installCommand || undefined;
  if (!(command && ask && (await wanted()))) {
    console.log(noAgent(command));
    return;
  }
  console.log(`Installing ${OFFERED.words.name}…`);
  if ((await runInstaller(command, log)) !== 0) {
    console.error(
      `${OFFERED.words.name} did not install${log ? `; what its installer said is in ${log}` : ""}. CawCo is installed. ${noAgent(command)}`
    );
    return;
  }
  const keeper = await readKeeperVersion();
  if (keeper) {
    // Nothing runs a session yet, so the agent is restarted to report it.
    await service("restart", {
      ids: ["agent"],
      mode: "prod",
      follow: false,
      force: true,
      whenIdle: false,
      note: noteTo(log),
      binaryLayout: binaryLayout(keeper),
    });
  }
};

export const welcome = async ({
  ask,
  log,
  opens,
  saysPath,
}: WelcomeOptions): Promise<void> => {
  // What would stop a delegate here, in the words a refusal would say it
  // (git, which projects need too, among what can be missing).
  const { hostWorkspaceNeeds } = await import("@cawco/agent/host-needs");
  const workspace = await hostWorkspaceNeeds();
  if (!workspace.available) {
    console.log(workspace.reason);
  }
  // A machine a hub's command adds is brought its agents by that hub (hub
  // installs.ts `readyHarnesses`): asked here too, both would install one.
  if (!process.env[INSTALL_CODE_ENV]) {
    const { anyHarnessInstalled, probeMachineCapabilities } =
      await import("@cawco/agent/machine-capabilities");
    if (!(await anyHarnessInstalled())) {
      const { items } = await probeMachineCapabilities();
      await offerAgent({ ask, items, log });
    }
  }
  if (opens) {
    // CawCo is installed and up whatever happens here, so a failure says
    // what failed and the one command that gets the person in.
    try {
      for (const line of await openDashboard()) {
        console.log(line);
      }
    } catch (error) {
      console.error(
        `CawCo is installed, but its address couldn't be made: ${error instanceof Error ? error.message : String(error)}\nRun cawco open to get in.`
      );
    }
  }
  if (saysPath && !Bun.which("cawco")) {
    console.log(
      `The cawco command is in ~/.local/bin, which is not on your PATH. To add it:\n  export PATH="$HOME/.local/bin:$PATH"`
    );
  }
};
