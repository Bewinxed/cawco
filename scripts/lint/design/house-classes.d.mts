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

/** An overflow that scrolls down the page, so its foot is a fold. */
export declare const BLOCK_SCROLL: RegExp;
/** Each element's classes in a file's model (model.mjs `modelOf`). */
export declare function elementGroups(model: unknown): ElementGroup[];
/** Why a scroller may keep no lift room, or null where it must. */
export declare function foldRoomAllowed(
  file: string,
  group: ElementGroup,
  scrolls: Entry[]
): string | null;
