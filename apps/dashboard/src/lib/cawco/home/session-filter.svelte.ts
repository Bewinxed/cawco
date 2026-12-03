/**
 * Which sessions the sidebar's trees list, kept per browser (and copied to
 * the server for the first paint, kept.svelte.ts) as grouping.svelte.ts
 * keeps the groupings: Recent's Filter menu, read by Recent and by the
 * project trees in the rail alike. Two switches; until the reader picks,
 * Delegates is off and Unattended on:
 *
 * - **Delegates**: the rows nested under the session that started them.
 * - **Unattended**: the sessions the hub or Caw started on their own (core
 *   `startedByOf`: a trigger on a task or an event, a routine's run) and
 *   the runs the hub started about a session (`aboutInstanceId`: fleet
 *   watch's triage, a trigger on a session).
 *
 * A switch off takes rows off the lists, with everything nested under them;
 * it changes nothing of what a row is, what it counts toward, or whether it
 * may be archived.
 */
import { railParentOf } from "@cawco/core/project-membership";
import { isThingParent, ROUTINE_PARENT } from "@cawco/core/triggers";
import { z } from "zod";
import { parseJson, stored, writeJson } from "../../platform/storage";
import { drawnFrom } from "../kept.svelte";
import type { BoardRow } from "../links";

export interface SessionFilter {
  delegates: boolean;
  unattended: boolean;
}

const KEY = "cawco-session-filter";
/** Until the reader picks: delegates hidden under their sessions, unattended sessions listed. */
const DEFAULT: SessionFilter = { delegates: false, unattended: true };

const filterOf = (raw: string | null): SessionFilter => ({
  ...DEFAULT,
  ...parseJson(
    raw,
    z.object({
      delegates: z.boolean().optional(),
      unattended: z.boolean().optional(),
    }),
    {}
  ),
});

const state = $state({ filter: filterOf(stored("local", KEY)) });

/** A session the hub or Caw started on their own, or a run the hub started about a session. */
const isUnattended = (
  row: Pick<BoardRow, "aboutInstanceId" | "parentInstanceId">
): boolean =>
  !!row.aboutInstanceId ||
  isThingParent(row.parentInstanceId) ||
  !!row.parentInstanceId?.startsWith(ROUTINE_PARENT);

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
    const own = isUnattended(at);
    if (own && !unattended) {
      return false;
    }
    const parentId = railParentOf(at);
    const parent = parentId ? byId.get(parentId) : undefined;
    if (parent && !own && !delegates) {
      return false;
    }
    at = parent;
  }
  return true;
}
