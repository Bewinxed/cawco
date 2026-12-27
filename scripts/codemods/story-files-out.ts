/**
 * Takes the dashboard's story files out of git (tsk-792): every states file,
 * and every helper, picture and page only states files use, from beside
 * their components to `apps/dashboard/.cawco/ui-mocks` (core ui-mocks.ts),
 * which git ignores and the project's folder on the hub keeps. What goes is
 * worked out from what the files name of each other (lib/story-files.ts),
 * and each file that goes names what stays through `#lib/`.
 *
 *   bun scripts/codemods/story-files-out.ts --dry     prints the plan
 *   bun scripts/codemods/story-files-out.ts           does it, in the working
 *     tree of a workspace: the commit is the caller's, and holds deletions
 *     alone. Its landing puts the files in the project's folder, as any
 *     workspace's new ones, so it runs only where that folder has a place for
 *     them: `ui-mocks/<host>/<owner>/<repository>` made in it first, whose
 *     record the hub then leaves in each workspace it cuts (hub ui-mocks.ts)
 *   bun scripts/codemods/story-files-out.ts --carry   for a workspace that
 *     was open when the move landed on origin/main: its own story edits go
 *     to the folder, and its branch onto origin/main
 *     (lib/story-files-carry.ts), before any rebase onto the move. One cut
 *     before this script was as it is now rebases onto the commit right
 *     before the move first, and has it from there
 *
 * What moves is linted and formatted as the check asks: an import that now
 * reads `#lib/…` sorts elsewhere.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { UI_MOCKS } from "../../packages/core/src/ui-mocks";
import { UI_MOCKS_RECORD } from "../../packages/core/src/ui-mocks-record";
import { normaliseRemote } from "../../packages/hub/src/projects";
import { installedOrExit } from "../lib/installed";
import { ROOT, repoFiles } from "../lib/repo-files";
import { isMockFile, mockFiles } from "../lib/ui-mocks";
import { isStatesFile, movedTo, type Plan, planOf } from "./lib/story-files";
import { carry } from "./lib/story-files-carry";
import { line, take } from "./lib/story-files-hands";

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

/** What the project's folder on the hub calls this repository's story files; null for an `origin` that names no host. */
const folderName = (): string | null => {
  const repository = normaliseRemote(
    line("config", "--get", "--default", "", "remote.origin.url")
  );
  return repository && `${UI_MOCKS}/${repository}`;
};

/** Why the move would lose its files here; undefined where the hub's record says it keeps them. */
const nowhere = (): string | undefined => {
  if (existsSync(join(ROOT, UI_MOCKS_RECORD))) {
    return;
  }
  const name = folderName();
  return name
    ? `The hub keeps no story files for this workspace (it has no ${UI_MOCKS_RECORD}), so the files would be lost. First make the folder ${name} in the project's folder on the hub, spelled exactly so; then run this in a workspace cut after that.`
    : `The hub keeps story files by the host their repository is on, and this one's origin names none, so the files would be lost.`;
};

const move = (dry: boolean): void => {
  const plan = planOf({
    files: repoFiles().filter((file) => !isMockFile(file)),
    read: (file) => readFileSync(join(ROOT, file)),
  });
  const why = nowhere();
  if (dry) {
    said(plan);
    if (why) {
      console.log(`\nIt can't be done here yet. ${why}`);
    }
    return;
  }
  if (why) {
    throw new Error(why);
  }
  installedOrExit("bun scripts/codemods/story-files-out.ts");
  said(plan);
  const there = mockFiles().length;
  take(plan);
  console.log(
    `Moved to ${movedTo("apps/dashboard/src/…")}. Commit the deletions and land them. ${folderName()} in the project's folder on the hub should then hold ${mockFiles().length} files: ${plan.moves.size} from here and ${there} it had.\nEach workspace that is open then runs, <commit> being the one that landed: git fetch origin && git rebase <commit>^ && bun install && bun scripts/codemods/story-files-out.ts --carry`
  );
};

const [mode, ...more] = process.argv.slice(2);
if (more.length > 0 || (mode && mode !== "--dry" && mode !== "--carry")) {
  throw new Error("Usage: story-files-out.ts [--dry | --carry]");
}
try {
  await (mode === "--carry" ? carry() : move(mode === "--dry"));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
