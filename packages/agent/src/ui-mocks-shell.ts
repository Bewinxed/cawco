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
 */
import { shellQuote } from "@cawco/core/shell-quote";
import {
  CODE_COMMIT,
  SNAPSHOT_OF,
  UI_MOCKS_AUTHOR,
  UI_MOCKS_DIR,
} from "@cawco/core/ui-mocks";

/** `git merge-tree --write-tree`, a merge that needs no working tree, came with git 2.38 (Documentation/RelNotes/2.38.0). */
export const MERGES_FROM = [2, 38] as const;

/** What the script exits with when a file it was about to write changed since it was read: run again, it reads it. */
export const WRITTEN_MEANWHILE = 3;

/** The ref that names what tree `id`'s folders last stood at. */
export const atRef = (id: string): string => `refs/cawco/ui-mocks/at/${id}`;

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
  `trailer() { m log -1 --format="%(trailers:key=$1,valueonly)" "$2" | head -n 1; }`,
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
  "snapshot() {",
  '  : > "$d/held"; : > "$d/files"; : > "$d/gone"',
  `  if [ -n "$at" ]; then m ls-tree -r --name-only "$at" | sed -n 's#^\\(\\(.*/\\)\\{0,1\\}${UI_MOCKS_DIR.replaceAll(".", "\\.")}\\)/.*$#\\1#p' | sort -u > "$d/held"; fi`,
  `  { for f in "$@"; do printf '%s\\n' "$f"; done; cat "$d/held"; } | sort -u > "$d/folders"`,
  "  while IFS= read -r f; do",
  '    if [ -e "$f" ]; then',
  '      if grep -qxF -- "$f" "$d/held" || [ -z "$(git --literal-pathspecs ls-files -- "$f" | head -n 1)" ]; then',
  '        git --literal-pathspecs ls-files -z --others -- "$f" >> "$d/files"',
  "      fi",
  `    elif r=\${f%${UI_MOCKS_DIR}}; [ -z "$r" ] || [ -n "$(git --literal-pathspecs ls-files -- "$r" | head -n 1)" ]; then`,
  `      printf '%s\\n' "$f" >> "$d/gone"`,
  "    fi",
  '  done < "$d/folders"',
  '  rm -f "$index"; m read-tree --empty',
  '  if [ -s "$d/files" ]; then w -c advice.addEmbeddedRepo=false --literal-pathspecs add --force --pathspec-from-file="$d/files" --pathspec-file-nul; fi',
  `  if m ls-files --stage | grep -q '^160000 '; then echo "a git repository is inside the folder of mock files" >&2; exit 1; fi`,
  '  while IFS= read -r f; do m ls-tree -r -z "$at" -- "$f/" | m update-index -z --index-info; done < "$d/gone"',
  "  tree=$(m write-tree)",
  '  while IFS= read -r f; do m --literal-pathspecs ls-files -z -- "$f" | w checkout-index --quiet --force -z --stdin; done < "$d/gone"',
  '  if [ "$tree" = "$(tree_of "$at")" ]; then',
  `    if [ -z "$at" ] || [ -z "$(trailer ${SNAPSHOT_OF} "$at")" ] || [ "$(trailer ${CODE_COMMIT} "$at")" = "$head" ]; then return 0; fi`,
  "  fi",
  '  commit "$tree" "The mock files as they stood" $at',
  '  stand_at "$made"',
  "}",
];

