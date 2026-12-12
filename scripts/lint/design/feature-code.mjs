// What of the dashboard's and core's source is feature code: what the
// running product draws and runs, against the tooling beside it that only
// the stage, the board or a bench loads. A path is read from the
// repository's root.
//
// Tooling, by where it lives or what it is named:
// - a states file (`*.stories.ts`), and the frames, live wrappers, benches
//   and fixtures its stories mount (`*-frame.svelte`, `*-live.svelte`, a
//   name holding `fixture` or `bench`, anything under a `fixtures/`,
//   `states/` or `bench/` folder);
// - the design board (`lib/design-board/`) and the `/dev` routes.

const TOOLING_DIRS =
  /\/(?:design-board|fixtures|states|bench|preview\/fixtures)\/|\/routes\/dev\//u;
const TOOLING_NAMES =
  /(?:\.stories\.[jt]s|-frame\.svelte|-live\.svelte)$|fixture|bench/iu;

/** Whether `file`, a repository path, is the product's own code rather than its tooling. */
export function isFeatureCode(file) {
  const name = file.slice(file.lastIndexOf("/") + 1);
  return !(TOOLING_DIRS.test(file) || TOOLING_NAMES.test(name));
}
