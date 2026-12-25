/**
 * What a reply's block shows of a design (its Preview of a component
 * artifact, tsk-599), and the still the hub keeps of each drawing for the
 * block's version (hub block-stills.ts): a replaced block stands as the
 * picture its design drew when that version was written, never the design
 * as it is now and never a placeholder of it.
 *
 * The block and the hub read the same drawings ({@link designDrawings}) and
 * name a still by the same key ({@link blockStillKey}): the block's name,
 * its fence's program and the drawing ({@link drawingOf}), so a block finds its
 * own version's still from what it holds, with no id of the reply between.
 */

import { fnv1a } from "./fnv1a";
import type { ParkedDirection } from "./parked";
import {
  answersOf,
  canvasOf,
  directionKey,
  distinctDirections,
  fileStoryRef,
} from "./stage";
import type { MediaBuild } from "./stage-build";

/** The drawings of a design as a block's Preview shows them: one alone, or its directions side by side. */
export interface DesignDrawings {
  /** One drawing alone, or each direction side by side with the graph's own pick. */
  alone: boolean;
  /** What the one drawing is picked between by using it: the design's directions that are its live story's answers; none for any other drawing. */
  answered?: ParkedDirection[];
  drawings: ParkedDirection[];
}

/** The one live story `direction` is an answer of, as a drawing of its own, called `title`: what a pick answered in it draws. */
export const liveStoryOf = (
  { file, size, story }: ParkedDirection,
  title: string
): ParkedDirection => ({
  file,
  key: file,
  line: "",
  name: title,
  story,
  ...(size ? { size } : {}),
});

/**
 * The drawings a block's Preview of the design at stage address `stage`,
 * titled `title`, shows:
 * - `frame` names one direction, by its name or its file, or one story, by
 *   its export: that one alone;
 * - directions that are one live story's answers and no `frame`: that story
 *   alone, and what it answers;
 * - two or more directions and no `frame`: each side by side;
 * - else its one direction, or its first file's first named story.
 */
export const designDrawings = (
  stage: string,
  title: string,
  frame: string | null
): DesignDrawings => {
  const canvas = canvasOf(stage);
  const named = canvas.spec.named ?? {};
  const directions = distinctDirections(canvas.spec.directions ?? []).map(
    (one): ParkedDirection => ({
      file: one.file,
      key: directionKey(one),
      name: one.name,
      line: one.line,
      story: named[one.file]?.[0] ?? null,
      ...(one.answer === undefined ? {} : { answer: one.answer }),
      ...(one.args ? { args: one.args } : {}),
      ...(one.recommended ? { recommended: true } : {}),
    })
  );
  if (frame) {
    const direction = directions.find(
      (one) => one.name === frame || one.key === frame
    );
    if (direction) {
      return { alone: true, drawings: [direction] };
    }
    const file =
      Object.entries(named).find(([, stories]) =>
        stories.includes(frame)
      )?.[0] ??
      canvas.files[0] ??
      "";
    return {
      alone: true,
      drawings: [{ file, key: file, name: title, line: "", story: frame }],
    };
  }
  const [first] = directions;
  if (first && answersOf(directions).length > 0) {
    return {
      alone: true,
      answered: directions,
      drawings: [liveStoryOf(first, title)],
    };
  }
  if (directions.length >= 2) {
    return { alone: false, drawings: directions };
  }
  if (first) {
    return { alone: true, drawings: [first] };
  }
  const file = canvas.files[0] ?? "";
  return {
    alone: true,
    drawings: [
      {
        file,
        key: file,
        name: title,
        line: "",
        story: named[file]?.[0] ?? null,
      },
    ],
  };
};

/**
 * The story a drawing shows, as `file:Story`: the one it names, else its
 * file's first as `build` holds it. A design folder's page has none, and is
 * named by its file alone; so is a file the build holds no story of, which
 * the Preview then says.
 */
export const drawnStory = (
  { file, story }: Pick<ParkedDirection, "file" | "story">,
  build: MediaBuild | undefined
): string =>
  fileStoryRef(
    file,
    story ??
      (build?.state === "built"
        ? (Object.keys(build.stories[file] ?? {})[0] ?? "")
        : "")
  );

/**
 * The width the hub draws a page's still at, a page's or a design folder's,
 * which lays itself out to its frame: one alone at the reply's measure, a
 * phone's width each where directions stand side by side. A story's still
 * is drawn in its own window (stage.ts `storyWindow`).
 */
export const blockStillWidth = (alone: boolean): number => (alone ? 768 : 390);

/** The two schemes a still is kept in, as the dashboard draws in either. */
export const BLOCK_STILL_SCHEMES = ["light", "dark"] as const;

/**
 * One drawing, as a still's key names it: its direction (its states file,
 * with the args it sets) and its story, so two options drawing two
 * stories of one file, or one story in two directions, keep two stills.
 */
export const drawingOf = (drawing: ParkedDirection): string =>
  drawing.story ? `${drawing.key}:${drawing.story}` : drawing.key;

/** Hex of 32 bits, padded. */
const hex = (value: number): string => value.toString(16).padStart(8, "0");

/**
 * The key a still of one drawing of block `block`'s version is kept by:
 * its name, its fence's program and the drawing's states file, hashed. A
 * later version under the same name holds another program, so another
 * key; a fence written again word for word shares the first one's still,
 * which the hub keeps once and never replaces.
 */
export const blockStillKey = (
  block: string,
  source: string,
  file: string
): string => {
  const text = `${block}\u0000${source}\u0000${file}`;
  return `${hex(fnv1a(text))}${hex(fnv1a(`${file}\u0000${text}`))}`;
};

/** A still's key as the hub's route takes it. */
export const BLOCK_STILL_KEY = /^[0-9a-f]{16}$/u;
