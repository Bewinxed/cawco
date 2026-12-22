/**
 * Which stories of the design graphs a decision page shows it draws in its
 * own document (agent canvas/mount.ts `mountStory`), beside its cards: every
 * one but
 * - one that takes a window of its own: it names a viewport, or its window
 *   places something of it at rest (an open menu's layer, a dialog), which
 *   in the page would stand by the page's window, over other options. One
 *   whose read at rest doesn't say is taken for such a one;
 * - one that keeps from a field beside it what the person types there (core
 *   `BuiltSize.typable`): it hears the whole page's keys ahead of the cards
 *   and cancels them. One whose read doesn't say is taken for such a one;
 * - one of a states file that seeds state, where the page draws another of
 *   that file: they share its modules in one document, and the later would
 *   write over what the first drew;
 * - one of another workspace than the page's first design's: a second app's
 *   styles in one document would restyle the first's.
 * Each of those stands in a frame of its build's own page, as does one of a
 * build kept from before a page could draw it.
 */
import { fileStoryRef } from "@cawco/core/stage";
import { type MediaBuild, storiesHeld } from "@cawco/core/stage-build";

/** A design as a page shows it: its build, and the workspace its states files are in. */
interface ShownDesign {
  build: MediaBuild | undefined;
  workspace: string | undefined;
}

/** By design, each story of the page's `pieces` (its Canvas and Preview pieces, in its program's order) that it draws in itself, as `file:Story`. */
export function drawnInPage(
  pieces: readonly { id: string; stories?: readonly string[] }[],
  designOf: (id: string) => ShownDesign
): Map<string, string[]> {
  const shown = pieces.map((piece) => ({ ...piece, ...designOf(piece.id) }));
  const place = shown.find((one) => one.workspace !== undefined)?.workspace;
  /** Each story that takes no window of its own. */
  const drawn = shown.flatMap(({ build, id, stories = [], workspace }) => {
    if (!(build?.state === "built" && build.page && workspace === place)) {
      return [];
    }
    const { screens, seeds } = build.page;
    return storiesHeld(build.stories, stories).flatMap(({ file, story }) => {
      const ref = fileStoryRef(file, story);
      const rests = build.sizes?.[file]?.[story];
      return rests?.floats !== false ||
        rests.typable !== true ||
        screens.includes(ref)
        ? []
        : [{ file, id, ref, seeds: seeds.includes(file) }];
    });
  });
  const inPage = new Map<string, string[]>();
  for (const { file, id, ref, seeds } of drawn) {
    const beside = drawn.filter((one) => one.id === id && one.file === file);
    if (!(seeds && beside.length > 1)) {
      inPage.set(id, [...(inPage.get(id) ?? []), ref]);
    }
  }
  return inPage;
}
