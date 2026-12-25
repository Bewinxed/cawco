/**
 * What a session's working folder holds that its base does not, for the
 * session's own pane (its Changes): `folderPatch` reads the whole change,
 * each file with its own patch, `folderFileSides` one file's whole text on
 * either side, for the lines the patch leaves out, `folderFiles` its files'
 * names alone, `folderWork` what each of several folders holds of the files
 * asked, and `folderChanged` only whether there is any (core
 * session/controls.ts `CONTROL_FOLDER_PATCH`, `CONTROL_FOLDER_FILE_SIDES`,
 * `CONTROL_FOLDER_FILES`, `CONTROL_FOLDER_WORK`, `CONTROL_FOLDER_CHANGED`).
 * Git in the folder,
 * which writes nothing there, as `gitChanges` runs it (session.ts): in a
 * workspace's clone inside its boundary, whose config and hooks are the
 * workspace's to write; in a person's own folder on the host.
 *
 * A project's mock files, which its git ignores, are among the change
 * (ui-mocks.ts), each against the commit of theirs it was made from.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import type { FolderWork, FolderWorkRead } from "@cawco/core/folder-work";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import type {
  FolderChangedFile,
  FolderFileSides,
  FolderFiles,
  FolderPatch,
} from "@cawco/core/session/controls";
import { shellQuote } from "@cawco/core/shell-quote";
import { UI_MOCKS_DIR } from "@cawco/core/ui-mocks";
import { Effect } from "effect";
import { runPromise } from "./daemon-runtime";
import { folderWorkOf } from "./folder-work";
import { OutputOverflow, runHubCommand } from "./hub-command";
import { fromPromise } from "./rejected";
import { type UiMocksHere, uiMocksHere } from "./ui-mocks";
import { cloneHolding } from "./workspace-records";

/** git's own exit code for "not a git repository". */
const GIT_NOT_A_REPO = 128;
/** The exit code a command stopped for going quiet ends with (hub-command.ts). */
const COMMAND_TIMED_OUT = 124;
/** git's empty tree: the base of a branch with no commit yet. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
/**
 * How far into a file git looks for a NUL to call it binary
 * (`buffer_is_binary`, xdiff-interface.c: FIRST_FEW_BYTES).
 */
// @limit external: git reads a file as binary by a NUL in its first 8000 bytes (git xdiff-interface.c, FIRST_FEW_BYTES)
const BINARY_PROBE = 8000;
/** The largest patch a page takes whole. */
// @limit measured: @pierre/diffs 1.7.3 parses a 64 MB patch in 0.43 s and keeps 244 MB of it (bun on build-box, 2026-12-18); a phone is some four times slower, and its tab ends near 1 GB
const PATCH_LIMIT = 64 * 1024 * 1024;

/** A git command line run in `dir`, as `gitChanges` runs one; every `git` in it is the safe one. */
async function shellIn(dir: string) {
  const workspace = await cloneHolding(dir);
  return (line: string, outputLimit?: number) =>
    runHubCommand(
      dir,
      `${SAFE_GIT_SHELL}${line}`,
      undefined,
      workspace,
      outputLimit === undefined ? undefined : { outputLimit }
    );
}

/** One git command run in `dir`. */
async function gitIn(dir: string) {
  const shell = await shellIn(dir);
  return (args: string) => shell(`git ${args}`);
}

const unread = (exitCode: number): FolderPatch => ({
  repo: "unread",
  exitCode,
  ...(exitCode === COMMAND_TIMED_OUT ? { quiet: true as const } : {}),
});

/** NUL-ended fields, the last empty one dropped. */
const fields = (out: string): string[] => {
  const all = out.split("\0");
  return all.at(-1) === "" ? all.slice(0, -1) : all;
};

const isBinary = (bytes: Buffer): boolean =>
  bytes.subarray(0, BINARY_PROBE).includes(0);

/** A working-tree file's bytes; null where there is none. */
async function bytesAt(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if (errnoCode(error) === "ENOENT" || errnoCode(error) === "EISDIR") {
      return null;
    }
    throw error;
  }
}

