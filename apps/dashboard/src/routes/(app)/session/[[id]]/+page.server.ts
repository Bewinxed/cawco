import { readWithin } from "@cawco/core/bounded";
import type { ServedPane } from "#lib/cawco/session-side/served-pane.js";
import type { ServerTail } from "#lib/cawco/stores/transcript-reads.svelte.js";
import type { ServedTray } from "#lib/cawco/stores/work-items.svelte.js";
import { placeOf } from "#lib/cawco/transcript/first-screen-fit.js";
import type { ServedWaits } from "#lib/cawco/waiting/served-waits.js";
import { isSessionTab } from "#lib/cawco/workspace/tabs.js";
import { focusedIn, type WorkspaceV1 } from "#lib/cawco/workspace/tree.js";
import { FIRST_SCREEN_PAGE, FIRST_SCREEN_WAIT_MS } from "#lib/config.js";
import { hubThrough } from "#lib/platform/hub.js";
import {
  hubAsk,
  hubFailure,
  hubRead,
  machineAway,
} from "#lib/platform/hub-read.js";
import type { PageServerLoad } from "./$types";

/**
 * How long the page waits for what a conversation's pane holds. The hub
 * answers from its machine's last word in a few ms (hub instance-edits.ts
 * `folderChanged`); a folder nobody asked of yet is read by git on its
 * machine, and is sent on the page's stream as it answers. Our call.
 */
const PANE_WAIT_MS = 50;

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
 * failed — until its own read of the transcript answers. A read still
 * unanswered at `FIRST_SCREEN_WAIT_MS` is let go and serves no page: the
 * page is answered without its rows, which the pane reads once it runs.
 *
 * The tray's work items are read with it: a delegate already running is
 * drawn in the tray by the server (work-items.svelte.ts `ServedTray`), not
 * read once the page has hydrated and stood in a moment later, climbing the
 * conversation by the tray row's height.
 *
 * So is what its own pane has to show (`PaneHolds`, served-pane.ts): the
 * pane opens by itself on an artifact, so a desk's first paint stands the
 * conversation beside it. One not answered within {@link PANE_WAIT_MS} holds
 * the page no longer: it goes on as a promise (`latePane`), streamed.
 */
const readPane = async (
  fetch: typeof globalThis.fetch,
  viewId: string,
  through: string | undefined
): Promise<{
  latePane: Promise<ServedPane | null> | null;
  pane: ServedPane | null;
  tail: ServerTail | null;
  tray: ServedTray | null;
  waits: ServedWaits | null;
}> => {
  const hub = hubThrough(fetch);
  // Read past the page's own wait for it: a failure is no answer.
  const paneRead: Promise<ServedPane | null> = readWithin(
    FIRST_SCREEN_WAIT_MS,
    (signal) =>
      hubRead(hub.api.instances({ id: viewId }).pane.get({ fetch: { signal } }))
  ).then(
    (said) =>
      said.kind === "answered" && said.value.ok
        ? { viewId, ...said.value.value }
        : null,
    () => null
  );
  const [read, held, items, questions, parked, note, offers] =
    await Promise.all([
      readWithin(FIRST_SCREEN_WAIT_MS, (signal) =>
        hubAsk(
          hub.api.instances({ id: viewId }).transcript.get({
            query: {
              limit: String(FIRST_SCREEN_PAGE),
              kept: "1",
              ...(through ? { through } : {}),
            },
            fetch: { signal },
          })
        )
      ),
      readWithin(PANE_WAIT_MS, () => paneRead),
      hubRead(hub.api["work-items"].get({ query: { parent: viewId } })),
      hubRead(hub.api.instances({ id: viewId }).questions.get()),
      hubRead(hub.api.instances({ id: viewId }).parked.get()),
      hubRead(hub.api.instances({ id: viewId })["away-note"].get()),
      hubRead(hub.api["project-offers"].get()),
    ]);
  const pane = held.kind === "answered" ? held.value : null;
  const latePane = held.kind === "answered" ? null : paneRead;
  const tray = items.ok ? { parent: viewId, items: items.value } : null;
  // What it waits on the person for, and the note and the project offer
  // over its composer (waiting/served-waits.ts): all read, or none served,
  // so a pane never stands half of it.
  const waits =
    questions.ok && parked.ok && note.ok && offers.ok
      ? {
          viewId,
          questions: questions.value.questions,
          parked: parked.value.items,
          awayNote: note.value.note,
          projectOffer:
            offers.value.find((offer) => offer.instanceId === viewId) ?? null,
        }
      : null;
  if (read.kind === "unanswered") {
    return { latePane, pane, tail: null, tray, waits };
  }
  const asked = read.value;
  if (asked.ok) {
    return {
      latePane,
      pane,
      tail: { ok: true, viewId, page: asked.value },
      tray,
      waits,
    };
  }
  const { response } = asked.refused;
  // No transcript, but an ask the hub holds under this id (a memory
  // proposal): the pane is that ask's card, which the socket brings; nothing
  // is painted for it here, least of all "no such session".
  if (response.status === 404 && (await askHeldFor(fetch, viewId))) {
    return { latePane, pane, tail: null, tray, waits };
  }
  // A 503 naming a machine is the hub saying that machine is not connected.
  const { away, reconnectingMs } = machineAway(response);
  return {
    latePane,
    pane,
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
  latePane: Promise<ServedPane | null> | null;
  panes: ServedPane[];
  tails: ServerTail[];
  trays: ServedTray[];
  waits: ServedWaits[];
}> => {
  if (isDataRequest) {
    return { latePane: null, panes: [], tails: [], trays: [], waits: [] };
  }
  // The board's address on a desk shows the conversation the layout landed
  // on ((app)/+layout.server.ts `landOnDesk`), whose page is read as the
  // address's own would be.
  const viewId = untrack(() => params.id) ?? (await landedOn(parent));
  // The board has no transcript page to read.
  if (!viewId) {
    return { latePane: null, panes: [], tails: [], trays: [], waits: [] };
  }
  // The address's conversation alone: the server is told nothing of the
  // screen, and a phone's deck shows one group, so the other groups' panes
  // a desk's grid stands beside it are read by the page once it knows it
  // is wide (PaneHost), never for a phone that would not show them.
  const shown = [viewId];
  // A conversation its reader left away from its tail is read back through
  // that place, which its first screen is drawn at (first-screen-fit.ts
  // `keptPlace`, Transcript `servedPlace`).
  const { firstScreens } = await parent();
  const read = await Promise.all(
    shown.map((id) => readPane(fetch, id, placeOf(firstScreens?.[id])?.block))
  );
  return {
    latePane: read.find((one) => one.latePane)?.latePane ?? null,
    panes: read.flatMap(({ pane }) => (pane ? [pane] : [])),
    tails: read.flatMap(({ tail }) => (tail ? [tail] : [])),
    trays: read.flatMap(({ tray }) => (tray ? [tray] : [])),
    waits: read.flatMap(({ waits }) => (waits ? [waits] : [])),
  };
};
