/**
 * WHICH STAGES EACH MACHINE HOLDS NOW, as the machine itself said: all of
 * them again on each register, then each change (core `StageFrame`). A stage
 * its machine has not stated is not running there, whatever an artifact's
 * doc last heard of it (`meta.stage`): an agent's end stops every stage and
 * says nothing (agent stage.ts `endStages`), so the doc went on reading
 * "live" for a server that was gone. Once a machine has stated its stages,
 * the docs that say otherwise are set right (artifacts service
 * `stagesOver`): those of the trees one was heard in, by this hub or one
 * before it (db stage-trees.ts), and no other is read.
 *
 * A machine has stated its stages as it names them whole (core
 * `StagesFrame`), or, an agent from before that frame (0.1.22), which speaks
 * the same contract (core runtime.ts `protocolRange`) and so is served for
 * as long as its owner leaves it, {@link STATED_BY_MS} after its register:
 * it states each stage in a frame of its own as the hub acknowledges it.
 *
 * A stage the daemon ends as the hub asks says nothing more either (agent
 * stage.ts `stopOne`), so the hub forgets it itself (`forget`): a
 * workspace's as it leaves `active`, a design's as the hub lets it go, a
 * preview's server as the hub stops it.
 */
import { detach } from "@cawco/core/detach";
import {
  STAGE_IDLE_MS,
  type StageFrame,
  type StageStatus,
} from "@cawco/core/stage";
import type { StageTreesDb } from "./db/stage-trees";
import type { HubLifetimeShape, HubTimer } from "./lifetime";

/** A stage by what makes it one: its workspace's or place's id, and the toolchain root a sheet's runs on or the port a preview's server listens on. A sheet's port is no part of it: a start moves it off one another program holds. */
export type StageRef = { workspace: string } & (
  { dir: string } | { port: number }
);

/** The stage a machine's frame is about. */
export const stageOfFrame = ({
  port,
  state,
  workspace,
}: StageFrame): StageRef =>
  state.runs === "sheet" ? { workspace, dir: state.dir } : { workspace, port };

/** A stage's key among its workspace's. */
const within = (ref: StageRef): string =>
  "dir" in ref ? `sheet:${ref.dir}` : `serve:${ref.port}`;

export const sameStage = (one: StageRef, other: StageRef): boolean =>
  one.workspace === other.workspace && within(one) === within(other);

/** A stage in one of these runs in its clone. */
const RUNNING: ReadonlySet<StageStatus> = new Set([
  "starting",
  "waking",
  "live",
]);

interface Held {
  at: number;
  port: number;
  status: StageStatus;
}

/**
 * How long after its register a machine that names no whole set has stated
 * what it holds. Ours: two sweeps' minutes, against a register's return
 * steps that may take some seconds. A stage stated later still is taken as
 * any change of one is.
 */
const STATED_BY_MS = 2 * 60_000;

export interface MachineStagesDeps {
  /** Whether machine `machineId`'s agent is connected now. */
  connected: (machineId: string) => boolean;
  lifetime: Pick<HubLifetimeShape, "after" | "cancel">;
  /** Each doc of workspace, place or design `tree` that says a stage runs which its machine doesn't hold set right (artifacts service `stagesOver`). */
  settle: (tree: string) => Promise<void>;
  /** The trees whose docs may say one does, kept over the hub's restarts (db stage-trees.ts). */
  trees: StageTreesDb;
}

