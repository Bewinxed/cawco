/**
 * A session's own folder (agent own-folders.ts) at rest retired by the rule
 * a delegate's workspace is (workspaces.ts, workspace-retire.ts): once
 * nothing holds it, its machine removes it when everything in it is
 * accounted for (agent folder-inventory.ts), and each session's row that
 * names it keeps where it stood (core `ScratchWorktree` `retired`), so the
 * session's next launch cuts it again there before its harness starts (launches.ts `ownFolderOf`). What holds it
 * is read as a workspace's is ({@link createOwnFolderSettle} `holdOf`), on
 * the same events (its session asleep or ended) and the same sweep. Work in
 * it keeps it for its session, which comes back to it: nobody is asked.
 *
 * At rest a folder retires on Linux and macOS, on a machine whose agent has
 * the control for it (core `CONTROL_OWN_FOLDER_REST`); a delete and a
 * discard read the same inventory on every machine.
 *
 * The folder a deleted session leaves behind is filed as a workspace of that
 * session's name (schema.ts `workspaces.sessionName`), and workspaces.ts
 * settles, holds, lists and clears it as one, closed on its machine by
 * {@link createOwnFolderSettle} `close`.
 */
import { makeJoin } from "@cawco/core/effect/join";
import { machinePlatform } from "@cawco/core/fleet";
import { sessionLink } from "@cawco/core/references";
import { knowsNotControl } from "@cawco/core/session/controls";
import { shortSha } from "@cawco/core/short-id";
import { MINUTE_MS } from "@cawco/core/time";
import { workWords } from "@cawco/core/words/work";
import { holdingWords } from "@cawco/core/words/workspace-holding";
import {
  CONTROL_OWN_FOLDER_REST,
  CONTROL_OWN_FOLDER_RETIRE,
  type OwnFolderRetired,
  type WorkspaceArchived,
} from "@cawco/core/workspace/controls";
import { stageCloneId } from "@cawco/core/workspace-policy";
import { andList } from "@cawco/providers/names";
import { Effect } from "effect";
import type { DbShape } from "./db";
import type { OwnFolderRow } from "./db/own-folders";
import type { WorkspaceRow } from "./db/project-work";
import { boardTitle } from "./labels";
import type { HubLifetimeShape } from "./lifetime";
import type { MachineCall } from "./machine-answers";
import { machineName } from "./machine-name";
import { placeRefOf } from "./place-ref";
import { createSettleTries } from "./settle-tries";

export interface OwnFolderSettleDeps {
  /** Runs a machine-scoped daemon function; throws the machine's own words. */
  readonly call: MachineCall;
  readonly db: DbShape;
  readonly lifetime: HubLifetimeShape;
  /** The projects' places inside the folder at `path` on `machineId`, in words, or nothing (workspaces.ts `placesUnder`). */
  readonly placesUnder: (
    machineId: string,
    paths: readonly string[]
  ) => string | undefined;
  /** Whether the person has session `instanceId` open in front: its panes show the files of its folder. */
  readonly reading: (instanceId: string) => boolean;
  /** What a workspace's sessions hold it by, in words, or nothing (workspaces.ts `sessionHolds`). */
  readonly sessionHold: (sessions: ReadonlySet<string>) => string | undefined;
  /** What tree `key` (a place's id) on `machineId` serves that holds it, in words, or nothing: a stage running, or a preview being made (workspaces.ts `treeHold`). */
  readonly treeHold: (key: string, machineId: string) => string | undefined;
}

/** What settling a session's own folder came to: gone, or why it stays. */
export type FolderSettled =
  | { kind: "retired" }
  | { kind: "deferred"; hold: string }
  | { kind: "failed"; reason: string }
  | { kind: "none" };

