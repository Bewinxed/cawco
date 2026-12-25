/** A form an MCP server (or an agent's plugin) puts to the person, on the question card, whichever agent runs the session: what the card says, and what the session is told of one nobody was shown. */
export const formWords = {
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
  /** A page the server wants opened: its card's header when the server names none, its question, and its one answer. */
  page: "Open a page",
  openPage: (url: string) =>
    `Open this page and finish there, then choose Done: ${url}`,
  opened: "Done",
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
};
