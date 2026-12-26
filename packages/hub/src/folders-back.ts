/**
 * A session whose folder was gone goes on by itself once one stands there
 * again: put back by hand, on a disk that is mounted again, or the project
 * pointed to where it is now (project-locate.ts, which says the new path on
 * the session's row). Its start was refused rather than given an empty folder
 * (agent start-folder.ts), and what it was sent waits (schema `folderGone`).
 * Its machine is asked while something it was sent waits for a turn, and the
 * session is started as that send would have started it.
 */
import type { ClosureContext } from "./closure-context";
import type { DbShape } from "./db";
import { folderStandsOn } from "./folder-stands";
import type { createSends } from "./sends";
import type { createStartHolds } from "./start-holds";

/** How often the folders waited for are looked at. Ours: soon enough that the person who put one back sees the session go on, for one `stat` a folder. */
const LOOK_MS = 15_000;

export type FoldersBackDeps = Pick<
  ClosureContext,
  "lifetime" | "machineCalls" | "registry"
> &
  Pick<ReturnType<typeof createSends>, "owedTurn"> &
  Pick<ReturnType<typeof createStartHolds>, "wakeForSend"> & {
    db: Pick<DbShape, "foldersGone">;
  };

export const watchFoldersGone = (deps: FoldersBackDeps): void => {
  /** The sessions being looked at now: a machine slow to answer is not asked again meanwhile. */
  const looking = new Set<string>();
  const look = async ({
    folder,
    id,
    machineId,
  }: ReturnType<DbShape["foldersGone"]>[number]): Promise<void> => {
    looking.add(id);
    try {
      const stands = await folderStandsOn(
        deps.machineCalls.readStoppable,
        machineId,
        folder,
        deps.lifetime.signal
      );
      const agent = stands ? deps.registry.agent(machineId) : undefined;
      if (!agent) {
        return;
      }
      console.info(
        `[folders] ${folder} stands again, so ${id} starts for what it was sent`
      );
      deps.wakeForSend(agent, machineId, id);
    } finally {
      looking.delete(id);
    }
  };
  deps.lifetime.every("folders gone looked for", LOOK_MS, () => {
    for (const gone of deps.db.foldersGone()) {
      if (
        !looking.has(gone.id) &&
        deps.registry.agent(gone.machineId) &&
        deps.owedTurn(gone.id)
      ) {
        look(gone).catch((error: unknown) =>
          console.warn(
            `[folders] ${gone.folder} could not be looked for: ${error instanceof Error ? error.message : String(error)}`
          )
        );
      }
    }
  });
};