export const createMachineStages = (deps: MachineStagesDeps) => {
  /** Each workspace's or place's stages, by its id, then by {@link within}. */
  const byTree = new Map<
    string,
    { machineId: string; stages: Map<string, Held> }
  >();
  /** Each machine that registered and has yet to state its stages, with the timer that ends the wait. */
  const stating = new Map<string, HubTimer>();

  const heldAs = (ref: StageRef): Held | undefined =>
    byTree.get(ref.workspace)?.stages.get(within(ref));

  /** Machine `machineId` says where one stage is. */
  const heard = (machineId: string, frame: StageFrame): void => {
    if (frame.state.status !== "asleep" && !deps.trees.has(frame.workspace)) {
      deps.trees.keep(frame.workspace, machineId);
    }
    const tree = byTree.get(frame.workspace) ?? {
      machineId,
      stages: new Map<string, Held>(),
    };
    tree.stages.set(within(stageOfFrame(frame)), {
      at: Date.now(),
      port: frame.port,
      status: frame.state.status,
    });
    byTree.set(frame.workspace, tree);
  };

  /**
   * The docs of `trees`, machine `machineId`'s, set right one tree after
   * another. One that fails is said, and stays for the machine's next
   * register, as the rest do once it registers again: what it holds is not
   * known until it has stated it.
   */
  const settle = async (
    machineId: string,
    trees: readonly string[]
  ): Promise<void> => {
    for (const tree of trees) {
      if (stating.has(machineId)) {
        return;
      }
      try {
        await deps.settle(tree);
        if (stating.has(machineId)) {
          return;
        }
        const held = [...(byTree.get(tree)?.stages.values() ?? [])];
        if (held.every(({ status }) => status === "asleep")) {
          deps.trees.drop(tree);
        }
      } catch (error) {
        console.warn(
          `[stage] what the docs of ${tree} say of its stages was not set right: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  };

  /** Machine `machineId` has stated every stage it holds: any other is over. */
  const stated = (machineId: string): void => {
    deps.lifetime.cancel(stating.get(machineId));
    stating.delete(machineId);
    detach(settle(machineId, deps.trees.on(machineId)), "stages over");
  };

  return {
    heard,

    /** Machine `machineId` registers: its stages are forgotten, to be stated again. */
    registering: (machineId: string): void => {
      for (const [id, tree] of byTree) {
        if (tree.machineId === machineId) {
          byTree.delete(id);
        }
      }
      deps.lifetime.cancel(stating.get(machineId));
      stating.set(
        machineId,
        deps.lifetime.after("a machine's stages stated", STATED_BY_MS, () => {
          // One that went meanwhile may not have got to say them: its next register asks again.
          if (deps.connected(machineId)) {
            stated(machineId);
          }
        })
      );
    },

    /** Machine `machineId` names every stage it holds. */
    heardAll: (machineId: string, frames: readonly StageFrame[]): void => {
      for (const frame of frames) {
        heard(machineId, frame);
      }
      stated(machineId);
    },

    /** The stages of workspace, place or design `tree` are over. */
    forget: (tree: string): void => {
      const machineId = byTree.get(tree)?.machineId;
      if (machineId !== undefined) {
        byTree.delete(tree);
        detach(settle(machineId, [tree]), "stages over");
      }
    },

    /** The server on `port` of `tree` is over. */
    forgetServer: (tree: string, port: number): void => {
      byTree.get(tree)?.stages.delete(within({ workspace: tree, port }));
    },

    /** Whether its machine holds the stage. */
    holds: (ref: StageRef): boolean => heldAs(ref) !== undefined,

    /** Whether the stage serves now. */
    live: (ref: StageRef): boolean => heldAs(ref)?.status === "live",

    /**
     * Why the stages of `tree` (a workspace's id, or a place's for its stage
     * clone) on machine `machineId` hold its clone, in words: its machine
     * registered and has yet to state them (a hub restarted under a preview
     * someone has open would otherwise retire the clone it serves from), one
     * runs, or one failed less than {@link STAGE_IDLE_MS} ago (the person is
     * likely fixing what failed, and a clone archived now installs all over
     * again). Asleep, it holds nothing: it slept for want of use, half an
     * hour after its last viewer left (agent stage.ts `watch`).
     */
    hold: (tree: string, machineId: string): string | undefined => {
      if (stating.has(machineId)) {
        return "its machine registered a moment ago and has not yet said again which stages run in it";
      }
      for (const { at, port, status } of byTree.get(tree)?.stages.values() ??
        []) {
        if (RUNNING.has(status)) {
          return `its stage on port ${port} is ${status === "live" ? "serving" : status}`;
        }
        if (status === "error" && Date.now() - at < STAGE_IDLE_MS) {
          return `its stage on port ${port} failed a short while ago`;
        }
      }
    },
  };
};

export type MachineStages = ReturnType<typeof createMachineStages>;
