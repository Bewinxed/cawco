/**
 * The keys an artifact's `state` keeps a page's fields under (fields.ts), as
 * the page and the doc's worker both read them: a field alone under its name
 * has that name; of several that each hold an answer of their own, each has
 * the name and what tells it apart after {@link PART}.
 */
const PART = "#";

/** The key of the field `which` tells apart among those named `name`. */
export const partKey = (name: string, which: string): string =>
  `${name}${PART}${which}`;

/** Whether `key` is a field named `name`'s: the name itself, or one of its fields' ({@link partKey}). */
export const keyIsOf = (key: string, name: string): boolean =>
  key === name || key.startsWith(partKey(name, ""));
