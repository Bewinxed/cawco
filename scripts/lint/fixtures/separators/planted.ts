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
