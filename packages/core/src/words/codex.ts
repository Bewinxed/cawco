import { leakWords } from "./leaks";

/** What a person or a session's model reads of a Codex session, beside the words every harness shares. */
export const codexWords = {
  /** Why what Codex stored can't be read while the machine's Codex is another release (`installed`; null: none, or one that says no version). Ends a sentence that names the sessions. */
  readingTakes: (wanted: string, installed: string | null) =>
    `reading them takes Codex ${wanted}, and ${installed ? `${installed} is installed` : "that release isn't installed"}`,
  /** The boundary the session's commands run in stopped and another runs: the commands that went with it. */
  boundaryBack: (commands: readonly string[]) => {
    const it = commands.length === 1 ? "it" : "them";
    return `cawco: this workspace's boundary stopped and another was started, so what ran in it was cut off: ${commands.map((command) => `\`${command}\``).join(", ")}. Start ${it} again if you still need ${it}.`;
  },
  /**
   * CawCo ended a command the session had running, one of the turn it cut or
   * one kept from before, as it was interrupted or its work item ended:
   * Codex's own word on an interrupt is that its commands may still run.
   * `printed` is what is known of its end.
   */
  commandStopped: (
    command: string,
    why: "finished" | "interrupted",
    printed: string
  ) =>
    `[CawCo] ${why === "interrupted" ? "The interrupt" : "Your work item's end"} also ended this command you had running: ${command}${printed ? `\n\n${printed}` : ""}`,
  /**
   * How a command that has to last is run, in a session's instructions. Codex
   * ends what a command leaves behind it (openai/codex#70729, #10860), and
   * without a terminal a command it keeps can be lost while the model looks
   * at a picture (openai/codex#46702).
   */
  longCommands: `# Commands that keep running

Codex ends what a command leaves running behind it, so a job started with \`&\`, \`nohup\` or \`disown\` dies soon after its command returns. Run a dev server, a watcher, or a long build or test run as the \`exec_command\` itself, with \`tty: true\`. It returns a \`session_id\` and keeps running, past the end of your turn too, until it ends or this session does. Read it with \`write_stdin\`. If it ends while you are idle, that starts your next turn, with its output.`,
  /** A command of the session's left processes running behind it: what {@link leakWords.left} says, and what lasts in Codex instead. */
  leftBehind: (count: number, named: string, more: number, where: string) => {
    const it = count === 1 ? "it" : "them";
    return `${leakWords.leftStill(count, named, more, where)} Codex doesn't keep ${it}: most of what a command leaves behind it ends within 80 seconds, and it never lists the rest. If you need ${it}, run ${count === 1 ? "that command" : "each command"} again as the \`exec_command\` itself, with \`tty: true\` and no \`&\`, \`nohup\` or \`disown\`: it returns a \`session_id\`, keeps running after your turn, and \`write_stdin\` reads it. If not, end ${it}.`;
  },
  /** A call refused as an update is undone: the version that is back checks no Codex call, and `what` might have refused this one. */
  callUnchecked: (what: "commands" | "hooks") =>
    `cawco: this call did not run. CawCo went back to an earlier version while you worked, and that version can't check the call against ${what === "commands" ? "the person's Codex rules" : "the fleet's hooks"}. End your turn now and say what is left to do. The session then starts again on that version, and calls run there.`,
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
