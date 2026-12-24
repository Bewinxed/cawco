/**
 * The control names and tool names a parked ask is settled by, and what an
 * ask the hub could not show says.
 */

/** Settles a parked permission request; args are `[requestId, PermissionResult]`. */
export const RESOLVE_PERMISSION = "resolvePermission";

/**
 * Takes back a parked permission request nobody could be shown; args are
 * `[requestId, message]`. The harness denies it with the message and moves
 * on, as it does when the CLI withdraws an ask itself (an interrupt): it is
 * not the reader's dismissal, because the reader never saw it.
 */
export const WITHDRAW_PERMISSION = "withdrawPermission";

/** How a withdrawn question's message begins; the card that drew it reads "withdrawn" from it. */
export const QUESTION_UNSHOWN = "This question couldn't be shown";

/**
 * The tool that asks the reader rather than the machine. Its permission request
 * is the question, so it settles through {@link RESOLVE_PERMISSION} like any
 * other: the choices arrive as the request's `input`, and the answer goes back
 * as `updatedInput`.
 */
export const ASK_USER_QUESTION = "AskUserQuestion";

/**
 * OpenCode's Code Mode tool: MCP tools are reached through the programs it
 * runs, each of a program's calls its own tool_use frame under the
 * program's (`parent_tool_use_id`).
 */
export const CODE_MODE_TOOL = "execute";

/**
 * What a call of a Code Mode program reads when it failed and neither
 * OpenCode nor the program said why. It names no cause: two calls that read
 * it failed the same way only by chance (hub fleet-watch.ts `countError`).
 */
export const CODE_MODE_UNSAID =
  "Failed inside its Code Mode program; OpenCode keeps no words for it.";

/** The tool a browser ask parks under (hub pending.ts `askEnvelope`). */
export const BROWSER_ASK_TOOL = "mcp__cawco__browser_ask";

/** The tool a connect ask parks under (hub pending.ts `askEnvelope`). */
export const CONNECT_ASK_TOOL = "mcp__cawco__connect_ask";
