/**
 * When a project's mock files pass between the trees they are written in and
 * the hub (ui-mocks.ts), past a landing's own: at each turn's end, after a
 * write a stage made, as a checkout's stage starts, and once a pull request
 * they wait for has merged. A session writes plain files and runs nothing
 * for them. Each is work of its own: what asked for it never waits on it,
 * but for a stage, which draws them.
 */
import type { CommandResult } from "@cawco/core/commands/controls";
import type { InstanceRow } from "@cawco/core/protocol";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import { uiMocksWords } from "@cawco/core/words/ui-mocks";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { Effect, Schedule } from "effect";
import type { DbShape } from "./db";
import type { WorkItemRow } from "./db/project-work";
import { landingBranch, reportLine } from "./landing-run";
import type { HubLifetimeShape } from "./lifetime";
import type { UiMocks } from "./ui-mocks";
import { isFolderOverlay, isHostFolder, isSessionFolder } from "./workspaces";

/** How often a merged pull request's mock files are tried again while they have not joined its branch. Ours: a machine that was away is back by its next one. */
const OWED_MS = 60_000;

/** `git ls-remote`'s line for one ref, its commit first. */
const LISTED = /^([0-9a-f]{40}(?:[0-9a-f]{24})?)\t/u;

export interface UiMocksMomentsDeps {
  /** A command on a machine, inside the workspace's boundary when one is named (machine-commands.ts). */
  readonly command: (
    machineId: string,
    cwd: string,
    cmd: string,
    timeoutMs: number | undefined,
    workspace?: WorkspaceRef
  ) => Promise<CommandResult>;
  readonly db: Pick<
    DbShape,
    | "getInstancesByIds"
    | "listProjects"
    | "projectAttempts"
    | "stagePlaces"
    | "workItem"
    | "workItemByPrUrl"
    | "workItemsIn"
    | "workspacesNamed"
  >;
  readonly lifetime: HubLifetimeShape;
  readonly online: (machineId: string) => boolean;
  /** What a session's parent reads of it, as its reports do. */
  readonly report: (row: InstanceRow, words: string) => void;
  /** The hub's word to a session (work-items.ts `tellSession`). */
  readonly tell: (instanceId: string, words: string) => void;
  readonly uiMocks: UiMocks;
}

