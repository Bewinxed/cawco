import type { ServerTail } from "#lib/cawco/stores/transcript-reads.svelte.js";
import type { ServedTray } from "#lib/cawco/stores/work-items.svelte.js";
import { placeOf } from "#lib/cawco/transcript/first-screen-fit.js";
import type { ServedWaits } from "#lib/cawco/waiting/served-waits.js";
import { isSessionTab } from "#lib/cawco/workspace/tabs.js";
import {
  focusedIn,
  leavesOf,
  type WorkspaceV1,
} from "#lib/cawco/workspace/tree.js";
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
 * The conversations a group shows beside the address's on a desk: each
 * other group's chosen tab, as the layout's tree lands them. The server
 * draws each one's pane (PaneLeaf), so each one's first screen and tray are
 * read with the address's. The server is told nothing of the screen, so it
 * draws the grid, whose other groups the narrow side's stylesheet puts away
 * (PaneGrid `sides`) where the deck shows one group at a time.
 */
const shownBeside = async (
  parent: () => Promise<{ workspace: WorkspaceV1 | null }>,
  viewId: string
): Promise<string[]> => {
  const { workspace } = await parent();
  if (!workspace) {
    return [];
  }
  return [
    ...new Set(
      leavesOf(workspace.root)
        .map((leaf) => leaf.active)
        .filter((id): id is string => !!id && id !== viewId && isSessionTab(id))
    ),
  ];
};

/**
 * One conversation's newest transcript page, a first screen of it
 * (`FIRST_SCREEN_PAGE`), as the hub built it, and its delegate tray's work
 * items. The pane paints the page into the server's HTML, at the
 * transcript's tail, so a cold load shows the newest rows before the bundle
 * has run; the store takes it as its newest read (`keepServedPage`), its
 * stream resumed from the page's `seq`, and reads the older pages as the
 * reader nears the first rows. The page is the HTML's one copy of the
 * transcript: nothing reads it again.
 *
 * A read the hub refused is carried to the pane rather than dropped: the pane
 * paints that failure — the machine offline, the session not found, the read
 * failed — until its own read of the transcript answers.
 *
 * The tray's work items are read with it: a delegate already running is
 * drawn in the tray by the server (work-items.svelte.ts `ServedTray`), not
 * read once the page has hydrated and stood in a moment later, climbing the
 * conversation by the tray row's height.
 */
const readPane = async (
  fetch: typeof globalThis.fetch,
  viewId: string,
  through: string | undefined
): Promise<{
  tail: ServerTail | null;
  tray: ServedTray | null;
  waits: ServedWaits | null;
}> => {
  const hub = hubThrough(fetch);
  const [asked, items, questions, parked] = await Promise.all([
    hubAsk(
      hub.api.instances({ id: viewId }).transcript.get({
        query: through
          ? { limit: String(FIRST_SCREEN_PAGE), through }
          : { limit: String(FIRST_SCREEN_PAGE) },
      })
    ),
    hubRead(hub.api["work-items"].get({ query: { parent: viewId } })),
    hubRead(hub.api.instances({ id: viewId }).questions.get()),
    hubRead(hub.api.instances({ id: viewId }).parked.get()),
  ]);
  const tray = items.ok ? { parent: viewId, items: items.value } : null;
  // What it waits on the person for (waiting/served-waits.ts): both read, or
  // neither served, so a pane never stands half of it.
  const waits =
    questions.ok && parked.ok
      ? {
          viewId,
          questions: questions.value.questions,
          parked: parked.value.items,
        }
      : null;
  if (asked.ok) {
    return { tail: { ok: true, viewId, page: asked.value }, tray, waits };
  }
  const { response } = asked.refused;
  // No transcript, but an ask the hub holds under this id (a memory
  // proposal): the pane is that ask's card, which the socket brings; nothing
  // is painted for it here, least of all "no such session".
  if (response.status === 404 && (await askHeldFor(fetch, viewId))) {
    return { tail: null, tray, waits };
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
    waits,
  };
};

/**
 * What the server draws the session page's panes from: the address's
 * conversation first, then each other one a group shows beside it
 * (`shownBeside`), each its first screen and its tray (`readPane`), read at
 * once. A pane drawn with none read its transcript once the page had
 * hydrated, and the scroll to its tail and every row it built landed in one
 * task (a split's second pane, 65-73ms).
 *
 * Awaited for a DOCUMENT request and skipped for a data request: on a cold
 * load it is what puts real transcript rows in the server's HTML; on anything
 * the client asks for afterwards the store already holds the conversation,
 * and awaiting a second copy of it only delays the answer.
 */
export const load: PageServerLoad = async ({
  params,
  fetch,
  untrack,
  isDataRequest,
  parent,
}): Promise<{
  tails: ServerTail[];
  trays: ServedTray[];
  waits: ServedWaits[];
}> => {
  if (isDataRequest) {
    return { tails: [], trays: [], waits: [] };
  }
  // The board's address on a desk shows the conversation the layout landed
  // on ((app)/+layout.server.ts `landOnDesk`), whose page is read as the
  // address's own would be.
  const viewId = untrack(() => params.id) ?? (await landedOn(parent));
  // The board has no transcript page to read.
  if (!viewId) {
    return { tails: [], trays: [], waits: [] };
  }
  const shown = [viewId, ...(await shownBeside(parent, viewId))];
  // A conversation its reader left away from its tail is read back through
  // that place, which its first screen is drawn at (first-screen-fit.ts
  // `keptPlace`, Transcript `servedPlace`).
  const { firstScreens } = await parent();
  const read = await Promise.all(
    shown.map((id) => readPane(fetch, id, placeOf(firstScreens?.[id])?.block))
  );
  return {
    tails: read.flatMap(({ tail }) => (tail ? [tail] : [])),
    trays: read.flatMap(({ tray }) => (tray ? [tray] : [])),
    waits: read.flatMap(({ waits }) => (waits ? [waits] : [])),
  };
};
