/**
 * An archive as the hub asks it (core `CONTROL_WORKSPACE_ARCHIVE`). One that
 * reads nothing (`unmade`, `left`) goes by a row of the hub's, which says
 * what became of the workspace and nothing of who wrote at its path since: a
 * person's session opened there works on in a folder made anew, and a
 * database put back from a copy is older than the disk. So what stands there
 * is judged here, before anything is stopped or deleted:
 *
 * 1. Only the folder CawCo cuts this workspace's clone in is touched
 *    (`~/.worktrees/<repo>-<id8>`). Any other path is the person's own, the
 *    folder a view is of among them, whatever the hub names.
 * 2. Another workspace's clone and a session's own folder, by this machine's
 *    records, and a folder a session or any program works in stay, and nothing of theirs is ended.
 * 3. What is provably this workspace's own cut, holds no file, or holds only
 *    what CawCo writes goes, as a cut cut short always did.
 * 4. Anything else is moved whole out of the way (found-folder.ts).
 */
import { lstat } from "node:fs/promises";
import { unlessGone } from "@cawco/core/absent";
import { recordedPool } from "@cawco/core/object-pool";
import { foundWords } from "@cawco/core/words/found-folder";
import { workWords } from "@cawco/core/words/work";
import type {
  FoundFolder,
  WorkspaceArchive,
  WorkspaceArchived,
  WorkspaceRef,
} from "@cawco/core/workspace/controls";
import { andList } from "@cawco/providers/names";
import { stopWorkspaceBoundary } from "./boundary/control";
import { attachedIn } from "./boundary/holding";
import { procsHeld } from "./boundary/state";
import { boundaryAlive } from "./boundary/watch";
import { bytesOf, holdsFiles } from "./byte-names";
import { placedAsMade } from "./fleet";
import { setAside, unusedNow } from "./found-folder";
import { carryOutputs, outputsListed } from "./host-scratch";
import { createdAt, cutMark, madeCut, ownCutProblem } from "./interrupted-cut";
import { clonePath, type Layer, readLayer } from "./layer";
import { removeTree } from "./remove-tree";
import { errorText } from "./session-log";
import { noRepositoryAt, straysIn } from "./stand-ins";
import { ownerAt } from "./whose-folder";
import { archiveWorkspace, clearedFor } from "./workspace";

/** Whether the folder at `ref`'s path is this workspace's own cut, or holds nothing of anyone's. What can't be read is not. */
const isOwn = async ({ id, path }: WorkspaceRef): Promise<boolean> => {
  if (!(await lstat(path)).isDirectory()) {
    return false;
  }
  if (!(await holdsFiles(bytesOf(path)))) {
    return true;
  }
  if (await noRepositoryAt(path)) {
    return (await straysIn(path, await placedAsMade(path))).length === 0;
  }
  const cut = (await cutMark(id)) ?? (await madeCut(id));
  return (
    cut?.path === path &&
    (await ownCutProblem(cut, await recordedPool(id))) === undefined
  );
};

/** Throws while the folder at `ref`'s path is another workspace's or a session's own, asleep or not, or a session or a program works in it. A boundary of the workspace's own is no user of it, and ends first. */
const unused = async (ref: WorkspaceRef): Promise<void> => {
  const owner = await ownerAt(ref);
  if (owner?.kind === "workspace") {
    throw new Error(foundWords.stays(foundWords.otherClone(owner.id)));
  }
  if (owner?.kind === "session") {
    throw new Error(foundWords.stays(foundWords.otherSession));
  }
  // Read off the keepers alone: only a place's sessions are known by their hook.
  if (
    attachedIn(ref.id, ref.path, await procsHeld(), {
      hooks: new Map(),
      lines: [],
    })
  ) {
    throw new Error(foundWords.stays(foundWords.sessionInIt));
  }
  if (await boundaryAlive(ref.id)) {
    await stopWorkspaceBoundary(ref);
  }
  await unusedNow(ref.path);
};

/** What stands at `ref`'s path moved out of the way, unless it is CawCo's own to clear. */
const judged = async (ref: WorkspaceRef): Promise<FoundFolder | undefined> => {
  let found: FoundFolder | undefined;
  await clearedFor(ref.id, ref.path, async () => {
    if (!(await isOwn(ref).catch(() => false))) {
      found = await setAside(ref.id, ref.path);
    }
  });
  return found;
};

/** The path of a stage's clone free for a new one, when no record here says the last was cut there: judged as any put-away workspace's is, and what is CawCo's own removed. Throws which folder stays, and why. */
export const pathFreed = async (ref: WorkspaceRef): Promise<void> => {
  const there = await lstat(ref.path).catch(unlessGone(undefined));
  if (!there) {
    return;
  }
  try {
    if (there.isDirectory()) {
      await unused(ref);
    }
    if (!(await judged(ref))) {
      await removeTree(ref.path);
    }
  } catch (error) {
    throw new Error(workWords.stillStands(ref.path, errorText(error)), {
      cause: error,
    });
  }
};

/** Where workspace `id`'s own clone or copy stands, when something does: `path`, or the one its create named. None for any other path, nor for a folder that `layer` is a view or copy of. */
const standsAt = async (
  { id, path: asked }: WorkspaceArchive,
  layer: Layer | undefined
): Promise<string | undefined> => {
  const path = asked ?? (await createdAt(id));
  return path &&
    clonePath(id, path) &&
    path !== layer?.folder &&
    (await lstat(path).catch(unlessGone(undefined)))
    ? path
    : undefined;
};

/** What stands in workspace `id`'s `$TMPDIR/outputs/`, which goes with its scratch dir, copied to a carry of it first: an archive of an older build took none. */
const outputsKept = async (id: string): Promise<void> => {
  const { listed } = await outputsListed(id);
  const paths = listed.filter((one) => !one.link).map((one) => one.path);
  if (paths.length > 0) {
    const { carries } = await carryOutputs({ id, paths });
    console.info(
      `[workspace] ${id}: ${paths.length} file(s) left in its outputs saved to ${andList(carries)}`
    );
  }
};

/** {@link CONTROL_WORKSPACE_ARCHIVE}: {@link archiveWorkspace}, once what one that reads nothing would delete is judged (the module's doc). */
export const archiveAsked = async (
  asked: WorkspaceArchive,
  ofCheckout = false
): Promise<WorkspaceArchived> => {
  if (!(asked.unlanded === "unmade" || asked.unlanded === "left")) {
    return await archiveWorkspace(asked, ofCheckout);
  }
  const layer = await readLayer(asked.id).catch(() => undefined);
  const path = await standsAt(asked, layer);
  let found: FoundFolder | undefined;
  if (path) {
    const ref: WorkspaceRef = { id: asked.id, path };
    if ((await lstat(path)).isDirectory()) {
      await unused(ref);
    }
    if (ofCheckout || layer?.made) {
      // A whole copy of a folder, and a stage's, are read as any archive reads them.
      const read = await archiveWorkspace(
        { ...asked, unlanded: "keep" },
        ofCheckout
      );
      if (!read.held) {
        return read;
      }
      found = await setAside(asked.id, path);
    } else if (!layer) {
      found = await judged(ref);
    }
  }
  await outputsKept(asked.id);
  const answered = await archiveWorkspace(
    { ...asked, unlanded: "unmade" },
    ofCheckout
  );
  return found ? { ...answered, found } : answered;
};
