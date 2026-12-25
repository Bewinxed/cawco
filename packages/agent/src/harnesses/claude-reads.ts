/**
 * What Claude Code may put in a session's context by itself: the files its
 * workspace lets the session read, and no others.
 *
 * - **In a workspace** ({@link claudeReads}), the CLI's own read limits are
 *   the workspace's policy (core workspace-judge.ts), the one its file tools
 *   are judged by: they hold for every file it reads, whichever words named
 *   it. "Refuse file-tool reads … outside the working directories in every
 *   permission mode … No allow rule lifts it" (sdk.d.ts 0.3.337,
 *   `permissions.blockReadsOutsideWorkingDirectories`; the key set here is
 *   its form for the file tools alone, as shell commands run in the
 *   workspace's boundary).
 * - **In every session** ({@link handedText}), only the person's own typed
 *   words are Claude Code's to act on. Anyone else's (another session's, an
 *   event's, a page's, a text the person pasted, CawCo's note beside them)
 *   is handed over as written (`client_composed`, "the CLI delivers its text
 *   as written", sdk.d.ts 0.3.337).
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { COMPACTION_ORIGIN } from "@cawco/core/harness/kinds";
import { withoutReminders } from "@cawco/core/injected";
import type { SentMessage } from "@cawco/core/session-messages";
import type { Policy } from "@cawco/core/workspace-judge";
import { collapsed } from "@cawco/core/workspace-policy";

/** Whether `path` lies in `root`, `root` itself aside. */
const inside = (path: string, root: string): boolean =>
  path !== root && path.startsWith(root === "/" ? root : `${root}/`);

const entriesOf = (dir: string): string[] => {
  try {
    return readdirSync(dir).map((name) => join(dir, name));
  } catch {
    // Not there, or not this machine's user's to list: nothing in it is read.
    return [];
  }
};

/** Every path beside the ones `denied` names, from the root down to them: what the policy reads for being under none. */
const besideDenied = (denied: readonly string[], dir = "/"): string[] =>
  entriesOf(dir).flatMap((path) => {
    if (denied.includes(path)) {
      return [];
    }
    return denied.some((one) => inside(one, path))
      ? besideDenied(denied, path)
      : [path];
  });

/** A path's own characters that a permission rule's pattern would read as its syntax. */
const PATTERN_SYNTAX = /[\\*?[\]!#()]/gu;

/** The rule that refuses reads of `path` and all below it: "`//path`, absolute path from filesystem root" (code.claude.com/docs/en/permissions). */
const readRule = (path: string): string =>
  `Read(/${path.replace(PATTERN_SYNTAX, String.raw`\$&`)})`;

/**
 * The most characters of rules a launch carries: they go on the CLI's
 * command line with the rest of its settings.
 */
// @limit external: one argument of a Linux command line holds 131,072 bytes (MAX_ARG_STRLEN, include/uapi/linux/binfmts.h); half of it is left to the rest of the settings
const RULES_MAX = 65_536;

/** The rules for `paths`, all in `clone`; past {@link RULES_MAX} for the dirs that hold them, which only refuses more. */
const rulesWithin = (paths: readonly string[], clone: string): string[] => {
  let rules = paths.map(readRule);
  for (
    let max = Math.floor(paths.length / 2);
    max > 0 && rules.join("").length > RULES_MAX;
    max = Math.floor(max / 2)
  ) {
    rules = collapsed(paths, clone, max).map(readRule);
  }
  return rules;
};

/**
 * A workspace's `policy` as Claude Code's `permissions` say it. The policy
 * reads whatever lies under no denied path, and lets the deeper of a denied
 * and an allowed one decide:
 *
 * - `blockReadsExemptPaths`: what it reads beside the session's own
 *   folders.
 * - `workingDirectoriesExclude`: what it does not, unless a deeper path is
 *   let through. A folder that is itself denied (a workspace over the
 *   person's home) is the session's to work in, and what it holds is not its
 *   to read, so its entries are named one by one.
 * - `deny`: the same for a denied path with nothing allowed in it, inside
 *   one that is read. A search from above it leaves it out then, and a
 *   Claude Code that knows no `workingDirectoriesExclude` (2.1.326) holds it.
 */
export const claudeReads = ({ allowRead, clone, denyRead }: Policy) => {
  const holds = denyRead.filter(
    (path) =>
      [clone, ...allowRead].some((root) => inside(path, root)) &&
      !allowRead.some((root) => inside(root, path))
  );
  const own = holds.filter((path) => inside(path, clone));
  return {
    blockFileToolReadsOutsideWorkingDirectories: true,
    blockReadsExemptPaths: [...besideDenied(denyRead), ...allowRead],
    workingDirectoriesExclude: [
      ...denyRead.filter((path) => !holds.includes(path)),
      ...(denyRead.includes(clone) ? entriesOf(clone) : []),
    ],
    deny: [
      ...holds.filter((path) => !own.includes(path)).map(readRule),
      ...rulesWithin(own, clone),
    ],
  };
};

/** A message's text as Claude Code is handed it ({@link handedText}). */
interface Handed {
  /** What stands beside the person's words, in a text of its own ahead of them. */
  readonly beside?: string;
  /** Whether it goes as written (`client_composed`). */
  readonly composed: boolean;
  readonly text: string;
}

/** Whether `text` may say more to Claude Code than its words do. */
const actedOn = (text: string): boolean =>
  text.includes("@") || text.trimStart().startsWith("/");

/** CawCo's own `/compact`, which is Claude Code's to run (hub compaction.ts). */
const isCompact = ({ origin }: SentMessage, text: string): boolean =>
  origin.kind === "system" &&
  origin.name === COMPACTION_ORIGIN &&
  text.startsWith("/compact");

/**
 * `text`, with the texts the person pasted (`pasted`) after it, as Claude
 * Code is handed it: the person's own typed words are its to act on, and
 * every other text goes as written, or, beside typed words it acts on, in a
 * text of its own ahead of them.
 */
export const handedText = (
  message: SentMessage,
  text: string,
  pasted: string
): Handed => {
  const whole = text + pasted;
  if (message.origin.kind !== "human") {
    return {
      composed: actedOn(whole) && !isCompact(message, text),
      text: whole,
    };
  }
  const typed = withoutReminders(text);
  if (!text.startsWith(typed)) {
    return { composed: actedOn(whole), text: whole };
  }
  const beside = `${text.slice(typed.length)}${pasted}`.trim();
  if (!beside.includes("@")) {
    return { composed: false, text: whole };
  }
  return actedOn(typed)
    ? { composed: false, beside, text: typed }
    : { composed: true, text: whole };
};
