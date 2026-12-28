/**
 * What a tree says of its mock files (ui-mocks.ts), which its git ignores:
 * the record of what it was given, and what stands there now, read by one
 * command wherever a tree's files may be read ({@link UI_MOCKS_LOOK}: the
 * hub's in a workspace or a checkout, the agent's for a session's changes
 * and a closing clone, a check's in its own). What differs is what the tree
 * changed ({@link mockChanges}): nothing else keeps it.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { UI_MOCKS_DIR } from "./ui-mocks";

/** The record, from the tree's top. */
export const UI_MOCKS_RECORD = ".cawco/ui-mocks.json";

/** What a tree with story files has its git pass over: a line each in its `info/exclude`. */
export const UI_MOCKS_EXCLUDED = [
  `**/${UI_MOCKS_DIR}/`,
  `/${UI_MOCKS_RECORD}`,
  "/.rgignore",
];
/** What its `.rgignore` says, where it has none: git's status passes the files over, and a search (ripgrep, which the harnesses' run) finds them all the same. */
export const UI_MOCKS_SEARCHED = `# CawCo: a search finds the story files, which git passes over.\n!.cawco/\n**/.cawco/*\n!**/${UI_MOCKS_DIR}/\n`;

/** Git's name for a file of `bytes` (`git hash-object`), as `like` is one: by SHA-1, or by SHA-256 in a repository that names by it. */
export const gitNameOf = (bytes: Uint8Array, like = ""): string =>
  createHash(like.length === SHA256_NAME ? "sha256" : "sha1")
    .update(`blob ${bytes.byteLength}\0`)
    .update(bytes)
    .digest("hex");
const SHA256_NAME = 64;

/** `name` as every spelling of it reads that a Mac's disk takes for one. */
const folded = (name: string): string =>
  name.normalize("NFD").toUpperCase().toLowerCase().normalize("NFD");

/**
 * THE ONE RULE of what is written in a tree, or taken out of it, as a story
 * file, wherever its path came from: the record itself, or a path under a
 * folder of them, with nothing of git's or an install's on the way.
 */
export const isStoryPath = (path: string): boolean => {
  const parts = path.split("/");
  const isPlain = parts.every(
    (part) =>
      part !== "" &&
      part !== "." &&
      part !== ".." &&
      !["node_modules", ".git"].includes(folded(part))
  );
  return (
    path === UI_MOCKS_RECORD ||
    (isPlain && `/${path}`.includes(`/${UI_MOCKS_DIR}/`))
  );
};

const RecordSchema = z.object({
  /** The commit of the base branch its code stood on as it was given them ({@link UI_MOCKS_BASE}). Absent from one given in the middle of a rebase or a merge, or by a hub from before it was kept. */
  base: z.string().optional(),
  /** The commit of its project's folder on the hub it was given its files from. */
  commit: z.string(),
  /** Each file it was given, from its top, by git's name for its content (`git hash-object`). */
  files: z.record(z.string(), z.string()),
  /** What a report has to say of a file since two changes of it met (core words/ui-mocks.ts `overOther`, `overDeletion`), kept while another file's overlap waits for its session. */
  notes: z.record(z.string(), z.string()).optional(),
});
export type UiMocksRecord = z.infer<typeof RecordSchema>;

/** A tree's mock files as {@link UI_MOCKS_LOOK} found them. */
export interface UiMocksLook {
  /** The commit of the base branch its code stands on ({@link UI_MOCKS_BASE}); empty while a move of it is stopped halfway, or where nothing says. */
  base: string;
  /** Each file there now, from its top, by git's name for its content. */
  files: ReadonlyMap<string, string>;
  /** Its `origin`, as its config has it; empty for none. */
  origin: string;
  /** Null for a tree none were given to, or whose record does not read. */
  record: UiMocksRecord | null;
  /** Its toolchain roots, from its top, that itself empty. */
  roots: readonly string[];
  top: string;
}

/** The configs a toolchain root is known by (agent stage.ts `toolchainAt`). */
const CONFIGS = ["vite", "astro", "nuxt"]
  .map((tool) => `':(top,glob)**/${tool}.config.*'`)
  .join(" ");

/** The shell that prints the ref a tree's code lands on: its remote's default branch, else its own branch's upstream. */
export const BASE_REF =
  'git symbolic-ref -q refs/remotes/origin/HEAD || git rev-parse -q --verify --symbolic-full-name "@{upstream}" 2>/dev/null';

/**
 * The shell that prints the newest commit of its base branch a tree's code
 * has, in a subshell: another one than its record names ({@link
 * UiMocksRecord}) says the code moved since it was given its mock files.
 * It fails, printing nothing, while a rebase or a merge is stopped halfway:
 * what stands there is neither the code before nor the code after.
 */
const UI_MOCKS_BASE = `(dir=$(git rev-parse --absolute-git-dir) && [ ! -e "$dir/rebase-merge" ] && [ ! -e "$dir/rebase-apply" ] && [ ! -e "$dir/MERGE_HEAD" ] && onto=$(${BASE_REF}) && git merge-base HEAD "$onto" 2>/dev/null)`;

