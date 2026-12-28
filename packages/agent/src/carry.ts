/**
 * A carry: work that is nowhere else, saved before the checkout holding it
 * is cleared, and put back as that is made again (carry-back.ts,
 * worktree-carry.ts `layCarried`): a workspace's clone or view (workspace.ts
 * `discardWorkspace`, git on this host once its boundary is closed), or the
 * folder a deleted session left behind (worktree-carry.ts `carryWorktree`). Each is a folder in
 * `~/.cawco/carries` (core paths `workspaceCarriesDir`), named by the
 * workspace or session id and the time, holding, each only when there is
 * something to put there:
 * - `commits.bundle`: the commits the checkout alone had, with its refs
 *   (`git fetch`);
 * - `commits/`: those on HEAD as a patch series (`git am`);
 * - `uncommitted.patch`: every changed, deleted and untracked file against
 *   HEAD (`git apply`), read through a copy of the index so the checkout's
 *   own is untouched;
 * - `staged.patch`: what of it was staged (`git apply --cached`);
 * - `stashes/<n>.patch`: each stash entry with its untracked files (a
 *   clone's; a worktree shares its repository's stash, which outlives it);
 * - `history/`: what git kept of a clone, to put it back whole
 *   (clone-history.ts);
 * - `excluded/`: a checkout's files kept out of git only by its own excludes,
 *   and the outputs it declared that git ignores
 *   (core harness.ts `WorkspaceHolding` `excluded`), each at its path in it,
 *   copied as they are ({@link copyStrays});
 * - `unseen/`: what `git status` does not show of a checkout, copied the same
 *   way: the files git was told to pass over, a repository of its own in it;
 * - `git-folder/`: what the checkout's git directory held of an operation
 *   under way or a submodule's repository (git-rest.ts), copied the same way;
 * - `reflog.bundle`: the commits only a worktree's reflog named;
 * - `excluded.links`, `unseen.links`: the links of a clone in each, target
 *   and path, NUL after each: a carry holds none itself;
 * - `excluded.bytes/`, `unseen.bytes/`: what of each has a name that is no
 *   UTF-8 on its path ({@link bytesPart}), with its own `.links`;
 * - `head` and `branch`: the commit and branch it was on;
 * - `ignored/`, `ignored.json`: the files git ignored that no tool makes
 *   again (ignored-files.ts), moved from the checkout;
 * - `marks.json`: the permissions and attributes of a clone's entries that a
 *   cut again would not give them (folder-marks.ts);
 * - `baseline`, `since.json`: what a folder workspace goes on from, what its
 *   folder had as its work began (baseline.ts) and what its landings did;
 * - `README.md`: what it is and how to take each part back.
 *
 * A clone that holds nothing of its own leaves a smaller one, `<id>-kept`
 * ({@link keptFolder}): `head`, `branch` and `history/`, when a clone cut
 * again from `origin`'s base alone would lack any of it. A folder workspace
 * that holds nothing leaves one too: its `baseline` and `since.json`.
 *
 * Another build may read a carry: an update that is rolled back leaves this
 * one's to the build before it. What that one passes over is noted for its
 * session as the carry is written (carry-older.ts); and this one names each
 * part of a carry it does not know ({@link unknownParts}). So what is new in
 * a carry is a file or folder of its own in it.
 *
 * A workspace whose folder is no git clone any more (its clone deleted by
 * hand) has no git to read: archived with `discard`, its own entries are
 * copied into its carry as they are, on this host ({@link copyStrays}),
 * beside the README.
 */

import { constants } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  open,
  readdir,
  readFile,
  readlink,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { pathWords } from "@cawco/core/path-words";
import { workspaceCarriesDir } from "@cawco/core/paths/workspace";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { carryWords, type FolderCopy } from "@cawco/core/words/carry";
import { z } from "zod";
import {
  type Bytes,
  bytesOf,
  filesUnder,
  forEach,
  hashFile,
  isFromFolder,
  namesIn,
  nulList,
  onDisk,
  pathIn,
  permissionsOf,
  type Stat,
  statAt,
  textOf,
} from "./byte-names";
import { type Marks, MarksSchema } from "./folder-marks";
import { isUnspoken, nameIn, textName } from "./text-names";

/** What a checkout holds that is nowhere else. */
export interface CarryHeld {
  ahead: number;
  dirty: number;
  stashes: number;
}

/**
 * Which commits a checkout takes with it when it goes. A clone takes its
 * local branches too; a worktree leaves them in its repository, so only
 * what HEAD has past every branch and remote is lost.
 */
export type CarryCheckout = "clone" | "worktree";

/**
 * What a carry was saved from: a checkout; a workspace's folder that is no
 * git clone any more (stand-ins.ts `noRepositoryAt`), whose own entries are
 * copied as they are ({@link copyStrays}); or a folder workspace's view or
 * copy of its folder (layer.ts), whose change set is copied
 * (workspace.ts `carryChanged`) and whose folder is left as it was.
 */
export type CarrySource =
  | CarryCheckout
  | "folder"
  | (FolderCopy & { /** The workspace's id. */ id: string })
  | RepositoryGone;

/** A worktree whose repository was deleted: its files are all there is to save. */
interface RepositoryGone {
  /** The folders a tool makes again, which are not saved. */
  remade: readonly string[];
  /** Where the repository was. */
  repositoryGone: string;
}

