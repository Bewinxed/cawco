/**
 * The skills of whoever reads a comment, a reply or a note: the session it
 * goes to (`GET /api/instances/:id/skills`), or, where the hub has yet to
 * say which (a task no session is on), what every session of its project has
 * (fleet-commands). The hub's word, which asks no machine and wakes no
 * session, read by every field the person writes to an agent in outside its
 * conversation. Only skills: a command that acts on a chat
 * (`/compact`, `/clear`) means nothing in a comment. It reads no store, so
 * an artifact's own tab has it too.
 */

import type { AvailableCommand } from "@cawco/core/fleet";
import { untrack } from "svelte";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import { browser } from "$app/env";
import { fleetCommands, refreshFleetCommands } from "./fleet-commands.svelte";
import { answeredCommands, availableCommands } from "./slash-commands";

/** Who reads what is written: a session, or whichever one of a project takes it. */
export type Reader = { session: string } | { project: string };

const lists = $state<Record<string, AvailableCommand[]>>({});
/** When each was last asked for. */
const askedAt = new Map<string, number>();
/** A menu opened again within this asks nothing again. */
const FRESH_MS = 3000;
const NONE: AvailableCommand[] = [];

/** Reads session `id`'s skills again; the list held stands meanwhile, and when the read fails. */
function refreshSessionSkills(id: string): void {
  if (!browser || Date.now() - (askedAt.get(id) ?? 0) < FRESH_MS) {
    return;
  }
  askedAt.set(id, Date.now());
  hubData(hub.api.instances({ id }).skills.get())
    .then((answer) => {
      lists[id] = availableCommands({
        at: 0,
        skills: [],
        ...answeredCommands(answer),
      });
    })
    .catch((error: unknown) => {
      // The next menu opened asks again.
      askedAt.delete(id);
      console.warn(`[cawco] the skills of ${id} were not read:`, error);
    });
}

/** Session `id`'s skills; none until the hub first answers. */
function sessionSkills(id: string): AvailableCommand[] {
  if (!askedAt.has(id)) {
    untrack(() => refreshSessionSkills(id));
  }
  return lists[id] ?? NONE;
}

/** What `/` names to `reader`; nothing while no one reads. */
export function readerSkills(reader: Reader | null): AvailableCommand[] {
  if (reader === null) {
    return NONE;
  }
  return "session" in reader
    ? sessionSkills(reader.session)
    : fleetCommands(reader.project).filter(({ type }) => type === "skill");
}

/** Its menu opens: `reader`'s skills are asked for again. */
export function refreshReaderSkills(reader: Reader | null): void {
  if (reader && "session" in reader) {
    refreshSessionSkills(reader.session);
  } else if (reader) {
    refreshFleetCommands(reader.project);
  }
}
