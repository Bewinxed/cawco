/** What a person or a session's model reads of a Codex session, beside the words every harness shares. */
export const codexWords = {
  /** An MCP server's form, as its card and what a session is told name it. */
  form: {
    /** Over its first question: which server asks, and its own message. */
    asks: (server: string, message: string) => `**${server}** asks: ${message}`,
    /** Under that, for an answer the field doesn't take. */
    refused: (field: string, answer: string, needs: string) =>
      `“${answer}” doesn't fit ${field}. It needs ${needs}.`,
    /** What a field needs, after "It needs". */
    needs: {
      choice: "one of its choices",
      choices: "answers from its choices",
      number: "a number",
      wholeNumber: "a whole number",
      text: "text",
      formats: {
        date: "a date, like 2026-12-25",
        "date-time": "a date and time, like 2026-12-25T18:00:00Z",
        email: "an email address",
        uri: "a web address, like https://example.com",
      },
      between: (from: number, to: number) => `from ${from} to ${to}`,
      atLeast: (from: number) => `of ${from} or more`,
      atMost: (to: number) => `of ${to} or less`,
      characters: "characters",
    },
    yes: "Yes",
    no: "No",
    /** The option that leaves a field the server doesn't require unanswered. */
    leaveOut: "Leave it blank",
    /** Under the value the form starts with. */
    suggested: "Default",
    /** What the model reads of a form its person was not shown. */
    notShown: (server: string, why: string) =>
      `cawco: ${server} asked for a form that was not shown to the person, because ${why}. It was declined, and nobody was asked.`,
    unread: "it asks for something other than text, a number or a choice",
    verification: "it asks them to prove who they are to OpenAI",
  },
  /** Why a conversation can't go back to a message, or branch from one. */
  rewind: {
    /** The message was sent while a turn already ran, and Codex goes back by whole turns. */
    midTurn:
      "Codex was already working when this message was sent, so it can't go back to just before it. Edit the message that started that work instead.",
    noMessage:
      "Codex no longer has that message, so nothing can branch from it.",
  },
};
