import type { ServerTail } from "#lib/cawco/stores/transcript-reads.svelte.js";
import type { ServedTray } from "#lib/cawco/stores/work-items.svelte.js";
import { isSessionTab } from "#lib/cawco/workspace/tabs.js";
import { focusedIn, type WorkspaceV1 } from "#lib/cawco/workspace/tree.js";
import { FIRST_SCREEN_PAGE } from "#lib/config.js";
import { hubThrough } from "#lib/platform/hub.js";
import {
  hubAsk,
  hubFailure,
  hubRead,
  machineAway,
} from "#lib/platform/hub-read.js";
import type { PageServerLoad } from "./$types";

/** Whether the hub holds an ask parked under `viewId` (`/api/pending`). */
const askHeldFor = async (
  fetch: typeof globalThis.fetch,
  viewId: string
): Promise<boolean> => {
  const pending = await hubRead(hubThrough(fetch).api.pending.get());
  return (
    pending.ok &&
    pending.value.some((envelope) => envelope.instanceId === viewId)
  );
};

/** The conversation the layout put in front of the board's address, if it put one there. */
const landedOn = async (
  parent: () => Promise<{ landed: string[]; workspace: WorkspaceV1 | null }>
): Promise<string | undefined> => {
  const { landed, workspace } = await parent();
  const active = workspace ? focusedIn(workspace).active : null;
  return active && landed.includes(active) && isSessionTab(active)
    ? active
    : undefined;
};

/**
 * The conversation's newest transcript page, a first screen of it
 * (`FIRST_SCREEN_PAGE`), as the hub built it. The pane paints it into the
 * server's HTML, at the transcript's tail, so a cold load shows the newest
 * rows before the bundle has run; the store takes it as its newest read
 * (`keepServedPage`), its stream resumed from the page's `seq`, and reads
 * the older pages as the reader nears the first rows. The page is the HTML's
 * one copy of the transcript: nothing reads it again.
 *
 * Awaited for a DOCUMENT request and skipped for a data request: on a cold
 * load it is what puts real transcript rows in the server's HTML; on anything
 * the client asks for afterwards the store already holds the conversation,
 * and awaiting a second copy of it only delays the answer.
 *
 * A read the hub refused is carried to the pane rather than dropped: the pane
 * paints that failure — the machine offline, the session not found, the read
 * failed — until its own read of the transcript answers.
 */
export const load: PageServerLoad = async ({
  params,
  fetch,
  untrack,
  isDataRequest,
  parent,
}): Promise<{ tail: ServerTail | null; tray: ServedTray | null }> => {
  if (isDataRequest) {
    return { tail: null, tray: null };
  }
  // The board's address on a desk shows the conversation the layout landed
  // on ((app)/+layout.server.ts `landOnDesk`), whose page is read as the
  // address's own would be.
  const viewId = untrack(() => params.id) ?? (await landedOn(parent));
  // The board has no transcript page to read.
  if (!viewId) {
    return { tail: null, tray: null };
  }
  const [asked, items] = await Promise.all([
    hubAsk(
      hubThrough(fetch)
        .api.instances({ id: viewId })
        .transcript.get({ query: { limit: String(FIRST_SCREEN_PAGE) } })
    ),
    hubRead(
      hubThrough(fetch).api["work-items"].get({ query: { parent: viewId } })
    ),
  ]);
  // The delegate tray's work items, read with the first screen: a delegate
  // already running is drawn in the tray by the server
  // (work-items.svelte.ts `ServedTray`), not read once the page has
  // hydrated and stood in a moment later, climbing the conversation by the
  // tray row's height.
  const tray = items.ok ? { parent: viewId, items: items.value } : null;
  if (asked.ok) {
    return { tail: { ok: true, viewId, page: asked.value }, tray };
  }
  const { response } = asked.refused;
  // No transcript, but an ask the hub holds under this id (a memory
  // proposal): the pane is that ask's card, which the socket brings; nothing
  // is painted for it here, least of all "no such session".
  if (response.status === 404 && (await askHeldFor(fetch, viewId))) {
    return { tail: null, tray };
  }
  // A 503 naming a machine is the hub saying that machine is not connected.
  const { away, reconnectingMs } = machineAway(response);
  return {
    tail: {
      ok: false,
      viewId,
      machineId: away,
      reconnectingMs,
      ...hubFailure(asked.refused),
    },
    tray,
  };
};
