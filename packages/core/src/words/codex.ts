/** What a person or a session's model reads of a Codex session, beside the words every harness shares. */
export const codexWords = {
  /** Why a conversation can't go back to a message, or branch from one. */
  rewind: {
    /** The message was sent while a turn already ran, and Codex goes back by whole turns. */
    midTurn:
      "Codex was already working when this message was sent, so it can't go back to just before it. Edit the message that started that work instead.",
    noMessage:
      "Codex no longer has that message, so nothing can branch from it.",
  },
};
