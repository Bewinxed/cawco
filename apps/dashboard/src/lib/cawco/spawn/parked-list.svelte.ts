/**
 * The parked starts this tab keeps (spawn/parked runs and settles them), and
 * the one New Session opens on: kept apart from what runs them, so what
 * opens the form reads them too.
 */

import { z } from "zod";
import { ParkedStartSchema } from "#lib/cawco/stored-shapes.js";
import { readJson } from "#lib/platform/storage.js";
import type { ContinueSource, ParkedStart } from "./ns-types";

/** Where the tab keeps its parked starts. */
export const PARKED_KEY = "cawco:parked-starts";

export const parked = $state<{ list: ParkedStart[] }>({
  list: readJson(PARKED_KEY, z.array(ParkedStartSchema), [], "session"),
});

/** The parked start `id`, as the store holds it (reactive). */
export function parkedStart(id: string | null): ParkedStart | undefined {
  return id ? parked.list.find((one) => one.id === id) : undefined;
}

/**
 * The start New Session brings the person back to: the newest of their own
 * that still runs or failed; `from` keeps it to a continuation of that
 * session. Caw's are his panel's to say.
 */
export const leftStart = (from?: ContinueSource): ParkedStart | undefined =>
  parked.list.findLast(
    (one) =>
      !one.caw &&
      one.state !== "started" &&
      (!from || one.continueFrom?.instanceId === from.instanceId)
  );
