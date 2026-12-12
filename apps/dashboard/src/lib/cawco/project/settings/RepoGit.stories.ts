/**
 * Repository & Git, read alone: the linked repository, Git LFS's row and where code goes.
 */

import { inSettingsCard } from "./fixtures/section-frame";
import { shellFrame } from "./fixtures/shell-seed";
import { stageArgs } from "./fixtures/stage-args";
import RepoGit from "./RepoGit.svelte";

export default {
  ...shellFrame,
  decorators: [inSettingsCard("git")],
  title: "Repository & Git",
  component: RepoGit,
  args: stageArgs("At rest"),
};

/** One repository on GitHub, Git LFS on its host, code to the default branch. */
export const AtRest = {};

/** Large files on a server of my own: its address and the key it signs in with. */
export const CustomLargeFileServer = {
  args: { ...stageArgs("At rest"), opening: "largeFiles" },
};
