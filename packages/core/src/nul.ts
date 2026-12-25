/** Where `text` holds its first NUL, as `line 3, column 7`; undefined when it holds none. */
export const nulIn = (text: string): string | undefined => {
  const at = text.indexOf("\0");
  if (at === -1) {
    return;
  }
  const lines = text.slice(0, at).split("\n");
  return `line ${lines.length}, column ${(lines.at(-1)?.length ?? 0) + 1}`;
};
