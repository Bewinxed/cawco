/**
 * Where a project's mock files stand when its git keeps none of them: a
 * component's states file, and the helpers only states files use, in
 * `.cawco/ui-mocks` under the toolchain root (the folder holding the
 * `vite.config`), each at the path it would have beside its component. So a
 * states file has two names, one for each place, and either finds it: a
 * design made before its project's mocks moved keeps the name it was made
 * with. A project that keeps its states files in git has them beside their
 * components.
 *
 * Every name here is a path from the toolchain root, with `/` between its
 * folders.
 *
 * The hub keeps the lasting copy, in a git repository of its own beside the
 * code's (hub-repo.ts `uiMocksRepo`, hub ui-mocks.ts), each file at its path
 * from the code repository's root:
 *
 * - `refs/heads/<branch>`, the LINE of the code's branch of that name: one
 *   commit per landing that changed a mock file;
 * - `refs/ws/<tree id>`, a tree's newest SNAPSHOT: its folders as they stood.
 *
 * Every commit there names the code commit it was made on, in a
 * {@link CODE_COMMIT} trailer. A code commit gets the newest commit of its
 * branch's line whose own code commit is its ancestor. A machine puts them
 * in a tree and takes them out of it (agent ui-mocks.ts), asked by the
 * controls below; the hub alone moves a line, once the code a change was
 * made with is on the branch.
 */

/** The folder's name in CawCo's own (`.cawco`), beside the stage's (`stage`), which holds nothing of the project's. */
export const UI_MOCKS = "ui-mocks";

/** The folder, from the toolchain root. */
export const UI_MOCKS_DIR = `.cawco/${UI_MOCKS}`;

const INSIDE = `${UI_MOCKS_DIR}/`;

/** The name in the folder of the states file named `file` beside its component: `src/lib/Card.stories.ts` is `.cawco/ui-mocks/src/lib/Card.stories.ts`. */
export const uiMockOf = (file: string): string => `${INSIDE}${file}`;

/** Whether `file` is a name in the folder. */
export const isUiMock = (file: string): boolean => file.startsWith(INSIDE);

/** The name beside its component of the states file named `file` in the folder; null for a name that isn't in it. */
const besideComponentOf = (file: string): string | null =>
  isUiMock(file) ? file.slice(INSIDE.length) : null;

/** The other of states file `file`'s two names. */
export const otherStatesName = (file: string): string =>
  besideComponentOf(file) ?? uiMockOf(file);

/** The trailer that names the code commit a mock commit was made on. */
export const CODE_COMMIT = "Code-Commit";

/** The trailer a snapshot names its tree by; a line's own commits have none. */
export const SNAPSHOT_OF = "Snapshot-Of";

/** The line of code branch `branch`, in the mock files' repository. */
export const uiMocksLine = (branch: string): string => `refs/heads/${branch}`;

/** The newest snapshot of tree `id`, there. */
export const uiMocksSnapshot = (id: string): string => `refs/ws/${id}`;

/** Who CawCo's own mock commits are by: nobody's git identity is asked, or needed. */
export const UI_MOCKS_AUTHOR: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: "CawCo",
  GIT_AUTHOR_EMAIL: "cawco@localhost",
  GIT_COMMITTER_NAME: "CawCo",
  GIT_COMMITTER_EMAIL: "cawco@localhost",
};

/** A workspace whose mock files a control is about, and the project whose hub repository they go to; none for a session in no project. */
export interface UiMocksTree {
  id: string;
  path: string;
  projectId: string | null;
}

/**
 * A workspace's mock files saved: a snapshot of its folders as they stand,
 * on the hub (agent ui-mocks.ts `saveUiMocks`). At a turn's end, after a
 * write its stage made, and before a landing. Args `[UiMocksTree]`; answers
 * {@link UiMocksSaved}. Only the hub sends it.
 */
export const CONTROL_UI_MOCKS_SAVE = "uiMocksSave";

/**
 * What {@link CONTROL_UI_MOCKS_SAVE} answers: `none`, the tree has no mock
 * files of its own to save; `saved`, the hub holds them; `kept`, it does not
 * yet and why, in words: they are where they were, and hold their workspace.
 */
export type UiMocksSaved =
  { kind: "kept"; why: string } | { kind: "none" } | { kind: "saved" };

/** What {@link CONTROL_UI_MOCKS_MERGE} is asked: the branch whose line, the code commit it is read for, and whether the tree is made to hold the outcome (`place`), which a tree at another commit is not. */
export interface UiMocksMerge {
  branch: string;
  onto: string;
  place: boolean;
}

/**
 * A workspace's mock files merged with what its branch's line holds for code
 * commit `onto`: snapshotted first, then git's three-way merge, the outcome
 * put in the tree and kept as its newest snapshot. Args
 * `[UiMocksTree, UiMocksMerge]`; answers {@link UiMocksMerged}. Only the hub
 * sends it.
 */
export const CONTROL_UI_MOCKS_MERGE = "uiMocksMerge";

/** A tree's mock files, merged and on the hub, that join a line once the code they were made with is on its branch. */
export interface UiMocksReady {
  /** The mock commit to join: its tree is what the line will hold. */
  commit: string;
  kind: "ready";
  /** The line's commit it was merged with; null for a line with none that matches the code. */
  line: string | null;
  /** The code repository's root commit, which names its mock files' repository. */
  root: string;
  /** Where the line stood when it was read; null for none. */
  tip: string | null;
}

/**
 * What {@link CONTROL_UI_MOCKS_MERGE} answers: `none`, the tree changed no
 * mock file the line does not hold already; `ready`; `conflict`, the same
 * lines changed on both sides: the tree's files hold both versions, `files`
 * by path and `said`, git's words on each; `kept`, this machine cannot save
 * them, and why.
 */
export type UiMocksMerged =
  | { files: string[]; kind: "conflict"; said: string }
  | { kind: "kept"; why: string }
  | { kind: "none" }
  | UiMocksReady;

/** What {@link CONTROL_UI_MOCKS_TAKE} is asked: the workspace whose mock files, and the branch whose line they fall back on. */
export interface UiMocksTake {
  branch: string;
  from: string;
}

/**
 * A workspace given another's mock files as they last reached the hub: a
 * reviewer's, before each round on the work it judges (hub
 * acceptance-check.ts). Args `[UiMocksTree, UiMocksTake]`; answers nothing.
 * Only the hub sends it.
 */
export const CONTROL_UI_MOCKS_TAKE = "uiMocksTake";

/** What {@link CONTROL_UI_MOCKS_STEP} is asked: a folder of the person's, or a session's own, and its project. */
export interface UiMocksStep {
  path: string;
  projectId: string;
}

/**
 * The mock files of a checkout CawCo cut no workspace of (the person's, a
 * session's own folder) brought in step with its commit: put there the first
 * time, merged again once its HEAD has moved, and saved. Args
 * `[UiMocksStep]`; answers {@link UiMocksStepped}. Only the hub sends it.
 */
export const CONTROL_UI_MOCKS_STEP = "uiMocksStep";

/** What {@link CONTROL_UI_MOCKS_STEP} answers: as a merge, and, for files whose code is on its branch on `origin` already, the branch and the commit they join its line with. */
export interface UiMocksStepped {
  /** The code branch, and the commit of it the checkout is on; null while its code is not there. */
  landed: { branch: string; code: string } | null;
  merged: UiMocksMerged;
}
