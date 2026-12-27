/**
 * `bun scripts/story-places-check.ts` (part of `bun run check`): once the
 * hub keeps this repository's story files (its record,
 * `.cawco/ui-mocks.json`, is at the top: core ui-mocks-record.ts), none goes
 * back into git. A `*.stories.*` file under apps/dashboard/src that git
 * tracks, or would once added, fails with the place it goes.
 *
 * One that origin/main has there too is not this branch's to move: until the
 * move itself has landed (scripts/codemods/story-files-out.ts) that is every
 * one. A branch from before the move still has those the move took: it is
 * told to carry them over, in place of a line for each.
 *
 * Without the record, story files stand beside their components, and nothing
 * is asked of them.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { STORY_FILE } from "../packages/core/src/stage";
import { otherStatesName } from "../packages/core/src/ui-mocks";
import { UI_MOCKS_RECORD } from "../packages/core/src/ui-mocks-record";
import { ROOT, repoFiles } from "./lib/repo-files";
import { isMockFile } from "./lib/ui-mocks";

// Read at run time beyond its imports; check.ts keys the check on them, on the record and on origin/main.
export const checkReads = ["apps/dashboard/src/**/*.stories.*"];

const MEMBER = "apps/dashboard/";
const SRC = `${MEMBER}src`;

/** The files under {@link SRC} at `commit`; none where there is no such commit. */
const filesAt = (commit: string): Set<string> => {
  const { exitCode, stdout } = Bun.spawnSync(
    ["git", "ls-tree", "-r", "-z", "--name-only", commit, "--", SRC],
    { cwd: ROOT, env: process.env, stdout: "pipe", stderr: "ignore" }
  );
  return new Set(exitCode === 0 ? stdout.toString().split("\0") : []);
};

if (!existsSync(join(ROOT, UI_MOCKS_RECORD))) {
  console.log("story places: beside their components, in git");
  process.exit(0);
}

const landed = filesAt("origin/main");
const here = repoFiles([SRC]).filter(
  (file) => STORY_FILE.test(file) && !isMockFile(file) && !landed.has(file)
);
if (here.length === 0) {
  console.log("story places: none new in git");
  process.exit(0);
}

const fork = Bun.spawnSync(["git", "merge-base", "HEAD", "origin/main"], {
  cwd: ROOT,
  env: process.env,
  stdout: "pipe",
  stderr: "ignore",
})
  .stdout.toString()
  .trim();
const before = fork ? filesAt(fork) : new Set<string>();
if (here.some((file) => before.has(file))) {
  console.error(
    `story places: this branch is from before the story files left git, and has ${here.length} of them. Commit your work, then run \`bun scripts/codemods/story-files-out.ts --carry\`: it takes your story changes to the folder and your branch onto origin/main.`
  );
} else {
  console.error(
    `story places: story files are kept outside git, in ${MEMBER}.cawco/ui-mocks. Move each, with the files only it uses:\n${here
      .map(
        (file) =>
          `  ${file} → ${MEMBER}${otherStatesName(file.slice(MEMBER.length))}`
      )
      .join("\n")}`
  );
}
process.exit(1);
