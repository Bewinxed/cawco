/**
 * The git a tree's mock files are read, merged and written with (ui-mocks.ts),
 * as one shell text run in the tree: inside the workspace's boundary while
 * that can write it, on this host once nothing can.
 *
 * Nothing here is in the project's own git: not its index, its branches, its
 * status or its attributes. Every step runs in a git directory made for the
 * run, which borrows the repository's object store and holds an index and
 * attributes of its own (`info/attributes` outranks every other,
 * gitattributes(5)): a file is kept byte for byte, whatever filter, line
 * ending or merge driver the project's `.gitattributes` gives its kind. A
 * large-file filter would otherwise keep a pointer here and leave the file's
 * bytes behind. What lasts is a commit per snapshot in the repository's
 * store, named by refs of the tree's own under `refs/cawco/ui-mocks/`, which
 * no branch, push, status or stash reads:
 *
 * - `at/<id>`: the mock commit the tree's folders last stood at;
 * - `landed/<id>` and `yours/<id>`: the two sides of a conflict still open.
 *
 * git writes the tree by `read-tree -m -u`, its own two-way checkout: only
 * the files that differ, none that changed since it was read, and those a
 * change dropped taken away.
 *
 * A read git fails ends the run. Taken for an empty answer, it would say
 * that files are gone, that a tree has no change of its own, or that a line
 * matches nothing, and each of those loses work. So no read stands at the
 * head of a pipe or inside a test, where the shell passes over its exit:
 * each is an assignment or a file, and one that may answer no says by which
 * exit ({@link PRELUDE} `asked`).
 */
import { shellQuote } from "@cawco/core/shell-quote";
import {
  CODE_COMMIT,
  SNAPSHOT_OF,
  UI_MOCKS_AUTHOR,
  UI_MOCKS_DIR,
} from "@cawco/core/ui-mocks";
import { uiMocksAtRef } from "@cawco/core/ui-mocks-tree";

/** `git merge-tree --write-tree`, a merge that needs no working tree, came with git 2.38 (Documentation/RelNotes/2.38.0). */
export const MERGES_FROM = [2, 38] as const;

/** What the script exits with when a file it was about to write changed since it was read: run again, it reads it. */
export const WRITTEN_MEANWHILE = 3;

const sideRef = (side: "landed" | "yours", id: string): string =>
  `refs/cawco/ui-mocks/${side}/${id}`;

/** The labels git writes a conflict's two sides with: the names the merge is given them by. */
const LANDED = "landed";
const YOURS = "yours";

/** What one run is asked. */
export type UiMocksRun = {
  /** The folders that hold mock files, from the tree's root. */
  folders: readonly string[];
  id: string;
} & (
  | {
      /** The tree given the files of `commit`: a snapshot (`again`, whole; else its newest for the commit), else the line's. */
      does: "check out";
      again: boolean;
      commit: string;
      snapshot: string | null;
      tip: string | null;
    }
  | {
      /** Snapshotted, then merged with the line's for `onto`; not placed, the outcome is a commit the tree does not stand at. */
      does: "merge";
      onto: string;
      place: boolean;
      tip: string | null;
    }
  | { does: "snapshot" }
);

/** What one run did ({@link readOutcome}). */
export interface UiMocksOutcome {
  /** The mock commit the tree stands at; null for one with no mock files. */
  at: string | null;
  /** The commit of the outcome: `at`, or a merge the tree was not given. */
  commit: string | null;
  /** Set when two changes met: the files, and git's words. */
  conflict: { files: string[]; said: string } | null;
  /** The line's commit it was merged with. */
  line: string | null;
  /** Whether `commit` holds a change of the tree's own: one the line's commit does not, or, read against no line, any snapshot. */
  own: boolean;
}

