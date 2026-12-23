/**
 * This machine's records of the folders of their own its sessions run in
 * (own-folders.ts): one file per session, by a hash of its id, written
 * before the session first starts there and removed as its folder is let go
 * of for good. While the folder is retired its record says where it stood
 * (`retired`), which outlives a restart of the agent.
 */

import { readdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import type { FolderCut } from "@cawco/core/injected";
import { ownFolderRecordsDir } from "@cawco/core/paths/own-folder";
import type { ScratchWorktree } from "@cawco/core/protocol";
import { hashText } from "./fleet";
import { readOwnJson, writeJson } from "./json-file";
import { OwnFolderSchema } from "./stored-shapes";

/** A session's own folder as this machine keeps it. */
export interface OwnFolder extends ScratchWorktree {
  /** What it was cut from, until the session's opening has said it. */
  announce?: FolderCut;
  /** Each secret file the cut copied in from the checkout, by its path in the folder, with the hash of what it copied: one that still has it is the cut's own, any other is its session's, and one that is not there its session deleted. */
  placed?: Record<string, string>;
  /** The project whose skills, servers and hooks are placed in it (fleet-place.ts `placesNow`). */
  projectId?: string;
}

/** A record as it was written, or undefined when it is not one. */
const folderOf = (value: unknown): OwnFolder | undefined =>
  OwnFolderSchema.safeParse(value).data;

const recordsDir = (): string => ownFolderRecordsDir(homedir());
const recordFile = (instanceId: string): string =>
  join(recordsDir(), `${hashText(instanceId)}.json`);

export const readOwnFolder = (
  instanceId: string
): Promise<OwnFolder | undefined> =>
  readOwnJson(recordFile(instanceId), folderOf);

export const keepOwnFolder = async (
  instanceId: string,
  folder: OwnFolder
): Promise<void> => {
  await makeFolder(recordsDir());
  await writeJson(recordFile(instanceId), folder);
};

/** Every record this machine keeps, with its file. */
const records = async (): Promise<{ file: string; folder: OwnFolder }[]> => {
  const names = await readdir(recordsDir()).catch(unlessGone<string[]>([]));
  const read = await Promise.all(
    names
      .filter((name) => name.endsWith(".json"))
      .map(async (name) => {
        const file = join(recordsDir(), name);
        const folder = await readOwnJson(file, folderOf);
        return folder ? [{ file, folder }] : [];
      })
  );
  return read.flat();
};

/** Every own folder this machine keeps a record of. */
export const ownFolders = async (): Promise<OwnFolder[]> =>
  (await records()).map(({ folder }) => folder);

/** Every record of the folder at `path`: a session's, and the one it was continued from. */
export const foldersAt = async (path: string): Promise<OwnFolder[]> =>
  (await ownFolders()).filter((folder) => folder.path === path);

/** Every record of the folder at `path` written again as `change` makes it. */
export const changeFoldersAt = async (
  path: string,
  change: (folder: OwnFolder) => OwnFolder
): Promise<void> => {
  await Promise.all(
    (await records())
      .filter(({ folder }) => folder.path === path)
      .map(({ file, folder }) => writeJson(file, change(folder)))
  );
};

/** Every record of the folder at `path` gone: it was let go of for good, or moved to another machine, whose own records name it. */
export const forgetFoldersAt = async (path: string): Promise<void> => {
  await Promise.all(
    (await records())
      .filter(({ folder }) => folder.path === path)
      .map(({ file }) => rm(file, { force: true }))
  );
};
