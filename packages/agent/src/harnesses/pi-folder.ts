/**
 * A pi session following a project's folder that moved (harness.ts
 * `FolderCarry`): pi files each session under the folder it ran in, and
 * CawCo finds one only under its row's folder (pi-services.ts
 * `piSessionPath`), so its file moves to the new folder's own session
 * folder, here or on another machine. Proven by run on 1.5.2
 * (docs/advice/conversation-carry-proof.md §4).
 */
import { basename, dirname, join } from "node:path";
import type { FolderCarrySession } from "@cawco/core/folder-move";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { absentFrom, provenAbsent, refuseAway } from "../conversation-store";
import { fileAt, fileReceived } from "../folder-files";
import type { FolderCarry } from "../harness";
import { removeTree } from "../remove-tree";
import { piSessionPath, piStore } from "./pi-services";

/** The folder pi keeps the sessions of `cwd` in. */
const sessionDirOf = (cwd: string): string =>
  SessionManager.create(cwd).getSessionDir();

/** The session's file, whichever folder holds it; undefined when pi has none, and thrown while its store can't say so (conversation-store.ts). */
const fileOf = async (one: FolderCarrySession): Promise<string | undefined> => {
  const file = await piSessionPath(one.sessionId, one.from);
  if (!file) {
    provenAbsent("pi", await absentFrom(piStore(), one.sessionId));
  }
  return file;
};

/** {@link fileOf} a session that is to be carried: one pi has none of is thrown. */
const fileToCarry = async (one: FolderCarrySession): Promise<string> => {
  const file = await fileOf(one);
  if (!file) {
    throw new Error(`pi has no conversation ${one.sessionId}`);
  }
  return file;
};

export const piFolderCarry: FolderCarry = {
  here: async (one) => {
    const file = await fileToCarry(one);
    const into = sessionDirOf(one.to);
    // There already: this carry ran before, or a start filed it.
    if (dirname(file) !== into) {
      await fileAt(file, join(into, basename(file)));
    }
  },
  tops: async (one) => {
    const file = await fileToCarry(one);
    return [{ from: file, name: basename(file) }];
  },
  take: async (one, mine) => {
    await refuseAway(piStore());
    await fileReceived(
      mine,
      () => 1,
      (rel) => join(sessionDirOf(one.to), rel)
    );
  },
  drop: async (one) => {
    const file = await fileOf(one);
    if (file) {
      await removeTree(file);
    }
  },
};