const PRELUDE = [
  "set -e",
  // Where the run works: gone with it, whatever ends it.
  `d=$(mktemp -d "\${TMPDIR:-/tmp}/cawco-ui-mocks.XXXXXX")`,
  "trap 'rm -rf \"$d\"' EXIT",
  "top=$(pwd)",
  "objects=$(git rev-parse --path-format=absolute --git-path objects)",
  'git init --quiet --bare --template= --object-format="$(git rev-parse --show-object-format)" "$d/git"',
  'mkdir -p "$d/git/info"',
  `echo '* -text -eol -ident -filter -working-tree-encoding' > "$d/git/info/attributes"`,
  'index="$d/index"',
  ...Object.entries(UI_MOCKS_AUTHOR).map(
    ([name, value]) => `export ${name}=${shellQuote(value)}`
  ),
  // `m`, git on the mock commits; `w`, on them and the tree's files.
  'm() ( export GIT_DIR="$d/git" GIT_OBJECT_DIRECTORY="$objects" GIT_INDEX_FILE="$index"; git -c core.autocrlf=false -c core.quotePath=false "$@" )',
  'w() ( export GIT_WORK_TREE="$top"; m "$@" )',
  "none=$(m hash-object -t tree /dev/null)",
  "head=$(git rev-parse --verify HEAD)",
  // `asked <git command>`: its exit in `$no`, 0 or 1, git's yes and no; any other ends the run.
  'asked() { no=0; "$@" || no=$?; if [ "$no" -gt 1 ]; then exit "$no"; fi; }',
  // `$own` and `$on`: whose snapshot commit `$1` is, none for a line's own, and the code commit it stands on.
  `read_commit() { own=$(m log -1 --format='%(trailers:key=${SNAPSHOT_OF},valueonly,separator=%x20)' "$1"); on=$(m log -1 --format='%(trailers:key=${CODE_COMMIT},valueonly,separator=%x20)' "$1"); }`,
  `tree_of() { if [ -n "$1" ]; then m rev-parse "$1^{tree}"; else echo "$none"; fi; }`,
];

/** `commit <tree> <subject> <parent>…`: a snapshot of this tree on the commit it is on, named in `$made`. */
const COMMIT = [
  "commit() {",
  "  t=$1; s=$2; shift 2; p=",
  `  for one in "$@"; do p="$p -p $one"; done`,
  `  made=$(printf '%s\\n\\n${CODE_COMMIT}: %s\\n${SNAPSHOT_OF}: %s\\n' "$s" "$head" "$id" | m commit-tree "$t" $p)`,
  "}",
  'stand_at() { git update-ref "$at_ref" "$1" "$at"; at=$1; }',
];

/**
 * The folders as they stand, committed when they or the commit they stand on
 * are not what `$at` says. A folder gone whole (`git clean -fdx` takes every
 * ignored one) was not emptied by its author: while its toolchain root is
 * still the project's, its files are kept and put back. A folder the
 * project's git tracks files in is the project's own, and passed over; of
 * one that was here before, only the files added to the code are the code's
 * from then on, and the rest stay. A repository inside one ends the run: git
 * would keep its name and none of its files.
 */
