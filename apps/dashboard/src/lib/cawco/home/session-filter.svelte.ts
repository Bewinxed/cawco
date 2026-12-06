/**
 * Which sessions the sidebar's trees list, kept per browser (and copied to
 * the server for the first paint, kept.svelte.ts) as grouping.svelte.ts
 * keeps the groupings: Recent's Filter menu, read by Recent and by the
 * project trees in the rail alike. Two switches; until the reader picks,
 * Delegates is off and Unattended on:
 *
 * - **Delegates**: work another session started (home-state.svelte.ts
 *   `isDelegate`, the test the rail's lists and the tabs' counts read).
 * - **Unattended**: the sessions the hub started on its own, whose parent
 *   id is the hub's (core `isHubParent`: a trigger on a thing, a session
 *   among them, a routine's run, a design check's verifier).
 *
 * A switch off takes rows off the lists, with everything nested under them;
 * it changes nothing of what a row is, what it counts toward, or whether it
 * may be archived.
 */
import { railParentOf } from "@cawco/core/project-membership";
import { isHubParent } from "@cawco/core/triggers";
import { z } from "zod";
import { parseJson, stored, writeJson } from "../../platform/storage";
import { drawnFrom } from "../kept.svelte";
import type { BoardRow } from "../links";
import { isDelegate } from "./home-state.svelte";

export interface SessionFilter {
  delegates: boolean;
  unattended: boolean;
}

const KEY = "cawco-session-filter";
/** Until the reader picks: delegates hidden under their sessions, unattended sessions listed. */
const DEFAULT: SessionFilter = { delegates: false, unattended: true };

/** What a kept filter may say: either switch, or neither. */
const Kept = z.object({
  delegates: z.boolean().optional(),
  unattended: z.boolean().optional(),
});

const filterOf = (raw: string | null): SessionFilter => ({
  ...DEFAULT,
  ...parseJson(raw, Kept, {}),
});

const state = $state({ filter: filterOf(stored("local", KEY)) });

export const sessionFilter = {
  get delegates(): boolean {
    return drawnFrom(KEY, state.filter, filterOf).delegates;
  },
  get unattended(): boolean {
    return drawnFrom(KEY, state.filter, filterOf).unattended;
  },
  set(which: keyof SessionFilter, on: boolean): void {
    state.filter = { ...state.filter, [which]: on };
    writeJson(KEY, state.filter);
  },
};

/**
 * Whether the filter lists `row`: neither it nor any session it hangs under
 * in the rails (core `railParentOf`, over `byId`) is a kind a switch has
 * turned off.
 */
export function filterShows(
  row: BoardRow,
  byId: ReadonlyMap<string, BoardRow>
): boolean {
  const { delegates, unattended } = sessionFilter;
  if (delegates && unattended) {
    return true;
  }
  const seen = new Set<string>();
  let at: BoardRow | undefined = row;
  while (at && !seen.has(at.id)) {
    seen.add(at.id);
    const own = isHubParent(at.parentInstanceId);
    if (own && !unattended) {
      return false;
    }
    if (!(own || delegates) && isDelegate(at)) {
      return false;
    }
    const parentId = railParentOf(at);
    const parent = parentId ? byId.get(parentId) : undefined;
    at = parent;
  }
  return true;
}