type Git = Awaited<ReturnType<typeof gitIn>>;

/**
 * Where the folder's branch will land, and where it left that: the merge
 * base with the remote's default branch, else with HEAD's upstream; a branch
 * standing on neither, or with no commit yet, is read against HEAD (or the
 * empty tree) alone.
 */
async function baseOf(
  git: Git,
  branch: string | null
): Promise<{ base: string; against: string | null }> {
  const head = await git("rev-parse --verify --quiet HEAD");
  if (head.exitCode !== 0) {
    return { base: EMPTY_TREE, against: null };
  }
  for (const ref of ["origin/HEAD", "@{upstream}"]) {
    const named = await git(
      `rev-parse --abbrev-ref --symbolic-full-name ${shellQuote(ref)}`
    );
    const name = named.stdout.trim();
    if (named.exitCode !== 0 || !name || name === branch) {
      continue;
    }
    const merged = await git(`merge-base HEAD ${shellQuote(name)}`);
    if (merged.exitCode === 0 && merged.stdout.trim()) {
      return { base: merged.stdout.trim(), against: name };
    }
  }
  return { base: head.stdout.trim(), against: null };
}

/** Where a folder's change is read from and to: its repository's root, and the base of its branch; or why there is none. */
async function rangeOf(
  git: Git
): Promise<
  | { ok: true; root: string; base: string; against: string | null }
  | { ok: false; exitCode: number }
> {
  const top = await git("rev-parse --show-toplevel");
  if (top.exitCode !== 0) {
    return { ok: false, exitCode: top.exitCode };
  }
  const named = await git("symbolic-ref --quiet --short HEAD");
  const branch = named.exitCode === 0 ? named.stdout.trim() || null : null;
  return {
    ok: true,
    root: top.stdout.trim(),
    ...(await baseOf(git, branch)),
  };
}

/**
 * The repositories standing inside the folder that its own does not track:
 * git lists each as its folder alone, its name ending in a slash, and what
 * one holds is that repository's change, never this one's.
 */
async function innerRepos(git: Git): Promise<{
  exitCode: number;
  repos: string[];
  untracked: string[];
}> {
  const listed = await git(
    "ls-files --others --exclude-standard -z --full-name ':/'"
  );
  const all = listed.exitCode === 0 ? fields(listed.stdout) : [];
  const repos = all.filter((path) => path.endsWith("/"));
  return {
    exitCode: listed.exitCode,
    repos,
    untracked: all.filter((path) => !path.endsWith("/")),
  };
}

/**
 * The command line that prints the folder's whole change from `base` in one
 * reading of the working tree: what `--raw` says of each file, its counts
 * and its patch, in one order. The untracked files are in it as new ones:
 * git compares them once its index intends to add them (git-add(1) `-N`), so
 * a copy of the index, in the scratch dir, is told that and the folder's own
 * index stands as it was. A file that goes as it is being added
 * (`--ignore-errors`) is left out.
 *
 * Every option a person's own config could turn another way is said:
 * prefixes, colour, an external diff, the context.
 */
const changeCommand = (
  root: string,
  base: string,
  repos: readonly string[],
  mocks: UiMocksHere | undefined
): string => {
  const paths = [".", ...repos.map((path) => `:(exclude,literal)${path}`)].map(
    shellQuote
  );
  return [
    `cd ${shellQuote(root)} || exit`,
    `index=$(mktemp "\${TMPDIR:-/tmp}/cawco-index.XXXXXX") || exit`,
    "trap 'rm -f \"$index\"' EXIT",
    'cp -p "$(git rev-parse --path-format=absolute --git-path index)" "$index" 2>/dev/null || rm -f "$index"',
    'export GIT_INDEX_FILE="$index"',
    `git add --intent-to-add --ignore-errors -- ${paths.join(" ")} >/dev/null 2>&1`,
    `base=${shellQuote(base)}`,
    ...(mocks ? withMocks(mocks) : []),
    `git diff --raw --numstat --patch -z --find-renames --full-index --no-abbrev --unified=3 --inter-hunk-context=0 --no-color --no-ext-diff --no-textconv --no-relative --submodule=short --src-prefix=a/ --dst-prefix=b/ "$base" --`,
  ].join("\n");
};

