/**
 * The secret files of a repository's checkout (`SECRET_FILE_NAME`: `.env`,
 * `apps/web/.env.local`), which git ignores, in what CawCo cuts from it: a
 * session's own folder and a delegate's clone get a copy of each. What was
 * copied in is told from what was written there by the hash of the copy
 * ({@link Placed}): one still so goes with the folder and comes again from the
 * checkout, and any other is its session's to keep.
 *
 * A file is copied from the checkout itself (core workspace-policy.ts
 * `checkoutFiles`) to its own place in the folder, and what is copied is what
 * was read of it, once.
 */
import { lstat, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { isSecretFileName } from "@cawco/core/paths/host-policy";
import {
  SECRET_MOST_MB,
  type SecretLeft,
} from "@cawco/core/words/secret-files";
import {
  type CheckoutFile,
  checkoutFiles,
  foldersWritten,
} from "@cawco/core/workspace-policy";
import {
  bytesOf,
  filesUnder,
  shown,
  statAt,
  unlessNotThere,
} from "./byte-names";
import { type Git, gitLive } from "./git/run";
import {
  clearBeside,
  makeOwn,
  NotOwn,
  type OwnFile,
  readOwn,
} from "./own-tree";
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
  return listed.split("\0").filter(isOwnSecret);
};

/** A secret file as it was read, once (own-tree.ts `readOwn`): what is copied. */
interface Read extends OwnFile {
  hash: string;
}

/** Why a secret file is not copied (core `SecretLeft`). */
type Unread = Pick<
  SecretLeft,
  "leads" | "linked" | "shared" | "store" | "unread"
>;

/** The secret file `file` of the checkout at `root` as it is to be copied, or why it isn't; undefined when no regular file is there. */
type SourceOf = (
  root: string,
  file: string
) => Promise<Read | Unread | undefined>;

/** A {@link SourceOf} for one cut: what the machine's records say of its checkouts is read once for all their files, with the first. */
export const sourcesOfCut = (): SourceOf => {
  let written: ReturnType<typeof foldersWritten> | undefined;
  const checkouts = new Map<string, ReturnType<typeof checkoutFiles>>();
  const filesOf = async (root: string) => {
    written ??= foldersWritten();
    return await checkoutFiles(root, await written);
  };
  return async (root, file) => {
    const files = checkouts.get(root) ?? filesOf(root);
    checkouts.set(root, files);
    return await readAt(await (await files)(file));
  };
};

/** What is copied of the file that is `at`, or why nothing is ({@link SourceOf}). */
const readAt = async (at: CheckoutFile): Promise<Read | Unread | undefined> => {
  const shared = at.isShared ? { shared: true as const } : {};
  if ("leads" in at) {
    return { leads: at.leads, ...shared };
  }
  if ("store" in at) {
    return { store: at.store };
  }
  if ("round" in at) {
    return { unread: "round" };
  }
  try {
    const read = await readOwn(
      "/",
      at.real.slice(1),
      SECRET_MOST_MB * 1024 * 1024
    );
    // On Linux a workspace's own mount keeps it from naming a file outside.
    if (
      read &&
      read.names > 1 &&
      at.isShared &&
      process.platform === "darwin"
    ) {
      return { linked: true, ...shared };
    }
    return (
      read && {
        ...read,
        hash: new Bun.CryptoHasher("sha256").update(read.bytes).digest("hex"),
      }
    );
  } catch (error) {
    if (error instanceof NotOwn) {
      return error.why === "changed" || error.why === "large"
        ? { unread: error.why }
        : undefined;
    }
    if (errnoCode(error) === "EACCES") {
      return { unread: "closed" };
    }
    throw error;
  }
};

/** The checkout at `root`'s own secret files that a folder cut from it gets a copy of. */
const copiedFrom = async (
  root: string,
  git: Git,
  sourceOf: SourceOf
): Promise<string[]> => {
  const files = await ownSecretsIn(root, git);
  const sources = await Promise.all(files.map((file) => sourceOf(root, file)));
  return files.filter((_, at) => isRead(sources[at]));
};

const isRead = (source: Read | Unread | undefined): source is Read =>
  source !== undefined && "bytes" in source;

/** Whether `file`, a path in a checkout, is a secret file of the repository's own: none of a package's or a build's. */
export const isOwnSecret = (file: string): boolean =>
  isSecretFileName(basename(file)) &&
  !file.split("/").some((part) => PACKAGE_TREES.has(part));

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

