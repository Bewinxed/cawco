/** What is said of words typed on a page that couldn't go back where they were typed (core typed-words.ts). */
export const typedWords = {
  /** The unsent comment they wait in, named for where they were typed: a card's note, his own answer to it, or a field. */
  from: (label: string, field: "answer" | "field" | "note") =>
    ({
      answer: `Your answer to “${label}”`,
      field: `Typed in “${label}”`,
      note: `Your note on “${label}”`,
    })[field],
  /** A pick among them, by its options. */
  picked: (options: readonly string[]) => `Picked ${options.join(", ")}`,
  /** Beside the page they were typed on. */
  waiting:
    "Some of what you wrote on this page couldn't be put back. It's in the page's comments, unsent.",
};