/** The mock files on disk told to the index `$index`, as the untracked files are. */
const mocksAdded = ({ folders }: UiMocksHere): string =>
  `git --literal-pathspecs ls-files -z --others -- ${folders.map(shellQuote).join(" ")} | git --literal-pathspecs add --intent-to-add --force --ignore-errors --pathspec-from-file=- --pathspec-file-nul >/dev/null 2>&1`;

/** {@link changeCommand}'s lines for a folder with mock files: they are told to the index, and `$base` is made a tree of both histories, written in a store that goes with the command. */
const withMocks = (mocks: UiMocksHere): string[] => [
  "objects=$(git rev-parse --path-format=absolute --git-path objects) || exit",
  `store=$(mktemp -d "\${TMPDIR:-/tmp}/cawco-store.XXXXXX") || exit`,
  'trap \'rm -rf "$index" "$store"\' EXIT',
  'export GIT_OBJECT_DIRECTORY="$store" GIT_ALTERNATE_OBJECT_DIRECTORIES="$objects"',
  mocksAdded(mocks),
  ...(mocks.base
    ? [
        `base=$(export GIT_INDEX_FILE="$store/base"; git read-tree "$base" && git ls-tree -r -z ${mocks.base} | git update-index -z --index-info && git write-tree) || exit`,
      ]
    : []),
];

/** The mock files the folder at `root` changed, by path. */
const mocksChanged = async (
  shell: Awaited<ReturnType<typeof shellIn>>,
  root: string
): Promise<string[]> => {
  const mocks = await uiMocksHere(root);
  if (!mocks) {
    return [];
  }
  const read = await shell(
    [
      `cd ${shellQuote(root)} || exit`,
      `index=$(mktemp "\${TMPDIR:-/tmp}/cawco-index.XXXXXX") || exit`,
      "trap 'rm -f \"$index\"' EXIT",
      'rm -f "$index"; export GIT_INDEX_FILE="$index"',
      mocksAdded(mocks),
      `git diff --name-only -z --no-ext-diff --no-relative ${mocks.base ?? EMPTY_TREE} --`,
    ].join("\n")
  );
  return read.exitCode === 0 ? fields(read.stdout) : [];
};

/** One entry of `git diff --raw -z`: the file's mode and object now, what happened to it, and its paths. */
const RAW = /^:\d{6} (\d{6}) [0-9a-f]+ ([0-9a-f]+) ([A-Z])\d*$/u;
/** The object a file's patch says it holds now: its `index` line's second. */
const INDEX_LINE = /^index [0-9a-f]+\.\.([0-9a-f]+)/mu;
/** Where one file's patch starts: no line of a patch's own content starts with a letter. */
const FILE_START = /^(?=diff --git )/mu;

/** A raw entry's letter as the pane names it; any other is a change in place. */
const STATUS: Record<string, FolderChangedFile["status"]> = {
  A: "added",
  D: "deleted",
  R: "renamed",
};

const countOf = (field: string | undefined): number | null =>
  field === undefined || field === "-" ? null : Number(field);

/**
 * The files {@link changeCommand} printed: its raw entries, then each one's
 * counts in the same order, NUL-ended; an empty field; then each one's
 * patch, in that order still. A file that turned into a link, or back, is
 * one entry with two patches, its going and its coming: what it is now is
 * the second.
 */