/**
 * Copies `entries` (paths in the folder `from`: one that is no git clone, or
 * what of a checkout git does not carry) into the new carry folder `folder`,
 * each at the path it had there, on this host: no git and no boundary run in
 * a folder that is no clone. A dir is walked and a regular file copied;
 * anything else (a link, a socket) is not, being no file of the carry's own
 * ({@link ownFilesOnly}), and is answered by its path and what it is, for
 * the README; with `links`, a link is no such entry, but written there,
 * its target and its path, to be made again. With `bytes`, what has a name on
 * its path that is no UTF-8 goes into that folder instead. An entry gone since it was listed (ENOENT as it is read or
 * copied) is not carried and is no error: nothing of anyone's is there to
 * lose. Any other error fails the copy.
 *
 * Each folder of the copy, and each a file or a listed link of it is in, has
 * the permissions the original has, but that its owner may always read and
 * write it: `cp -R` makes it with them again (carry-back.ts), a setgid bit
 * apart, which `cp` leaves out. They are set once all of it is there. The
 * new folder `folder` itself is its owner's alone from the start, so nobody
 * else reaches what is in it.
 */
export const copyStrays = async (
  from: string,
  entries: readonly Bytes[],
  folder: string,
  { bytes, links }: { bytes?: string; links?: Bytes[] } = {}
): Promise<string[]> => {
  const left: string[] = [];
  const top = bytesOf(from);
  /** The folder of the carry that `entry` goes into. */
  const homeOf = (entry: Bytes): Bytes =>
    bytesOf(bytes !== undefined && isUnspoken(textOf(entry)) ? bytes : folder);
  /** Each folder the copy has, by where it is, and the original of each. */
  const folders = new Map<Bytes, Bytes>();
  /** The folder `entry` made in `into` with those over it. */
  const makeCopied = async (
    entry: Bytes,
    into = homeOf(entry)
  ): Promise<void> => {
    await madeWhole(pathIn(into, entry));
    for (let at = entry; at; at = folderOf(at)) {
      folders.set(pathIn(into, at), pathIn(top, at));
    }
  };
  const linked = async (entry: Bytes): Promise<void> => {
    const to = await readlink(onDisk(pathIn(top, entry)), {
      encoding: "buffer",
    }).catch(unlessGone(undefined));
    if (to && links) {
      // The folder the link is made in again may hold nothing else.
      await makeCopied(folderOf(entry), homeOf(entry));
      links.push(to.toString("latin1"), entry);
    } else if (to) {
      left.push(`${named(entry)}: a link to ${pathWords(textName(to))}`);
    }
  };
  const copy = async (entry: Bytes): Promise<void> => {
    const source = pathIn(top, entry);
    const target = pathIn(homeOf(entry), entry);
    const found = await statAt(source);
    if (!found) {
      return;
    }
    if (found.isDirectory()) {
      const names = await namesIn(source).catch(unlessGone(undefined));
      if (!names) {
        return;
      }
      await makeCopied(entry);
      for (const each of names) {
        await copy(pathIn(entry, each));
      }
    } else if (found.isFile()) {
      await makeCopied(folderOf(entry), homeOf(entry));
      await copyFile(
        onDisk(source),
        onDisk(target),
        // biome-ignore lint/suspicious/noBitwiseOperators: copyfile's flags
        constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE
      ).then(async () => {
        await readBack(source, target);
        await timed(target, found);
      }, unlessGone(undefined));
    } else if (found.isSymbolicLink()) {
      await linked(entry);
    } else {
      left.push(`${named(entry)}: neither a file nor a folder`);
    }
  };
  // The whole path: `folder` may be a part of a carry not yet made (a folder
  // workspace's `<carry>/changes`, workspace.ts `carryChanged`). Made one
  // level at a time, every folder workspace's carry failed on 2026-10-29
  // with ENOENT, and its workspace was tried again every minute.
  await madeWhole(bytesOf(folder));
  for (const entry of entries) {
    await copy(entry.replace(TRAILING_SLASH, ""));
  }
  for (const [copied, original] of folders) {
    const had = await statAt(original);
    if (had?.isDirectory()) {
      await chmod(onDisk(copied), openToOwn(permissionsOf(had)));
    }
  }
  return left;
};

/** The times of `found` given to the file at `path`. */
export const timed = (path: Bytes, { atimeNs, mtimeNs }: Stat): Promise<void> =>
  utimes(onDisk(path), Number(atimeNs) / 1e9, Number(mtimeNs) / 1e9);

/** The folder `entry` is in; none for one at the top. */
const folderOf = (entry: Bytes): Bytes =>
  entry.slice(0, Math.max(0, entry.lastIndexOf("/")));

/** The permissions `mode` with all of its owner's. */
export const openToOwn = (mode: number): number =>
  mode + (0o7 - (Math.floor(mode / 0o100) % 0o10)) * 0o100;

/** `entry` as the README and the notices name it. */
const named = (entry: Bytes): string => pathWords(textOf(entry));

/** The folder at `path` made with those above it that are missing, for its owner alone. */
export const madeWhole = async (path: Bytes): Promise<void> => {
  await mkdir(onDisk(path), { mode: 0o700, recursive: true });
};

/** Everything in the folder `from`, a carry's part, copied whole into the new folder `folder`; one entry that can't be fails it. */
export const copyPart = async (from: string, folder: string): Promise<void> => {
  const left = await copyStrays(from, await namesIn(bytesOf(from)), folder);
  if (left.length > 0) {
    throw new Error(left.join("; "));
  }
};

/** Throws unless the copy at `target` reads as `source` does now: what it was copied from goes on that word. */
const readBack = async (source: Bytes, target: Bytes): Promise<void> => {
  const [had, has] = await Promise.all(
    [source, target].map((path) =>
      hashFile(path, new Bun.CryptoHasher("sha256"))
    )
  );
  if (had !== has) {
    throw new Error(
      `${named(source)} was saved as ${named(target)}, which does not read as it does`
    );
  }
};

