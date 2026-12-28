/** How a session goes on whose start waits for a place that is away, as each sentence that says what it waits for ends. */
export const goesOnWords = {
  /** The hub starts it once the place is back (hub places-back.ts). */
  byItself: "the session goes on by itself",
  /** The hub is from before it did: only a message starts it. */
  whenTold: "send the session a message to start it",
  /** `waits`, such a sentence, beside an older hub. One that nothing starts again says neither. */
  olderHub: (waits: string): string =>
    waits.replace(goesOnWords.byItself, goesOnWords.whenTold),
};
