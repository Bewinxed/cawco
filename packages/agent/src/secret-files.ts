/**
 * The secret files of a repository's checkout (`SECRET_FILE_NAME`: `.env`,
 * `apps/web/.env.local`), which git ignores, in what CawCo cuts from it: a
 * session's own folder and a delegate's clone get a copy of each. What was
 * copied in is told from what was written there by the hash of the copy
 * ({@link Placed}): one still so goes with the folder and comes again from the
 * checkout, and any other is its session's to keep.
 */
import {
  chmod,
  copyFile,
  lstat,
  readFile,
  realpath,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import { isSecretFileName } from "@cawco/core/paths/host-policy";
import {
  bytesOf,
  filesUnder,
  shown,
  statAt,
  unlessNotThere,
} from "./byte-names";
import { type Git, gitLive } from "./git/run";
import { PACKAGE_TREES } from "./package-trees";

/**
 * The checkout at `repoRoot`'s own secret files (`SECRET_FILE_NAME`: `.env`,
 * `apps/web/.env.local`), by their paths in it. git ignores them, so what is
 * cut from it has none, and the boundary withholds every one outside a
 * workspace's own clone: a workspace runs its repository with that
 * repository's keys, and reads no other's. One in a package or build tree is
 * not the repository's own.
 */
const ownSecretsIn = async (repoRoot: string, git: Git): Promise<string[]> => {
  const listed = await git(
    repoRoot,
    "ls-files",
    "-z",
    "--others",
    "--ignored",
    "--exclude-standard",
    "--",
    ":(glob)**/.env*",
    ":(glob)**/*.env",
    ":(glob)**/*.env.*"
  );
  const files = listed.split("\0").filter(isOwnSecret);
  const stands = await Promise.all(
    files.map(
      async (file) =>
        (await stat(join(repoRoot, file)).catch(() => undefined))?.isFile() ??
        false
    )
  );
  return files.filter((_, at) => stands[at]);
};

/** Whether `file`, a path in a checkout, is a secret file of the repository's own: none of a package's or a build's. */
export const isOwnSecret = (file: string): boolean =>
  isSecretFileName(basename(file)) &&
  !file.split("/").some((part) => PACKAGE_TREES.has(part));

/** {@link ownSecretsIn} copied into the new clone at the same paths with the same modes. */
export const copyOwnSecrets = async (
  repoRoot: string,
  path: string,
  git: Git
): Promise<void> => {
  for (const file of await ownSecretsIn(repoRoot, git)) {
    await copyWithMode(join(repoRoot, file), join(path, file));
  }
};

/** `from` copied to `to` with its mode, the folder it goes in made. */
const copyWithMode = async (from: string, to: string): Promise<void> => {
  const { mode } = await stat(from);
  await makeFolder(dirname(to));
  await copyFile(from, to);
  // chmod(2) takes the permission bits of a whole st_mode.
  await chmod(to, mode);
};

/** The hash of the file at `path`, or that something else stands there, which is no file CawCo placed; undefined when nothing does. */
export const hashAt = async (path: string): Promise<string | undefined> => {
  const found = await lstat(path).catch(unlessNotThere(undefined));
  if (!found) {
    return;
  }
  return found.isFile()
    ? new Bun.CryptoHasher("sha256").update(await readFile(path)).digest("hex")
    : "no file";
};

/** What each of `sources`, a file by its path in the folder it is copied to, is copied as: a link, as what it leads to. */
const comingOf = async (
  sources: ReadonlyMap<string, string>
): Promise<Placed> =>
  Object.fromEntries(
    await Promise.all(
      [...sources].map(async ([file, source]) => [
        file,
        (await hashAt(await realpath(source))) ?? OWN,
      ])
    )
  );

/**
 * Every secret file a folder is known to have had, by its path
 * (own-folder-records.ts `placed`): the hash of what the cut placed, while
 * it is the cut's; {@link OWN} once the session wrote it, changed it or
 * deleted it, which it stays whatever comes after. So one that is known and
 * not there was deleted, in whatever order it was edited, deleted, written
 * again and slept on.
 */
export type Placed = Readonly<Record<string, string>>;

/** In a {@link Placed}: the session's own, or deleted by it. No file has it for a hash. */
export const OWN = "";

/**
 * The checkout at `from`'s own secret files in the folder at `path`, at the
 * same paths and modes, each whole or not there; answers the hash of each it
 * placed. One that stands there already is left: it is the session's, or a
 * cut's the agent did not live to finish, which is the checkout's own by its
 * hash, else what `before` says of it. `instead` is a folder whose files go
 * in place of the checkout's: the kept ones of a retired folder this one is
 * forked from. Never one of `deleted`, which the session deleted: it stays in
 * the answer, so the next retirement knows it too.
 */
export const placeSecrets = async (
  from: string,
  path: string,
  {
    before,
    deleted = [],
    instead,
    noted,
  }: {
    before?: Placed;
    deleted?: readonly string[];
    instead?: string;
    /** Told what is about to be placed, before the first is. */
    noted?: (placed: Placed) => Promise<void>;
  } = {}
): Promise<Record<string, string>> => {
  const sources = new Map(
    (await ownSecretsIn(from, gitLive())).map((file) => [
      file,
      join(from, file),
    ])
  );
  for (const found of instead ? await filesUnder(bytesOf(instead)) : []) {
    const file = shown(found);
    if (
      instead &&
      !file.endsWith("/") &&
      bytesOf(file) === found &&
      isOwnSecret(file)
    ) {
      sources.set(file, join(instead, file));
    }
  }
  const placed: Record<string, string> = Object.fromEntries(
    deleted.map((file) => [file, OWN])
  );
  await noted?.({ ...(await comingOf(sources)), ...placed });
  const making = `${path}.cawco-secret`;
  for (const [file, source] of sources) {
    const target = join(path, file);
    const there = await hashAt(target);
    if (there === undefined && file in placed) {
      continue;
    }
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
    const known = before?.[file];
    const hash =
      known !== OWN && there === (await hashAt(source)) ? there : known;
    if (hash !== undefined) {
      placed[file] = hash;
    }
  }
  await rm(making, { force: true });
  return placed;
};

/**
 * Of the secret files `placed` in the folder at `path`, those that go with
 * it: as they were placed, at the permissions the checkout at `root` has
 * them by, and there still to come from. Any other is the session's to keep.
 */
export const stillPlaced = async (
  root: string,
  path: string,
  placed: Placed
): Promise<string[]> => {
  const found = await Promise.all(
    Object.entries(placed).map(async ([file, hash]) => {
      const [here, there] = await Promise.all([
        lstat(join(path, file)).catch(unlessNotThere(undefined)),
        // The file a link in the checkout names, as the cut copied it.
        stat(join(root, file)).catch(unlessNotThere(undefined)),
      ]);
      return here?.isFile() &&
        there?.isFile() &&
        here.mode === there.mode &&
        (await hashAt(join(path, file))) === hash
        ? [file]
        : [];
    })
  );
  return found.flat();
};

/** What the folder at `path` has had of secret files, `known` with every one that is there now and that it does not name: those are the session's. */
export const withOwnSecrets = async (
  path: string,
  known: Placed
): Promise<Record<string, string>> => ({
  ...Object.fromEntries(
    (await ownSecretsIn(path, gitLive())).map((file) => [file, OWN])
  ),
  ...known,
});

/**
 * The secret files the session of the folder at `path` deleted: each it is
 * known to have had (`placed`) that is there no more. With no record of what was placed
 * (one from another machine), every one the checkout at `root` has and the
 * folder does not, so the folder comes back as it was left either way.
 */
export const deletedSecrets = async (
  root: string,
  path: string,
  placed: Placed | undefined
): Promise<string[]> => {
  const files = placed
    ? Object.keys(placed)
    : await ownSecretsIn(root, gitLive());
  const found = await Promise.all(
    files.map(async (file) =>
      (await statAt(bytesOf(join(path, file)))) ? [] : [file]
    )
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