/** What the carry `carry` of a folder workspace says it deleted ({@link DeletedSchema}). */
export const deletedFile = (carry: string): string =>
  join(carry, "deleted.json");

/** The same in a carry of a build before 2026-12-26: a path to a line, so one that holds a line break reads as others. */
export const deletedLines = (carry: string): string =>
  join(carry, "deleted.txt");

/** Every path a folder workspace deleted, each whole, from its folder, one that is no UTF-8 as text-names.ts `textName` has it. */
const DeletedSchema = z.object({
  deleted: z.array(z.string()),
  /** Those of them that are no UTF-8, apart: an agent of 0.1.23 or before would read each in `deleted` as another file's name. None in a carry of a build that wrote them there. */
  deletedBytes: z.array(z.string()).optional(),
  /** The folders it made and left empty, which `changes/` has too, or gave other permissions, which `marks.json` says; none in a carry of a build before those were kept. */
  folders: z.array(z.string()).optional(),
  /** A build that knows every part of this carry made the workspace again since: what it did not put back it has named. */
  settled: z.literal(true).optional(),
});
export type Deleted = z.infer<typeof DeletedSchema>;

/** How many files a carry's README says its workspace held changed (core `carryWords.folderReadme`). */
const HELD_CHANGED = /\band held (\d+) changed files?\b/u;

/**
 * What the carry `carry` of a folder workspace says it deleted, the files it
 * wrote `written` in number; `unsure`, what the list of an older build reads
 * as where it may name other files. That list has a path to a line, and a
 * name may hold a line break: read so, `one⏎two` is `one` and `two`, which
 * may be the person's. It says what it means only when it has just as many
 * lines as the carry's own count leaves for it, so that none was broken.
 */
export const deletedIn = async (
  carry: string,
  written: number
): Promise<{ deleted: Bytes[]; unsure: string[] }> => {
  const whole = await readRecord(deletedFile(carry), DeletedSchema);
  if (whole) {
    return {
      deleted: [...whole.deleted, ...(whole.deletedBytes ?? [])].map(bytesOf),
      unsure: [],
    };
  }
  const [lines, readme] = await Promise.all(
    [deletedLines(carry), join(carry, "README.md")].map((path) =>
      readFile(path, "utf8").catch(unlessGone(""))
    )
  );
  if (!lines) {
    return { deleted: [], unsure: [] };
  }
  const listed = lines.replace(LAST_BREAK, "").split("\n");
  const held = Number(HELD_CHANGED.exec(readme)?.[1] ?? Number.NaN);
  const deleted = listed.map(bytesOf);
  return deleted.every(isFromFolder) && held - written === deleted.length
    ? { deleted, unsure: [] }
    : { deleted: [], unsure: listed };
};

/** The folders that the carry `carry` of a folder workspace says are its work by themselves ({@link DeletedSchema}). */
export const foldersIn = async (carry: string): Promise<Bytes[]> =>
  ((await readRecord(deletedFile(carry), DeletedSchema))?.folders ?? [])
    .map(bytesOf)
    .filter(isFromFolder);

/** Every carry of workspace or session `id` on this machine, the latest last. */
export const carriesOf = async (id: string): Promise<string[]> => {
  const names = await readdir(workspaceCarriesDir()).catch(
    unlessGone<string[]>([])
  );
  return names
    .filter((name) => name.startsWith(`${id}-`))
    .sort()
    .map((name) => join(workspaceCarriesDir(), name));
};

/**
 * The whole carries of folder workspace `id` that no build which knows all
 * of them made it again from ({@link DeletedSchema} `settled`), the latest
 * last: an agent of 0.1.23 or before went on from one, or without it. A
 * carry of such an agent's own is none of these: nothing in it says whether
 * its work went on.
 */
export const unsettledCarries = async (id: string): Promise<string[]> => {
  const unsettled: string[] = [];
  for (const carry of await carriesOf(id)) {
    const [said, whole] = await Promise.all([
      readRecord(deletedFile(carry), DeletedSchema),
      statAt(bytesOf(readmeOf(carry))),
    ]);
    if (said?.deletedBytes && !said.settled && whole) {
      unsettled.push(carry);
    }
  }
  return unsettled;
};

/** Every carry of folder workspace `id` settled ({@link unsettledCarries}): it is made again, with what they hold. */
export const settleCarries = async (id: string): Promise<void> => {
  for (const carry of await unsettledCarries(id)) {
    const said = await readRecord(deletedFile(carry), DeletedSchema);
    await writeStateFile(
      deletedFile(carry),
      JSON.stringify({ ...said, settled: true }, null, 2)
    );
  }
};

/** What the README of a carry whose files lie loose in it says of the folder they are from ({@link carryReadme}), in every build. */
const LOOSE = "which was no git clone any more";

/** Whether the carry `carry` of a folder workspace has its files loose, as an agent of 0.1.23 or before saves a copy whose record is gone: nothing says what they were changed from. */
export const isLoose = async (carry: string): Promise<boolean> =>
  (await readFile(readmeOf(carry), "utf8").catch(unlessGone(""))).includes(
    LOOSE
  );

/** The break that ends a list's last line. */
const LAST_BREAK = /\n$/u;

/** Where a carry's part `folder` has its links ({@link copyWithLinks}). */
export const linksOf = (folder: string): string => `${folder}.links`;

/**
 * Where a carry's part `folder` has what of it has a name on its path that
 * is no UTF-8. An agent of 0.1.23 or before copies a part with a call that
 * fails on one such name, and makes its workspace again without all of it.
 */
