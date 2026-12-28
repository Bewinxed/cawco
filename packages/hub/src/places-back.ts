/**
 * A session whose start was refused for a place its machine has to have goes
 * on by itself once that place is there:
 *
 * - its folder, which was gone, stands again: put back by hand, on a disk
 *   that is mounted again, or the project pointed to where it is now
 *   (project-locate.ts, which says the new path on the session's row). It was
 *   refused rather than given an empty folder (agent start-folder.ts);
 * - the store its harness keeps its conversation in reads again: that disk is
 *   back, or a folder opens (agent conversation-store.ts `hearsOf`).
 *
 * What it was sent waits meanwhile (schema `folderGone`, `storeUnread`), and
 * so does its open work item (work-items.ts `followSessions`). Its machine is
 * asked while something it was sent waits for a turn, or that item does, and
 * the session is started as that send would have started it.
 */
import { CONTROL_HEARS_OF, type HearsOf } from "@cawco/core/session/controls";
import { CONTROL_WORKSPACE_CLONES } from "@cawco/core/workspace/controls";
import type { ClosureContext } from "./closure-context";
import type { DbShape } from "./db";
import type { AwaitingPlace } from "./db/instances";
import { folderStandsOn, LOOK_MS } from "./folder-stands";
import type { createSends } from "./sends";
import type { createStartHolds } from "./start-holds";

export type PlacesBackDeps = Pick<
  ClosureContext,
  "lifetime" | "machineCalls" | "registry"
> &
  Pick<ReturnType<typeof createSends>, "owedTurn"> &
  Pick<ReturnType<typeof createStartHolds>, "wakeForSend"> & {
    db: Pick<DbShape, "awaitingPlaces" | "liveWorkItems">;
    /** What the next start of session `id` runs on, as its launch will name it: the account, and the conversation it goes on or is forked from. */
    nextStart: (
      machineId: string,
      id: string
    ) => Pick<HearsOf, "accountId" | "sessionId">;
  };

export const watchPlacesBack = (deps: PlacesBackDeps): void => {
  const { lifetime, machineCalls, registry } = deps;
  /** The sessions being looked at now: a machine slow to answer is not asked again meanwhile. */
  const looking = new Set<string>();
  /** Whether the folder machine `machineId` keeps the copies it cuts in reads there: it lists them, and refuses while that is away (agent workspace.ts `worktreeFolders`). */
  const copiesRead = async (
    machineId: string
  ): Promise<boolean | undefined> => {
    const answer = await machineCalls.readStoppable(
      machineId,
      CONTROL_WORKSPACE_CLONES,
      [],
      { caller: "whether the copies can be read", signal: lifetime.signal }
    );
    return answer.kind === "answered" ? answer.value.ok : undefined;
  };
  /** Whether the place `one` waits for is there; undefined when its machine did not say. */
  const isBack = async (one: AwaitingPlace): Promise<boolean | undefined> => {
    if (one.waits === "folder") {
      const stands = await folderStandsOn(
        machineCalls.readStoppable,
        one.machineId,
        one.folder,
        lifetime.signal
      );
      return stands && one.own ? await copiesRead(one.machineId) : stands;
    }
    const { cwd, harness, id, machineId } = one;
    // Of the very start that would be made: asked of another account or of no
    // conversation, it said yes to one its machine refuses again.
    const answer = await machineCalls.readStoppable(
      machineId,
      CONTROL_HEARS_OF,
      [{ ...deps.nextStart(machineId, id), cwd, harness }],
      { caller: "whether a conversation can be read", signal: lifetime.signal }
    );
    return answer.kind === "answered" && answer.value.ok
      ? answer.value.result
      : undefined;
  };
  const placeOf = (one: AwaitingPlace): string =>
    one.waits === "folder" ? one.folder : `the ${one.harness} conversations`;
  const look = async (one: AwaitingPlace): Promise<void> => {
    const { id, machineId } = one;
    looking.add(id);
    try {
      const agent = (await isBack(one)) ? registry.agent(machineId) : undefined;
      if (!agent) {
        return;
      }
      console.info(
        `[places] ${placeOf(one)} can be read again, so ${id} starts for what it was sent`
      );
      deps.wakeForSend(agent, machineId, id);
    } finally {
      looking.delete(id);
    }
  };
  lifetime.every("places waited for looked at", LOOK_MS, () => {
    const waiting = deps.db.awaitingPlaces();
    if (waiting.length === 0) {
      return;
    }
    const working = new Set(
      deps.db.liveWorkItems().map((item) => item.instanceId)
    );
    for (const one of waiting) {
      if (
        !looking.has(one.id) &&
        registry.agent(one.machineId) &&
        (deps.owedTurn(one.id) || working.has(one.id))
      ) {
        look(one).catch((error: unknown) =>
          console.warn(
            `[places] ${placeOf(one)} could not be looked for: ${error instanceof Error ? error.message : String(error)}`
          )
        );
      }
    }
  });
};
