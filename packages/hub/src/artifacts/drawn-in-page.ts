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
 *   styles in one document would restyle the first's;
 * - one whose stylesheets restyle another option's drawing, or whose own
 *   another's would ({@link together}): the person would compare drawings that
 *   aren't true.
 * Each of those stands in a frame of its build's own page, as does one of a
 * build kept from before a page could draw it.
 */
import { fileStoryRef } from "@cawco/core/stage";
import {
  type BuiltSheet,
  type BuiltSheets,
  type MediaBuild,
  storiesHeld,
} from "@cawco/core/stage-build";

/** A design as a page shows it: its build, what that build's stylesheets do, and the workspace its states files are in. */
interface ShownDesign {
  build: MediaBuild | undefined;
  sheets: BuiltSheets | undefined;
  workspace: string | undefined;
}

/** A story a page may draw in itself. */
interface Candidate {
  file: string;
  /** The stylesheets of its build it doesn't load that would hit its drawing (core `StorySheets`). */
  hitBy: ReadonlySet<string>;
  id: string;
  /** Every stylesheet of its build: what {@link hitBy} weighed. */
  known: Readonly<Record<string, BuiltSheet>>;
  ref: string;
  /** What its scripts put in the document that hits any element there is (core `BuiltSize.restyles`). */
  restyles: string;
  /** Each stylesheet it loads, by its key, in order. */
  sheets: ReadonlyMap<string, BuiltSheet>;
}

/** The layers a story's sheets name, in the order a document gives them their places. */
const layersOf = ({ sheets }: Candidate): string[] => [
  ...new Set([...sheets.values()].flatMap(({ layers }) => layers)),
];

/** Whether stylesheet `key` of another story's hits `one`'s drawing: as `one`'s own build weighed it, or, a sheet of another design's, by the marks `one`'s own sheets speak of. */
function hitBy(one: Candidate, key: string, { hits }: BuiltSheet): boolean {
  if (key in one.known) {
    return one.hitBy.has(key);
  }
  const marks = new Set(
    [...one.sheets.values()].flatMap((sheet) => sheet.marks)
  );
  return hits.some((needed) => needed.every((mark) => marks.has(mark)));
}

/** Whether `one` loads a stylesheet `other` doesn't that changes how `other` is drawn: it hits it, or gives a name `other` uses something else. */
const changes = (one: Candidate, other: Candidate): boolean =>
  [...one.sheets].some(
    ([key, sheet]) =>
      !other.sheets.has(key) &&
      (hitBy(other, key, sheet) ||
        Object.entries(sheet.names).some(([name, given]) =>
          [...other.sheets.values()].some(
            ({ names }) => (names[name] ?? given) !== given
          )
        ))
  );

/** Whether `one` and `other` name two layers in opposite orders: the document has one order, the first's. */
function layersCross(one: Candidate, other: Candidate): boolean {
  const theirs = layersOf(other);
  const places = layersOf(one)
    .map((layer) => theirs.indexOf(layer))
    .filter((place) => place !== -1);
  return places.some((place, at) => at > 0 && place < (places[at - 1] ?? 0));
}

/** Whether `one` and `other` can't share a document: one of them would be drawn otherwise than it is alone. */
const atOdds = (one: Candidate, other: Candidate): boolean =>
  one.restyles !== other.restyles ||
  changes(one, other) ||
  changes(other, one) ||
  layersCross(one, other);

/**
 * The stories of `drawn` that stand in one document as each stands alone:
 * the one at odds with the most of the rest is left out, the last of them
 * where several are, until none is at odds with another.
 */
function together(drawn: readonly Candidate[]): Candidate[] {
  let kept = [...drawn];
  for (;;) {
    const odds = kept.map(
      (one) =>
        kept.filter((other) => other !== one && atOdds(one, other)).length
    );
    const most = Math.max(0, ...odds);
    if (most === 0) {
      return kept;
    }
    kept = kept.toSpliced(odds.lastIndexOf(most), 1);
  }
}

/** By design, each story of the page's `pieces` (its Canvas and Preview pieces, in its program's order) that it draws in itself, as `file:Story`. */
export function drawnInPage(
  pieces: readonly { id: string; stories?: readonly string[] }[],
  designOf: (id: string) => ShownDesign
): Map<string, string[]> {
  const shown = pieces.map((piece) => ({ ...piece, ...designOf(piece.id) }));
  const place = shown.find((one) => one.workspace !== undefined)?.workspace;
  /** Each story that takes no window of its own. */
  const drawn = shown.flatMap(
    ({ build, id, sheets, stories = [], workspace }) => {
      if (!(build?.state === "built" && build.page && workspace === place)) {
        return [];
      }
      const { screens, seeds } = build.page;
      return storiesHeld(build.stories, stories).flatMap(({ file, story }) => {
        const ref = fileStoryRef(file, story);
        const rests = build.sizes?.[file]?.[story];
        const weighed = sheets?.stories[file]?.[story];
        return rests?.floats !== false ||
          rests.typable !== true ||
          rests.restyles === undefined ||
          !weighed ||
          screens.includes(ref)
          ? []
          : [
              {
                file,
                hitBy: new Set(weighed.hitBy),
                id,
                known: sheets.read,
                ref,
                restyles: rests.restyles,
                seeds: seeds.includes(file),
                sheets: new Map(
                  weighed.loads.flatMap((key) => {
                    const sheet = sheets.read[key];
                    return sheet ? [[key, sheet] as const] : [];
                  })
                ),
              },
            ];
      });
    }
  );
  const free = drawn.filter(
    ({ file, id, seeds }) =>
      !seeds ||
      drawn.filter((one) => one.id === id && one.file === file).length === 1
  );
  const inPage = new Map<string, string[]>();
  for (const { id, ref } of together(free)) {
    inPage.set(id, [...(inPage.get(id) ?? []), ref]);
  }
  return inPage;
}
