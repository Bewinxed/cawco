/**
 * Planted seams in a dashboard module, each where house/no-separator-glyph
 * must report it (expected.txt): a seam's mark in any string, and a join on
 * a spaced slash. A spaced slash in a string of code is the code's.
 */
export const facts = (machine: string, count: number): string =>
  `${machine} • ${count} sessions`;
export const crumbs = (parts: string[]): string => parts.join(" / ");
export const command = "git log --oneline | head";
export const logged = (line: string): void => console.info(`read · ${line}`);
/**
 * A list's bullet opening its line stands, after a line feed or after the
 * line's indent; a mark alone as a table's glyph stands. A bullet that opens
 * a string with no line before it, and a mark alone that is no table's
 * glyph, are seams.
 */
export const listed = (indent: string, item: string): string =>
  `${indent}• ${item}`;
export const lines = "Changed:\n• the rail\n  • its rows";
export const MARKERS: Record<string, string> = { disc: "•" };
export const tail = "• 3 sessions";
export const between = (a: string, b: string): string => [a, "·", b].join("");
