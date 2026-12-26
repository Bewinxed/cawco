/** What a session reads of a question off the person's list while what it asks about is changed (hub changing.ts). */

/** One question that leaves the list, by its link; `ask`: its request id, when it is the session's own ask. */
interface Leaving {
  ask?: string;
  link: string;
}

export const changingLines = {
  /** The section of a comments delivery that names the questions those comments take off the list, and what brings each back. */
  leaves: (questions: readonly Leaving[]): string =>
    [
      "## Off his list while you work on this",
      ...questions.map(({ ask, link }) =>
        ask
          ? `- ${link}: put it back with ask, replaces "${ask}" and since.`
          : `- ${link}: put it back with artifact_update or artifact_show and since.`
      ),
      "Each goes back by itself when your work ends; since says what changed, or why it stands as it is. A comment that is his answer is recorded with record_pick.",
    ].join("\n"),
  /** A question withdrawn until something ends (`question_close`'s `until`). */
  withdrawnUntil: (link: string, until: string | null): string =>
    `${link} is off the person's list. It comes back by itself when ${until === null ? "your work ends, saying so if what it asks about changed" : `${until} ends, saying how that went`}. To put it back sooner, ask it again with what changed.`,
  /** An open question's line while it is off the list, by what brings it back. */
  offList: (until: string | null): string =>
    `off his list until ${until ?? "the work on it"} ends`,
  /** Another question of the session's that is off the list, as it asks one about the same thing. */
  alsoOff: (questions: readonly Required<Leaving>[]): string =>
    ` ${questions.map(({ ask, link }) => `${link} (${ask})`).join(", ")} on the same thing ${questions.length === 1 ? "is" : "are"} off his list and will come back: if this one replaces ${questions.length === 1 ? "it" : "them"}, withdraw ${questions.length === 1 ? "it" : "each"} with question_close.`,
  /** What a question is withdrawn until has ended already. */
  untilEnded: (label: string, state: string): string =>
    `${label} is ${state} already, so the question stays on his list. Name what still changes it, or leave it.`,
  /** `until` beside `taken`. */
  untilTaken:
    'until goes with as: "withdrawn": a question taken has his answer, and doesn\'t come back.',
} as const;