export const bytesPart = (folder: string): string => `${folder}.bytes`;

/** The links a carry lists ({@link linksOf}), each by its path. */
const linksIn = (list: string): Map<Bytes, Bytes> =>
  new Map(pairsOf(list.split("\0")));

/** `words`, each link's target and then its path, as pairs of its path and its target. */
const pairsOf = (words: readonly Bytes[]): [path: Bytes, target: Bytes][] => {
  const pairs: [Bytes, Bytes][] = [];
  for (let at = 0; at + 1 < words.length; at += 2) {
    pairs.push([words[at + 1] ?? "", words[at] ?? ""]);
  }
  return pairs;
};

/** The links `links`, each by its path, listed beside the carry's part `folder` ({@link linksOf}); none leaves no list. */
const listLinks = async (
  folder: string,
  links: Iterable<[path: Bytes, target: Bytes]>
): Promise<void> => {
  const words = [...links].flatMap(([path, target]) => [target, path]);
  if (words.length > 0) {
    await writeFile(linksOf(folder), nulList(words));
  }
};

/** {@link copyStrays} into the carry's part `folder`, its links written beside it ({@link linksOf}). */
export const copyWithLinks = async (
  from: string,
  entries: readonly Bytes[],
  folder: string
): Promise<string[]> => {
  const links: Bytes[] = [];
  const left = await copyStrays(from, entries, folder, { links });
  await listLinks(folder, pairsOf(links));
  return left;
};

/** Every entry a workspace's carry has in its part `folder` and in what that has apart ({@link bytesPart}). */
export interface Part {
  /** Where it has the files, links aside, by path. */
  files: ReadonlyMap<Bytes, Bytes>;
  /** The targets of its links, by path. */
  links: ReadonlyMap<Bytes, Bytes>;
  /** The folders and lists it is in, each as {@link copyWithLinks} writes them. */
  parts: readonly { files?: string; links?: string }[];
}

/** The {@link Part} at `folder`: whichever build wrote it, an entry is found where it is. */
export const partAt = async (folder: string): Promise<Part> => {
  const files = new Map<Bytes, Bytes>();
  const links = new Map<Bytes, Bytes>();
  const parts: { files?: string; links?: string }[] = [];
  for (const at of [folder, bytesPart(folder)]) {
    const [there, listed] = await Promise.all([
      statAt(bytesOf(at)),
      readFile(linksOf(at), "latin1").catch(unlessGone(undefined)),
    ]);
    for (const path of there ? await filesUnder(bytesOf(at)) : []) {
      files.set(path, pathIn(bytesOf(at), path));
    }
    for (const [path, target] of linksIn(listed ?? "")) {
      links.set(path, target);
    }
    if (there || listed !== undefined) {
      parts.push({
        ...(there ? { files: at } : {}),
        ...(listed === undefined ? {} : { links: linksOf(at) }),
      });
    }
  }
  return { files, links, parts };
};

/** Entries to copy: `paths` in the folder `from`, which stand under `under` in the carry's part. */
interface PartTree {
  from: string;
  paths: readonly Bytes[];
  under: string;
}

/** {@link copyStrays} of a workspace's entries into the part `folder` of its carry, as {@link partAt} reads it. */
export const copyToPart = async (
  trees: readonly PartTree[],
  folder: string
): Promise<string[]> => {
  const left: string[] = [];
  const links: [path: Bytes, target: Bytes][] = [];
  for (const { from, paths, under } of trees) {
    const linked: Bytes[] = [];
    const bytes = nameIn(bytesPart(folder), under);
    left.push(
      ...(await copyStrays(
        from,
        paths,
        isUnspoken(under) ? bytes : nameIn(folder, under),
        { bytes, links: linked }
      ))
    );
    for (const [path, target] of pairsOf(linked)) {
      links.push([pathIn(bytesOf(under), path), target]);
    }
  }
  const isApart = ([path]: [Bytes, Bytes]): boolean => isUnspoken(textOf(path));
  await listLinks(
    folder,
    links.filter((link) => !isApart(link))
  );
  await listLinks(bytesPart(folder), links.filter(isApart));
  return left;
};

/** A folder's entry is named without its slash: a link named with one would be followed. */
const TRAILING_SLASH = /\/$/u;

/** Something of a checkout a carry copies as it is, since neither its commits nor its patch holds it. */
export interface Apart {
  /** From the checkout's folder, or from its git directory. */
  from: "folder" | "git";
  path: Bytes;
}

/** `apart` copied into the carry `carry` ({@link APART_DIRS}) by `copy` from the checkout at `dir` and its git directory; answers what was not ({@link copyStrays}). */
export const copyApart = async (
  apart: readonly Apart[],
  { dir, gitDir }: { dir: string; gitDir: string },
  carry: string,
  copy: (
    from: string,
    entries: readonly Bytes[],
    folder: string
  ) => Promise<string[]> = copyStrays
): Promise<string[]> => {
  const left: string[][] = [];
  for (const [from, source] of [
    ["folder", dir],
    ["git", gitDir],
  ] as const) {
    const paths = new Set(
      apart.flatMap((one) => (one.from === from ? [one.path] : []))
    );
    // A path inside another is copied with it.
    const tops = [...paths].filter((path) => !isUnder(path, paths));
    if (tops.length > 0) {
      left.push(await copy(source, tops, join(carry, APART_DIRS[from])));
    }
  }
  return left.flat();
};