const SNAPSHOT = [
  // `tracked <path>`: whether the project's git tracks anything there, in `$is`.
  'tracked() { git --literal-pathspecs ls-files -- "$1" > "$d/is"; is=; if [ -s "$d/is" ]; then is=1; fi; }',
  "snapshot() {",
  '  : > "$d/had"; : > "$d/files"; : > "$d/gone"; : > "$d/kept"',
  '  if [ -n "$at" ]; then m ls-tree -r --name-only "$at" > "$d/had"; fi',
  `  sed -n 's#^\\(\\(.*/\\)\\{0,1\\}${UI_MOCKS_DIR.replaceAll(".", "\\.")}\\)/.*$#\\1#p' "$d/had" | sort -u > "$d/held"`,
  `  { for f in "$@"; do printf '%s\\n' "$f"; done; cat "$d/held"; } | sort -u > "$d/folders"`,
  "  while IFS= read -r f; do",
  '    if [ -e "$f" ]; then',
  '      tracked "$f"',
  '      if [ -z "$is" ] || grep -qxF -- "$f" "$d/held"; then',
  '        git --literal-pathspecs ls-files -z --others -- "$f" >> "$d/files"',
  "      fi",
  "    else",
  // Its toolchain root, the repository's own or one it tracks files in.
  `      r=\${f%${UI_MOCKS_DIR}}; is=1; if [ -n "$r" ]; then tracked "$r"; fi`,
  `      if [ -n "$is" ]; then printf '%s\\n' "$f" >> "$d/gone"; m ls-tree -r -z "$at" -- "$f/" >> "$d/kept"; fi`,
  "    fi",
  '  done < "$d/folders"',
  '  rm -f "$index"; m read-tree --empty',
  '  if [ -s "$d/files" ]; then w -c advice.addEmbeddedRepo=false --literal-pathspecs add --force --pathspec-from-file="$d/files" --pathspec-file-nul; fi',
  '  m ls-files --stage > "$d/staged"',
  `  if grep -q '^160000 ' "$d/staged"; then echo "a git repository is inside the folder of mock files" >&2; exit 1; fi`,
  '  m update-index -z --index-info < "$d/kept"',
  "  tree=$(m write-tree)",
  "  while IFS= read -r f; do",
  '    m --literal-pathspecs ls-files -z -- "$f" > "$d/back"; w checkout-index --quiet --force -z --stdin < "$d/back"',
  '  done < "$d/gone"',
  '  had=$(tree_of "$at"); own=; on=; if [ -n "$at" ]; then read_commit "$at"; fi',
  '  if [ "$tree" = "$had" ] && { [ -z "$own" ] || [ "$on" = "$head" ]; }; then return 0; fi',
  '  commit "$tree" "The mock files as they stood" $at',
  '  stand_at "$made"; own=$id; on=$head',
  "}",
];

/**
 * `find_line <tip> <commit>`: in `$found`, the newest commit from `tip` down
 * its first parents whose code commit is `commit` or an ancestor of it. A
 * code commit this repository does not have is no ancestor of one it has.
 */
const FIND = [
  "find_line() {",
  '  found=; if [ -z "$1" ]; then return 0; fi',
  `  m log --first-parent --format='%H %(trailers:key=${CODE_COMMIT},valueonly,separator=%x20)' "$1" > "$d/line"`,
  "  while read -r c code; do",
  '    if [ -z "$code" ]; then continue; fi',
  '    asked git cat-file -e "$code"; if [ "$no" = 1 ]; then continue; fi',
  '    asked git merge-base --is-ancestor "$code" "$2"',
  '    if [ "$no" = 0 ]; then found=$c; break; fi',
  '  done < "$d/line"',
  "}",
];

/**
 * `place <commit or nothing>`: the tree's files, which are `$at`'s, made that
 * commit's. A file the project's git tracks is the code's to write, whatever
 * either commit has at its path (`less`).
 */
const PLACE = [
  "less() {",
  `  git ls-files -z -- ':(glob)**/${UI_MOCKS_DIR}/**' > "$d/tracked"`,
  '  rm -f "$index"; m read-tree "$1"; w update-index --force-remove -z --stdin < "$d/tracked"; m write-tree',
  "}",
  "place() {",
  '  old=$(tree_of "$at"); new=$(tree_of "$1")',
  '  if [ "$old" = "$new" ]; then return 0; fi',
  '  old=$(less "$old"); new=$(less "$new")',
  '  rm -f "$index"; m read-tree "$old"; w update-index -q --refresh || :',
  // git takes an ignored file in the way for one nobody misses.
  '  m diff-tree -r -z --diff-filter=A --name-only "$old" "$new" > "$d/new"',
  `  perl -0ne 'chomp; if (-e $_ || -l $_) { print STDERR "$_ was written meanwhile\n"; exit 1 }' "$d/new" || exit ${WRITTEN_MEANWHILE}`,
  `  w read-tree -m -u "$old" "$new" || exit ${WRITTEN_MEANWHILE}`,
  "}",
];

