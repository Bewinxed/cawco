/**
 * CawCo's own tools as each harness names them, read off the harness
 * descriptors: an MCP tool is `${mcpPrefix}${server}${mcpSeparator}${tool}`
 * (descriptor.ts `DeniedToolNames`), and Claude Code's own names, which
 * every other harness's map is written from, are `mcp__<server>__<tool>`.
 * The one place a CawCo tool's harness name is made or read.
 */

import { CAWCO_SERVER } from "./delegate-types";
import { descriptorOf, HARNESSES, type HarnessKind } from "./harness/kinds";

/** How Claude Code names an MCP server's tool (code.claude.com/docs/en/mcp): the names the other harnesses' maps translate. */
const CLAUDE_MCP = { mcpPrefix: "mcp__", mcpSeparator: "__" } as const;

/**
 * What a harness puts before a CawCo tool's own name: `mcp__cawco__`,
 * `cawco_`, `mcp_cawco_`; undefined where CawCo's extension registers them
 * by their bare names (descriptor.ts `cawcoTools`: pi).
 */
export const cawcoToolPrefix = (harness: HarnessKind): string | undefined => {
  const descriptor = descriptorOf(harness);
  if (descriptor.cawcoTools === "extension") {
    return undefined;
  }
  const denied = descriptor.deniedTools;
  const naming = denied.by === "equivalents" ? denied : CLAUDE_MCP;
  return `${naming.mcpPrefix}${CAWCO_SERVER}${naming.mcpSeparator}`;
};

/**
 * CawCo's `ask` as `harness` names it: the one tool a session puts a
 * question to the person with, which a harness's own question tool's
 * refusal points at (core words/denied-tools.ts `questionInstead`).
 */
export const askToolOn = (harness: HarnessKind): string =>
  `${cawcoToolPrefix(harness) ?? ""}ask`;

/** Every harness's prefix, longest first, so `mcp__cawco__` is tried before a shorter one it holds. */
const PREFIXES: readonly string[] = [
  ...new Set(HARNESSES.flatMap((harness) => cawcoToolPrefix(harness) ?? [])),
].sort((a, b) => b.length - a.length);

/**
 * The CawCo tool a harness's tool name is, its prefix off: by `harness`'s
 * own prefix when it is known, else by any harness's. Undefined for a tool
 * that is not CawCo's, and for any name on a harness whose CawCo tools
 * carry no prefix (pi's bare names: the caller reads the name itself).
 */
export const cawcoToolOf = (
  name: string,
  harness?: HarnessKind | null
): string | undefined => {
  const own = harness ? cawcoToolPrefix(harness) : undefined;
  const prefixes = own === undefined ? [] : [own];
  if (!harness) {
    prefixes.push(...PREFIXES);
  }
  const prefix = prefixes.find((one) => name.startsWith(one));
  return prefix === undefined ? undefined : name.slice(prefix.length);
};

/** The longest prefix any harness puts on a CawCo tool: what a tool name's length limit counts. */
export const LONGEST_CAWCO_PREFIX = PREFIXES[0] ?? "";