function filesOf(out: string): Omit<FolderChangedFile, "generated">[] {
  const end = out.indexOf("\0\0");
  if (end < 0) {
    return [];
  }
  const said = out.slice(0, end).split("\0");
  const patches = out.slice(end + 2).split(FILE_START);
  const entries: {
    from: string | undefined;
    letter: string;
    mode: string;
    object: string;
    path: string;
  }[] = [];
  let at = 0;
  for (
    let raw = RAW.exec(said[at] ?? "");
    raw;
    raw = RAW.exec(said[at] ?? "")
  ) {
    const [, mode = "", object = "", letter = ""] = raw;
    const renamed = letter === "R";
    entries.push({
      mode,
      object,
      letter,
      from: renamed ? said[at + 1] : undefined,
      path: said[at + (renamed ? 2 : 1)] ?? "",
    });
    at += renamed ? 3 : 2;
  }
  let patchAt = 0;
  return entries.map(({ mode, object, letter, from, path }) => {
    const [added, removed] = (said[at] ?? "").split("\t");
    at += from === undefined ? 1 : 3;
    patchAt += letter === "T" ? 2 : 1;
    const patch = patches[patchAt - 1] ?? "";
    return {
      path,
      ...(from === undefined ? {} : { from }),
      status: STATUS[letter] ?? "modified",
      added: countOf(added),
      removed: countOf(removed),
      digest: `${mode}:${INDEX_LINE.exec(patch)?.[1] ?? object}`,
      patch,
    };
  });
}

/** The paths the repository's own .gitattributes say a tool writes, of every file tracked or not. */
async function generatedOf(
  shell: Awaited<ReturnType<typeof shellIn>>,
  root: string,
  base: string
): Promise<Set<string>> {
  const said = await shell(
    `cd ${shellQuote(root)} || exit
{ git diff --name-only -z --no-renames --no-relative ${shellQuote(base)} --; git ls-files --others --exclude-standard -z; } | git check-attr -z --stdin linguist-generated`
  );
  const generated = new Set<string>();
  if (said.exitCode !== 0) {
    return generated;
  }
  const all = fields(said.stdout);
  for (let at = 0; at + 2 < all.length; at += 3) {
    const value = all[at + 2];
    if (value === "set" || value === "true") {
      generated.add(all[at] ?? "");
    }
  }
  return generated;
}

/** `CONTROL_FOLDER_PATCH`: all that folder `dir` changed against its base, each file with its patch. */
export async function folderPatch(dir: string): Promise<FolderPatch> {
  const git = await gitIn(dir);
  const shell = await shellIn(dir);
  const range = await rangeOf(git);
  if (!range.ok) {
    return range.exitCode === GIT_NOT_A_REPO
      ? { repo: false }
      : unread(range.exitCode);
  }
  const { against, base, root } = range;
  const inner = await innerRepos(git);
  if (inner.exitCode !== 0) {
    return unread(inner.exitCode);
  }
  let out: string;
  try {
    const read = await shell(
      changeCommand(root, base, inner.repos, await uiMocksHere(root)),
      PATCH_LIMIT
    );
    if (read.exitCode !== 0) {
      return unread(read.exitCode);
    }
    out = read.stdout;
  } catch (error) {
    if (error instanceof OutputOverflow) {
      return { repo: "large", limit: error.limit };
    }
    throw error;
  }
  const generated = await generatedOf(shell, root, base);
  return {
    repo: true,
    base,
    against,
    files: filesOf(out).map((file) =>
      generated.has(file.path) ? { ...file, generated: true } : file
    ),
  };
}

/** `CONTROL_FOLDER_CHANGED`: whether folder `dir` holds anything its base does not; null where git could not say. */
export async function folderChanged(dir: string): Promise<boolean | null> {
  const git = await gitIn(dir);
  const range = await rangeOf(git);
  if (!range.ok) {
    return range.exitCode === GIT_NOT_A_REPO ? false : null;
  }
  const tracked = await git(
    `diff --quiet --no-ext-diff --no-relative ${shellQuote(range.base)} --`
  );
  if (tracked.exitCode === 1) {
    return true;
  }
  const { exitCode, untracked } = await innerRepos(git);
  if (tracked.exitCode !== 0 || exitCode !== 0) {
    return null;
  }
  return (
    untracked.length > 0 ||
    (await mocksChanged(await shellIn(dir), range.root)).length > 0
  );
}

