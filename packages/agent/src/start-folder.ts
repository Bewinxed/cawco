/**
 * The folder a session's start runs in, when none stands there: made for a
 * session's first launch alone (core `SpawnPayload.newFolder`), else refused,
 * in the words a person reads. An empty folder made at the path of one that
 * was moved, renamed or deleted, or whose disk is away, would have the
 * session go on in nothing, hide what happened, and stand in the way as the
 * folder comes back.
 */
import { stat } from "node:fs/promises";
import { dirname } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { cawcoDataDir, cawcoHomeDir } from "@cawco/core/paths/roots";
import type { SpawnPayload } from "@cawco/core/protocol";
import { KindedError } from "@cawco/core/relaunch";
import { storeWords } from "@cawco/core/words/harness";
import { spawnWords } from "@cawco/core/words/spawn";
import { folderShut } from "./conversation-store";
import { within } from "./remove-folder";
import { diskAway } from "./seen-folders";
import { cloneRemoved } from "./workspace-records";

/** What a look at a path that holds no folder says when nothing is there: any other failure is a folder that can't be read. */
const NOTHING_THERE: ReadonlySet<string | undefined> = new Set([
  "ENOENT",
  "ENOTDIR",
]);

/** A step refused for a folder it needs that is not there now, as when its disk is away, and may be back by itself: its message says which (core frames.ts `ControlRefusal` `away`). */
export class PlaceAway extends Error {
  constructor(why: string) {
    super(why);
    this.name = "PlaceAway";
  }
}

/** Why the folder at `path` is away: it does not read, a link that leads nowhere among it, or is the empty folder its disk was mounted on. Undefined while it is there, or nothing ever was. */
export const placeAway = async (path: string): Promise<string | undefined> =>
  (await folderShut(path)) ??
  ((await diskAway(path)) ? storeWords.inItsPlace(path) : undefined);

/** Thrown ({@link PlaceAway}) for the first of `looks` ({@link placeAway}, {@link copyAway}) that says a folder is away. */
export const refuseAwayAt = async (
  ...looks: readonly Promise<string | undefined>[]
): Promise<void> => {
  const [why] = (await Promise.all(looks)).filter((one) => one !== undefined);
  if (why !== undefined) {
    throw new PlaceAway(why);
  }
};

/** Why the workspace copy at `path` can't be looked at, or made, now: it or what holds it is away ({@link placeAway}). */
export const copyAway = async (path: string): Promise<string | undefined> =>
  (await folderShut(path)) ?? (await placeAway(dirname(path)));

/** `words` as the refusal that keeps all the session was sent, and has it go on once its folder stands (core relaunch.ts `folder-gone`). */
export const folderGone = (words: string): KindedError =>
  new KindedError("folder-gone", words);

/** Whether `path` is CawCo's own folder (a conversation's of no folder, a project's on the hub): its to make at any start. */
const isCawcos = (path: string): boolean =>
  [cawcoHomeDir(), cawcoDataDir()].some((own) => within(path, own));

/** Refuses a start in `path`, a session's first launch among them, where a workspace's clone was closed: an empty folder there is no workspace, and stands in the way of the clone made again. */
export const refuseClosed = async (path: string): Promise<void> => {
  if (await cloneRemoved(path)) {
    throw folderGone(spawnWords.workspaceFolderGone(path));
  }
};

/**
 * Refuses a start in the workspace copy at `path`, where none stands, while it
 * may come back by itself ({@link copyAway}). A copy
 * that is gone from a folder that is there was removed, and is not waited for
 * (boundary/ensure.ts `refuseGone`).
 */
export const refuseAwayCopy = async (path: string): Promise<void> => {
  const why = await copyAway(path);
  if (why !== undefined) {
    throw folderGone(spawnWords.workspaceAway(why));
  }
};

/** Refuses a start in the session's own folder at `path` while what holds it is away ({@link copyAway}): one is not made again in its place. */
export const refuseFolderAway = async (path: string): Promise<void> => {
  const why = await copyAway(path);
  if (why !== undefined) {
    throw folderGone(spawnWords.folderAway(why));
  }
};

/**
 * Refuses a start in `path` while no folder stands there, or only the empty
 * one its disk was mounted on, unless the start
 * may make it ({@link mayMake}).
 */
export const refuseMissing = async (path: string): Promise<void> => {
  const found = await stat(path).catch((error: unknown) => errnoCode(error));
  if (typeof found === "object" && found.isDirectory()) {
    if (await diskAway(path)) {
      throw folderGone(spawnWords.diskAway(path));
    }
    return;
  }
  await refuseClosed(path);
  const unread =
    typeof found === "string" && !NOTHING_THERE.has(found) ? found : undefined;
  throw folderGone(spawnWords.folderGone(path, unread));
};

/**
 * Whether this start may make the folder it names: a session's first launch;
 * and one in CawCo's own folder, or in the session's own worktree, which
 * stands by now (own-folders.ts `recorded`), in a part of it the session
 * deleted.
 */
export const mayMake = ({
  cwd,
  newFolder,
  resume,
  scratchWorktree,
}: Pick<
  SpawnPayload,
  "cwd" | "newFolder" | "resume" | "scratchWorktree"
>): boolean =>
  (newFolder ?? !resume) || scratchWorktree !== undefined || isCawcos(cwd);