/**
 * `given <line's commit>`: a tree with no change of its own takes the line's
 * files, older or newer, and none at a commit from before the line's first.
 * With no line known, it keeps what it has.
 */
const GIVEN = [
  "given() {",
  '  made=$1; if [ -z "$put" ]; then return 0; fi',
  '  if [ -n "$1" ]; then place "$1"; stand_at "$1"; return 0; fi',
  '  if [ -n "$at" ] && [ -n "$tip" ]; then place ""; git update-ref -d "$at_ref" "$at"; at=; fi',
  "}",
];

/**
 * `merge <line's commit>`: `$at` merged with it, by the history both have,
 * or given it ({@link GIVEN}). The outcome is in `$made`, committed on both;
 * two changes to the same lines are placed with both in the file, committed
 * too, so neither side is ever only there.
 *
 * A tree that stands on a commit no line has shares no history with one: a
 * workspace that was open when its project's mock files left git, whose own
 * were recorded so as they stood there (scripts/codemods/story-files-out.ts
 * `--carry`). What it stands on is what both came from, and the two are
 * merged from it (`onto_base`).
 */
const MERGE = [
  // `$theirs` and `$ours`, the two sides to merge: as they are, or each again on the one commit both came from.
  "onto_base() {",
  '  theirs=$1; ours=$at; asked m merge-base "$1" "$at" > "$d/base"; if [ "$no" = 0 ]; then return 0; fi',
  `  b=$(m log -1 --format=%H --invert-grep --grep='^${SNAPSHOT_OF}: ' "$at"); if [ -z "$b" ]; then return 0; fi`,
  '  theirs=$(m commit-tree "$1^{tree}" -p "$b" -m "$1, from $b"); ours=$(m commit-tree "$at^{tree}" -p "$b" -m "$at, from $b")',
  "}",
  "merge() {",
  // `$own` as {@link SNAPSHOT} left it.
  '  if [ -z "$own" ]; then given "$1"; return 0; fi',
  '  made=$at; if [ -z "$1" ]; then return 0; fi',
  '  asked m merge-base --is-ancestor "$1" "$at"; if [ "$no" = 0 ]; then return 0; fi',
  '  asked m merge-base --is-ancestor "$at" "$1"; if [ "$no" = 0 ]; then given "$1"; return 0; fi',
  `  onto_base "$1"; m update-ref refs/heads/${LANDED} "$theirs"; m update-ref refs/heads/${YOURS} "$ours"`,
  // Its exit is 1 for two changes that met.
  `  asked m merge-tree --write-tree --name-only --allow-unrelated-histories ${LANDED} ${YOURS} > "$d/merged"; met=$no`,
  '  commit "$(head -n 1 "$d/merged")" "The mock files, with what landed since" "$at" "$1"',
  '  if [ "$met" = 0 ]; then if [ -n "$put" ]; then place "$made"; stand_at "$made"; fi; return 0; fi',
  `  git update-ref "$landed_ref" "$1"; git update-ref "$yours_ref" "$at"`,
  '  place "$made"; stand_at "$made"',
  // The files up to the empty line, then git's words on each.
  `  sed -e 1d -e '/^$/,$d' "$d/merged" > "$d/files"; sed -e '1,/^$/d' "$d/merged" > "$d/said"`,
  "  conflict=1",
  "}",
  // A conflict still open: the files whose two versions stand in them yet.
  "unsettled() {",
  '  asked git show-ref --quiet --verify "$landed_ref"; if [ "$no" = 1 ]; then return 0; fi',
  '  : > "$d/files"',
  `  asked m grep -l -I -e '^<<<<<<< ${LANDED}$' "$at" > "$d/marked"`,
  `  sed "s/^$at://" "$d/marked" > "$d/names"`,
  "  while IFS= read -r f; do",
  `    m cat-file blob "$at:$f" > "$d/blob"; if grep -q '^>>>>>>> ${YOURS}$' "$d/blob"; then printf '%s\\n' "$f" >> "$d/files"; fi`,
  '  done < "$d/names"',
  `  if [ -s "$d/files" ]; then conflict=1; sed 's/$/ still holds both versions/' "$d/files" > "$d/said"; return 0; fi`,
  `  git update-ref -d "$landed_ref"; git update-ref -d "$yours_ref"`,
  "}",
];

