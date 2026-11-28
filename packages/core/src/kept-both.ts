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
 *   replayed; in a `git pull` of an agent's work into the person's
 *   checkout, the agent's too;
 * - the copy that stood there before it (`%A`, ours: in a landing, what the
 *   person put on the branch) is written beside it as a sibling,
 *   `<name> (<suffix>)<.ext>` (words/kept-both.ts, a placeholder until the
 *   copy pass names it), numbered when that name is taken;
 * - each kept pair is appended to {@link KEPT_BOTH_LOG} in the worktree's
 *   git directory: the path, the sibling, and the blob of the copy, so a
 *   step after the merge can commit the sibling exactly as it was, with no
 *   filter in between ({@link keptBothCommand}).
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
import { shellQuote } from "./shell-quote";
import { keptBothWords } from "./words/kept-both";

/** The merge driver's name, as `merge=<name>` and `merge.<name>.driver` name it. */
const KEEP_BOTH_DRIVER = "cawco-keep-both";

/** The file in a worktree's git directory each kept pair is appended to, one tab-separated line each. */
const KEPT_BOTH_LOG = "cawco-kept-both";

/** The trailer a commit carrying a kept sibling names each pair by: `<path> -> <sibling>`. */
export const KEPT_BOTH_TRAILER = "CawCo-Kept-Both";

/** Between a kept pair's two paths in {@link KEPT_BOTH_TRAILER}. */
const PAIR_ARROW = " -> ";

/**
 * The binary formats people edit outside git, as gitattributes patterns:
 * office documents, PDFs, pictures, sound and video, design files and
 * archives. Git merges none of them.
 */
const KEEP_BOTH_PATTERNS: readonly string[] = [
  "*.docx",
  "*.xlsx",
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

/** What {@link keptBothWords}' suffix may not hold: it is written into a shell line inside single quotes, and git expands `%` in a driver. */
const SHELL_UNSAFE = /['"$%\\`\n]/u;

if (SHELL_UNSAFE.test(keptBothWords.copySuffix)) {
  throw new Error(
    `keptBothWords.copySuffix holds a character the merge driver's shell line cannot: ${keptBothWords.copySuffix}`
  );
}

/**
 * The driver's script, run as `sh -c '<script>' <name> %O %A %B %P`: git
 * runs a driver through the shell, in the worktree's top, with `%P`
 * single-quoted (ll-merge.c `ll_ext_merge`), and reads `%A` back as the
 * result; exit 0 is a clean merge. Any step failing (`set -e`) exits
 * non-zero, which git reads as the conflict it would have had anyway. The
 * copy is checked out as its large file when it is a git-lfs pointer and
 * git-lfs can give it, else as it is. It holds no `'` (it sits inside
 * single quotes) and no `%` (git expands those in a driver).
 */
const driverScript = (): string => {
  const suffix = keptBothWords.copySuffix;
  return [
    "set -e",
    "a=$2",
    "b=$3",
    "p=$4",
    'd=$(dirname -- "$p")',
    'n=$(basename -- "$p")',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion in the driver's script, for sh to expand, not this string.
    "case $n in ?*.*) s=${n%.*}; e=.${n##*.} ;; *) s=$n; e= ;; esac",
    'if [ "$d" = . ]; then d=; else d=$d/; fi',
    `c="$d$s (${suffix})$e"`,
    "i=2",
    `while [ -e "$c" ] || git cat-file -e "HEAD:$c" 2>/dev/null; do c="$d$s (${suffix} $i)$e"; i=$((i+1)); done`,
    'o=$(git hash-object -w --no-filters -- "$a")',
    'if [ -n "$d" ]; then mkdir -p -- "$d"; fi',
    'if head -c 40 -- "$a" | grep -q "^version https://git-lfs" && git lfs smudge "$c" < "$a" > "$c" 2>/dev/null; then :; else cp -- "$a" "$c"; fi',
    'cp -- "$b" "$a"',
    't=$(printf "\\t")',
    `echo "$p$t$c$t$o" >> "$(git rev-parse --git-dir)/${KEPT_BOTH_LOG}"`,
  ].join("; ");
};

/**
 * {@link driverScript} as git runs it. The script's `${n%.*}` is the one
 * `%` it needs; git leaves a `%` it does not know as it is
 * (ll-merge.c: "%% → %, other → as is"), and `%.` is none of `%O %A %B %L
 * %P %S %X %Y`, so it reaches the shell whole.
 */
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
  `f=$(git rev-parse --git-dir)/${KEPT_BOTH_LOG}; if [ -s "$f" ]; then t=$(printf '\\t'); m=$(git log -1 --format=%B); while IFS="$t" read -r p c o; do git update-index --add --cacheinfo "100644,$o,$c" && m=$(printf '%s\\n' "$m" | git interpret-trailers --trailer "${KEPT_BOTH_TRAILER}: $p${PAIR_ARROW}$c") || exit 1; done < "$f"; rm -f -- "$f"; printf '%s\\n' "$m" | git commit --amend --no-verify --allow-empty --cleanup=whitespace --quiet --file=-; fi`;

/** A kept pair: the path the incoming change took, and the sibling the copy before it was written to. */
export interface KeptPair {
  copy: string;
  path: string;
}

/** A {@link KEPT_BOTH_TRAILER}'s value as its pair; undefined for one that names none. */
export const keptPairOf = (value: string): KeptPair | undefined => {
  const at = value.indexOf(PAIR_ARROW);
  if (at <= 0) {
    return;
  }
  const path = value.slice(0, at).trim();
  const copy = value.slice(at + PAIR_ARROW.length).trim();
  return path && copy ? { path, copy } : undefined;
};
