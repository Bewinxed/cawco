/**
 * Every skill and plugin command CawCo has, for every `/` menu: the hub's own
 * list (`GET /api/fleet/commands`), the same on every machine, in every
 * folder and harness. A menu draws it with what its harness adds
 * (slash-commands.ts `withFleetCommands`), and has it before any harness has
 * answered.
 */

import type { AvailableCommand } from "@cawco/core/fleet";
import { untrack } from "svelte";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import { browser } from "$app/env";
import { answeredCommands, availableCommands } from "./slash-commands";

/** By project, "" for none: a project has skills of its own besides. */
const lists = $state<Record<string, AvailableCommand[]>>({});
/** When each was last asked for. */
const askedAt = new Map<string, number>();
/** A menu opened again within this asks nothing again. */
const FRESH_MS = 3000;
const NONE: AvailableCommand[] = [];

/** Reads the list again; the one held stands meanwhile, and when the read fails. */
export function refreshFleetCommands(project = ""): void {
  if (!browser || Date.now() - (askedAt.get(project) ?? 0) < FRESH_MS) {
    return;
  }
  askedAt.set(project, Date.now());
  hubData(
    hub.api.fleet.commands.get({ query: project ? { project } : {} })
  ).then(
    (answer) => {
      lists[project] = availableCommands({
        at: 0,
        skills: [],
        ...answeredCommands(answer),
      });
    },
    (error: unknown) => {
      // The next menu opened asks again.
      askedAt.delete(project);
      console.warn("[cawco] the fleet's commands were not read:", error);
    }
  );
}

/** CawCo's skills and plugin commands, `project`'s among them; none until the hub first answers. */
export function fleetCommands(project = ""): AvailableCommand[] {
  if (!askedAt.has(project)) {
    untrack(() => refreshFleetCommands(project));
  }
  return lists[project] ?? lists[""] ?? NONE;
}
