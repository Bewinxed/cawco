/**
 * The Picks a session's replies asked (tsk-599): its block questions as the
 * hub keeps them (`GET /api/instances/:id/block-picks`, core
 * `BlockPicksRead`), whatever their state, so a block draws each Pick's
 * answer, dismissal or withdrawal from its record on every load. Read when
 * a block with a Pick first draws, and again whenever the session's parked
 * block questions change: one raised is read as asked, one that leaves its
 * composer as answered or withdrawn.
 */
import type { BlockPicksRead } from "@cawco/core/inline-blocks";
import { SvelteMap } from "svelte/reactivity";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";

/** Each session's block questions as last read. */
const reads = new SvelteMap<string, BlockPicksRead>();
/** The parked block questions each session was last read for: a read is asked again when they change. */
const readFor = new Map<string, string>();

const readBlockPicks = async (instanceId: string): Promise<void> => {
  try {
    reads.set(
      instanceId,
      await hubData(hub.api.instances({ id: instanceId })["block-picks"].get())
    );
  } catch (error) {
    // Unread, each Pick stands as its parked ask says; the next change of its asks reads again.
    console.warn(`[block-picks] ${instanceId}'s Picks were not read`, error);
  }
};

/**
 * Session `instanceId`'s block questions as last read; undefined until the
 * first read lands. `parked` names its block questions parked now: a read
 * is asked whenever they differ from the last read's.
 */
export const blockPicksOf = (
  instanceId: string,
  parked: string
): BlockPicksRead | undefined => {
  if (readFor.get(instanceId) !== parked) {
    readFor.set(instanceId, parked);
    queueMicrotask(() => {
      readBlockPicks(instanceId);
    });
  }
  return reads.get(instanceId);
};
