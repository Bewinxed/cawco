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
 * They are ordinary files of the project's own folder on the hub, in
 * `ui-mocks/<repository>/<toolchain root>/` ({@link inFolder}), handed to a
 * tree and taken back from it (hub ui-mocks.ts). What a tree was given
 * stands beside them in its record (ui-mocks-record.ts).
 */

/** The folder's name in CawCo's own (`.cawco`), beside the stage's (`stage`), which holds nothing of the project's. */
export const UI_MOCKS = "ui-mocks";

/** The folder, from the toolchain root. */
export const UI_MOCKS_DIR = `.cawco/${UI_MOCKS}`;

const INSIDE = `${UI_MOCKS_DIR}/`;

/** The name in the folder of the states file named `file` beside its component: `src/lib/Card.stories.ts` is `.cawco/ui-mocks/src/lib/Card.stories.ts`. */
const uiMockOf = (file: string): string => `${INSIDE}${file}`;

/** Whether `file` is a name in the folder. */
export const isUiMock = (file: string): boolean => file.startsWith(INSIDE);

/** The name beside its component of the states file named `file` in the folder; null for a name that isn't in it. */
const besideComponentOf = (file: string): string | null =>
  isUiMock(file) ? file.slice(INSIDE.length) : null;

/** Mock file `path` of a tree (from its top) as its repository's folder of them on the hub names it: at the path it would have beside its component. */
export const inFolder = (path: string): string => path.replace(INSIDE, "");

/** The file of a tree that `file` of that folder is: under the deepest of the tree's toolchain `roots` (each from its top, that itself empty) it stands in, else under its top. */
export const inTree = (file: string, roots: readonly string[]): string => {
  const [root] = roots
    .map((dir) => (dir ? `${dir}/` : ""))
    .filter((dir) => file.startsWith(dir))
    .sort((a, b) => b.length - a.length);
  return `${root ?? ""}${uiMockOf(file.slice(root?.length ?? 0))}`;
};

/** The other of states file `file`'s two names. */
export const otherStatesName = (file: string): string =>
  besideComponentOf(file) ?? uiMockOf(file);

/**
 * The trailer of each commit of a project's folder that changes its story
 * files, naming the commit of the base branch the code they went with stood
 * on as they were taken (hub ui-mocks.ts): for a landing, the commit it just
 * pushed. What reads them for a commit of the code reads the folder's newest
 * version whose code that commit holds (scripts/release/story-files.ts).
 */
export const UI_MOCKS_CODE_TRAILER = "Code-Commit";
