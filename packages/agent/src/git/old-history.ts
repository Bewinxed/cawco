import { OLD_HISTORY, wasTakenOut } from "@cawco/core/rewritten-history";
import { gitDoorWords } from "@cawco/core/words/git-door";

/** One git run in the clone: how it ended, and what it wrote. */
type RunGit = (
  args: readonly string[]
) => Promise<{ code: number; err: string; out: string }>;

/**
 * Why a push of `sources` (each anything git reads as a revision) does not
 * run: one stands on the history from before the rewrite, or brings a file
 * back that it took out (core rewritten-history.ts). Undefined when neither
 * does. The commits read are those `held` doesn't reach, as git-rev-list(1)
 * takes it: the branches of `origin`, as the clone last fetched it. When git
 * can't list them, the push is refused in its words: what goes out was not
 * looked at.
 */
export const oldHistoryIn = async (
  sources: readonly string[],
  run: RunGit,
  held = "--remotes=origin"
): Promise<string | undefined> => {
  for (const source of sources) {
    // 0: it descends from it; 1: it doesn't; 128: this clone has no such commit.
    const old = await run([
      "merge-base",
      "--is-ancestor",
      OLD_HISTORY,
      `${source}^{commit}`,
    ]);
    if (old.code === 0) {
      return gitDoorWords.oldHistory;
    }
  }
  if (sources.length === 0) {
    return;
  }
  const going = await run([
    "rev-list",
    "--objects",
    "--no-object-names",
    ...sources,
    "--not",
    held,
  ]);
  if (going.code !== 0) {
    return going.err.trim() || `git rev-list exited ${going.code}`;
  }
  return going.out.split("\n").some(wasTakenOut)
    ? gitDoorWords.takenOut
    : undefined;
};
