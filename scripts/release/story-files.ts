/**
 * CawCo's own story files put in a tree the release made from the commit.
 * They are kept outside git, in the folder its project has on the hub (core
 * ui-mocks.ts), so a plain checkout has none, and what the check reads of
 * them reads the product wrong: a component only a story draws is then unused,
 * and a sheet made for both is unlike what the build makes. The hub hands
 * them to a workspace itself; the release's trees are no workspace, and it
 * runs on the hub's own machine (hub-host.ts), so they are read off its disk,
 * as they stand there now.
 *
 *   bun scripts/release/story-files.ts <checkout>
 */
import { copyFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { RELEASE_REPOSITORY } from "../../packages/core/src/binary-distribution";
import { makeFolder } from "../../packages/core/src/folders";
import { hubProjectsDir } from "../../packages/core/src/paths/hub";
import { inTree, UI_MOCKS } from "../../packages/core/src/ui-mocks";

const listed = (pattern: string, cwd: string): Promise<string[]> =>
  Array.fromAsync(new Bun.Glob(pattern).scan({ cwd, dot: true }));

/** The story files a project on this hub keeps for the release's repository, put in `tree`; answers how many. Throws where none does. */
export const putStoryFiles = async (tree: string): Promise<number> => {
  const kept = `*/${UI_MOCKS}/github.com/${RELEASE_REPOSITORY}/**/*`;
  const files = await listed(kept, hubProjectsDir());
  if (files.length === 0) {
    throw new Error(
      `No project on this hub keeps ${RELEASE_REPOSITORY}'s story files (${join(hubProjectsDir(), kept)}), and the check can't tell what is used without them`
    );
  }
  const projects = new Set(files.map((file) => file.split("/")[0]));
  if (projects.size > 1) {
    throw new Error(
      `${projects.size} projects on this hub keep ${RELEASE_REPOSITORY}'s story files (${[...projects].join(", ")}), and which the check reads isn't said`
    );
  }
  const roots = (await listed("{apps,packages}/*/vite.config.*", tree)).map(
    dirname
  );
  const folder = `/${UI_MOCKS}/github.com/${RELEASE_REPOSITORY}/`;
  await Promise.all(
    files.map(async (file) => {
      const to = join(
        tree,
        inTree(file.slice(file.indexOf(folder) + folder.length), roots)
      );
      await makeFolder(dirname(to));
      await copyFile(join(hubProjectsDir(), file), to);
    })
  );
  return files.length;
};

if (import.meta.main) {
  const [, , tree] = Bun.argv;
  if (!tree) {
    console.error("Usage: bun scripts/release/story-files.ts <checkout>");
    process.exit(2);
  }
  console.log(`${await putStoryFiles(resolve(tree))} story files in ${tree}`);
}
