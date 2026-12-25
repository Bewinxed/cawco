/**
 * Takes the dashboard's story files out of git (tsk-792): every states file,
 * and every helper, picture and page only states files use, from beside
 * their components to `apps/dashboard/.cawco/ui-mocks` (core ui-mocks.ts),
 * which git ignores and the project's folder on the hub keeps. What goes is worked out from what the
 * files name of each other (lib/story-files.ts), and each file that goes
 * names what stays through `#lib/`.
 *
 *   bun scripts/codemods/story-files-out.ts --dry     prints the plan
 *   bun scripts/codemods/story-files-out.ts           does it, in the working
 *     tree of a workspace: the commit is the caller's, and holds deletions
 *     alone. Its landing puts the files in the project's folder, as any
 *     workspace's new ones, once the folder has a place for them: make
 *     `ui-mocks/<host>/<owner>/<repository>` in it first (hub ui-mocks.ts)
 *   bun scripts/codemods/story-files-out.ts --carry   for a workspace that
 *     was open when the move landed on origin/main: its own story edits go
 *     to the folder, and its branch onto origin/main
 *     (lib/story-files-carry.ts), before any rebase onto the move
 *
 * What moves is linted and formatted as the check asks: an import that now
 * reads `#lib/…` sorts elsewhere.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, repoFiles } from "../lib/repo-files";
import { isMockFile } from "../lib/ui-mocks";
import { isStatesFile, movedTo, type Plan, planOf } from "./lib/story-files";
import { carry, take } from "./lib/story-files-carry";

const CODE = /\.(?:[cm]?[jt]sx?|svelte)$/u;

const listed = (title: string, files: readonly string[]): void => {
  console.log(`\n${title} (${files.length}):`);
  for (const file of files) {
    console.log(`  ${file}`);
  }
};

const said = ({ kept, moves, unanswered }: Plan): void => {
  const files = [...moves.keys()];
  const stories = files.filter(isStatesFile);
  const helpers = files.filter((file) => CODE.test(file)).length;
  const imports = [...moves.values()].reduce(
    (sum, { rewritten }) => sum + rewritten,
    0
  );
  listed("Goes", files);
  listed("Stays, though only stories draw it yet: a component", kept);
  if (unanswered.length > 0) {
    listed("Names no file, before the move or after", unanswered);
  }
  console.log(
    `\n${files.length} files: ${stories.length} states files, ${helpers - stories.length} helpers, ${files.length - helpers} pictures and other files; ${imports} imports rewritten`
  );
};

const [mode, ...more] = process.argv.slice(2);
if (more.length > 0 || (mode && mode !== "--dry" && mode !== "--carry")) {
  throw new Error("Usage: story-files-out.ts [--dry | --carry]");
}
if (mode === "--carry") {
  carry();
} else {
  const plan = planOf({
    files: repoFiles().filter((file) => !isMockFile(file)),
    read: (file) => readFileSync(join(ROOT, file)),
  });
  said(plan);
  if (mode !== "--dry" && plan.moves.size > 0) {
    take(plan);
    console.log(
      `Moved to ${movedTo("apps/dashboard/src/…")}. Before this lands, make sure the project's folder on the hub has ui-mocks/<host>/<owner>/<repository>: with none, nothing takes them.`
    );
  }
}
