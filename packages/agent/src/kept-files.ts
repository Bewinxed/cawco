/**
 * The files git ignores in a session's own folder (own-folders.ts), told
 * apart by who wrote them: the checkout's secret files the cut copied in,
 * each known by the hash of what it copied, and the session's own (an edited
 * `.env`, a `dev.db`), which outlive the folder. As the folder retires the
 * session's are moved beside its record (core `ownFolderKeptDir`), and moved
 * back as it is cut again; each move is one rename, on the one filesystem a
 * home is, so a file is in the folder or beside the record whenever the
 * agent ends, and neither step copies it. What the folder's record lists as
 * kept is the session's wherever it is, so nothing of the checkout's is ever
 * put at its path.
 */

import { lstat, readdir, readFile, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { isSecretFileName } from "@cawco/core/paths/host-policy";
import { ownFolderKeptDir } from "@cawco/core/paths/own-folder";
import { gitLive } from "./git/run";
import { copyWithMode, ownSecretsIn } from "./workspace";

/** Where the kept files of the folder at `path` are on this machine. */
export const keptDirOf = (path: string): string =>
  ownFolderKeptDir(homedir(), path);

/** Every file and link under `dir`, by its path in it; none when nothing is there. */
const filesUnder = async (dir: string, at = ""): Promise<string[]> => {
  const entries = await readdir(join(dir, at), { withFileTypes: true }).catch(
    unlessGone([])
  );
  const found: string[] = [];
  for (const entry of entries) {
    const path = join(at, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await filesUnder(dir, path)));
    } else {
      found.push(path);
    }
  }
  return found;
};

/** The kept files of the folder at `path`, by their paths in it. */
export const keptOf = (path: string): Promise<string[]> =>
  filesUnder(keptDirOf(path));

/** Each of `files` moved from its path in the folder `from` to the same in `to`; one gone since it was listed is passed over. */
const moveFiles = async (
  files: readonly string[],
  from: string,
  to: string
): Promise<void> => {
  for (const file of files) {
    await makeFolder(dirname(join(to, file)));
    await rename(join(from, file), join(to, file)).catch(unlessGone(undefined));
  }
};

/** The session's `files` in the folder at `path` moved beside its record. */
export const keepAside = (
  path: string,
  files: readonly string[]
): Promise<void> => moveFiles(files, path, keptDirOf(path));

/** The kept files of the folder at `path` moved back into it, over what was placed there. */
export const putBack = async (path: string): Promise<void> => {
  const kept = keptDirOf(path);
  await moveFiles(await filesUnder(kept), kept, path);
  await rm(kept, { recursive: true, force: true });
};

/** The kept files of the folder at `path` gone with its records. */
export const dropKept = (path: string): Promise<void> =>
  rm(keptDirOf(path), { recursive: true, force: true });

/** The hash of the file at `path`, or that something else stands there, which is no file CawCo placed; undefined when nothing does. */
const hashAt = async (path: string): Promise<string | undefined> => {
  const found = await lstat(path).catch(unlessGone(undefined));
  if (!found) {
    return;
  }
  return found.isFile()
    ? new Bun.CryptoHasher("sha256").update(await readFile(path)).digest("hex")
    : "no file";
};

/** What each secret file placed in a folder was, by its path (own-folder-records.ts `placed`). */
export type Placed = Readonly<Record<string, string>>;

/**
 * The checkout at `from`'s own secret files in the folder at `path`, at the
 * same paths and modes, each whole or not there; answers the hash of each it
 * placed. Never at a path of `keeps`, whose file is the session's. One that
 * stands there already (a cut the agent did not live to finish) is left:
 * the checkout's own by its hash, else what `before` says of it. `instead`
 * is a folder whose files go in place of the checkout's: the kept ones of a
 * retired folder this one is forked from.
 */
export const placeSecrets = async (
  from: string,
  path: string,
  {
    before,
    instead,
    keeps,
  }: { before?: Placed; instead?: string; keeps: ReadonlySet<string> }
): Promise<Record<string, string>> => {
  const sources = new Map(
    (await ownSecretsIn(from, gitLive())).map((file) => [
      file,
      join(from, file),
    ])
  );
  for (const file of instead ? await filesUnder(instead) : []) {
    if (instead && isSecretFileName(basename(file))) {
      sources.set(file, join(instead, file));
    }
  }
  const placed: Record<string, string> = {};
  const making = `${path}.cawco-secret`;
  for (const [file, source] of sources) {
    if (keeps.has(file)) {
      continue;
    }
    const target = join(path, file);
    const there = await hashAt(target);
    if (there === undefined) {
      await copyWithMode(source, making);
      const hash = await hashAt(making);
      await makeFolder(dirname(target));
      await rename(making, target);
      if (hash) {
        placed[file] = hash;
      }
      continue;
    }
    const hash = there === (await hashAt(source)) ? there : before?.[file];
    if (hash) {
      placed[file] = hash;
    }
  }
  await rm(making, { force: true });
  return placed;
};

/** Of the secret files `placed` in the folder at `path`, those there that are not as they were placed. */
export const rewritten = async (
  path: string,
  placed: Placed
): Promise<string[]> => {
  const found = await Promise.all(
    Object.entries(placed).map(async ([file, hash]) => {
      const now = await hashAt(join(path, file));
      return now === undefined || now === hash ? [] : [file];
    })
  );
  return found.flat();
};

/** The secret files of the checkout at `root` that stand in the folder at `path` byte for byte: what a record from another machine, or from before it was kept, would have said was placed. */
export const placedAsIn = async (
  root: string,
  path: string
): Promise<Placed> => {
  const same = await Promise.all(
    (await ownSecretsIn(root, gitLive())).map(async (file) => {
      const [here, there] = await Promise.all([
        hashAt(join(path, file)),
        hashAt(join(root, file)),
      ]);
      return here !== undefined && here === there
        ? [[file, here] as const]
        : [];
    })
  );
  return Object.fromEntries(same.flat());
};