/** `find_line <tip> <commit>`: the newest commit from `tip` down its first parents whose code commit is `commit` or an ancestor of it. A line that can't be read ends the run: read as one that matches nothing, a landing would replace it. */
const FIND = [
  "find_line() {",
  '  if [ -z "$1" ]; then return 0; fi',
  `  git log --first-parent --format='%H %(trailers:key=${CODE_COMMIT},valueonly,separator=%x20)' "$1" > "$d/line" || exit 1`,
  "  while read -r c on; do",
  '    if [ -n "$on" ] && git merge-base --is-ancestor "$on" "$2" 2>/dev/null; then echo "$c"; break; fi',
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
  `  m diff-tree -r -z --diff-filter=A --name-only "$old" "$new" | perl -0ne 'chomp; if (-e $_ || -l $_) { print STDERR "$_ was written meanwhile\n"; exit 1 }' || exit ${WRITTEN_MEANWHILE}`,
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
 */
const MERGE = [
  "merge() {",
  `  if [ -z "$at" ] || [ -z "$(trailer ${SNAPSHOT_OF} "$at")" ]; then given "$1"; return 0; fi`,
  '  made=$at; if [ -z "$1" ]; then return 0; fi',
  '  if m merge-base --is-ancestor "$1" "$at"; then return 0; fi',
  '  if m merge-base --is-ancestor "$at" "$1"; then given "$1"; return 0; fi',
  `  m update-ref refs/heads/${LANDED} "$1"; m update-ref refs/heads/${YOURS} "$at"`,
  `  if m merge-tree --write-tree --name-only --allow-unrelated-histories ${LANDED} ${YOURS} > "$d/merged"; then met=; else met=$?; fi`,
  '  if [ -n "$met" ] && [ "$met" != 1 ]; then exit 1; fi',
  '  commit "$(head -n 1 "$d/merged")" "The mock files, with what landed since" "$at" "$1"',
  '  if [ -z "$met" ]; then if [ -n "$put" ]; then place "$made"; stand_at "$made"; fi; return 0; fi',
  `  git update-ref "$landed_ref" "$1"; git update-ref "$yours_ref" "$at"`,
  '  place "$made"; stand_at "$made"',
  // The files up to the empty line, then git's words on each.
  `  sed -e 1d -e '/^$/,$d' "$d/merged" > "$d/files"; sed -e '1,/^$/d' "$d/merged" > "$d/said"`,
  "  conflict=1",
  "}",
  // A conflict still open: the files whose two versions stand in them yet.
  "unsettled() {",
  '  if ! git rev-parse --quiet --verify "$landed_ref" >/dev/null; then return 0; fi',
  '  : > "$d/files"',
  `  { m grep -l -I -e '^<<<<<<< ${LANDED}$' "$at" || :; } | sed "s/^$at://" | while IFS= read -r f; do`,
  `    if m cat-file blob "$at:$f" | grep -q '^>>>>>>> ${YOURS}$'; then printf '%s\\n' "$f" >> "$d/files"; fi`,
  "  done",
  `  if [ -s "$d/files" ]; then conflict=1; sed 's/$/ still holds both versions/' "$d/files" > "$d/said"; return 0; fi`,
  `  git update-ref -d "$landed_ref"; git update-ref -d "$yours_ref"`,
  "}",
];

/** The lines {@link readOutcome} reads: what the tree stands at, the outcome, the line's commit and whether it changes it, then a conflict's files and words. */
const SAY = [
  "say() {",
  "  own=",
  `  if [ -n "$made" ] && [ -n "$(trailer ${SNAPSHOT_OF} "$made")" ] && { [ -n "$alone" ] || [ "$(tree_of "$made")" != "$(tree_of "$line")" ]; }; then own=1; fi`,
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
          ? `line=${word(run.snapshot)}`
          : `line=$(find_line ${word(run.snapshot)} ${word(run.commit)})`,
        `if [ -z "$line" ]; then line=$(find_line "$tip" ${word(run.commit)}); fi`,
        "put=1",
        'merge "$line"',
      ];
    case "merge":
      return [
        `snapshot ${folders}`,
        "unsettled",
        `line=$(find_line "$tip" ${word(run.onto)})`,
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
    `at_ref=${shellQuote(atRef(run.id))}`,
    `landed_ref=${shellQuote(sideRef("landed", run.id))}`,
    `yours_ref=${shellQuote(sideRef("yours", run.id))}`,
    ...PRELUDE,
    'at=$(git rev-parse --quiet --verify "$at_ref" || :)',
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
