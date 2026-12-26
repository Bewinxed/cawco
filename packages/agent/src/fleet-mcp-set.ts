/**
 * The fleet's own MCP servers as this machine launches them, every command
 * already resolved (mcp-launcher.ts); each project's placed copies are in
 * their place's file (fleet-place-set.ts). Written whole by each converge of
 * the servers (fleet-converger.ts `#syncFleet`) into a file of CawCo's own
 * ({@link fleetMcpSetFile}), and
 * read by every CawCo session as it starts and as the fleet changes: Claude
 * Code's through the SDK's `mcpServers` and `setMcpServers`, pi's through
 * `pi.registerMcpServer`. OpenCode's take the same servers through its
 * launch config (opencode.ts `OPENCODE_FLEET_MCP`). No config file the
 * person's own `claude`, `opencode` or `pi` reads holds any of them.
 */
import { sep } from "node:path";
import {
  type FleetItemState,
  type FleetMcpConfig,
  type FleetMcpServer,
  MCP_NEEDS_SIGN_IN,
} from "@cawco/core/fleet";
import { fleetMcpSetFile } from "@cawco/core/paths/fleet";
import { placeSetAt } from "./fleet-place-set";
import { readRules, rulesWhole, writeRules } from "./fleet-rules-file";
import { hostedEntry, isHosted } from "./host-key";
import { FleetMcpSetShape } from "./stored-shapes";

export interface FleetMcpSet {
  /** The fleet's own servers, by the name sessions see. */
  servers: Record<string, FleetMcpConfig>;
  /**
   * The fleet's servers the hub holds no sign-in for
   * ({@link signedOutOf}): no harness starts or reads one for its
   * status ({@link apartSignedOut}), and a session whose harness takes a
   * server in place loads none ({@link loadedMcpAt}). The hub's sync after
   * the sign-in drops the name.
   */
  signedOut: string[];
}

const EMPTY: FleetMcpSet = { servers: {}, signedOut: [] };

/** The set's file read: a throw for one that can't be (fleet-rules-file.ts). */
export const mcpSetStored = () =>
  readRules(fleetMcpSetFile(), FleetMcpSetShape.unwrap().partial(), "lost");

/** `servers` with each one the machine runs itself on the host key of now, which its file never holds (host-key.ts). */
const keyed = (
  servers: Record<string, FleetMcpConfig>
): Record<string, FleetMcpConfig> =>
  Object.fromEntries(
    Object.entries(servers).map(([name, config]) => [
      name,
      isHosted(config) ? hostedEntry(config.url) : config,
    ])
  );

/** `servers` as the set's file keeps them: a server the machine runs itself by its path alone. */
const unkeyed = (
  servers: Record<string, FleetMcpConfig>
): Record<string, FleetMcpConfig> =>
  Object.fromEntries(
    Object.entries(servers).map(([name, config]) => [
      name,
      isHosted(config) ? { type: config.type, url: config.url } : config,
    ])
  );

/** The set the last sync wrote; none before the first, or while one that can't be read is written again (fleet-rules-file.ts). */
export const readFleetMcpSet = async (): Promise<FleetMcpSet> => {
  try {
    const set = { ...EMPTY, ...(await mcpSetStored()) };
    return { ...set, servers: keyed(set.servers) };
  } catch (error) {
    console.warn(
      `[fleet] sessions load no fleet MCP server: ${error instanceof Error ? error.message : String(error)}`
    );
    return EMPTY;
  }
};

/** The servers of `rows` the hub says it holds no sign-in for (`auth.state` `needs-auth` on the sync's row), by name. */
export const signedOutOf = (rows: readonly FleetMcpServer[]): string[] =>
  rows
    .filter((row) => row.enabled && row.auth?.state === "needs-auth")
    .map((row) => row.name);

/** The set, written whole. */
export const writeFleetMcpSet = (set: FleetMcpSet): Promise<void> =>
  writeRules(fleetMcpSetFile(), { ...set, servers: unkeyed(set.servers) });

/**
 * `names` apart by the set's sign-in marks: the ones a harness reads, and
 * each one the hub holds no sign-in for with its verdict, read from nothing.
 * A signed-out server is never started for a status read: the proxy answers
 * it 503 until the sign-in, which is a verdict that waits, not a failure to
 * try again.
 */
export const apartSignedOut = (
  names: readonly string[],
  set: Pick<FleetMcpSet, "signedOut">
): { read: string[]; signedOut: Record<string, FleetItemState> } => ({
  read: names.filter((name) => !set.signedOut.includes(name)),
  signedOut: Object.fromEntries(
    names
      .filter((name) => set.signedOut.includes(name))
      .map((name) => [name, MCP_NEEDS_SIGN_IN])
  ),
});

/** Whether `cwd` is `folder` or inside it, on whole path segments. */
export const within = (cwd: string, folder: string): boolean =>
  cwd === folder ||
  cwd.startsWith(folder.endsWith(sep) ? folder : `${folder}${sep}`);

/**
 * The servers the fleet has for a session in `cwd`: the fleet's own, with the
 * placed copies of the deepest place at or above `cwd` over them
 * (fleet-place-set.ts `placeSetAt`), as Claude Code read a folder's own map
 * over its user scope.
 */
export const fleetMcpAt = async (
  cwd: string
): Promise<Record<string, FleetMcpConfig>> => {
  await rulesWhole();
  return {
    ...(await readFleetMcpSet()).servers,
    ...(await placeSetAt(cwd))?.mcp,
  };
};

/**
 * {@link fleetMcpAt} as a harness that takes a server in place loads it:
 * without the ones that wait on the person's sign-in. Dialled, such a server
 * answers 503, which its harness tells the model is a server that failed to
 * connect, one for the person to fix or retry; what it waits on is a
 * sign-in, which the session asks for with `connect_ask` (the hub's
 * instructions name the servers that wait, hub delegation-tools.ts). The
 * sign-in then brings it as a server added.
 */
export const loadedMcpAt = async (
  cwd: string
): Promise<Record<string, FleetMcpConfig>> => {
  await rulesWhole();
  const { servers, signedOut } = await readFleetMcpSet();
  const place = await placeSetAt(cwd);
  const placed = place?.mcp ?? {};
  // A placed copy stands over the fleet's server of its name, its sign-in too.
  const waits = new Set([
    ...signedOut.filter((name) => !(name in placed)),
    ...(place?.signedOut ?? []),
  ]);
  return Object.fromEntries(
    Object.entries({ ...servers, ...placed }).filter(
      ([name]) => !waits.has(name)
    )
  );
};
