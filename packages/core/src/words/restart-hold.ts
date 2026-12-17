/**
 * What a session's tool call reads when this machine's agent restarts under
 * it and the hold could not carry it through (agent mcp-resume.ts,
 * mcp-oauth.ts): each says whether the call ran, so the model knows whether
 * calling it again could run it twice.
 */
export const restartHoldWords = {
  /** The hold's bound passed before the restart was over: the call never started. */
  outlasted: (minutes: number) =>
    `This machine's agent was still restarting ${minutes} minutes after this call was made, so it was not started. Call it again.`,
  /** The next agent found no record of a call it was asked to carry on. */
  lost: "This machine's agent restarted while this call was in its hands, and the next one holds no record of it, so it did not send it again. Look at what it would have done before calling it again.",
  /** A pi session's call found no agent on this machine for as long as it waits for one (agent delegation.ts). */
  agentAway: (seconds: number, last: string) =>
    `This machine's CawCo agent did not answer within ${seconds} s (last: ${last}), so whether the call ran is not known. Look at what it would have done before calling it again.`,
} as const;