/** Whether a folder above `path` is one of `paths`. */
const isUnder = (path: Bytes, paths: ReadonlySet<Bytes>): boolean => {
  for (
    let at = path.lastIndexOf("/", path.length - 2);
    at > 0;
    at = path.lastIndexOf("/", at - 1)
  ) {
    if (paths.has(path.slice(0, at))) {
      return true;
    }
  }
  return false;
};

/** The README's line over what was not copied, by which a cut again knows there was some ({@link leftSome}). */
const NOT_COPIED = "Not copied:";

/** Whether the carry `carry` says in its README that something was not copied into it. */
export const leftSome = async (carry: string): Promise<boolean> =>
  (await readFile(readmeOf(carry), "utf8").catch(unlessGone(""))).includes(
    `\n${NOT_COPIED}\n`
  );

export const readmeOf = (carry: string): string => join(carry, "README.md");

/** Where a carry holds what it copied {@link Apart}. */
export const APART_DIRS = { folder: "unseen", git: "git-folder" } as const;

/** Where a clone's carry says the permissions and attributes its entries had (folder-marks.ts). */
export const marksFile = (carry: string): string => join(carry, "marks.json");

/** What the carry `carry` says its entries had; undefined for one of a build before it was kept. */
export const marksIn = (carry: string): Promise<Marks | undefined> =>
  readRecord(marksFile(carry), MarksSchema);

/** Where a carry holds what git ignored of its checkout that no tool makes again: a clone's (ignored-files.ts), a worktree's. */
export const IGNORED_DIR = "ignored";

/** Where a workspace's carry keeps the clone's version of an ignored file that it has another of: a program wrote it while the clone was made again (ignored-files.ts). */
export const againOf = (carry: string): string => join(carry, "ignored-again");

/** What the carry `carry` of a clone says of its ignored files (ignored-files.ts `IgnoredRecord`). */
export const ignoredFile = (carry: string): string =>
  join(carry, "ignored.json");

/** What was put back into a view and its delegate was not told of yet, in its state dir or its carry (cut-short.ts). */
export const PUT_BACK = "put-back.json";

/** What a folder workspace's delegate was told of files put back and has not read yet, in its state dir or its carry (read-first.ts). */
export const READ_FIRST = "read-first.json";

/** Where a folder workspace's carry keeps what its landings did (layer.ts `keepBegun`). */
export const sinceFile = (carry: string): string => join(carry, "since.json");

/** Where it keeps the workspace's baseline (baseline.ts). */
export const baselineIn = (carry: string): string => join(carry, "baseline");

/** What of a carry an agent of 0.1.23 or before leaves in it, as its machine answered it (carry-older.ts). */
export const forOlderFile = (carry: string): string =>
  join(carry, "for-older.json");

/** Where a folder workspace's carry has what it wrote. */
export const changesOf = (carry: string): string => join(carry, "changes");

/** The name of every part a workspace's carry may have, whichever build wrote it. */
const PARTS: ReadonlySet<string> = new Set([
  "README.md",
  "head",
  "branch",
  "commits",
  "commits.bundle",
  "uncommitted.patch",
  "staged.patch",
  "stashes",
  "history",
  ...["excluded", APART_DIRS.folder, APART_DIRS.git, "changes"].flatMap(
    (name) => [name, bytesPart(name)].flatMap((part) => [part, linksOf(part)])
  ),
  "deleted.json",
  "deleted.txt",
  "since.json",
  "baseline",
  "marks.json",
  PUT_BACK,
  READ_FIRST,
  IGNORED_DIR,
  "ignored.json",
  "ignored-again",
  "for-older.json",
]);

/** The parts of the carry `carry` this build does not know, a later one's: nothing puts them back, so each is named. */
export const unknownParts = async (carry: string): Promise<string[]> =>
  (await namesIn(bytesOf(carry)))
    .map(textOf)
    .filter((name) => !PARTS.has(name))
    .sort();

/** The commits only a worktree's reflog named, in a carry of it. */
export const REFLOG_BUNDLE = "reflog.bundle";

/** The rev-list arguments naming the commits a checkout alone has. */
export const LOST_COMMITS: Record<CarryCheckout, string> = {
  clone: "HEAD --branches --not --remotes",
  worktree: "HEAD --not --remotes --branches",
};

/** A new carry's folder for the workspace or session `id`. */
export const carryFolder = (id: string): string =>
  join(workspaceCarriesDir(), `${id}-${timeNow()}`);

/** The time as a carry's name has it. */
const timeNow = (): string => new Date().toISOString().replaceAll(":", "");

/** The one folder in the carries dir with what the clone of workspace `id` that holds nothing of its own needs to come back, or its folder's view or copy goes on from: each retirement's in place of the one before, whose every part its cut again put back. An agent of 0.1.23 or before removes it unread, so it never holds ignored files ({@link keptWith}). */
export const keptFolder = (id: string): string =>
  join(workspaceCarriesDir(), `${id}-kept`);

/** Each {@link keptFolder} on this machine that has a folder workspace's baseline, by the workspace's id. */
export const begunKept = async (): Promise<{ id: string; path: string }[]> => {
  const names = await readdir(workspaceCarriesDir()).catch(
    unlessGone<string[]>([])
  );
  const kept: { id: string; path: string }[] = [];
  for (const name of names) {
    const id = KEPT.exec(name)?.groups?.id;
    const path = join(workspaceCarriesDir(), name);
    if (id && (await statAt(bytesOf(baselineIn(path))))) {
      kept.push({ id, path });
    }
  }
  return kept;
};
const KEPT = /^(?<id>.+)-kept$/u;

/** The same with ignored files in it, which are nowhere else: a folder of its own each time. */
export const keptWith = (id: string): string =>
  `${keptFolder(id)}-${timeNow()}`;

