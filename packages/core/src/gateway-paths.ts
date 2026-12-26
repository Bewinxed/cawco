/**
 * The paths a machine's agent answers on its own MCP gateway, not relayed
 * to the hub: a shared server's (agent mcp-host.ts, `/mcp/local/<name>`) and
 * a workspace gate's (agent mcp-gate.ts, `/mcp/gate/<gate id>/<name>`). The
 * agent routes and builds them from these, and the hub's read of what an
 * agent calls (hub scripts/agent-calls.ts) leaves them out from these, so
 * neither can drift from the other.
 */

import { createHash } from "node:crypto";

/** Where a shared server's path begins on the gateway, its name after it. */
export const HOSTED_PREFIX = "/mcp/local/";

/** Where every gate's path begins on the gateway; OpenCode's plugin writes its gate URLs from it. */
export const GATE_PREFIX = "/mcp/gate/";

/** Where a workspace's OpenCode server asks for its copy of one of the person's sign-ins to be brought up to date: the workspace after it, then the copy's id. */
export const PERSON_SIGN_IN_PREFIX = "/opencode/sign-ins/";

/**
 * The gate id of an OpenCode location outside every workspace: one OpenCode
 * server runs each location's MCP servers for all its sessions, so their
 * gate is the folder's, which the agent and the location's plugin both
 * derive from the folder's path as the session names it (`cwd`, the
 * location's `directory`).
 */
export const folderGateId = (directory: string): string =>
  // @limit measured: 24 hex characters are 96 bits of SHA-256; one gate id per folder an OpenCode location runs in on one machine, so two collide after about 2^48 names
  `dir-${createHash("sha256").update(directory).digest("hex").slice(0, 24)}`;

/** The query key an OpenCode location's gate URL names its folder under. */
const LOCATION_FOLDER = "folder";

/**
 * What an OpenCode location in `directory` puts after a server's path on its
 * gate: its folder, which a gate's id alone doesn't say. The location
 * dials its gate whenever it boots, with a session holding it or not, and a
 * server whose first answer is a 404 OpenCode takes for gone: it drops the
 * tools it had saved of it and does not dial it again by itself (2.6.7,
 * packages/core/src/mcp/index.ts `gone`).
 */
export const locationQuery = (directory: string): string =>
  `?${new URLSearchParams({ [LOCATION_FOLDER]: directory })}`;

/** The folder of the OpenCode location that dialled `url` ({@link locationQuery}); none for any other caller's. */
export const locationFolder = (url: URL): string | undefined =>
  url.searchParams.get(LOCATION_FOLDER) ?? undefined;
