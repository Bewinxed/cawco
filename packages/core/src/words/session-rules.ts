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
    settings,
  }: {
    readonly allow: readonly string[];
    readonly folders: readonly string[];
    readonly hooks: number;
    readonly others: number;
    readonly settings: number;
  }) =>
    `Removed since this session started, and kept until it restarts: ${andList([
      ...counted(allow.length + others, "permission rule", "permission rules"),
      ...counted(folders.length, "folder", "folders"),
      ...counted(hooks, "hook", "hooks"),
      ...counted(settings, "setting", "settings"),
    ])}. It sleeps when idle, and the next message wakes it without them.`,
  /** What Claude Code lets through now and didn't as its agent last ran (agent claude-rules.ts `gainedOf`). */
  gained: (names: readonly string[]) =>
    `Allowed in this session now, and not before: ${andList([...names])}. The fleet's rows of Claude Code settings that reach it add up. To see which row allows what, ask a session to list them.`,
  /** Claude Code runs without settings CawCo gave it (agent claude-rules.ts `lackedOf`), or with none of them (`all`), so the session was stopped. */
  lacked: (paths: readonly string[], all: boolean) =>
    `Claude Code ${all ? "took none of the settings this session was given" : `didn't take some of the settings this session was given: ${andList(paths.map((path) => `\`${path}\``))}`}. The session was stopped, and what it hasn't read is kept. Update Claude Code on this machine, or undo the last change to the fleet's Claude Code settings, then start the session again.`,
  /**
   * An organization's managed Claude Code settings don't let a workspace
   * session run on the hooks it is given (agent claude-hooks-lock.ts
   * `managedRefusal`): `merge`, they are to be merged with CawCo's; `off`, the
   * settings of theirs to turn off.
   */
  managed: ({
    merge,
    off,
  }: {
    readonly merge: boolean;
    readonly off: readonly string[];
  }) =>
    `This session can't run in a workspace. A workspace session runs only the hooks CawCo, your own settings and your plugins give it, and your organization's managed Claude Code settings don't allow that. Your administrator can change them: ${andList(
      [
        ...(merge ? ["set `parentSettingsBehavior` to `merge`"] : []),
        ...(off.length > 0
          ? [`turn off ${andList(off.map((key) => `\`${key}\``))}`]
          : []),
      ]
    )}. Then start the session again.`,
  /** Said with why a session was stopped once it had started. */
  unreadKept: "What it hasn't read is kept.",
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