export const createUiMocksMoments = ({
  command,
  db,
  lifetime,
  online,
  report,
  tell,
  uiMocks,
}: UiMocksMomentsDeps) => {
  /** The conflicts a checkout's session was told of, by the checkout: told once, not at each turn it leaves them open. */
  const told = new Map<string, string>();

  /** `work` let run on its own, a failure said. */
  const aside = (what: string, work: () => Promise<void>): void => {
    lifetime.fork(
      what,
      Effect.tryPromise({ try: work, catch: (error) => error }).pipe(
        Effect.catch((error) =>
          Effect.sync(() =>
            console.warn(
              `[ui-mocks] ${what} failed: ${error instanceof Error ? error.message : String(error)}`
            )
          )
        )
      )
    );
  };

  /** A checkout no workspace is, brought in step, and its session `instanceId` told of a conflict it did not hear of yet. */
  const stepped = async (
    machineId: string,
    path: string,
    projectId: string,
    instanceId: string
  ): Promise<void> => {
    const at = `${machineId} ${path}`;
    const met = await uiMocks.step(machineId, path, projectId);
    if (!met) {
      told.delete(at);
      return;
    }
    const files = met.files.join("\n");
    if (told.get(at) !== files) {
      told.set(at, files);
      tell(instanceId, uiMocksWords.conflictHere(met.files));
    }
  };

  /** The mock files of the folder `row`'s session works in saved: its workspace's clone, or the checkout it runs in. A folder workspace's are among its own changes. */
  const savedOf = async (row: InstanceRow): Promise<void> => {
    const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
    const [workspace] = item ? db.workspacesNamed(item.workspaceId) : [];
    const projectId = item?.projectId ?? row.projectId ?? null;
    if (workspace && !isHostFolder(workspace)) {
      if (
        workspace.state === "active" &&
        !(isFolderOverlay(workspace) || isSessionFolder(workspace))
      ) {
        await uiMocks.save(workspace.machineId, {
          id: workspace.id,
          path: workspace.path,
          projectId,
        });
      }
      return;
    }
    if (projectId) {
      await stepped(row.machineId, row.cwd, projectId, row.id);
    }
  };

  /** The session whose checkout place `id` is, by who named its stage. */
  const placeSession = (id: string): InstanceRow | undefined => {
    const kept = db.stagePlaces.get(id);
    return kept ? db.getInstancesByIds([kept.namedBy])[0] : undefined;
  };

  /** `branch`'s tip on its forge now, read from where item `item`'s repository is. */
  const forgeTip = async ({
    workspaceId,
  }: WorkItemRow): Promise<{ base: string; code: string } | undefined> => {
    const [workspace] = db.workspacesNamed(workspaceId);
    if (!(workspace && online(workspace.machineId))) {
      return;
    }
    const { base, machineId, repoRoot } = workspace;
    const read = await command(
      machineId,
      repoRoot,
      `${SAFE_GIT_SHELL}git ls-remote origin ${shellQuote(`refs/heads/${base}`)}`,
      undefined
    );
    const code = LISTED.exec(read.stdout)?.[1];
    if (read.exitCode !== 0 || !code) {
      throw new Error(
        `origin's ${base} could not be read in ${repoRoot}: ${(read.stderr || read.stdout).trim() || "it has no such branch"}`
      );
    }
    return { base, code };
  };

  /** The mock files of item `itemId`'s merged pull request joined to its branch; one whose machine is away waits for it. */
  const joinOne = async (projectId: string, itemId: string): Promise<void> => {
    const item = db.workItem(itemId);
    const on = item && (await forgeTip(item));
    if (!(item && on)) {
      return;
    }
    const met = await uiMocks.joinMerged(projectId, itemId, on.base, on.code);
    const [row] = db.getInstancesByIds([item.instanceId]);
    if (met && row) {
      report(
        row,
        `${uiMocksWords.conflictMerged(item.prUrl ?? landingBranch(item), met.files)}${reportLine(item)}`
      );
    }
  };
  /** {@link joinOne} for each that project `projectId` owes, on its own: one that fails is tried again, and holds back no other. */
  const joinOwed = async (projectId: string): Promise<void> => {
    for (const itemId of await uiMocks.owed(projectId)) {
      aside(`joining the mock files of work item ${itemId}`, () =>
        joinOne(projectId, itemId)
      );
    }
  };

  lifetime.fork(
    "mock files of merged pull requests",
    Effect.sync(() => {
      for (const { id } of db.listProjects()) {
        aside(`joining project ${id}'s mock files`, () => joinOwed(id));
      }
    }).pipe(Effect.repeat(Schedule.spaced(OWED_MS)), Effect.delay(OWED_MS))
  );

  return {
    /** A turn of session `instanceId` is over. */
    save: (instanceId: string): void => {
      const [row] = db.getInstancesByIds([instanceId]);
      if (row) {
        aside(`saving the mock files of session ${instanceId}`, () =>
          savedOf(row)
        );
      }
    },

    /** A stage wrote a states file in the tree `id`. */
    stageWrote: (id: string): void => {
      const [latest] = db.workItemsIn(id);
      const [row] = latest
        ? db.getInstancesByIds([latest.instanceId])
        : [placeSession(id)];
      if (row) {
        aside(`saving the mock files of ${id}`, () => savedOf(row));
      }
    },

    /**
     * The mock files of workspace `id`, about to be judged, saved, and what a
     * brief says of them: they are in no commit and in no patch, stand in a
     * workspace cut from it as they do there, and what it changed of them.
     * Nothing when it changed none.
     */
    changeWords: async (id: string): Promise<string> => {
      const [workspace] = db.workspacesNamed(id);
      const projectId = db.workItemsIn(id)[0]?.projectId;
      if (!(workspace && projectId) || isFolderOverlay(workspace)) {
        return "";
      }
      await uiMocks.save(workspace.machineId, {
        id,
        path: workspace.path,
        projectId,
      });
      const change = await uiMocks.changeOf(projectId, id, workspace.base);
      return change ? uiMocksWords.judged(change.from, change.to) : "";
    },

    /** Workspace `judge` given the mock files workspace `of` has now, for another round on its work. */
    handOn: async (judge: string, of: string): Promise<void> => {
      const [workspace] = db.workspacesNamed(judge);
      const projectId = db.workItemsIn(of)[0]?.projectId;
      if (workspace?.state === "active" && projectId) {
        await uiMocks.take(
          workspace.machineId,
          { id: judge, path: workspace.path, projectId },
          { branch: workspace.base, from: of }
        );
      }
    },

    /** Whether the hub has a repository for the mock files of the tree `id`: one in a project has. */
    kept: (id: string): boolean =>
      Boolean(db.workItemsIn(id)[0]?.projectId ?? placeSession(id)?.projectId),

    /** A stage is about to draw from the tree `id`: a checkout has its mock files first. Never fails it. */
    beforeStage: async (id: string): Promise<void> => {
      const row =
        workspaceIdKindOf(id) === "place" ? placeSession(id) : undefined;
      if (row?.projectId) {
        await stepped(row.machineId, row.cwd, row.projectId, row.id).catch(
          (error: unknown) =>
            console.warn(
              `[ui-mocks] ${row.cwd}: its mock files were not brought in step for its stage: ${error instanceof Error ? error.message : String(error)}`
            )
        );
      }
    },

    /** The pull request at `url`, from `branch`, merged in project `projectId`: the mock files that waited for it join the branch. */
    pullMerged: (
      projectId: string,
      { branch, url }: { branch: string | null; url: string }
    ): void => {
      aside(`joining the mock files of ${url}`, async () => {
        const items = [
          db.workItemByPrUrl(url)?.id,
          ...db
            .projectAttempts(projectId)
            .filter((item) => branch !== null && landingBranch(item) === branch)
            .map((item) => item.id),
        ];
        for (const id of new Set(items)) {
          if (id) {
            await uiMocks.pullMerged(projectId, id);
          }
        }
        await joinOwed(projectId);
      });
    },
  };
};

export type UiMocksMoments = ReturnType<typeof createUiMocksMoments>;
