/**
 * The rights one session holds over another's work or the session itself
 * (hub reach.ts `reaches`): `see`, to read its files, open a view of them
 * and read its artifacts, pins and report; `copy`, to copy its whole tree
 * (`delegate from`) or run a command there (a preview's `serve`); `message`,
 * to `handoff` to its session. Copy holds see; message holds neither, nor
 * they it. Giving finished work another turn is no right of these: who may
 * is work-items.ts `reopens`.
 */
export const REACH_RIGHTS = ["see", "copy", "message"] as const;

export type ReachRight = (typeof REACH_RIGHTS)[number];

/** Whether `value` is one of the {@link REACH_RIGHTS}. */
export const isReachRight = (value: unknown): value is ReachRight =>
  REACH_RIGHTS.some((right) => right === value);

/**
 * The tool a delegate's ask for reach is recorded under (delegate_events
 * `toolName`): its parent answers it with `answer_delegate`, and the person
 * on the delegate's card (hub reach-calls.ts `answer`).
 */
export const REACH_ASK_TOOL = "reach_ask";
