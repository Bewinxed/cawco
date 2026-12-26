/**
 * Both copies kept (tsk-587 D4, stories 49 to 51): when a merge, a rebase
 * or a landing meets one binary file changed on both sides, git's own
 * outcome is a conflict (ll-merge.c `ll_binary_merge`, "Cannot merge binary
 * files"). A custom merge driver (gitattributes(5) "Defining a custom merge
 * driver") keeps both instead, the pattern Syncthing, Nextcloud and Dropbox
 * use for a file two people changed:
 *
 * - the incoming change (`%B`, theirs) takes the path: in a rebase, and so
 *   in every landing (hub landing.ts), that is the agent's commit being
 *   replayed; in a `git merge` or `git pull`, what is merged in;
 * - the copy that stood there before it (`%A`, ours: HEAD's) is written
 *   beside it as a sibling named after whoever made it
 *   (`<name> (<suffix>)<.ext>`, words/kept-both.ts `copySuffix`, a
 *   placeholder until the copy pass names it), numbered when that name is
 *   taken. Who made it is who made the last commit on HEAD that touched the
 *   path: in a landing, as the hub's one rule says (commit-makers.ts
 *   `COMMIT_MAKER_SHELL`); where that says nothing, the session its
 *   `Agent-Logs-Url` trailer links, in either form (references.ts
 *   `SESSION_LINK_PATTERN`); else, run by a session (`CAWCO_INSTANCE_ID`),
 *   that session, when the commit is on no remote-tracking branch (its own
 *   work, not yet landed: a session's own `git merge origin/main`); else the
 *   agent its co-author line names; else the person, when its author is the
 *   repository's own git email; else the author's name ({@link KeptMaker}).
 *   In a landing that copy is the branch's, which may be another session's landed work; in a session's
 *   own merge it is the session's; in the person's `git pull`, theirs;
 * - each kept pair is appended to {@link KEPT_BOTH_LOG} in the worktree's
 *   git directory: the path, the sibling, the blob of the copy and who made
 *   it, so a step after the merge can commit the sibling exactly as it was,
 *   with no filter in between ({@link keptBothCommand}).
 *
 * Which files: the binary formats people edit outside git
 * ({@link KEEP_BOTH_PATTERNS}), named in the repository's own
 * `info/attributes` ({@link keepBothAttributes}), which outranks a
 * committed `.gitattributes` (gitattributes(5): "$GIT_DIR/info/attributes
 * … takes precedence"), so a file git-lfs tracks with `merge=lfs` is kept
 * both too. A text file is never handed to the driver: git's own three-way
 * merge stays, `-X ours` and `-X theirs` included, which no custom driver
 * honours.
 *
 * The driver is a POSIX shell line, not a CawCo command: a clone's config
 * outlives the binary that wrote it, and a path to one build would go stale
 * at the next update.
 */
import {
  AGENT_AUTHOR_PATTERN,
  CO_AUTHOR_TRAILER,
  COMMIT_MAKER_SHELL,
  NO_MAKER,
} from "./commit-makers";
import { SESSION_LINK_PATTERN, SESSION_TRAILER } from "./references";
import { shellQuote } from "./shell-quote";
import { keptBothWords } from "./words/kept-both";

/** The merge driver's name, as `merge=<name>` and `merge.<name>.driver` name it. */
const KEEP_BOTH_DRIVER = "cawco-keep-both";

/** The file in a worktree's git directory each kept pair is appended to, one tab-separated line each. */
const KEPT_BOTH_LOG = "cawco-kept-both";

/** The trailer a commit carrying a kept sibling names each pair by: `<path> -> <sibling> <- <maker>` ({@link makerLines}). */
export const KEPT_BOTH_TRAILER = "CawCo-Kept-Both";

/** Between a kept pair's two paths in {@link KEPT_BOTH_TRAILER}. */
const PAIR_ARROW = " -> ";

/** Between the sibling and who made it in {@link KEPT_BOTH_TRAILER}. */
const MAKER_ARROW = " <- ";

/**
 * The binary formats people edit outside git, as gitattributes patterns:
 * office documents, PDFs, pictures, sound and video, design files and
 * archives. Git merges none of them.
 */
const KEEP_BOTH_PATTERNS: readonly string[] = [
  "*.docx",
  "*.xlsx",
  "*.xlsm",
  "*.pptx",
  "*.doc",
  "*.xls",
  "*.ppt",
  "*.odt",
  "*.ods",
  "*.odp",
  "*.pages",
  "*.numbers",
  "*.key",
  "*.pdf",
  "*.png",
  "*.jpg",
  "*.jpeg",
  "*.gif",
  "*.webp",
  "*.heic",
  "*.tif",
  "*.tiff",
  "*.psd",
  "*.ai",
  "*.sketch",
  "*.fig",
  "*.mp3",
  "*.wav",
  "*.m4a",
  "*.flac",
  "*.mp4",
  "*.mov",
  "*.webm",
  "*.zip",
];

