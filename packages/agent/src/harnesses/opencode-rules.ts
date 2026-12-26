/**
 * CawCo's own permission rules on OpenCode, and the words between its plugin
 * and its agent about the person's (opencode-own-rules.ts).
 *
 * OpenCode 2.6.7 joins one list per agent: its own defaults, then each
 * config's `permissions` (global, project, CawCo's launch config, managed),
 * then that agent's own (core/src/config/plugin/agent.ts), then the
 * session's (core/src/permission.ts `configured`); the last rule that matches
 * decides (permission/policy.ts `matchLast`).
 */
import { OPENCODE } from "@cawco/core/harness/opencode";

/** One rule of an OpenCode 2.0 permission set. */
export interface OpencodeRule {
  readonly action: string;
  readonly effect: "allow" | "ask" | "deny";
  readonly resource: string;
}

/**
 * CawCo's ask for every shell command and edit (`write` and `patch` ask as
 * `edit`), in the launch config. `**` matches what `*` does
 * (permission/policy.ts `isUniversalPattern`), and only CawCo's rule is
 * written so: the plugin tells it from a person's own `shell * ask`.
 */
export const CAWCO_ASKS: readonly OpencodeRule[] = [
  ...OPENCODE.tools.shell,
  ...OPENCODE.tools.edit,
].map((action) => ({ action, resource: "**", effect: "ask" }));

/**
 * OpenCode's own tools that start, steer, stop or read another session of
 * its server (`opencode.session.*`; create, prompt and interrupt on by
 * default since 2.6.0). A server holds every session of the machine on one
 * account, so a workspace's session would act through one no boundary holds,
 * and a session started so is none of CawCo's. Work goes to CawCo's
 * delegates, and a message to another session through its `handoff`. Its
 * `move` and `rename` act on the session itself, and CawCo's plugin refuses
 * them another (opencode-plugin-module.ts `ownSessionOnly`).
 */
const CROSS_SESSION_TOOLS = [
  "opencode_session_create",
  "opencode_session_prompt",
  "opencode_session_interrupt",
  "opencode_session_search",
  "opencode_session_read",
] as const;

/**
 * The tools no session of CawCo's has: OpenCode's web fetch and search
 * (fleet policy is the Firecrawl and Exa MCP servers), and those that reach
 * other sessions. In the launch config, and last in each session's own rules,
 * so nothing a repository's config allows brings one back.
 */
export const CAWCO_DENIES: readonly OpencodeRule[] = [
  ...OPENCODE.tools.fetch,
  ...OPENCODE.tools.search,
  ...CROSS_SESSION_TOOLS,
].map((action) => ({ action, resource: "*", effect: "deny" }));

/** No edit in Plan mode, its own plan files included: OpenCode leaves the edit tools out there. */
export const PLAN_EDITS: readonly OpencodeRule[] = OPENCODE.tools.edit.map(
  (action) => ({ action, resource: "*", effect: "deny" })
);

/** How OpenCode's shell tool says it can't take a command apart while a deny rule stands (shell/permissions.ts `UnverifiableError`): a refusal, under no type of its own. */
export const SHELL_UNREAD = /^Portable shell scanner cannot analyze command/u;

/** A refusal of CawCo's plugin for a command that can't be told from the one a rule denies (core words/refused-calls.ts `opencodeUntold`, `opencodeUnread`), which says itself what to do. */
export const COMMAND_UNTOLD = /can't be checked against/u;

/**
 * What the plugin puts on an ask that a rule of the configs makes, so no mode
 * answers it for the person: CawCo's own asks, and OpenCode's defaults
 * (`read *.env`), carry nothing.
 */
export const ASKED_BY_RULE = "A rule in OpenCode's settings asks first.";
