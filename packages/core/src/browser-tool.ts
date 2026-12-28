/**
 * The fleet's browser tool: the MCP server every session drives its browser
 * with (agent browser/door.ts), Google's `chrome-devtools-mcp`.
 *
 * CawCo carries it: the package at the version package.json pins, in the
 * standalone binary as a runtime tree of its own, run by the runtime CawCo
 * runs on (agent browser/tool.ts), so it needs no Node, npm, Bun or network
 * on the machine, and it moves only with CawCo's own updates.
 *
 * It is a row among the fleet's MCP servers, as the default delegate types
 * are rows: given once to each hub's database (hub db/give-browser-tool.ts),
 * and from then on the person's to turn off, remove or replace. The row says
 * only that the server is CawCo's ({@link OWN_BROWSER_TOOL}); each machine
 * launches it from the build it runs. A server of the person's own under
 * the same name takes its place, with their command and settings.
 */

/**
 * Its name in the fleet, which its tools carry (`mcp__chrome-devtools__…`).
 * A server of this name, whoever configured it, is launched through its
 * session's browser door; one of any other name reaches no browser of
 * CawCo's.
 */
export const BROWSER_TOOL = "chrome-devtools";

/** The npm package it is, which this build carries. */
export const BROWSER_TOOL_PACKAGE = "chrome-devtools-mcp";

/** The config of the browser tool CawCo carries, as its row holds it: `cawco`, then which of its servers. */
export const OWN_BROWSER_TOOL = { command: "cawco", args: ["browser-tool"] };

/** Whether `config`, a server's as the hub or a screen holds it, is the browser tool CawCo carries, not one the person set up. */
export const isOwnBrowserTool = (config: object): boolean =>
  "command" in config &&
  config.command === OWN_BROWSER_TOOL.command &&
  "args" in config &&
  Array.isArray(config.args) &&
  config.args[0] === OWN_BROWSER_TOOL.args[0];

/** A call's tool name up to the browser tool's own, however its harness writes a server's name: `mcp__chrome-devtools__`, `mcp__chrome_devtools__`, `chrome-devtools_`, `mcp_chrome-devtools_`. */
const CALLS_IT = /^(?:mcp_{1,2})?chrome[-_]devtools_/u;

/** Whether a call of `tool` is one of the browser tool's. */
export const callsBrowserTool = (tool: string): boolean => CALLS_IT.test(tool);
