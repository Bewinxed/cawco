/**
 * Planted seams in a module of the product's words, each where
 * house/no-separator-glyph must report it (expected.txt): every string here
 * is read by a person, so a spaced slash or dash counts as a seam's mark
 * does. A range, a list's bullet and a path are left.
 */
export const plantedWords = {
  stopped: (name: string) => `Stopped at ${name}'s limit · Caw is off`,
  hint: "Message Caw  /  for commands",
  late: "Offline – it syncs when back",
  range: "Mon–Fri",
  list: "## Where these stand\n- an item",
  path: (dir: string) => `${dir}/notes.md`,
  line: (parts: string[]) => parts.join(" · "),
};
