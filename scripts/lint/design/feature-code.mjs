// What of the dashboard's and core's source is feature code: what the
// running product draws and runs, against the tooling beside it that only
// the stage, the board, a bench or a design preview loads. A path is read
// from the repository's root.
//
// Tooling, by where it lives: a mock file, in a member's `.cawco/ui-mocks`
// (scripts/lib/ui-mocks.ts), whatever its name.
//
// Tooling, by its name or its folder's, for what stands in git. Once the
// story files have moved out of it (tsk-792), `\.stories\.` and STORY_FRAME
// go: what is left named so is the kit's own. The rest stays for what a
// `/dev` page or the address flow's preview build draws, which no states
// file does alone, so it stays in git:
// - a states file (`*.stories.ts`), and what its stories mount and seed:
//   a name holding `fixture` or `bench`, a live wrapper (`*-live.svelte`),
//   anything under a `fixtures/`, `states/` or `bench/` folder, and a
//   piece's `preview/` folder in the dashboard (the house's fixture folder;
//   `lib/cawco/preview/` is the product's preview pane, not one);
// - the design board (`lib/design-board/`) and the `/dev` routes.
// A states file's frame (`*-frame.svelte`) is tooling too, but the kit has
// parts of its own named so (drawer-frame, sheet-frame, screen-frame), so
// the name alone marks no import as one into tooling.

import { isMockFile } from "../../lib/ui-mocks.ts";

const TOOLING_DIRS =
  /\/(?:design-board|fixtures|states|bench)\/|\/routes\/dev\//u;
const TOOLING_NAMES = /\.stories\.[jt]s$|-live\.svelte$|fixture|bench/iu;
const PREVIEW_DIR = /^apps\/dashboard\/src\/.*\/preview\//u;
const PRODUCT_PREVIEW = /^apps\/dashboard\/src\/lib\/cawco\/preview\//u;
const STORY_FRAME = /-frame\.svelte$/u;

const nameOf = (file) => file.slice(file.lastIndexOf("/") + 1);

/** Whether `file`, a repository path, is tooling by where it lives or its name: never imported by the product. */
export function isTooling(file) {
  return (
    isMockFile(file) ||
    TOOLING_DIRS.test(file) ||
    TOOLING_NAMES.test(nameOf(file)) ||
    (PREVIEW_DIR.test(file) && !PRODUCT_PREVIEW.test(file))
  );
}

/** Whether `file`, a repository path, is the product's own code rather than its tooling. */
export function isFeatureCode(file) {
  return !(isTooling(file) || STORY_FRAME.test(nameOf(file)));
}
