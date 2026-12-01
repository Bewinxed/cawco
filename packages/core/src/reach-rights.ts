/**
 * The rights one session holds over work another made (hub reach.ts
 * `reaches`): `see`, to read its files, open a view of them and read its
 * artifacts, pins and report; `copy`, to copy its whole tree
 * (`delegate from`) or run a command there (a preview's `serve`). Copy holds
 * see. Giving another session a turn is no right of these: who may is
 * work-items.ts `reopens`.
 */
export const REACH_RIGHTS = ["see", "copy"] as const;

export type ReachRight = (typeof REACH_RIGHTS)[number];