/** What the first thing on the way to `file` in the folder at `path` is called there that is no folder; undefined with none. */
const standsOnWay = async (
  path: string,
  file: string
): Promise<string | undefined> => {
  const parts = file.split("/").slice(0, -1);
  for (const [at] of parts.entries()) {
    const way = parts.slice(0, at + 1).join("/");
    const found = await statAt(bytesOf(join(path, way)));
    if (!found) {
      return;
    }
    if (!found.isDirectory()) {
      return way;
    }
  }
};

/** The secret files in the folder `kept`, what is kept of a retired folder. */
const keptSecretsIn = async (
  kept: string
): Promise<{ file: string; from: string }[]> =>
  (await filesUnder(bytesOf(kept))).flatMap((found) => {
    const file = shown(found);
    return !file.endsWith("/") && bytesOf(file) === found && isOwnSecret(file)
      ? [{ file, from: kept }]
      : [];
  });

/** Each file of `roots` as it is in the folder it names there, the checkout `from` or what is kept of one put away, and those that are not copied, but for what `deleted` has. */
const readOf = async (
  from: string,
  roots: ReadonlyMap<string, string>,
  deleted: Placed,
  sourceOf: SourceOf
): Promise<{ sources: Map<string, Read>; without: SecretLeft[] }> => {
  const sources = new Map<string, Read>();
  const without: SecretLeft[] = [];
  for (const [file, root] of roots) {
    const source = await sourceOf(root, file);
    if (isRead(source)) {
      sources.set(file, source);
    } else if (source && !(file in deleted)) {
      const kept = root === from ? {} : { kept: true as const };
      without.push({ ...source, ...kept, file, from });
    }
  }
  return { sources, without };
};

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
 * the answer, so the next retirement knows it too. `without`: those that
 * are no part of the checkout, or that have no place in the folder.
 */
export const placeSecrets = async (
  from: string,
  path: string,
  {
    before,
    deleted = [],
    instead,
    noted,
    sourceOf = sourcesOfCut(),
  }: {
    before?: Placed;
    deleted?: readonly string[];
    instead?: string;
    /** Told what is about to be placed, before the first is. */
    noted?: (placed: Placed) => Promise<void>;
    /** Shared with what else the cut asks of the same checkouts. */
    sourceOf?: SourceOf;
  } = {}
): Promise<{ placed: Record<string, string>; without: SecretLeft[] }> => {
  const roots = new Map(
    [
      ...(await ownSecretsIn(from, gitLive())).map((file) => ({ file, from })),
      ...(instead ? await keptSecretsIn(instead) : []),
    ].map((one) => [one.file, one.from])
  );
  const placed: Record<string, string> = Object.fromEntries(
    deleted.map((file) => [file, OWN])
  );
  const { sources, without } = await readOf(from, roots, placed, sourceOf);
  const coming = [...sources].map(([file, { hash }]) => [file, hash] as const);
  await noted?.({ ...Object.fromEntries(coming), ...placed });
  // Its session isn't let in yet, so nobody writes in the folder.
  for (const file of new Set([
    ...sources.keys(),
    ...Object.keys(before ?? {}),
  ])) {
    await clearBeside(path, file);
  }
  for (const [file, source] of sources) {
    const target = join(path, file);
    const way = await standsOnWay(path, file);
    const there = way === undefined ? await hashAt(target) : undefined;
    if (there === undefined && file in placed) {
      continue;
    }
    if (way !== undefined) {
      without.push({ file, from, way });
      continue;
    }
    if (there === undefined) {
      await makeOwn(path, file, {
        bytes: source.bytes,
        mode: source.mode,
      });
      placed[file] = source.hash;
      continue;
    }
    const known = before?.[file];
    const hash = known !== OWN && there === source.hash ? there : known;
    if (hash !== undefined) {
      placed[file] = hash;
    }
  }
  return { placed, without };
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
  const sourceOf = sourcesOfCut();
  const found = await Promise.all(
    Object.entries(placed).map(async ([file, hash]) => {
      const [here, there] = await Promise.all([
        lstat(join(path, file)).catch(unlessNotThere(undefined)),
        sourceOf(root, file),
      ]);
      return here?.isFile() &&
        isRead(there) &&
        here.mode % 0o1000 === there.mode &&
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
  placed: Placed | undefined,
  sourceOf = sourcesOfCut()
): Promise<string[]> => {
  const files = placed
    ? Object.keys(placed)
    : await copiedFrom(root, gitLive(), sourceOf);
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
  const sourceOf = sourcesOfCut();
  const same = await Promise.all(
    (await ownSecretsIn(root, gitLive())).map(async (file) => {
      const [here, there] = await Promise.all([
        hashAt(join(path, file)),
        sourceOf(root, file),
      ]);
      return here !== undefined && isRead(there) && here === there.hash
        ? [[file, here] as const]
        : [];
    })
  );
  return Object.fromEntries(same.flat());
};
