// What the codemods read of house-classes.mjs (scripts/codemods/fold-room.ts).

/** A class at its place in its file. */
interface Entry {
  end: number;
  name: string;
  start: number;
}

/** The classes that style one element, and its tag where a tag holds them. */
interface ElementGroup {
  entries: Entry[];
  tag: string | null;
}

/** An overflow that clips down the page, so its foot is a fold. */
export declare const FOLDS: RegExp;
/** Each element's classes in a file's model (model.mjs `modelOf`). */
export declare function elementGroups(model: unknown): ElementGroup[];
/** Whether a clip's content can never hold a lifted piece. */
export declare function holdsFlat(
  group: ElementGroup,
  bases: string[]
): boolean;
