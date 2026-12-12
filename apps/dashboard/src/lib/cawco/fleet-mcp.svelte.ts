/**
 * The fleet's MCP servers, read once per page. A transcript names the
 * server each call went to but not its URL, and a stored session has no
 * live list to ask — the fleet's config is what says which site answers
 * `firecrawl`.
 */

import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import { browser } from "$app/env";
import type { ConfiguredServer } from "./mcp";

const read = $state<{ servers: ConfiguredServer[] | null }>({ servers: null });
let asked = false;

/** The fleet's servers as the hub answers them; null until it has, and for good where it has no fleet to say. */
export function fleetMcpServers(): ConfiguredServer[] | null {
  // The server render has no origin to ask; the page reads it once it runs.
  if (!browser) {
    return null;
  }
  if (!asked) {
    asked = true;
    // A hub without a fleet leaves rows on their glyphs.
    hubData(hub.api.fleet.get()).then(
      (fleet) => {
        read.servers = fleet.config.mcp;
      },
      () => undefined
    );
  }
  return read.servers;
}
