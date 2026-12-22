/**
 * What a page's answers are refused with when no press of the person's on
 * their control made them (core page-writes.ts, preview overlay witness.ts):
 * the page's own script writes no pick, answer, note or Send.
 */
export const pageWritesWords = {
  /** A write the overlay refuses to the page's script before it leaves the page: the person did nothing to hear about. */
  notPressed:
    "Only the person's own press on its control writes a page's answers.",
  /** What a framed page's own script hears of a write: the page is only shown there, and keeps nothing. */
  onlyShown:
    "This page is only shown here: it keeps its answers in the artifact panel and in a tab of its own.",
  /** The hub's refusal of a comment, a reply, a resolve or a deletion from a doc socket that holds no page's write key (hub artifacts gate.ts). */
  unkeyedWords:
    "A comment on a page is the person's own words: a script on the page writes, changes and deletes none.",
  /** The hub's refusal of a pick from a doc socket that holds no page's write key (hub artifacts gate.ts). */
  unkeyedPick:
    "A pick on a page is the person's own press: a script on the page writes none.",
  /** The hub's refusal of a Send that holds no page's write key (hub preview-control.ts). */
  unkeyedSend:
    "A page's Send is the person's own press: a script on the page sends none.",
};
