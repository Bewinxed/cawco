/**
 * The machines of a fleet in trouble, and the same fleet well, for the
 * states files that draw them: five machines, niftybot.art offline, with two
 * servers waiting on a sign-in, one server that answered 502 on three
 * machines, one that didn't start on the machine that is offline, and one
 * machine without the tools a workspace needs. The ids of the first two and
 * the last are the sidebar fixture's (sidebar-fixture.ts), so its sessions
 * run on them.
 */

import type { FleetItemStatus, FleetSyncReport } from "@cawco/core/fleet";
import { readingLines } from "@cawco/core/fleet-fault-reason";
import { DAY_MS, HOUR_MS } from "@cawco/core/time";
import type { Machine } from "./stores/board.svelte";

const MACHINES = [
  ["m-studio-mac", "studio-mac", "darwin", "online"],
  ["m-build-box", "build-box", "linux", "online"],
  ["m-atlas", "atlas", "linux", "online"],
  ["m-radar", "radar", "linux", "online"],
  ["m-nimbus-build-02", "niftybot.art", "linux", "offline"],
] as const;

const failed = (
  id: string,
  error: string
): Record<string, FleetItemStatus> => ({
  [id]: { error, hash: "9f2c", id, state: "failed" },
});

/** One server's failure as Claude Code and pi each report it. */
const refused = (server: string, detail: string) =>
  failed(
    `mcp:${server}`,
    readingLines(
      ["claude", "pi"].map((kind) => ({
        item: { detail, state: "failed" },
        kind,
      }))
    )
  );

const CRW = refused("crw", "HTTP 502");
const SHARP = refused(
  "sharp-search",
  "The sharp-search MCP server exited (code 127): docker: error getting credentials"
);

const PATHS = "/usr/local/bin:/snap/bin";
const WALLS = [
  { command: "bwrap", package: "bubblewrap" },
  { command: "socat", package: "socat" },
].map((tool) => ({ ...tool, lookedIn: PATHS, need: "walls" as const }));

/** What each machine reports of the fleet's servers: two wait on a sign-in. */
const report = (at: number): FleetSyncReport => ({
  at,
  marketplaces: {},
  mcp: {
    ElevenLabs: { state: "needs-auth" },
    "mobbin-web": { state: "needs-auth" },
  },
  plugins: {},
  skills: {},
});

/** The five machines, every fleet item set up. */
export const wellFleet = (now: number): Machine[] =>
  MACHINES.map(([machineId, hostname, os, status]) => ({
    auth: "authenticated",
    fleetSync: { state: "acked", generation: 41, sentAt: now, at: now },
    hostname,
    joinedAt: now - 60 * DAY_MS,
    machineId,
    os,
    pausedUntil: null,
    pauseStopped: null,
    status,
  }));

/** The same five with five things wrong between them. */
export const troubledFleet = (now: number): Machine[] =>
  wellFleet(now).map((machine) => {
    const fleet = report(now - HOUR_MS);
    switch (machine.hostname) {
      case "niftybot.art":
        return { ...machine, fleet, fleetItems: SHARP };
      case "radar":
        return {
          ...machine,
          fleet,
          machineCapabilities: {
            at: now,
            items: [
              {
                available: false,
                id: "workspace",
                installCommand: "sudo apt install -y bubblewrap socat",
                missing: WALLS,
              },
            ],
            platform: "linux",
          },
        };
      default:
        return { ...machine, fleet, fleetItems: CRW };
    }
  });
