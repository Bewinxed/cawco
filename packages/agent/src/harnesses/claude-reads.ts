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
import { z } from "zod";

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

/** A workspace's policy as Claude Code's `permissions` say it ({@link claudeReads}). */
const ClaudeReadsSchema = z.object({
  blockFileToolReadsOutsideWorkingDirectories: z.literal(true),
  blockReadsExemptPaths: z.array(z.string()),
  deny: z.array(z.string()),
  workingDirectoriesExclude: z.array(z.string()),
});
export type ClaudeReads = z.infer<typeof ClaudeReadsSchema>;

/** The limits `settings`, a launch's settings file, holds; none in one with none. Its other refusals are left out of them, as far as they name no path. */
export const launchedReads = (settings: string): ClaudeReads | undefined => {
  const reads = z
    .object({ permissions: ClaudeReadsSchema })
    .safeParse(JSON.parse(settings)).data?.permissions;
  return (
    reads && {
      ...reads,
      deny: reads.deny.filter((rule) => rule.startsWith("Read(//")),
    }
  );
};

/** Every path beside `dirs`, from the root down to them. */
const entriesBeside = (dirs: readonly string[], from = "/"): string[] =>
  entriesOf(from).flatMap((path) => {
    if (dirs.includes(path)) {
      return [];
    }
    return dirs.some((one) => inside(one, path))
      ? entriesBeside(dirs, path)
      : [path];
  });

/** A path's own characters that a permission rule's pattern reads as its syntax, and the white space it drops from its end. */
const PATTERN_SYNTAX = /[\\*?[\]!#()]|\s(?=\s*$)/gu;

/**
 * `tool`'s rule on `path` and all below it: "`//path`, absolute
 * path from filesystem root" (code.claude.com/docs/en/permissions). A
 * character of {@link PATTERN_SYNTAX} is written `?`, any one character,
 * which names each of them.
 */
export const pathRule = (tool: "Edit" | "Read", path: string): string =>
  `${tool}(/${path.replace(PATTERN_SYNTAX, "?")})`;

const readRule = (path: string): string => pathRule("Read", path);

/** `path`, or, with something of `open` in it, all that lies beside that; nothing of one that lies in `open`. */
export const pathsBeside = (
  path: string,
  open: readonly string[]
): string[] => {
  if (open.some((one) => path === one || inside(path, one))) {
    return [];
  }
  const within = open.filter((one) => inside(one, path));
  return within.length > 0 ? entriesBeside(within, path) : [path];
};

/** A path Claude Code ignores in a list: "white space at either end" (sdk.d.ts 0.3.337). */
const unlisted = (path: string): boolean => path !== path.trim();

/**
 * A workspace's `policy` as Claude Code's `permissions` say it. The policy
 * reads whatever lies under no denied path, and lets the deeper of a denied
 * and an allowed one decide:
 *
 * - `deny`: a denied path with nothing let through inside it, which one rule
 *   refuses whole. No rule lets a path back through inside one that a rule
 *   refuses by its whole path (Claude Code 2.1.329, 2.1.358).
 * - `blockReadsExemptPaths`: what is read beside the session's own folders:
 *   the allowed paths, and everything beside the denied ones that hold some
 *   (the person's home). Those have no rule, so what lies beside them is
 *   named: the entries of the few folders above them, whatever else the
 *   machine holds. An entry made since is refused until the list is made
 *   again, at the session's next message at the latest (claude.ts
 *   `#handLimits`).
 * - `workingDirectoriesExclude`: those same denied paths, refused where they
 *   lie in a folder that is read. A folder that is itself denied (a
 *   workspace over the person's home) is the session's to work in, and what
 *   it holds is not its to read, so its entries are named one by one: one
 *   made since is refused from the next list on, and to the session's tools
 *   at once (the workspace's judge).
 *
 * `blockFileToolReadsOutsideWorkingDirectories` holds only from the start:
 * a Claude Code handed it as it runs goes on without it.
 */
export const claudeReads = ({
  allowRead,
  clone,
  denyRead,
}: Policy): ClaudeReads => {
  const roots = [clone, ...allowRead];
  const open = denyRead.filter(
    (path) => path === clone || roots.some((root) => inside(root, path))
  );
  // In a folder that is refused whole, with nothing let through between the
  // two, a rule would say nothing.
  const refused = denyRead.filter(
    (path) =>
      !open.includes(path) &&
      (roots.some((root) => path === root || inside(path, root)) ||
        !denyRead.some((one) => inside(path, one)))
  );
  const held = denyRead.includes(clone) ? entriesOf(clone) : [];
  return {
    blockFileToolReadsOutsideWorkingDirectories: true,
    blockReadsExemptPaths: [
      ...entriesBeside(open),
      ...allowRead.filter((path) => !denyRead.includes(path)),
    ],
    workingDirectoriesExclude: [
      ...open.filter((path) => path !== clone),
      ...held,
    ],
    deny: [
      ...refused,
      ...held.filter(
        (path) => unlisted(path) && !roots.some((root) => inside(root, path))
      ),
    ].map(readRule),
  };
};

/**
 * What a running Claude Code is handed for its reads to be `now`, launched
 * with `launched`. It adds the lists it is handed to its launch's and takes
 * none of those back, while the last handed stand for all handed before
 * (Claude Code 2.1.329, 2.1.358). So a path its launch let through and the
 * policy no longer does is refused by a rule, which wins over any list: whole,
 * or, with something in it still read, all that lies beside that. A path its
 * launch refused stays refused until its next start.
 */
export const readsSince = (
  launched: ClaudeReads,
  now: ClaudeReads,
  { clone }: Policy
): ClaudeReads => {
  const read = [clone, ...now.blockReadsExemptPaths];
  return {
    ...now,
    deny: [
      ...now.deny,
      ...launched.blockReadsExemptPaths
        .flatMap((path) => pathsBeside(path, read))
        .map(readRule),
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