export const createOwnFolderSettle = ({
  call,
  db,
  lifetime,
  placesUnder,
  reading,
  sessionHold,
  treeHold,
}: OwnFolderSettleDeps) => {
  /** Each folder's looks that left it standing, by machine and path. */
  const tries = createSettleTries();
  /** One settle at a time per folder: a second ask while one runs shares it. */
  const settles = makeJoin<string, FolderSettled>();
  const keyOf = (machineId: string, path: string): string =>
    `${machineId}:${path}`;

  /**
   * THE ONE READ OF WHAT HOLDS A SESSION'S OWN FOLDER, in words, or nothing,
   * as {@link createWorkspaces} `holdsOf` reads a workspace's: a session in
   * it whose process may still run there, a message on its way that wakes
   * one, or a continuation under way; a move of its project's files, which
   * takes it along (folder-moves.ts); one the person has open; a design or
   * preview staged from it (its stage running, one being made, or the stage
   * clone cut from it not settled yet, which its retirement is read
   * against); another session that works in it, until that is deleted;
   * or a project's folder inside it.
   */
  const holdOf = (
    machineId: string,
    path: string,
    dir?: string
  ): string | undefined => {
    const sessions = new Set(db.ownFolders.sessionsIn(machineId, path));
    const held = sessionHold(sessions);
    if (held) {
      return held;
    }
    const moving = db.folderMoves
      .rowsOn(machineId)
      .some(
        ({ stage, state }) =>
          stage !== "done" &&
          stage !== "calledOff" &&
          state.own?.some(({ from, to }) => from === path || to === path)
      );
    if (moving) {
      return "it is moving to another computer with its project";
    }
    const open = [...sessions].find(reading);
    if (open) {
      return `the person has its session ${open} open`;
    }
    const trees = new Set([
      ...db.stagePlaces.under(machineId, path),
      ...[path, ...(dir ? [dir] : [])].map(
        (folder) => placeRefOf(machineId, folder).id
      ),
      ...db
        .getInstancesByIds([...sessions])
        .map((row) => placeRefOf(machineId, row.cwd).id),
    ]);
    for (const tree of trees) {
      const serves = treeHold(tree, machineId);
      if (serves) {
        return serves;
      }
      const clone = stageCloneId(tree);
      if (
        db
          .workspacesNamed(clone)
          .some((row) => row.id === clone && row.state === "active")
      ) {
        return "the clone its designs are staged in has not settled yet";
      }
    }
    const [guest] = db.guestsIn(machineId, { folders: [path] });
    return guest
      ? workWords.guestHold(sessionLink(guest.id, boardTitle(guest)))
      : placesUnder(machineId, [path]);
  };

  /** A folder's settle whose machine could not be asked, or did not remove it, logged as a workspace's is: its first failure, and the next try's wait. */
  const failed = (
    { folder: { path }, machineId }: OwnFolderRow,
    reason: string
  ): FolderSettled => {
    const { count, waitMs } = tries.stayed(keyOf(machineId, path));
    if (count === 1) {
      console.warn(
        `[own-folders] ${path} on ${machineName(db, machineId)}: ${workWords.notRetired(reason)} ${workWords.retriedIn(Math.round(waitMs / MINUTE_MS))}`
      );
    }
    return { kind: "failed", reason };
  };

  /** Folder `own`'s machine did not do what it was asked: its agent is from before {@link CONTROL_OWN_FOLDER_REST}, so the folder stays until that is updated, or it {@link failed}. */
  const refused = (own: OwnFolderRow, error: unknown): FolderSettled => {
    if (knowsNotControl(error, CONTROL_OWN_FOLDER_REST)) {
      tries.stayed(keyOf(own.machineId, own.folder.path));
      return { kind: "deferred", hold: "its machine runs an older CawCo" };
    }
    return failed(own, error instanceof Error ? error.message : String(error));
  };

  /** What the machine answered of folder `own`, kept: retired where it stood, or why it stays. */
  const answered = (
    own: OwnFolderRow,
    { held, inUse, programs, stood }: OwnFolderRetired
  ): FolderSettled => {
    const { folder, machineId } = own;
    const { path } = folder;
    const key = keyOf(machineId, path);
    if (inUse) {
      return { kind: "deferred", hold: "a session starts or runs in it" };
    }
    if (programs) {
      tries.stayed(key);
      return { kind: "deferred", hold: `${andList(programs)} running in it` };
    }
    if (held) {
      tries.stayed(key);
      return { kind: "deferred", hold: `it holds ${holdingWords(held)}` };
    }
    if (!stood) {
      // Removed by hand: its session's next launch cuts it anew, and says so.
      tries.stayed(key);
      return { kind: "none" };
    }
    tries.went(key);
    db.ownFolders.retired(machineId, path, stood);
    console.log(
      `[own-folders] ${path} on ${machineName(db, machineId)}: retired, everything in it accounted for; its session's next launch cuts it again at ${shortSha(stood.commit)}`
    );
    return { kind: "retired" };
  };

  /** Folder `own` settled now: what holds it is read, then its machine is asked. Never fails. */
  const settle = (own: OwnFolderRow): Effect.Effect<FolderSettled> => {
    const { folder, machineId } = own;
    const { dir, path, root } = folder;
    return settles.run(
      keyOf(machineId, path),
      Effect.suspend((): Effect.Effect<FolderSettled> => {
        const machine = db.machineFactsOf(machineId);
        // Where an agent can read which programs use a folder: Linux and
        // macOS. A machine the hub knows no platform of keeps its folders.
        const platform = machine && machinePlatform(machine);
        const hold =
          platform === "linux" || platform === "darwin"
            ? holdOf(machineId, path, dir)
            : "an idle session's folder retires on Linux and macOS alone";
        if (hold) {
          return Effect.succeed({ kind: "deferred", hold });
        }
        return Effect.tryPromise({
          try: () => call(machineId, CONTROL_OWN_FOLDER_REST, [{ path, root }]),
          catch: (error) => error,
        }).pipe(
          Effect.match({
            onFailure: (error) => refused(own, error),
            onSuccess: (answer) => answered(own, answer),
          })
        );
      })
    );
  };

  return {
    /**
     * The folder `workspace` a deleted session left behind closed on its
     * machine, answered as a workspace's archive is: held while it holds
     * work, unless `clears` has that saved to a carry first, which its
     * `head` names, for a session that has the folder again (launches.ts
     * `leftFolderOf`); `ifBack`, only when it can be made again from it.
     */
    close: async (
      { id, machineId, path, repoRoot }: WorkspaceRow,
      { clears, ifBack }: { clears: boolean; ifBack: boolean }
    ): Promise<WorkspaceArchived> => {
      const { carry, held, inUse, programs, stood } = await call(
        machineId,
        CONTROL_OWN_FOLDER_RETIRE,
        [
          {
            over: true,
            path,
            root: repoRoot,
            ...(clears ? { carry: id } : {}),
            ...(clears && ifBack ? { ifBack } : {}),
          },
        ]
      );
      if (inUse) {
        throw new Error(`a session starts or runs in ${path}`);
      }
      if (programs) {
        throw new Error(`${path} has ${andList(programs)} running in it`);
      }
      return {
        carry,
        ...(held ? { held } : {}),
        ...(stood
          ? {
              head: {
                branch: stood.branch ?? "",
                commit: stood.commit,
                ...(stood.carry ? { carry: stood.carry } : {}),
              },
            }
          : {}),
      };
    },
    holdOf,
    /** Session `instanceId`'s own folder settled soon: it went to sleep, stopped or failed, so it may hold it no longer. */
    settleFor: (instanceId: string): void => {
      const own = db.ownFolders.of(instanceId);
      if (own && !own.folder.retired) {
        lifetime.fork(`settle the folder of ${instanceId}`, settle(own));
      }
    },
    /**
     * Each own folder on `machineId` settled, one after another: the sweep's
     * look (workspaces.ts `settleOn`). One that is retired is looked at only
     * where it stands again (`clones`, the folders its machine listed), for
     * a design opened from it. A timed look passes over one whose wait is
     * not over; one someone `asked` for looks at it now.
     */
    settleOn: async (
      machineId: string,
      asked: boolean,
      clones: ReadonlySet<string> | undefined
    ): Promise<{ outcome: FolderSettled; path: string }[]> => {
      const done: { outcome: FolderSettled; path: string }[] = [];
      for (const own of db.ownFolders.on(machineId)) {
        const { path, retired } = own.folder;
        const gone = retired !== undefined && !clones?.has(path);
        if (gone || (!asked && tries.waits(keyOf(machineId, path)))) {
          continue;
        }
        done.push({ path, outcome: await lifetime.run(settle(own)) });
      }
      return done;
    },
  };
};