/** Everything in the carry folder at `dir` flushed to the disk, so a machine that loses power once the checkout is deleted still has it. */
const flushedAt = async (dir: Bytes): Promise<void> => {
  const folders: Bytes[] = [];
  await forEach(await namesIn(dir), async (name) => {
    const path = pathIn(dir, name);
    if ((await statAt(path))?.isDirectory()) {
      folders.push(path);
    } else {
      await synced(path);
    }
  });
  for (const folder of folders) {
    await flushedAt(folder);
  }
  await synced(dir);
};

/** The new carry folder `dir` flushed to the disk with its name in the folder it is in. */
export const flushedWhole = async (dir: string): Promise<void> => {
  await flushedAt(bytesOf(dir));
  await synced(bytesOf(dirname(dir)));
};

/** The file or folder at `path` flushed to the disk. */
const synced = async (path: Bytes): Promise<void> => {
  const handle = await open(onDisk(path), "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
};

/** The uncommitted changes of a checkout as a tree of its repository, in its carry while that is written ({@link carrySteps}): what its patch is read back against (carry-check.ts). */
export const CHANGED_TREE = "changed-tree";
/** What of them was staged, the same way. */
export const STAGED_TREE = "staged-tree";

/**
 * The shell steps (after {@link SAFE_GIT_SHELL}, in the checkout) that
 * write a carry into the folder `folder` names, a shell word; `skip`,
 * paths `git status` passes over, are left out of the uncommitted diff.
 */
export const carrySteps = (
  folder: string,
  held: CarryHeld,
  skip: readonly string[],
  checkout: CarryCheckout
): string => {
  const excluded = skip
    .map((path) => shellQuote(`:(exclude,literal)${path}`))
    .join(" ");
  const steps = [
    "set -e",
    `d=${folder}`,
    'mkdir -m 700 "$d"',
    // A branch with no commit yet has no HEAD, and all of it is a change.
    'git rev-parse -q --verify HEAD > "$d"/head || true',
    'git symbolic-ref -q --short HEAD > "$d"/branch || true',
  ];
  if (held.ahead > 0) {
    steps.push(
      `git bundle create --quiet "$d"/commits.bundle ${LOST_COMMITS[checkout]}`,
      `git format-patch --quiet --binary -o "$d"/commits HEAD --not --remotes${checkout === "worktree" ? " --branches" : ""}`
    );
  }
  if (held.dirty > 0) {
    steps.push(
      // With its time (`-p`), by which git knows which files it must read
      // again: with a new one it takes a file changed in the second of the
      // last index write, its size the same, for unchanged.
      'cp -p "$(git rev-parse --git-path index)" "$d"/index',
      // Of a copy of its own, which writing a tree may write. An index with a
      // conflict in it makes none: what is under way is named instead.
      'cp -p "$d"/index "$d"/staged-index',
      `if GIT_INDEX_FILE="$d"/staged-index git write-tree > "$d"/${STAGED_TREE} 2> /dev/null; then GIT_INDEX_FILE="$d"/staged-index git diff --cached --binary "$(git rev-parse -q --verify HEAD || git hash-object -t tree /dev/null)" > "$d"/staged.patch; else rm "$d"/${STAGED_TREE}; fi`,
      `GIT_INDEX_FILE="$d"/index git add -A -- . ${excluded}`,
      'GIT_INDEX_FILE="$d"/index git diff --cached --binary "$(git rev-parse -q --verify HEAD || git hash-object -t tree /dev/null)" > "$d"/uncommitted.patch',
      `GIT_INDEX_FILE="$d"/index git write-tree > "$d"/${CHANGED_TREE}`,
      'rm "$d"/index "$d"/staged-index'
    );
  }
  if (held.stashes > 0) {
    steps.push(
      'mkdir -m 700 "$d"/stashes',
      'n=0; while git rev-parse -q --verify "stash@{$n}" > /dev/null; do git stash show --include-untracked -p --binary "stash@{$n}" > "$d"/stashes/$n.patch; n=$((n + 1)); done'
    );
  }
  return steps.join("\n");
};

/** A carry's folder: every entry in it a folder or a regular file of one link, else it is not the carry's own. */
export const ownFilesOnly = (dir: string): Promise<void> => ownIn(bytesOf(dir));

const ownIn = async (dir: Bytes): Promise<void> => {
  if (!(await statAt(dir))?.isDirectory()) {
    throw new Error(`${named(dir)} is not a folder of the carry's own`);
  }
  for (const name of await namesIn(dir)) {
    const path = pathIn(dir, name);
    const one = await statAt(path);
    if (one?.isDirectory()) {
      await ownIn(path);
    } else if (!one?.isFile() || one.nlink !== 1n) {
      throw new Error(`${named(path)} is not a file of the carry's own`);
    }
  }
};

/** A file the carry's git wrote, trimmed; empty when it wrote none. */
const carried = (dir: string, name: string): Promise<string> =>
  readFile(join(dir, name), "utf8").then(
    (text) => text.trim(),
    () => ""
  );

/** A submodule's repository in a carry: where it is under {@link APART_DIRS} `git`, and the path its files were at in the checkout, as its own config says. */
interface CarriedModule {
  files: string | undefined;
  name: string;
}

/** The line of a submodule's config that says where its files are, from its repository. */
const WORKTREE_LINE = /^\s*worktree = (.+)$/mu;

/** The submodules' repositories in the carry `folder`, those of submodules in them too: each folder of `modules` with a `HEAD` of its own. */
const carriedModules = async (folder: string): Promise<CarriedModule[]> => {
  const git = join(folder, APART_DIRS.git);
  const found: CarriedModule[] = [];
  const look = async (dir: string): Promise<void> => {
    const entries = await readdir(join(git, dir), {
      withFileTypes: true,
    }).catch(unlessGone([]));
    for (const entry of entries) {
      const name = join(dir, entry.name);
      if (!entry.isDirectory()) {
        continue;
      }
      if ((await carried(join(git, name), "HEAD")) === "") {
        await look(name);
        continue;
      }
      const at = WORKTREE_LINE.exec(await carried(join(git, name), "config"));
      found.push({
        files: at ? await carriedFiles(folder, at[1]) : undefined,
        name,
      });
      await look(join(name, "modules"));
    }
  };
  await look("modules");
  return found;
};

/** Whether the repository `name` is of a submodule in another: it is in that one's own `modules`. */
const isInner = (name: string): boolean =>
  name.slice("modules/".length).includes("/modules/");

/** Where in the carry the files are of a submodule whose repository says they are at `worktree`: the longest end of that path the carry has; undefined when it has none. */
const carriedFiles = async (
  folder: string,
  worktree: string
): Promise<string | undefined> => {
  const parts = worktree.split("/");
  for (let from = 0; from < parts.length; from += 1) {
    const path = parts.slice(from).join("/");
    const there =
      !path.startsWith("..") &&
      (await statAt(bytesOf(join(folder, APART_DIRS.folder, path))));
    if (there) {
      return path;
    }
  }
};

/**
 * How a submodule's repository is had again whole, its branches, stash,
 * index and files, and those of the submodules in it (`inner`): its own
 * folder put together as it was. A clone brings no stash, and no git command
 * runs in a repository whose config names a folder that is gone.
 */
const moduleSteps = (
  folder: string,
  { files, name }: CarriedModule,
  inner: readonly CarriedModule[]
): string[] => {
  const again = relative("modules", name).replaceAll("/", "-");
  const at = (path: string): string => shellQuote(join(again, path));
  return [
    `- \`${APART_DIRS.git}/${name}\`: the repository of ${files ? `the submodule at \`${files}\`` : "a submodule"}, with its branches and its stash. To have it whole again in a new folder:`,
    "",
    "  ```sh",
    files
      ? `  cp -a ${shellQuote(join(folder, APART_DIRS.folder, files))} ${shellQuote(again)} && rm -rf ${at(".git")}`
      : `  mkdir ${shellQuote(again)}`,
    `  cp -a ${shellQuote(join(folder, APART_DIRS.git, name))} ${at(".git")}`,
    `  git config --file ${at(".git/config")} --unset core.worktree`,
    // Each points at the other by a path between them, as git writes them.
    ...inner.flatMap((one) => {
      if (!(files && one.files)) {
        return [];
      }
      const tree = relative(files, one.files);
      const repository = join(".git", relative(name, one.name));
      return [
        `  echo ${shellQuote(`gitdir: ${relative(tree, repository)}`)} > ${at(join(tree, ".git"))}`,
        `  git config --file ${at(join(repository, "config"))} core.worktree ${shellQuote(relative(repository, tree))}`,
      ];
    }),
    "  ```",
    "",
  ];
};

