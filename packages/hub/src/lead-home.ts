import { posix } from "node:path";
import type { CommandResult } from "@cawco/core/commands/controls";
import { isFleetProject } from "@cawco/core/fleet-project";
import { ElysiaStatus, problem } from "elysia";
import type { DbShape } from "./db";
import { onAccountMachines } from "./placement";
import { listFolder, projectRoot } from "./project-folder";

/**
 * What {@link createLeadHome} reads of the hub, each member said off its own
 * module: caw.ts types its dep from `createLeadHome`, so this file names
 * nothing that reaches caw.ts (hub-context.ts and closure-context.ts do).
 */
export interface LeadHomeContext {
  db: Pick<DbShape, "accounts" | "project">;
  machineName: (machineId: string) => string;
  onlineMachines: () => string[];
  ownMachineId: Promise<string>;
  /** {@link ownMachineId} once read; undefined for the hub's first moments. */
  ownMachineIdRead: string | undefined;
  runOnMachine: (
    machineId: string,
    cwd: string,
    cmd: string,
    timeoutMs?: number
  ) => Promise<CommandResult>;
}

/** CawCo's own folder for a project on a machine, under its home: where Caw talks, and the Fleet project's work off the hub. */
export const ownFolderOf = (home: string, projectId: string): string =>
  posix.join(home, ".cawco", "caw", projectId);

/**
 * Where a project's Caw starts while no folder of the project is online
 * (D2): `~/.cawco/caw/<projectId>`, a folder of his own, on the hub's
 * machine when it is online, else the first that is. Talking to him needs
 * no folder of the project's, and is how it is set up; work never starts
 * here (work-place.ts). The Fleet project's is its folder on the hub, its
 * one place (Projects spec §5.1), while the hub's machine runs an agent.
 * Undefined while no machine is online. Among the machines where the
 * project's account is signed in, when any is (placement.ts
 * `onAccountMachines`). The problem of the Fleet's folder, and of a machine
 * that does not say where its home is.
 */
export const createLeadHome = (ctx: LeadHomeContext) => {
  /** The machine it is on, read alone: nothing is asked of it, and nothing made. */
  const machine = (
    projectId: string,
    own: string | undefined = ctx.ownMachineIdRead
  ): string | undefined => {
    const machines = onAccountMachines(
      ctx.onlineMachines().map((id) => ({ machineId: id })),
      ctx.db.project(projectId)?.inEffect.account.value,
      ctx.db.accounts.signins()
    ).map((one) => one.machineId);
    return machines.find((id) => id === own) ?? machines[0];
  };
  const place = async (projectId: string) => {
    const own = await ctx.ownMachineId;
    const machineId = machine(projectId, own);
    if (!machineId) {
      return;
    }
    if (isFleetProject(projectId) && machineId === own) {
      // Made and committed on first use, as every read of it does.
      const made = await listFolder(projectId);
      if (made instanceof ElysiaStatus) {
        return made;
      }
      const cwd = projectRoot(projectId);
      return cwd instanceof ElysiaStatus ? cwd : { machineId, cwd };
    }
    // The machine's home, so the session's row names a real path; the spawn
    // makes the folder (the agent's `#workdir`).
    const home = await ctx.runOnMachine(
      machineId,
      "/",
      'printf %s "$HOME"',
      15_000
    );
    const path = home.stdout.trim();
    if (home.exitCode !== 0 || !path.startsWith("/")) {
      return problem(502, {
        code: "caw-home-unsaid",
        detail: `${ctx.machineName(machineId)} did not say where its home folder is, so Caw has no folder there: ${home.stderr.trim() || `exit ${home.exitCode}`}`,
      });
    }
    return { machineId, cwd: ownFolderOf(path, projectId) };
  };
  return { machine, place };
};