/** The shell that says, by its status, whether the tree it runs at the top of has a record and its code moved since; a tree of no record is asked nothing. */
export const UI_MOCKS_MOVED = `[ -f ${UI_MOCKS_RECORD} ] && base=$${UI_MOCKS_BASE} && ! grep -q "\\"base\\": *\\"$base\\"" ${UI_MOCKS_RECORD}`;

/**
 * The shell that prints a tree's mock files, read by {@link readLook}; it
 * prints nothing outside a repository. Git lists what it does not track with
 * a folder it tracks nothing of as one line, so no installed package is
 * walked; of a mock folder it is asked for every file, a file the project's
 * git tracks being the code's. One that can't be read fails it whole: a
 * tree nobody could read is never one with no mock files.
 */
export const UI_MOCKS_LOOK = [
  "(top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0",
  'cd "$top" || exit',
  "others=$(git -c core.quotePath=false ls-files --others --directory) || exit",
  `printf '%s\\0' "$top" "$(git config --get remote.origin.url)" "$${UI_MOCKS_BASE}"`,
  `if [ -f ${UI_MOCKS_RECORD} ]; then cat ${UI_MOCKS_RECORD} || exit; fi; printf '\\0'`,
  `git ls-files -z -- ${CONFIGS} || exit; printf '\\0'`,
  "set -f; set --; IFS='\n'",
  `for dir in $(printf '%s\\n' "$others" | sed -n 's|^\\(\\(.*/\\)\\{0,1\\}\\)\\.cawco/.*|\\1${UI_MOCKS_DIR}|p' | sort -u); do if [ -d "$dir" ] && [ ! -L "$dir" ]; then set -- "$@" "$dir"; fi; done`,
  "[ $# -gt 0 ] || { printf '\\0'; exit 0; }",
  // A link or a socket has no content of its own to name, and a dead link none at all.
  'odd=$(find "$@" ! -type f ! -type d | head -n 1); if [ -n "$odd" ]; then echo "$odd is no plain file: write the file itself there, or take it out" >&2; exit 1; fi',
  "git --literal-pathspecs ls-files -z --others -- \"$@\" || exit; printf '\\0'",
  'git --literal-pathspecs ls-files --others -- "$@" | git hash-object --no-filters --stdin-paths)',
].join("\n");

const recordOf = (text: string): UiMocksRecord | null => {
  try {
    return RecordSchema.parse(JSON.parse(text));
  } catch {
    // Someone's own words, or half a file: what stands there is then all new.
    return null;
  }
};

/** What {@link UI_MOCKS_LOOK} printed; undefined for a folder in no repository. */
export const readLook = (printed: string): UiMocksLook | undefined => {
  if (!printed) {
    return;
  }
  const [top = "", origin = "", base = "", record = "", ...rest] =
    printed.split("\0");
  const configs = rest.slice(0, rest.indexOf(""));
  const listed = rest.slice(configs.length + 1);
  const names = listed.slice(0, listed.indexOf(""));
  const hashes = (listed[names.length + 1] ?? "").split("\n").filter(Boolean);
  if (hashes.length !== names.length) {
    throw new Error(
      `git named ${names.length} mock files in ${top} and read ${hashes.length}`
    );
  }
  return {
    base,
    files: new Map(names.map((name, at) => [name, hashes[at] ?? ""])),
    origin,
    record: recordOf(record),
    roots: [
      ...new Set(
        configs.map((path) => path.slice(0, Math.max(path.lastIndexOf("/"), 0)))
      ),
    ],
    top,
  };
};

/** One mock file a tree changed: git's name for what it was given there and for what stands there now, null for none. */
export interface MockChange {
  now: string | null;
  path: string;
  was: string | null;
}

/** The toolchain root's folder of them that mock file `path` is in. */
const folderOf = (path: string): string =>
  path.slice(0, path.indexOf(`${UI_MOCKS_DIR}/`));

/**
 * What the tree changed of its mock files since it was given them, in order.
 * A folder of them gone whole is one a clean took, `git clean -fdx`'s, and
 * no word that each file in it should go: the tree is given it again.
 */
export const mockChanges = ({
  files,
  record,
}: Pick<UiMocksLook, "files" | "record">): MockChange[] => {
  const given = record?.files ?? {};
  const standing = new Set([...files.keys()].map(folderOf));
  const changed = [...files].flatMap(([path, now]): MockChange[] => {
    const was = given[path] ?? null;
    return was === now ? [] : [{ now, path, was }];
  });
  const gone = Object.entries(given).flatMap(([path, was]): MockChange[] =>
    files.has(path) || !standing.has(folderOf(path))
      ? []
      : [{ now: null, path, was }]
  );
  return [...changed, ...gone].sort((a, b) => (a.path < b.path ? -1 : 1));
};

/** Changes as a list names them, a letter before each as git's `--name-status` has it. */
export const mockChangeLines = (changes: readonly MockChange[]): string[] =>
  changes.map(({ now, path, was }) => {
    const changed = now === null ? "D" : "M";
    return `${was === null ? "A" : changed} ${path}`;
  });
