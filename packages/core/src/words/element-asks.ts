/** The words of an agent's question on an element of the screen it asks about (dashboard cawco/question, core element-asks.ts). */
export const elementAskWords = {
  pick: "Pick this one",
  /** Puts the question away unanswered: it waits, and is asked again when its screen is opened again. */
  answerLater: "Answer later",
  /** The composer's card of a question asked on a screen: it opens that screen, where it is answered. */
  answerOnScreen: "Answer on the screen",
  picked: (name: string) => `Picked: ${name}`,
  /** Where a walk of questions stands: the open one's place among them. */
  count: (at: number, of: number) => `${at} of ${of}`,
  /** A question whose element the page no longer has, by what the agent called it. */
  /** `artifact_ask` refused: no element on the artifact's current page matches one it named. */
  noSuchElement: (
    artifact: string,
    missing: readonly {
      like: readonly string[];
      selector: string;
      text?: string;
    }[]
  ) =>
    `Nothing was asked: on the current preview of ${artifact}, ${missing
      .map(
        (one) =>
          `no element matches ${one.selector}${one.text && one.like.length > 0 ? ` (the elements reading "${one.text}": ${one.like.join(", ")})` : ""}`
      )
      .join(
        "; "
      )}. Name each element by a selector the page matches now and ask again.`,
  /** An answer from an artifact's own tab to anything but an open question on its artifact's elements. */
  tabRefused:
    "This tab answers only an open question on its own artifact's elements.",
  gone: (what: string) => `It was about ${what}. The page no longer has it.`,
};
