/** What a person or a session's model reads of a Codex session, beside the words every harness shares. */
export const codexWords = {
  /** The boundary the session's commands run in stopped and another runs: the commands that went with it. */
  boundaryBack: (commands: readonly string[]) => {
    const it = commands.length === 1 ? "it" : "them";
    return `cawco: this workspace's boundary stopped and another was started, so what ran in it was cut off: ${commands.map((command) => `\`${command}\``).join(", ")}. Start ${it} again if you still need ${it}.`;
  },
  /** Why a session's process was ended and started again: its next one runs commands. */
  noBoundary:
    "this workspace's boundary had stopped, and Codex could run no command in the next one without starting again",
  /** Why a conversation can't go back to a message, or branch from one. */
  rewind: {
    /** The message was sent while a turn already ran, and Codex goes back by whole turns. */
    midTurn:
      "Codex was already working when this message was sent, so it can't go back to just before it. Edit the message that started that work instead.",
    noMessage:
      "Codex no longer has that message, so nothing can branch from it.",
  },
};
