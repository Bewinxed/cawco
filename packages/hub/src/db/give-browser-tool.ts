/**
 * The fleet's browser tool, given once to each hub's database as a row of
 * its MCP servers (core browser-tool.ts), as its default delegate types are
 * (delegate-types.ts): to a new one as it is made, and to one made before
 * the tool came with CawCo at the update that brings it. From then on the
 * row is the person's: turned off, removed or replaced, it stays so.
 *
 * One that already has the tool, or had it, keeps what the person decided:
 *
 * - a server of its name stays as it is, on or off;
 * - Chrome's server under another name, with nothing in its command about
 *   which Chrome it drives, is the tool put in by hand: Configure's own form
 *   named it after its package. It takes the name the browser door goes by,
 *   its settings kept, unless something else names it (a starting set, a
 *   denied tool), which the new name would undo; then it stays, and no
 *   second one is given. One that names a Chrome of its own is another
 *   browser, and says nothing of this one;
 * - one removed is not given again. What says it was here: the config trash,
 *   or a hub's session having called it (a session has no servers but the
 *   fleet's) in the 120 days those calls are kept.
 */
import { basename } from "node:path";
import {
  BROWSER_TOOL,
  BROWSER_TOOL_PACKAGE,
  OWN_BROWSER_TOOL,
} from "@cawco/core/browser-tool";
import type { FleetMcpConfig } from "@cawco/core/fleet";
import { and, eq, like, ne } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import {
  capabilityCalls,
  configTrash,
  dataMigrations,
  delegateTypeDenyTools,
  delegateTypeStartingSet,
  fleetDeniedTools,
  instanceStartingSet,
  mcpServerPlatforms,
  mcpServers,
} from "./schema";
import type { Tx } from "./tx";

/** An argument that names the Chrome the server drives, or the profile it drives it with. */
const NAMES_A_CHROME =
  /^(?:-[ewu]|--(?:auto-?connect|browser-?url|channel|executable-?path|user-?data-?dir|ws-?endpoint))(?:=|$)/iu;

/** Whether `config` runs Chrome's MCP server on no Chrome in particular. */
const isBrowserTool = (config: FleetMcpConfig | null): boolean => {
  if (!(config && "command" in config)) {
    return false;
  }
  const { args = [], command } = config;
  const runs = [basename(command), ...args].some(
    (one) =>
      one === BROWSER_TOOL_PACKAGE || one.startsWith(`${BROWSER_TOOL_PACKAGE}@`)
  );
  return runs && !args.some((arg) => NAMES_A_CHROME.test(arg));
};

/** Whether anything but its own row names server `name`: a starting set, or a tool of it denied. */
const isNamedElsewhere = (tx: Tx, name: string): boolean => {
  const tools = `mcp__${name}__%`;
  return [
    tx
      .select({ name: delegateTypeStartingSet.name })
      .from(delegateTypeStartingSet)
      .where(eq(delegateTypeStartingSet.name, name))
      .get(),
    tx
      .select({ name: instanceStartingSet.name })
      .from(instanceStartingSet)
      .where(eq(instanceStartingSet.name, name))
      .get(),
    tx
      .select({ name: delegateTypeDenyTools.tool })
      .from(delegateTypeDenyTools)
      .where(like(delegateTypeDenyTools.tool, tools))
      .get(),
    tx
      .select({ name: fleetDeniedTools.tool })
      .from(fleetDeniedTools)
      .where(like(fleetDeniedTools.tool, tools))
      .get(),
  ].some((found) => found !== undefined);
};

/** Whether the fleet had the tool before, and has it no more. */
const wasRemoved = (tx: Tx): boolean =>
  tx
    .select({ id: configTrash.id })
    .from(configTrash)
    .where(and(eq(configTrash.kind, "mcp"), eq(configTrash.key, BROWSER_TOOL)))
    .get() !== undefined ||
  tx
    .select({ name: capabilityCalls.name })
    .from(capabilityCalls)
    .where(
      and(
        eq(capabilityCalls.kind, "mcp"),
        eq(capabilityCalls.name, BROWSER_TOOL),
        // A terminal's own conversation, read once as the hub began to count, is kept under no session.
        ne(capabilityCalls.instanceId, "")
      )
    )
    .get() !== undefined;

/** Settles whether this database is given the tool, and says how. */
const give = (tx: Tx): string => {
  const rows = tx.select().from(mcpServers).all();
  if (rows.some(({ name }) => name === BROWSER_TOOL)) {
    return `the fleet's own ${BROWSER_TOOL} stays as it is`;
  }
  const byHand = rows.filter(({ config }) => isBrowserTool(config));
  const [one] = byHand.toSorted(
    (a, b) => Number(b.enabled) - Number(a.enabled)
  );
  if (one) {
    if (byHand.length > 1 || isNamedElsewhere(tx, one.name)) {
      return `the fleet's ${byHand.map(({ name }) => name).join(", ")} stays as it is, and no other is given`;
    }
    tx.insert(mcpServers)
      .values({ ...one, name: BROWSER_TOOL })
      .run();
    tx.update(mcpServerPlatforms)
      .set({ serverName: BROWSER_TOOL })
      .where(eq(mcpServerPlatforms.serverName, one.name))
      .run();
    tx.delete(mcpServers).where(eq(mcpServers.name, one.name)).run();
    return `the fleet's ${one.name} is ${BROWSER_TOOL} now, its settings kept`;
  }
  if (wasRemoved(tx)) {
    return "removed from the fleet before, so it is not given again";
  }
  tx.insert(mcpServers)
    .values({
      name: BROWSER_TOOL,
      config: OWN_BROWSER_TOOL,
      everyPlatform: true,
    })
    .run();
  return "given to the fleet";
};

/** The tool given, once per database: `name` is the step's in `data_migrations`. */
export const giveBrowserToolOnce = (
  db: BunSQLiteDatabase,
  name: string
): void => {
  db.transaction((tx) => {
    if (
      tx
        .select()
        .from(dataMigrations)
        .where(eq(dataMigrations.name, name))
        .get()
    ) {
      return;
    }
    tx.insert(dataMigrations).values({ name, at: new Date() }).run();
    console.info(`[browser-tool] ${give(tx)}`);
  });
};
