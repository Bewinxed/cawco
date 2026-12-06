/** The words of a denied tool: its refusal at call time, and a fleet denial's write refused. */
export const deniedToolWords = {
  /** What a session reads when it calls a tool denied to it and the denial names no replacement. */
  refused: (tool: string) => `cawco: ${tool} is denied to this session.`,
  /** What a session reads when it calls a tool denied to it whose denial names `instead`. */
  refusedInstead: (tool: string, instead: string) =>
    `cawco: ${tool} is denied to this session. Use ${instead} instead.`,
  blankTool: "a denied tool needs a name",
  blankInstead: (tool: string) => `the replacement for “${tool}” is blank`,
  notDenied: (tool: string) => `the fleet does not deny “${tool}”`,
};
