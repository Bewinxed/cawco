import { USER_LAYER_LABEL } from "../claude-dirs";

/**
 * What a session is told once, with its first command, of a workspace whose
 * folder is the person's home or holds it: which parts of it are closed to
 * work there, and where those are changed. Read by the agent.
 */
export const closedFolderWords = {
  /** `delegate`: one that was handed the folder; else a project's, whose person set it there. */
  notice: (delegate: boolean): string =>
    `this workspace's folder holds the home folder. Closed to writing in it: what CawCo runs from (~/.cawco, its services, git's user settings), other workspaces' folders (~/.worktrees)${delegate ? `, and what this computer runs its agents from (their own folders, such as ${USER_LAYER_LABEL}, and the program folders, such as ~/.local/bin)` : ""}. Change those with CawCo's admin tools, or in a terminal on this computer.`,
};