/** What a clone's carry has beside its parts of files, each only when there is some: their links, and what has a name that is no UTF-8. */
const APART_PARTS: readonly string[] = ["excluded", APART_DIRS.folder].flatMap(
  (part) => [linksOf(part), bytesPart(part), linksOf(bytesPart(part))]
);

/** The README's lines on what git kept of a clone (clone-history.ts), and on those of {@link APART_PARTS} it has (`apart`). */
const historyLines = (
  folder: string,
  checkout: CarryCheckout,
  history: boolean,
  apart: readonly string[]
): string[] => {
  const quoted = (name: string): string => shellQuote(join(folder, name));
  const bundle = `history/${REFLOG_BUNDLE}`;
  return [
    ...(history
      ? [
          `- \`${bundle}\`: every commit the ${checkout} had past the default branch, ${checkout === "clone" ? "its branches', tags', stash's and reflog's among them (`history/refs` and `history/stashes` name them)" : "its reflog's among them"}. In a clone of the repository: \`git fetch ${quoted(bundle)} 'refs/*:refs/carry/*'\`.`,
        ]
      : []),
    ...apart.map((name) =>
      name.endsWith(".links")
        ? `- \`${name}\`: the links there, each by its target and its path. In the checkout: \`xargs -0 -n 2 ln -sfn -- < ${quoted(name)}\`.`
        : `- \`${name}/\`: those of them whose names are no UTF-8, each at its path: \`cp -a ${quoted(name)}/. .\` in a checkout.`
    ),
  ];
};

/** The README's lines on the entries not copied ({@link copyStrays}); none without any. */
const notCopiedLines = (left: readonly string[]): string[] =>
  left.length > 0 ? ["", NOT_COPIED, ...left.map((one) => `- ${one}`)] : [];

/** The README's lines on what a folder's delegate spelled anew; none for nothing. */
const respelledLines = (
  respelled: readonly { path: string; was: string }[]
): string[] =>
  respelled.length > 0
    ? [
        "",
        "Spelled anew, each by its name now:",
        ...respelled.map(
          (one) => `- ${pathWords(one.path)}, before: ${pathWords(one.was)}`
        ),
      ]
    : [];