/** `CONTROL_FOLDER_FILES`: the files folder `dir` changed against its base, by path. */
export async function folderFiles(dir: string): Promise<FolderFiles> {
  const git = await gitIn(dir);
  const range = await rangeOf(git);
  if (!range.ok) {
    return range.exitCode === GIT_NOT_A_REPO
      ? { repo: false }
      : { repo: "unread", exitCode: range.exitCode };
  }
  const tracked = await git(
    `diff --name-only -z --no-ext-diff --no-relative ${shellQuote(range.base)} --`
  );
  const { exitCode, untracked } = await innerRepos(git);
  if (tracked.exitCode !== 0 || exitCode !== 0) {
    return { repo: "unread", exitCode: tracked.exitCode || exitCode };
  }
  // As it is written: a workspace's git rewrites the address it fetches from, so its clone would read as another repository than a checkout of the same one.
  const origin = await git("config --get remote.origin.url");
  return {
    repo: true,
    root: range.root,
    origin: origin.exitCode === 0 ? origin.stdout.trim() || null : null,
    files: [
      ...fields(tracked.stdout),
      ...untracked,
      ...(await mocksChanged(await shellIn(dir), range.root)),
    ],
  };
}

/** How many folders are read at once: each is a few short runs of git. Ours. */
const FOLDERS_AT_ONCE = 6;

/** A folder in no repository holds no work a branch could land. */
const NO_WORK: FolderWork = {
  commits: [],
  dirty: { at: null, files: [] },
  origin: null,
};

/** `CONTROL_FOLDER_WORK`: what each of `dirs` holds of `files` that its base does not. */
export const folderWork = (
  dirs: readonly string[],
  files: readonly string[]
): Promise<FolderWorkRead[]> =>
  runPromise(
    Effect.forEach(
      dirs,
      (dir) =>
        fromPromise(async (): Promise<FolderWorkRead> => {
          const git = await gitIn(dir);
          const range = await rangeOf(git);
          if (!range.ok) {
            const none = range.exitCode === GIT_NOT_A_REPO;
            return { dir, work: none ? NO_WORK : null };
          }
          const { against, root } = range;
          const work = await folderWorkOf(
            async (args) => {
              const ran = await git(args.map(shellQuote).join(" "));
              if (ran.exitCode !== 0) {
                throw new Error(`git ${args[0]} exited ${ran.exitCode}`);
              }
              return ran.stdout;
            },
            { against, files, root }
          );
          return { dir, work };
          // A folder that is gone, or that git can't read: said as unread.
        }).pipe(Effect.orElseSucceed(() => ({ dir, work: null }))),
      { concurrency: FOLDERS_AT_ONCE }
    )
  );

/** `CONTROL_FOLDER_FILE_SIDES`: file `path`'s text at `base` (as `from` where it was renamed) and in the working tree. */
export async function folderFileSides(
  dir: string,
  base: string,
  path: string,
  from: string | null
): Promise<FolderFileSides> {
  const git = await gitIn(dir);
  const top = await git("rev-parse --show-toplevel");
  if (top.exitCode !== 0) {
    throw new Error(`git rev-parse --show-toplevel exited ${top.exitCode}`);
  }
  const root = top.stdout.trim();
  // A mock file's other side is in the history of theirs.
  const at = path.includes(`${UI_MOCKS_DIR}/`)
    ? ((await uiMocksHere(root))?.base ?? base)
    : base;
  const shown = await git(`show ${shellQuote(`${at}:${from ?? path}`)}`);
  const before = shown.exitCode === 0 ? shown.stdout : "";
  const after = await bytesAt(join(root, path));
  if (after && isBinary(after)) {
    return { binary: true };
  }
  if (before.includes("\0")) {
    return { binary: true };
  }
  return { binary: false, before, after: after?.toString("utf8") ?? "" };
}