/** A copy suffix with the name it is made for as the shell variable `$k`, which the driver sets before it. */
const SUFFIXES = {
  person: keptBothWords.copySuffix.person,
  session: keptBothWords.copySuffix.session("$k"),
  other: keptBothWords.copySuffix.other("$k"),
};

/** What {@link keptBothWords}' suffixes may not hold: each is written into a shell line inside single quotes and double quotes, and git expands `%` in a driver. */
const SHELL_UNSAFE = /['"$%\\`\n]/u;

for (const suffix of [
  keptBothWords.copySuffix.person,
  keptBothWords.copySuffix.session("x"),
  keptBothWords.copySuffix.other("x"),
]) {
  if (SHELL_UNSAFE.test(suffix)) {
    throw new Error(
      `keptBothWords.copySuffix holds a character the merge driver's shell line cannot: ${suffix}`
    );
  }
}

/** How many characters of a session's id name it in a copy's name. */
const SESSION_CHARS = 8;

/** How many characters of an author's name a copy's name holds. */
const NAME_CHARS = 40;

/**
 * Who made the copy that stood at the path before the incoming change: a
 * CawCo session by its id, the person, or anyone else by the name their
 * commit gave (words/kept-both.ts names each copy and task by it).
 */
export type KeptMaker =
  | { instanceId: string; kind: "session" }
  | { kind: "person" }
  | { kind: "other"; name: string };

/**
 * The driver's lines that set `$m` to who made HEAD's copy of `$p` as
 * {@link KeptMaker}'s token (`session:<id>`, `person`, `author:<name>`) and
 * `$u` to the copy's suffix for it ({@link SUFFIXES}): from `$h`, the last
 * commit on HEAD that touched the path, read as the module's comment says.
 * An author's name, and an agent's, is cut to what a file name and the shell
 * line take.
 */
const makerLines = (): string[] => [
  'h=$(git log -1 --format=%H HEAD -- "$p" 2>/dev/null) || h=',
  COMMIT_MAKER_SHELL,
  "l=",
  `if [ -n "$h" ]; then l=$(commit_maker "$h") || l=; if [ -z "$l" ]; then l=$(git log -1 --format="%(trailers:key=${SESSION_TRAILER},valueonly)" "$h" | sed -nE "s,${SESSION_LINK_PATTERN}.*,\\2,p" | tail -n 1) || l=; fi; fi`,
  `if [ "$l" = ${NO_MAKER} ]; then l=; fi`,
  // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion in the driver's script, for sh to expand, not this string.
  'if [ -z "$l" ] && [ -n "${CAWCO_INSTANCE_ID:-}" ] && [ -n "$h" ] && [ -z "$(git for-each-ref --contains "$h" refs/remotes 2>/dev/null)" ]; then l=$CAWCO_INSTANCE_ID; fi',
  `g=; if [ -z "$l" ] && [ -n "$h" ]; then g=$(git log -1 --format="%(trailers:key=${CO_AUTHOR_TRAILER},valueonly)" "$h" | sed -nE "s/${AGENT_AUTHOR_PATTERN}/\\1/p" | tail -n 1) || g=; fi`,
  'me=$(git config user.email | tr "[:upper:]" "[:lower:]") || me=',
  'ae=; if [ -n "$h" ]; then ae=$(git log -1 --format=%ae "$h" | tr "[:upper:]" "[:lower:]") || ae=; fi',
  `if [ -n "$l" ]; then m=session:$l; k=$(echo "$l" | cut -c1-${SESSION_CHARS}); u="${SUFFIXES.session}"; elif [ -z "$g" ] && [ -n "$me" ] && [ "$ae" = "$me" ]; then m=person; u="${SUFFIXES.person}"; else k=; if [ -n "$h" ]; then k=$({ if [ -n "$g" ]; then echo "$g"; else git log -1 --format=%an "$h"; fi; } | tr -cd "[:alnum:] ._-" | cut -c1-${NAME_CHARS}) || k=; fi; [ -n "$k" ] || k=$(echo "$h" | cut -c1-7); m=author:$k; u="${SUFFIXES.other}"; fi`,
];

/**
 * The driver's script, run as `sh -c '<script>' <name> %O %A %B %P`: git
 * runs a driver through the shell, in the worktree's top, with `%P`
 * single-quoted (ll-merge.c `ll_ext_merge`), and reads `%A` back as the
 * result; exit 0 is a clean merge. Any step failing (`set -e`) exits
 * non-zero, which git reads as the conflict it would have had anyway. The
 * copy is checked out as its large file when it is a git-lfs pointer and
 * git-lfs can give it, else as it is. It holds no `'` (it sits inside
 * single quotes) and no `%` git expands in a driver ({@link GIT_EXPANDS}).
 */
const driverScript = (): string =>
  [
    "set -e",
    "a=$2",
    "b=$3",
    "p=$4",
    'd=$(dirname -- "$p")',
    'n=$(basename -- "$p")',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion in the driver's script, for sh to expand, not this string.
    "case $n in ?*.*) s=${n%.*}; e=.${n##*.} ;; *) s=$n; e= ;; esac",
    'if [ "$d" = . ]; then d=; else d=$d/; fi',
    ...makerLines(),
    'c="$d$s ($u)$e"',
    "i=2",
    'while [ -e "$c" ] || git cat-file -e "HEAD:$c" 2>/dev/null; do c="$d$s ($u $i)$e"; i=$((i+1)); done',
    'o=$(git hash-object -w --no-filters -- "$a")',
    'if [ -n "$d" ]; then mkdir -p -- "$d"; fi',
    'if head -c 40 -- "$a" | grep -q "^version https://git-lfs" && git lfs smudge "$c" < "$a" > "$c" 2>/dev/null; then :; else cp -- "$a" "$c"; fi',
    'cp -- "$b" "$a"',
    't=$(printf "\\t")',
    `echo "$p$t$c$t$o$t$m" >> "$(git rev-parse --git-dir)/${KEPT_BOTH_LOG}"`,
  ].join("; ");

/**
 * The placeholders git expands in a driver's command line (ll-merge.c
 * `ll_ext_merge`: `%O %A %B %L %P %S %X %Y`, and `%%`); every other `%`
 * reaches the shell as it is, which the script's own (`${n%.*}`, git
 * log's `--format`) count on.
 */
const GIT_EXPANDS = /%[OABLPSXY%]/u;

if (GIT_EXPANDS.test(driverScript())) {
  throw new Error(
    "the merge driver's script holds a placeholder git would expand in it"
  );
}

/** {@link driverScript} as git runs it, its own placeholders after it. */
const keepBothDriver = (): string =>
  `sh -c '${driverScript()}' ${KEEP_BOTH_DRIVER} %O %A %B %P`;

/** The config that defines the driver, for a repository's config or a command's environment. */
export const keepBothConfig = (): [string, string][] => [
  [`merge.${KEEP_BOTH_DRIVER}.name`, "CawCo: keep both copies"],
  [`merge.${KEEP_BOTH_DRIVER}.driver`, keepBothDriver()],
];

/** The first line of the block {@link keepBothAttributes} writes: how a repository's `info/attributes` is known to hold it. */
const KEEP_BOTH_MARK = `# ${KEEP_BOTH_DRIVER}: both copies kept when two sides change one binary file (CawCo)`;

/** The block of `info/attributes` lines that hands {@link KEEP_BOTH_PATTERNS} to the driver, ending in a newline. */
const keepBothAttributes = (): string =>
  `${[KEEP_BOTH_MARK, ...KEEP_BOTH_PATTERNS.map((pattern) => `${pattern} merge=${KEEP_BOTH_DRIVER}`)].join("\n")}\n`;

/**
 * `text` (an `info/attributes` file's, empty for none) with
 * {@link keepBothAttributes} at its end in place of every line of it there
 * already (the mark, and any line naming the driver), every other line
 * kept as it was; undefined when it holds the block as it is now.
 */
export const withKeepBothAttributes = (text: string): string | undefined => {
  const ours = (line: string) =>
    line === KEEP_BOTH_MARK || line.endsWith(` merge=${KEEP_BOTH_DRIVER}`);
  const kept = text
    .split("\n")
    .filter((line) => !ours(line))
    .join("\n")
    .trimEnd();
  const next = kept ? `${kept}\n${keepBothAttributes()}` : keepBothAttributes();
  return next === text ? undefined : next;
};

/**
 * A shell line that writes {@link keepBothAttributes} into the repository's
 * `info/attributes` (the common git directory's, which every worktree of it
 * reads) when its mark is not there yet; run before a merge CawCo makes, so
 * a clone made before the driver existed keeps both too.
 */
export const keepBothAttributesCommand = (): string => {
  const block = keepBothAttributes().replaceAll("\n", "\\n");
  return `f=$(git rev-parse --path-format=absolute --git-common-dir)/info/attributes && { grep -qxF ${shellQuote(KEEP_BOTH_MARK)} "$f" 2>/dev/null || { mkdir -p "\${f%/*}" && printf ${shellQuote(block)} >> "$f"; }; }`;
};

/**
 * The shell a rebase's `--exec` runs after each commit it makes (hub
 * landing.ts): each pair the driver kept while picking it
 * ({@link KEPT_BOTH_LOG}) put into the index as the copy's own blob at the
 * sibling's path, and named on the commit as a {@link KEPT_BOTH_TRAILER},
 * the commit amended once with both; the log emptied. Nothing when the
 * driver kept nothing. The index entry, not `git add`, so a sparse
 * worktree and git-lfs's filters leave the copy as the blob it was.
 */
export const keptBothCommand = (): string =>
  `f=$(git rev-parse --git-dir)/${KEPT_BOTH_LOG}; if [ -s "$f" ]; then t=$(printf '\\t'); m=$(git log -1 --format=%B); while IFS="$t" read -r p c o w; do git update-index --add --cacheinfo "100644,$o,$c" && m=$(printf '%s\\n' "$m" | git interpret-trailers --trailer "${KEPT_BOTH_TRAILER}: $p${PAIR_ARROW}$c${MAKER_ARROW}$w") || exit 1; done < "$f"; rm -f -- "$f"; printf '%s\\n' "$m" | git commit --amend --no-verify --allow-empty --cleanup=whitespace --quiet --file=-; fi`;

/**
 * The shell that prints, by `log` (a `git log` and its format), the last
 * commit of `upstream` on each file the driver may keep two copies of as
 * HEAD's commits are rebased onto it: one of {@link KEEP_BOTH_PATTERNS} that
 * both changed since they parted. `upstream` is written into the line as it is.
 */
export const clashingCopies = (upstream: string, log: string): string =>
  `if b=$(git merge-base "${upstream}" HEAD); then git -c core.quotePath=false diff --name-only "$b" HEAD -- ${KEEP_BOTH_PATTERNS.map(shellQuote).join(" ")} | while IFS= read -r p; do ${log} --full-diff -1 "$b..${upstream}" -- "$p"; done; fi`;

/** The task field naming the pair a clash task asks about (hub kept-both-tasks.ts), as {@link keptFieldOf} writes it. */
export const KEPT_BOTH_FIELD = "kept_both";

/** A pair as {@link KEPT_BOTH_FIELD} holds it: `<path> -> <copy>`. */
export const keptFieldOf = (pair: Pick<KeptPair, "copy" | "path">): string =>
  `${pair.path}${PAIR_ARROW}${pair.copy}`;

/** The two paths a {@link KEPT_BOTH_FIELD} names; undefined for a value that names no pair. */
export const keptFieldPaths = (
  value: string
): { copy: string; path: string } | undefined => {
  const at = value.indexOf(PAIR_ARROW);
  const path = value.slice(0, at).trim();
  const copy = value.slice(at + PAIR_ARROW.length).trim();
  return at > 0 && path && copy ? { path, copy } : undefined;
};

/** A kept pair: the path the incoming change took, the sibling the copy before it was written to, and who made that copy. */
export interface KeptPair {
  copy: string;
  maker: KeptMaker;
  path: string;
}

/** A maker as the driver writes it ({@link makerLines}): `session:<id>`, `person` or `author:<name>`; undefined for none of them. */
const makerOf = (token: string): KeptMaker | undefined => {
  if (token === "person") {
    return { kind: "person" };
  }
  const at = token.indexOf(":");
  const kind = token.slice(0, at);
  const rest = token.slice(at + 1).trim();
  if (at <= 0 || !rest) {
    return;
  }
  if (kind === "session") {
    return { kind: "session", instanceId: rest };
  }
  return kind === "author" ? { kind: "other", name: rest } : undefined;
};

/** A {@link KEPT_BOTH_TRAILER}'s value as its pair; undefined for one that names none. */
export const keptPairOf = (value: string): KeptPair | undefined => {
  const at = value.indexOf(PAIR_ARROW);
  const by = value.lastIndexOf(MAKER_ARROW);
  if (at <= 0 || by <= at) {
    return;
  }
  const path = value.slice(0, at).trim();
  const copy = value.slice(at + PAIR_ARROW.length, by).trim();
  const maker = makerOf(value.slice(by + MAKER_ARROW.length).trim());
  return path && copy && maker ? { path, copy, maker } : undefined;
};
