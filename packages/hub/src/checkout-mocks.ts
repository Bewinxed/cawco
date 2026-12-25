/**
 * A project's story files (ui-mocks.ts) in a checkout nobody lands from: a
 * folder a session or a stage works in that no workspace is. It is given the
 * newest as a session starts there and before a stage draws from it, while
 * it has none or has changed none; what it changed stays in it until its
 * code is on the base branch with nothing uncommitted, and is taken as the
 * turn that got it there ends. Each is work of its own: a session waits on
 * none of it, and a stage only for what it draws.
 */
import type { CommandResult } from "@cawco/core/commands/controls";
import type { InstanceRow } from "@cawco/core/protocol";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { uiMocksWords } from "@cawco/core/words/ui-mocks";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { Effect } from "effect";
import type { DbShape } from "./db";
import { boardTitle } from "./labels";
import type { HubLifetimeShape } from "./lifetime";
import type { MocksTree } from "./ui-mocks";
import type { WorkItems } from "./work-items";

/** Whether a checkout holds nothing its base branch has not: every commit of HEAD on it, and nothing uncommitted. */
const LANDED =
  'test -z "$(git status --porcelain)" && base=$(git symbolic-ref -q refs/remotes/origin/HEAD || git rev-parse -q --verify --symbolic-full-name "@{upstream}") && git merge-base --is-ancestor HEAD "$base"';

export interface CheckoutMocksDeps {
  /** A command on a machine, on its host (machine-commands.ts `runOnMachine`). */
  readonly command: (
    machineId: string,
    cwd: string,
    cmd: string
  ) => Promise<CommandResult>;
  readonly db: Pick<
    DbShape,
    | "activeWorkspacesOn"
    | "getInstancesByIds"
    | "heldWorkspaces"
    | "stagePlaces"
  >;
  readonly lifetime: HubLifetimeShape;
  readonly workItems: Pick<
    WorkItems,
    "giveMocks" | "tellSession" | "uiMocks" | "workspaceOf"
  >;
}

export const createCheckoutMocks = ({
  command,
  db,
  lifetime,
  workItems,
}: CheckoutMocksDeps) => {
  const { uiMocks } = workItems;

  /** The checkout `row` works in; undefined where a workspace holds it, or its project's folder has no story files. */
  const treeOf = (
    row: InstanceRow,
    place?: WorkspaceRef
  ): MocksTree | undefined => {
    const { cwd, id, machineId, projectId } = row;
    if (!uiMocks.kept(projectId) || workItems.workspaceOf(row)) {
      return;
    }
    const path = place?.path ?? cwd;
    const workspace = [
      ...db.activeWorkspacesOn(machineId),
      ...db.heldWorkspaces().filter((one) => one.machineId === machineId),
    ].some((one) => path === one.path || path.startsWith(`${one.path}/`));
    return workspace
      ? undefined
      : { machineId, path, place: { cwd: path, session: id }, projectId };
  };

  const rowOf = (instanceId: string): InstanceRow | undefined =>
    db.getInstancesByIds([instanceId])[0];

  /** `work` on its own, a failure said. */
  const aside = (tree: MocksTree, work: () => Promise<void>): void => {
    lifetime.fork(
      `story files in ${tree.path}`,
      Effect.tryPromise({ try: work, catch: (error) => error }).pipe(
        Effect.catch((error) =>
          Effect.sync(() =>
            console.warn(
              `[ui-mocks] ${tree.path}: ${error instanceof Error ? error.message : String(error)}`
            )
          )
        )
      )
    );
  };

  return {
    /** Session `instanceId`'s process is up. */
    started: (instanceId: string): void => {
      const row = rowOf(instanceId);
      const tree = row && treeOf(row);
      if (tree) {
        aside(tree, () => uiMocks.give(tree));
      }
    },

    /** A turn of session `instanceId` is over. */
    turnEnded: (instanceId: string): void => {
      const row = rowOf(instanceId);
      const tree = row && treeOf(row);
      if (!tree) {
        return;
      }
      aside(tree, async () => {
        if ((await uiMocks.changed(tree)).length === 0) {
          return;
        }
        const landed = await command(
          tree.machineId,
          tree.path,
          `${SAFE_GIT_SHELL}${LANDED}`
        );
        if (landed.exitCode !== 0) {
          return;
        }
        const taken = await uiMocks.take(tree, { title: boardTitle(row) });
        if (taken && "both" in taken && taken.fresh) {
          workItems.tellSession(row.id, uiMocksWords.overlapHere(taken.both));
        }
      });
    },

    /** A stage is about to draw from tree `at`, a workspace or a session's place. Never fails it. */
    beforeStage: async (at: string): Promise<void> => {
      if (workspaceIdKindOf(at) !== "place") {
        await workItems.giveMocks(at);
        return;
      }
      const place = db.stagePlaces.get(at);
      const row = place && rowOf(place.namedBy);
      const tree = row && treeOf(row, place.ref);
      if (tree) {
        await uiMocks
          .give(tree)
          .catch((error: unknown) =>
            console.warn(
              `[ui-mocks] ${tree.path}: its stage draws without the newest story files: ${error instanceof Error ? error.message : String(error)}`
            )
          );
      }
    },
  };
};

export type CheckoutMocks = ReturnType<typeof createCheckoutMocks>;
