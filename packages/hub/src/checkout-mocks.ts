/**
 * A project's story files (ui-mocks.ts) as sessions and stages start on
 * them. A tree that could not be given them has its session told so, once: a
 * workspace is asked again as its session starts, when its cut gave it none.
 *
 * The rest is a checkout nobody lands from: a folder a session or a stage
 * works in that no workspace is. It is given the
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
    | "turnOpen"
    | "workItemsIn"
  >;
  readonly lifetime: HubLifetimeShape;
  /** A word from the hub to a session (server.ts `tellSession`); `quiet`, one that starts no turn. */
  readonly tell: (instanceId: string, text: string, quiet: boolean) => void;
  readonly workItems: Pick<
    WorkItems,
    "giveMocks" | "tellSession" | "uiMocks" | "workspaceOf"
  >;
}

export const createCheckoutMocks = ({
  command,
  db,
  lifetime,
  tell,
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

  /** What each session was told that keeps story files from it, or its own from the project's folder. */
  const told = new Map<string, Set<string>>();
  /** Session `instanceId` told `words`, once: into the turn it is in, else read with its next. */
  const tellOnce = (instanceId: string, words: string | undefined): void => {
    const heard = told.get(instanceId) ?? new Set();
    if (words === undefined || heard.has(words)) {
      return;
    }
    told.set(instanceId, heard.add(words));
    tell(instanceId, words, !db.turnOpen(instanceId));
  };

  /** `work` in `path` on its own; `failed` hears why it was not done. */
  const aside = (
    path: string,
    work: () => Promise<void>,
    failed?: (why: string) => void
  ): void => {
    lifetime.fork(
      `story files in ${path}`,
      Effect.tryPromise({ try: work, catch: (error) => error }).pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            const why = error instanceof Error ? error.message : String(error);
            console.warn(`[ui-mocks] ${path}: ${why}`);
            failed?.(why);
          })
        )
      )
    );
  };

  return {
    /** Session `instanceId`'s process is up. */
    started: (instanceId: string): void => {
      const row = rowOf(instanceId);
      if (!(row && uiMocks.kept(row.projectId))) {
        return;
      }
      const tree = treeOf(row);
      if (tree) {
        aside(tree.path, async () =>
          tellOnce(instanceId, await uiMocks.offer(tree))
        );
        return;
      }
      const { id } = workItems.workspaceOf(row) ?? {};
      const bare = db
        .activeWorkspacesOn(row.machineId)
        .find((one) => one.id === id && one.mocksCommit === null);
      if (bare) {
        aside(bare.path, async () =>
          tellOnce(instanceId, await workItems.giveMocks(bare.id))
        );
      }
    },

    /** A turn of session `instanceId` is over. */
    turnEnded: (instanceId: string): void => {
      const row = rowOf(instanceId);
      const tree = row && treeOf(row);
      if (!tree) {
        return;
      }
      aside(
        tree.path,
        async () => {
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
        },
        (why) => tellOnce(instanceId, uiMocksWords.untaken(why))
      );
    },

    /** A stage is about to draw from tree `at`, a workspace or a session's place. Never fails it. */
    beforeStage: async (at: string): Promise<void> => {
      if (workspaceIdKindOf(at) !== "place") {
        const without = await workItems.giveMocks(at);
        const [latest] = without ? db.workItemsIn(at) : [];
        if (latest) {
          tellOnce(latest.instanceId, without);
        }
        return;
      }
      const place = db.stagePlaces.get(at);
      const row = place && rowOf(place.namedBy);
      const tree = row && treeOf(row, place.ref);
      if (tree) {
        tellOnce(row.id, await uiMocks.offer(tree));
      }
    },
  };
};

export type CheckoutMocks = ReturnType<typeof createCheckoutMocks>;
