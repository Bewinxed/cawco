/**
 * Which sessions the sidebar's trees list, kept per browser (and copied to
 * the server for the first paint, kept.svelte.ts) as grouping.svelte.ts
 * keeps the groupings: Recent's Filter menu, read by Recent and by the
 * project trees in the rail alike. Two switches; until the reader picks,
 * Delegates is off and Unattended on:
 *
 * - **Delegates**: work another session started (home-state.svelte.ts
 *   `isDelegate`); a session another only took charge of is not one.
 * - **Unattended**: the sessions the hub started on its own, whose parent
 *   id is the hub's (core `isHubParent`: a trigger on a thing, a session
 *   among them, a routine's run, a design check's verifier).
 *
 * A switch off takes rows off the lists, with everything nested under them;
 * it changes nothing of what a row is, what it counts toward, or whether it
 * may be archived.
 */
import { isAdopted, railParentOf } from "@cawco/core/project-membership";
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

/** Whether a switch has turned off what `row` itself is; a session another took charge of is no delegate for it. */
function kindOff(row: BoardRow): boolean {
  const { delegates, unattended } = sessionFilter;
  return isHubParent(row.parentInstanceId)
    ? !unattended
    : !delegates && isDelegate(row);
}

/**
 * The sessions of `byId` the filter lists: each that neither is, nor hangs
 * under (core `railParentOf`), a kind a switch has turned off. A session
 * another took charge of is listed for what it is itself, whatever its
 * controller hangs under, and every session above it is listed with it: a
 * switch for delegates never hides one of the person's own.
 */
export function filterShown(
  byId: ReadonlyMap<string, BoardRow>
): ReadonlySet<string> {
  if (sessionFilter.delegates && sessionFilter.unattended) {
    return new Set(byId.keys());
  }
  const rowOf = (id: string) => byId.get(id);
  const parentOf = (row: BoardRow): BoardRow | undefined => {
    const parent = railParentOf(row, rowOf);
    return parent ? byId.get(parent) : undefined;
  };
  const shows = (row: BoardRow): boolean => {
    const seen = new Set<string>();
    let at: BoardRow | undefined = row;
    while (at && !seen.has(at.id)) {
      seen.add(at.id);
      if (kindOff(at)) {
        return false;
      }
      if (isAdopted(at, rowOf)) {
        return true;
      }
      at = parentOf(at);
    }
    return true;
  };
  const shown = new Set<string>();
  for (const row of byId.values()) {
    if (!shows(row)) {
      continue;
    }
    let at: BoardRow | undefined = row;
    while (at && !shown.has(at.id)) {
      shown.add(at.id);
      at = parentOf(at);
    }
  }
  return shown;
}
