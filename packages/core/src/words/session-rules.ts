import { andList } from "@cawco/providers/names";

const counted = (
  count: number,
  one: string,
  more: string
): readonly string[] =>
  count > 0 ? [count === 1 ? `a ${one}` : `${count} ${more}`] : [];

/**
 * What a session says of the rules it started with that changed since, and
 * that its harness keeps until its next start. The agent says them from here;
 * the app draws them as they come.
 */
export const sessionRulesWords = {
  /** Claude Code still holds rules that were removed (agent claude-rules.ts `KeptRules`). */
  kept: ({
    allow,
    folders,
    hooks,
    others,
  }: {
    readonly allow: readonly string[];
    readonly folders: readonly string[];
    readonly hooks: number;
    readonly others: number;
  }) =>
    `Removed since this session started, and kept until it restarts: ${andList([
      ...counted(allow.length + others, "permission rule", "permission rules"),
      ...counted(folders.length, "folder", "folders"),
      ...counted(hooks, "hook", "hooks"),
    ])}. It sleeps when idle, and the next message wakes it without them.`,
  /** What a harness reads only as it starts, with some changed since: the fleet's denied tools, an extension, a plugin's server. */
  startedOtherwise: ({
    allowed,
    denied,
    removed,
    updated,
  }: {
    readonly allowed: readonly string[];
    readonly denied: readonly string[];
    readonly removed: readonly string[];
    readonly updated: readonly string[];
  }) =>
    `Changed since this session started, and in force once it restarts: ${[
      ...(denied.length > 0 ? [`${andList([...denied])} denied`] : []),
      ...(allowed.length > 0 ? [`${andList([...allowed])} allowed again`] : []),
      ...(removed.length > 0 ? [`${andList([...removed])} removed`] : []),
      ...(updated.length > 0 ? [`${andList([...updated])} updated`] : []),
    ].join(
      ", "
    )}. It sleeps when idle, and the next message wakes it with the change.`,
};
