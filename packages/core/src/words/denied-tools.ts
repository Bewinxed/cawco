/** The words of a denied tool: its refusal at call time, a fleet denial's write refused, and its write's approval card. */
export const deniedToolWords = {
  /** What a session reads when it calls a tool denied to it and the denial names no replacement. */
  refused: (tool: string) => `cawco: ${tool} is denied to this session.`,
  /** What a session reads when it calls a tool denied to it whose denial names `instead`. */
  refusedInstead: (tool: string, instead: string) =>
    `cawco: ${tool} is denied to this session. Use ${instead} instead.`,
  /**
   * What a session reads when it calls its harness's own question tool, off
   * in every CawCo session: `ask` is CawCo's ask as its harness names it
   * (core cawco-tools.ts `askToolOn`).
   */
  questionInstead: (tool: string, ask: string) =>
    `cawco: ${tool} is off in CawCo, and nothing was asked. Ask the person with ${ask} instead, with \`recommended: true\` on the option you recommend.`,
  /** A subagent's call of its harness's question tool: it reaches nobody, and its answer goes to the session that started it. */
  questionInSubagent: (tool: string) =>
    `cawco: ${tool} is off in CawCo, and nothing was asked. This session is a subagent: put the question in your final answer, and the session that started you reads it.`,
  blankTool: "a denied tool needs a name",
  blankInstead: (tool: string) => `the replacement for “${tool}” is blank`,
  notDenied: (tool: string) => `the fleet does not deny “${tool}”`,
  /**
   * An `admin_denied_tools_write` card, said against the fleet's denials as
   * they stand: a put on a tool denied already changes only its replacement.
   */
  card: {
    deny: (tool: string) => `Deny ${tool}`,
    allow: (tool: string) => `Allow ${tool} again`,
    useInstead: (tool: string, instead: string) =>
      `Use ${instead} instead of ${tool}`,
    dropInstead: (tool: string) => `Clear replacement for ${tool}`,
    unchanged: (tool: string) => `No change to ${tool}`,
    notDenied: (tool: string) => `${tool} isn't denied`,
    insteadKey: "use instead",
    affectsKey: "affects",
    affects: "every session started after it",
    none: "none",
    was: (now: string, was: string) => `${now} (was: ${was})`,
  },
};