/** The README of the carry in `folder`: what it holds and how each part is taken back. */
export const carryReadme = async ({
  title,
  checkout,
  path,
  words,
  folder,
  left = [],
  coming,
  respelled = [],
}: {
  /** "Workspace <id>, saved before it was archived". */
  title: string;
  checkout: CarrySource;
  path: string;
  words: string;
  folder: string;
  /** The part that goes in it once the rest is whole ({@link IGNORED_DIR}). */
  coming?: string | undefined;
  /** A folder's entries not copied ({@link copyStrays}). */
  left?: readonly string[];
  /** What a folder's delegate spelled anew, each path by its names now, and its last name before. */
  respelled?: readonly { path: string; was: string }[] | undefined;
}): Promise<string> => {
  const notCopied = notCopiedLines(left);
  if (typeof checkout === "object" && "repositoryGone" in checkout) {
    const { remade, repositoryGone } = checkout;
    return [
      `# ${title}`,
      "",
      `Its repository ${repositoryGone} was gone when a person let this folder, ${path}, go, on ${new Date().toISOString()}. So git could read nothing of it, and \`files/\` is every file that was in it, each at its path there.`,
      "",
      "Not saved, since only the repository had them: the commits made in the folder and their messages, its branches and stash, and every version of a file but the one that was on disk.",
      ...(remade.length > 0
        ? [
            "",
            `Left out, since the tool that made each makes it again: ${remade.join(", ")}.`,
          ]
        : []),
      ...notCopied,
      "",
    ].join("\n");
  }
  if (typeof checkout === "object") {
    return [
      `# ${title}`,
      "",
      carryWords.folderReadme(
        checkout.id,
        checkout,
        words,
        new Date().toISOString()
      ),
      ...respelledLines(respelled),
      ...notCopied,
      "",
    ].join("\n");
  }
  if (checkout === "folder") {
    return [
      `# ${title}`,
      "",
      `Its folder ${path}, ${LOOSE}, held ${words} when a person let it go, on ${new Date().toISOString()}. Each of them is in this folder at the path it had there; the folder is gone.`,
      ...notCopied,
      "",
    ].join("\n");
  }
  const [head, branch] = await Promise.all([
    carried(folder, "head"),
    carried(folder, "branch"),
  ]);
  // An empty patch says nothing and applies nowhere.
  const has = (name: string): Promise<boolean> =>
    stat(join(folder, name)).then(
      (found) => found.isDirectory() || found.size > 0,
      () => name === coming
    );
  const [
    bundle,
    commits,
    uncommitted,
    staged,
    stashes,
    excluded,
    ignored,
    unseen,
    gitFolder,
    reflog,
    history,
    ...apart
  ] = await Promise.all(
    [
      "commits.bundle",
      "commits",
      "uncommitted.patch",
      "staged.patch",
      "stashes",
      "excluded",
      IGNORED_DIR,
      APART_DIRS.folder,
      APART_DIRS.git,
      REFLOG_BUNDLE,
      `history/${REFLOG_BUNDLE}`,
      ...APART_PARTS,
    ].map(has)
  );
  const modules = await carriedModules(folder);
  const quoted = (name: string): string => shellQuote(join(folder, name));
  return [
    `# ${title}`,
    "",
    `Its ${checkout} ${path} held ${words} when it went, on ${new Date().toISOString()}, on ${branch || "no branch"} at ${head || "an unread commit"}. This folder is that work; the ${checkout} is gone.`,
    "",
    bundle &&
      `- \`commits.bundle\`: the commits only the ${checkout} had (\`${LOST_COMMITS[checkout]}\`). In a clone of the repository: \`git fetch ${quoted("commits.bundle")} 'HEAD:refs/heads/carry'\`.`,
    commits &&
      `- \`commits/\`: the commits on HEAD among them, as patches: \`git am ${quoted("commits")}/*.patch\`.`,
    uncommitted &&
      `- \`uncommitted.patch\`: every changed, deleted and untracked file against ${head || "HEAD"}: \`git apply ${quoted("uncommitted.patch")}\` ${head ? "at that commit" : "in an empty folder"}.`,
    staged &&
      `- \`staged.patch\`: what of those changes was staged: \`git apply --cached ${quoted("staged.patch")}\` after them.`,
    stashes &&
      "- `stashes/<n>.patch`: stash entry n, untracked files included: `git apply`.",
    excluded &&
      `- \`excluded/\`: the files of the ${checkout} an ignore rule kept out of git, each at its path in it: \`cp -a ${quoted("excluded")}/. .\` in a checkout.`,
    ignored &&
      `- \`${IGNORED_DIR}/\`: the files git ignores that no tool makes again, each at its path in it: \`cp -a ${quoted(IGNORED_DIR)}/. .\` in a checkout.`,
    unseen &&
      `- \`${APART_DIRS.folder}/\`: what \`git status\` did not show of the ${checkout} (files git was told to pass over, repositories of their own), each at its path in it and whole.`,
    gitFolder &&
      `- \`${APART_DIRS.git}/\`: what the ${checkout}'s git directory held besides its commits: the files of an operation under way, to read what was left to do, and its submodules' repositories.`,
    ...modules
      .filter(({ name }) => !isInner(name))
      .flatMap((one) =>
        moduleSteps(
          folder,
          one,
          modules.filter(({ name }) => name.startsWith(`${one.name}/modules/`))
        )
      ),
    reflog &&
      `- \`${REFLOG_BUNDLE}\`: the commits only the ${checkout}'s reflog named. In a clone of the repository: \`git fetch ${quoted(REFLOG_BUNDLE)} 'refs/*:refs/carry/*'\`.`,
    ...historyLines(
      folder,
      checkout,
      history,
      APART_PARTS.filter((_, at) => apart[at])
    ),
    ...notCopied,
    "",
  ]
    .filter((line): line is string => line !== false)
    .join("\n");
};
