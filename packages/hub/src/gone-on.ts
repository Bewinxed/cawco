/**
 * What came of asking for a session's continuation (continuations.ts
 * `goOnOnce`): its job filed, the session going on already (nothing of what
 * was asked is in that one), or why it can't.
 */
export type GoneOn =
  { kind: "filed" } | { kind: "going-on" } | { kind: "refused"; why: string };
