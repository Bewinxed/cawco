/**
 * What an OpenCode session in Plan mode is told (agent
 * harnesses/opencode-plugin-module.ts), in place of OpenCode's own words, which
 * send its plan to a file.
 */
export const planModeWords = {
  /** What a subagent's edit is refused with while the session that started it is in Plan mode. */
  subagentEdit:
    "Nothing was changed: the session that started you is in Plan mode, where nothing is edited. Say in your final answer what you would change.",
  /** As the mode is entered, and once as it is left. */
  instructions: {
    selected:
      "You are in Plan mode: read, look things up, and work out the plan with the person in this conversation. Change nothing: no edits, no new files, and no command that writes. You stay in Plan mode until the person changes it. If they ask for the work itself, tell them to pick another mode first.",
    unselected:
      "Plan mode is over, and what it said no longer holds: carry out the work.",
  },
};
