/**
 * npm packages a script runs from a scratch folder of its own. The folder is
 * made a project before npm runs in it (core folders.ts `makeProject`): npm,
 * finding none there, may take the nearest one above, which can be the
 * person's home.
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { makeFolderSync, makeProject } from "../../packages/core/src/folders";

/**
 * `packages` installed into `folder` in one call, since an install with
 * `--no-save` prunes whatever an earlier one put there. Answers the folder
 * their commands are in.
 */
export const installInto = (
  folder: string,
  packages: readonly string[]
): string => {
  makeFolderSync(folder);
  makeProject(folder);
  const done = spawnSync(
    "npm",
    ["install", "--no-save", "--prefix", folder, ...packages],
    { cwd: folder, encoding: "utf8" }
  );
  if (done.status !== 0) {
    throw new Error(`npm install ${packages.join(" ")}: ${done.stderr}`);
  }
  return join(folder, "node_modules/.bin");
};