/** The lines {@link readOutcome} reads: what the tree stands at, the outcome, the line's commit and whether it changes it, then a conflict's files and words. */
const SAY = [
  "say() {",
  '  own=; if [ -n "$made" ]; then read_commit "$made"; fi',
  '  was=$(tree_of "$line"); is=$(tree_of "$made")',
  '  if [ -z "$alone" ] && [ "$is" = "$was" ]; then own=; fi',
  `  printf 'at %s\\ncommit %s\\nline %s\\nown %s\\n' "$at" "$made" "$line" "$own"`,
  `  if [ -n "$conflict" ]; then sed 's/^/file /' "$d/files"; sed 's/^/said /' "$d/said"; fi`,
  "}",
];

/** What a run does, after its functions. */
const steps = (run: UiMocksRun): string[] => {
  const folders = run.folders.map(shellQuote).join(" ");
  const word = (value: string | null): string => shellQuote(value ?? "");
  switch (run.does) {
    case "check out":
      return [
        `snapshot ${folders}`,
        run.again
          ? `found=${word(run.snapshot)}`
          : `find_line ${word(run.snapshot)} ${word(run.commit)}`,
        `if [ -z "$found" ]; then find_line "$tip" ${word(run.commit)}; fi; line=$found`,
        "put=1",
        'merge "$line"',
      ];
    case "merge":
      return [
        `snapshot ${folders}`,
        "unsettled",
        `find_line "$tip" ${word(run.onto)}; line=$found`,
        `put=${run.place ? "1" : ""}`,
        'if [ -z "$conflict" ]; then merge "$line"; fi',
      ];
    case "snapshot":
      // Read against no line: a snapshot is its tree's own.
      return [`snapshot ${folders}`, "alone=1"];
  }
};

/** The shell text of `run`, after core `SAFE_GIT_SHELL`. */
export const uiMocksScript = (run: UiMocksRun): string =>
  [
    `id=${shellQuote(run.id)}`,
    `at_ref=${shellQuote(uiMocksAtRef(run.id))}`,
    `landed_ref=${shellQuote(sideRef("landed", run.id))}`,
    `yours_ref=${shellQuote(sideRef("yours", run.id))}`,
    ...PRELUDE,
    'asked git show-ref --quiet --verify "$at_ref"; at=; if [ "$no" = 0 ]; then at=$(git rev-parse --verify "$at_ref"); fi',
    `tip=${shellQuote(run.does === "snapshot" ? "" : (run.tip ?? ""))}`,
    "line=; made=; put=; conflict=; alone=",
    ...COMMIT,
    ...SNAPSHOT,
    ...FIND,
    ...PLACE,
    ...GIVEN,
    ...MERGE,
    ...SAY,
    ...steps(run),
    'if [ -z "$made" ] || [ -n "$conflict" ]; then made=$at; fi',
    "say",
  ].join("\n");

/** What a run of {@link uiMocksScript} printed, read. */
export const readOutcome = (stdout: string): UiMocksOutcome => {
  const said = new Map<string, string[]>();
  for (const line of stdout.split("\n").filter(Boolean)) {
    const at = line.indexOf(" ");
    const key = line.slice(0, at);
    said.set(key, [...(said.get(key) ?? []), line.slice(at + 1)]);
  }
  const one = (key: string): string | null => said.get(key)?.[0] || null;
  const files = said.get("file") ?? [];
  return {
    at: one("at"),
    commit: one("commit"),
    conflict:
      files.length > 0
        ? { files, said: (said.get("said") ?? []).join("\n") }
        : null,
    line: one("line"),
    own: one("own") !== null,
  };
};
