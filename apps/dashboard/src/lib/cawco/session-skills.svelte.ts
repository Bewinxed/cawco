/**
 * The skills of the session a comment, a reply or a note goes to, by its id:
 * the hub's word (`GET /api/instances/:id/skills`), which asks no machine
 * and wakes no session, read by every field the person writes to an agent in
 * outside its conversation. Only skills: a command that acts on a chat
 * (`/compact`, `/clear`) means nothing in a comment. It reads no store, so
 * an artifact's own tab has it too.
 */

import type { AvailableCommand } from "@cawco/core/fleet";
import { untrack } from "svelte";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import { browser } from "$app/env";
import { answeredCommands, availableCommands } from "./slash-commands";

const lists = $state<Record<string, AvailableCommand[]>>({});
/** When each was last asked for. */
const askedAt = new Map<string, number>();
/** A menu opened again within this asks nothing again. */
const FRESH_MS = 3000;
const NONE: AvailableCommand[] = [];

/** Reads session `id`'s skills again; the list held stands meanwhile, and when the read fails. */
export function refreshSessionSkills(id: string): void {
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

/** Session `id`'s skills; none until the hub first answers, or with no session. */
export function sessionSkills(id: string | null): AvailableCommand[] {
  if (id === null) {
    return NONE;
  }
  if (!askedAt.has(id)) {
    untrack(() => refreshSessionSkills(id));
  }
  return lists[id] ?? NONE;
}
