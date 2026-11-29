/**
 * The stores Project Kestrel's states files read, written as the hub's
 * first read would write them (settings/shell-seed.ts does the same for
 * the Settings view): the page's address, a project's page of its own so
 * the rail's switch is Kestrel's; the fleet's projects and machine; its
 * folder answered (kestrel-hub.ts); and the sizes this device last saw
 * its files at, so what came or changed since is marked.
 */

import { standSocket } from "#lib/cawco/hub/socket.svelte.js";
import { boardState } from "#lib/cawco/stores/board.svelte.js";
import { projectsState } from "#lib/cawco/stores/projects.svelte.js";
import { unstore } from "#lib/platform/storage.js";
import { page } from "$app/state";
import { KESTREL_ID, KESTREL_ROW, KESTREL_SEEN } from "./kestrel.fixtures";
import { standKestrelHub } from "./kestrel-hub";
import { seeFiles, seenKey } from "./rail-files.svelte";

export function seedKestrel(): void {
  Object.assign(page, {
    url: new URL(
      `/project/${KESTREL_ID}/home`,
      globalThis.location?.origin ?? "http://localhost/"
    ),
  });
  // No hub stands behind a states file: the page stands on a bench whose
  // hub takes every command and answers none.
  standSocket({ control: () => null, hub: () => undefined, spawn: null });
  projectsState.projects = [
    KESTREL_ROW,
    { ...KESTREL_ROW, id: "atlas", name: "Project Atlas" },
    { ...KESTREL_ROW, id: "q3-board-pack", name: "Q3 board pack" },
  ];
  projectsState.projectsRead = true;
  boardState.machines = [
    {
      auth: "unknown",
      home: "/home/omar",
      hostname: "obelisk-of-light",
      joinedAt: Date.parse("2026-08-01T09:00:00.000Z"),
      machineId: "machine-obelisk",
      os: "linux",
      pausedUntil: null,
      pauseStopped: null,
      status: "online",
    },
  ];
  boardState.fleetRead = true;
  standKestrelHub();
  unstore("local", seenKey(KESTREL_ID));
  seeFiles(KESTREL_ID, KESTREL_SEEN);
}
