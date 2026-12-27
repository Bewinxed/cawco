import { andList } from "@cawco/providers/names";

const counted = (
  count: number,
  one: string,
  more: string
): readonly string[] =>
  count > 0 ? [count === 1 ? `a ${one}` : `${count} ${more}`] : [];

/**
 * Why a hook of a repository doesn't run in a workspace session (agent
 * claude-repository-hooks.ts): it reads or writes a file that may be the
 * workspace's; it runs a program that may; what it does can't be
 * told; an MCP server gives its answer; it is a
 * skill's, a command's or an agent's own, which runs only while that
 * does; or reading it failed.
 */
export type NotCopiedWhy = "opens" | "runs" | "unread";
type LeftOutWhy = NotCopiedWhy | "answers" | "failed" | "scoped";

/** A hook of a repository that doesn't run, by its event and what it runs, or the file it is written in. */
export interface LeftOutHook {
  /** The part of it that says why; none where the hook as a whole does. */
  readonly by?: string;
  readonly hook: string;
  readonly why: LeftOutWhy;
}

/**
 * A plugin that doesn't run in a workspace session, by its id, as its hooks
 * may change a call and no copy of it does for it (agent
 * claude-plugin-hooks.ts): it is synced from claude.ai with a setting in the
 * person's credential store; it couldn't be copied; or it was found once the
 * session had started. Or, `module`, only its hooks that are code Claude Code
 * runs itself.
 */
export interface PluginLeftOut {
  readonly id: string;
  readonly why: "late" | "module" | "secret" | "uncopied";
}

const PLUGIN_LEFT_OUT: Readonly<Record<PluginLeftOut["why"], string>> = {
  late: "CawCo found it once the session had started",
  module:
    "Only its hooks module is left out: Claude Code runs that itself. The rest of the plugin runs",
  secret:
    "It comes from claude.ai with a secret setting, which only Claude Code can read. Installed from a marketplace, it runs",
  uncopied: "CawCo couldn't copy it",
};

const LEFT_OUT: Readonly<
  Record<LeftOutWhy, (by: string | undefined) => string>
> = {
  answers: () => "an MCP server answers it, and CawCo can't check the answer",
  failed: (by) => by ?? "",
  opens: (by) => `it uses \`${by}\`, which may be one of the workspace's files`,
  runs: (by) => `it runs \`${by}\`, which may use the workspace's files`,
  scoped: () => "they would run all session long, not only with it",
  unread: (by) => `CawCo can't tell what \`${by}\` does in it`,
};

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
  /** Plugins that don't run in the session ({@link PluginLeftOut}). */
  pluginsLeftOut: (left: readonly PluginLeftOut[]) =>
    `${left.length === 1 ? "A plugin doesn't" : `${left.length} plugins don't`} run whole in this session. In a workspace, a plugin whose hooks can change a call runs from a copy, so the workspace can check the call as changed.\n${left
      .map(({ id, why }) => `- \`${id}\`: ${PLUGIN_LEFT_OUT[why]}.`)
      .join("\n")}`,
  /** Plugins an administrator keeps on in the session, whose hooks run as they come (agent claude-plugin-hooks.ts `PluginSwap.unjudged`). */
  pluginsUnjudged: (ids: readonly string[]) =>
    `CawCo doesn't check what ${ids.length === 1 ? "a plugin's hooks change" : `the hooks of ${ids.length} plugins change`} in this session. An administrator's settings keep ${ids.length === 1 ? "it" : "them"} on.\n${ids.map((id) => `- \`${id}\``).join("\n")}`,
  /** Hooks of the session's repository that don't run in it ({@link LeftOutHook}). */
  repositoryHooks: (left: readonly LeftOutHook[]) =>
    `${left.length === 1 ? "A hook of this repository doesn't" : `${left.length} hooks of this repository don't`} run in this session. In a workspace, a repository's hook runs from its default branch, never from the workspace's files.\n${left
      .map(({ by, hook, why }) => `- ${hook}: ${LEFT_OUT[why](by)}.`)
      .join("\n")}`,
  /** The session's folder has hooks, and this machine no copy of its repository's default branch to run them from. */
  repositoryHooksUnknown:
    "This folder's own hooks don't run in this session. In a workspace, a repository's hook runs from its default branch, and this machine has no copy of that branch.",
  /** A hook changed a call, and the workspace or a rule of the person's doesn't allow it as changed (`why`), so it stays as the agent made it (agent fleet-hook-guard.ts `KeptCall`). */
  keptCall: ({
    hook,
    tool,
    why,
  }: {
    readonly hook: string;
    readonly tool: string;
    readonly why: string;
  }) =>
    `A hook's change to a ${tool} call wasn't made. The hook is \`${hook}\`. The call stays as the agent made it.\n\n${why}`,
  /** The person is asked about a command as a hook changed it: `why`, the rule of theirs that asks. */
  changedAsk: (hook: string, why: string) =>
    `Run this command, which the hook \`${hook}\` changed. ${why}`,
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
