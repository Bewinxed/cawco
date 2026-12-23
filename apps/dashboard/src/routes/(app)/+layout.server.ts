import { sessionChain } from "@cawco/core/activity";
import { harnessNamed } from "@cawco/core/harness/kinds";
import {
  type HubAuthState,
  OWNER_COOKIE,
  OWNER_COOKIE_SECURE,
} from "@cawco/core/hub-auth";
import type { MoveJob } from "@cawco/core/move";
import type { InstanceRow, SessionPulse } from "@cawco/core/protocol";
import { startedInOf } from "@cawco/core/protocol";
import { resolveSessionTitle } from "@cawco/core/title";
import { isHubParent } from "@cawco/core/triggers";
import { redirect } from "@sveltejs/kit";
import { servedBoardOf } from "#lib/cawco/first-paint.js";
import { pairsFirst } from "#lib/cawco/hub-auth.svelte.js";
import { askOpens, landingOf, type Wait } from "#lib/cawco/landing.js";
import type { ProjectRow } from "#lib/cawco/projects.js";
import type { ServedBoard } from "#lib/cawco/served-board.js";
import {
  artifactNeedsOf,
  parkedAsks,
  type ServedNeeds,
} from "#lib/cawco/served-needs.js";
import type { ServedUsage } from "#lib/cawco/stores/accounts.svelte.js";
import type { FirstRunView } from "#lib/cawco/stores/first-run.svelte.js";
import { parseFirstScreens } from "#lib/cawco/transcript/first-screen-fit.js";
import { routedToParent } from "#lib/cawco/transcript/present.js";
import {
  isSessionTab,
  projectOfTab,
  tabOfPath,
} from "#lib/cawco/workspace/tabs.js";
import {
  blankWorkspace,
  fillGroupsIn,
  focusedIn,
  landIn,
  leavesOf,
  parseContexts,
  parseWorkspace,
  placeIn,
  showIn,
  type WorkspaceV1,
} from "#lib/cawco/workspace/tree.js";
import { hubThrough } from "#lib/platform/hub.js";
import { type HubRead, hubRead } from "#lib/platform/hub-read.js";
import {
  clampRail,
  FIRST_SCREEN_PREF,
  KEPT,
  PRESENCE_DUE_PREF,
  PRESENCE_SETTLED_PREF,
  type Pref,
  prefCookie,
  RAIL_HIDDEN_PREF,
  RAIL_PREF,
  WORKSPACE_CTX_PREF,
  WORKSPACE_PREF,
} from "#lib/platform/prefs.js";
import type { LayoutServerLoad } from "./$types";

/** This computer's loopback as a URL's `hostname` says each address of it. */
const LOOPBACK_ADDRESSES: ReadonlySet<string> = new Set(["127.0.0.1", "[::1]"]);

/**
 * A browser that must pair, at an address of this computer's loopback, sent
 * to the one name CawCo opens at: a browser keeps its pairing by host, and
 * loopback has three. The browser carries the fragment over with it, a
 * one-time way in included (RFC 9110 §10.2.2).
 */
function toOneName(auth: HubAuthState, href: string): void {
  const to = new URL(href);
  if (pairsFirst(auth) && LOOPBACK_ADDRESSES.has(to.hostname)) {
    to.hostname = "localhost";
    redirect(307, to.href, { external: [to.origin] });
  }
}

/**
 * What waits on the person, read once for the page's first paint on every
 * address it can open on (served-needs.ts): Caw's count and Needs you stand
 * from the first frame, and the desk's landing reads its waits off the same
 * read. Null when the hub would not give one of them: each store reads its
 * own, as before.
 */
async function readNeeds(
  fetch: typeof globalThis.fetch
): Promise<ServedNeeds | null> {
  const hub = hubThrough(fetch);
  const [pending, rows, actions, watch, offers, tailnet, relay, admissions] =
    await Promise.all([
      hubRead(hub.api.pending.get()),
      hubRead(hub.api["needs-rows"].get()),
      hubRead(hub.api.actions.waiting.get()),
      hubRead(hub.api["fleet-watch"].notices.get()),
      hubRead(hub.api.offers.waiting.get()),
      hubRead(hub.api["tailnet-https"].get()),
      hubRead(hub.api["stream-relay"].get()),
      hubRead(hub.api.machines.waiting.get()),
    ]);
  if (!(
    pending.ok &&
    rows.ok &&
    actions.ok &&
    watch.ok &&
    offers.ok &&
    tailnet.ok &&
    relay.ok &&
    admissions.ok
  )) {
    return null;
  }
  return {
    pending: pending.value,
    rows: rows.value.rows,
    actions: actions.value.actions,
    watchNotices: watch.value.notices,
    offers: offers.value.offers,
    tailnet: tailnet.value,
    relay: relay.value,
    admissions: admissions.value,
  };
}

/**
 * What waits on the reader and what is moving, as a wide screen's landing
 * reads them (landing.ts): the asks the hub holds that are the reader's to
 * answer (as the store's `blocked` lists them, an ask routed to its
 * parent's agent left out), the artifacts waiting on them that are not put
 * away (the store's `artifactNeedsOpen`), both off the first paint's read
 * of the needs, and the moves just cancelled. Null when the hub would not
 * give one of them: the page lands by itself.
 */
function waitsOf(
  needs: ServedNeeds | null,
  moves: HubRead<MoveJob[]> | null
): { waits: Wait[]; cancelled: Set<string> } | null {
  if (!(needs && moves?.ok)) {
    return null;
  }
  const waits: Wait[] = [];
  for (const { payload } of parkedAsks(needs.pending)) {
    if (!routedToParent(payload)) {
      waits.push({ opens: askOpens(payload), raisedAt: payload.raisedAt });
    }
  }
  for (const need of artifactNeedsOf(needs.pending)?.needs ?? []) {
    if (!need.parked) {
      waits.push({ opens: need.instanceId, raisedAt: need.raisedAt });
    }
  }
  const cancelled = new Set(
    moves.value
      .filter((job) => job.stage === "cancelled")
      .map((job) => job.targetInstanceId)
  );
  return { waits, cancelled };
}

/**
 * A wide screen never shows an empty detail if anything can be opened
 * (SessionSurface): every group holding tabs shows one, and with nothing in
 * front of the focused group it lands on the longest wait, else the latest
 * work (landing.ts). Done here as the page would do it once restored, so
 * the first paint draws the strip, the pane and its transcript where they
 * stay. The tabs it put in front, which the page counts as its own picks,
 * not the reader's (SessionSurface `picked`).
 */
function landOnDesk(
  tree: WorkspaceV1,
  read: {
    rows: InstanceRow[];
    pulses: Record<string, SessionPulse>;
    waits: Wait[];
    cancelled: Set<string>;
  }
): string[] {
  const landed = fillGroupsIn(tree);
  if (focusedIn(tree).active !== null) {
    return landed;
  }
  const listed = new Set(read.rows.map((row) => row.id));
  // A wait opens in the conversation at the top of its chain, as the page's
  // Needs you gathers it (asks `conversationOf`): a delegate's never lands.
  const parents = new Map(
    read.rows.map((row) => [row.id, row.parentInstanceId])
  );
  const conversationOf = (id: string): string =>
    sessionChain(id, (one) => {
      const parent = parents.get(one);
      return parent && !isHubParent(parent) ? parent : null;
    }).at(-1) ?? id;
  const landing = landingOf({
    waits: read.waits.map((wait) => ({
      ...wait,
      opens: conversationOf(wait.opens),
    })),
    rows: read.rows,
    pulseAt: (id) => read.pulses[id]?.at,
    listed: (id) => listed.has(id),
    cancelled: read.cancelled,
  });
  if (landing) {
    landIn(tree, landing);
    landed.push(landing);
  }
  return landed;
}

/**
 * `board` with the previews of what `workspace` holds open alone: its
 * conversations' own panels, and its projects', whose pages they show and
 * whose Caw's conversation stands beside them. The first paint draws no
 * other session's, and the socket's first board brings every one: they were
 * 137 KB of each page on a fleet with 124 open.
 */
function withOpenPreviews(
  board: ServedBoard<ProjectRow> | null,
  workspace: WorkspaceV1 | null
): ServedBoard<ProjectRow> | null {
  if (!board) {
    return null;
  }
  const tabs = workspace
    ? leavesOf(workspace.root).flatMap((leaf) => leaf.tabs)
    : [];
  const projects = new Set(tabs.map(projectOfTab).filter(Boolean));
  const sessions = new Set([
    ...tabs.filter(isSessionTab),
    ...board.projects
      .filter((project) => projects.has(project.id))
      .map((project) => project.conversationInstanceId),
  ]);
  return {
    ...board,
    previews: board.previews.filter(
      (frame) =>
        sessions.has(frame.instanceId) ||
        (frame.project !== undefined && projects.has(frame.project))
    ),
  };
}

export const load: LayoutServerLoad = async ({
  cookies,
  fetch,
  isDataRequest,
  url,
  untrack,
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: first-paint reconciliation of the workspace cookie against the URL — one pass, not split in this pass
}) => {
  const pref = (name: Pref) => cookies.get(prefCookie(name, url));
  // Untrack URL access: a switch between conversations is a shallow pushState
  // and the client store is authoritative once it has restored. This load exists
  // for the first paint only — re-running it on every navigation would repeat
  // the title fetches for nothing. Mirrors what `workspace.reveal()` does.
  const pathname = untrack(() => url.pathname);
  // The board's address, as a page load: the first paint lands where a
  // wide screen's page would (`landOnDesk`), read alongside the board. The
  // narrow side of the line draws the board over that landing, and the page
  // takes it back once it has asked the line (SessionSurface `landed`).
  const lands = pathname === "/session" && !isDataRequest;
  // Who this browser is to the hub (hub-auth.svelte.ts): one that must pair
  // is shown the pairing screen from the first paint, and a paired one the
  // app. Its cookie is SameSite=Lax, so it rides a link from another site
  // too.
  // The board as the first paint draws it (first-paint.ts): the sidebar's
  // Recent and Projects, the bar's Machines and every row the store draws
  // are in the server's HTML and on the first paint, and none of them waits
  // on the socket. All of it or none: a part the hub would not give leaves
  // the store to read it all itself.
  const hub = hubThrough(fetch);
  // A browser that holds no pairing is asked who it is first: one that must
  // pair is drawn the pairing screen alone, and the board's reads, each of
  // which the hub would refuse and log, are never made.
  const holdsPairing =
    cookies.get(OWNER_COOKIE) !== undefined ||
    cookies.get(OWNER_COOKIE_SECURE) !== undefined;
  const asked = holdsPairing ? null : await hubRead(hub.api.auth.get());
  if (asked?.ok && pairsFirst(asked.value)) {
    toOneName(
      asked.value,
      untrack(() => url.href)
    );
    return {
      railWidth: null,
      railHidden: false,
      presenceSettled: false,
      presenceDue: false,
      workspace: null,
      names: {},
      resolved: [],
      firstScreens: {},
      auth: asked.value,
      board: null,
      usage: null,
      kept: {},
      landed: [],
      needs: null,
      firstRun: null,
    };
  }
  const [
    authRead,
    rowsRead,
    pulsesRead,
    machinesRead,
    projectsRead,
    areasRead,
    storedRead,
    previewsRead,
    needs,
    movesRead,
    forecastRead,
    accountsRead,
    limitsRead,
    firstRunRead,
  ] = await Promise.all([
    asked ?? hubRead(hub.api.auth.get()),
    hubRead(hub.api.instances.get()),
    hubRead(hub.api.pulses.get()),
    hubRead(hub.api.agents.get()),
    hubRead(hub.api.projects.get()),
    hubRead(hub.api.areas.get()),
    hubRead(hub.api.stored.get()),
    hubRead(hub.api.previews.get()),
    // What waits on the person, for every address (served-needs.ts).
    readNeeds(fetch),
    lands ? hubRead(hub.api.moves.get()) : null,
    // The fleet's usage, so the limits' lines (the desk rail's foot, the
    // phone home's strip) are drawn as they are from the first paint
    // (stores/accounts.svelte.ts `servedUsage`): all of it or none, as the board is.
    hubRead(
      hub.api.accounts.forecast.get({ query: { provider: "anthropic" } })
    ),
    hubRead(hub.api.accounts.get()),
    hubRead(hub.api.usage.limits.get()),
    // Whether the hub still opens on its onboarding (stores/first-run.svelte.ts).
    hubRead(hub.api["first-run"].get()),
  ]);
  const firstRun: FirstRunView | null = firstRunRead.ok
    ? firstRunRead.value
    : null;
  const usage: ServedUsage | null =
    forecastRead.ok && accountsRead.ok && limitsRead.ok
      ? {
          forecast: forecastRead.value,
          accounts: accountsRead.value,
          limits: limitsRead.value,
        }
      : null;
  const auth = authRead.ok ? authRead.value : null;
  if (auth) {
    toOneName(
      auth,
      untrack(() => url.href)
    );
  }
  const board: ServedBoard<ProjectRow> | null =
    rowsRead.ok &&
    pulsesRead.ok &&
    machinesRead.ok &&
    projectsRead.ok &&
    areasRead.ok &&
    storedRead.ok &&
    previewsRead.ok
      ? servedBoardOf({
          instances: rowsRead.value,
          pulses: pulsesRead.value,
          machines: machinesRead.value,
          projects: projectsRead.value,
          areas: areasRead.value.areas,
          previews: previewsRead.value,
          stored: storedRead.value,
        })
      : null;
  const railKept = Number(pref(RAIL_PREF));
  const railWidth =
    Number.isFinite(railKept) && railKept > 0 ? clampRail(railKept) : null;
  /** The sidebar put away on a desk (Shell's Hide sidebar), drawn so from the first paint. */
  const railHidden = pref(RAIL_HIDDEN_PREF) === "1";
  /** This browser's presence setup finished or skipped (person.svelte.ts), so no onboarding row is drawn. */
  const presenceSettled = pref(PRESENCE_SETTLED_PREF) === "1";
  /** Something ended or asked while they were elsewhere, so that setup is asked for. */
  const presenceDue = pref(PRESENCE_DUE_PREF) === "1";

  // How the sidebar's lists are grouped, folded, pinned and unfolded, as
  // this browser last sent them (kept.svelte.ts): the first paint groups
  // the board's rows as the page will.
  const kept: Partial<Record<Pref, string>> = {};
  for (const name of Object.values(KEPT)) {
    const value = pref(name);
    if (value !== undefined) {
      kept[name] = value;
    }
  }

  // The reader's place in each conversation left away from its tail
  // (cawco/transcript/first-screen-fit.ts).
  const firstScreens = parseFirstScreens(pref(FIRST_SCREEN_PREF));

  let workspace = parseWorkspace(pref(WORKSPACE_PREF));
  if (workspace) {
    workspace.ctx = parseContexts(pref(WORKSPACE_CTX_PREF));
  }

  // The tab the URL names: a conversation, a project, or none.
  const urlTab = tabOfPath(pathname);
  const urlId = urlTab ?? "";
  if (urlId) {
    workspace ??= blankWorkspace();
    const leaf =
      leavesOf(workspace.root).find((l) => l.tabs.includes(urlId)) ??
      focusedIn(workspace);
    placeIn(leaf, urlId);
    showIn(leaf, urlId);
    workspace.focusedLeaf = leaf.id;
    const machine = untrack(() => url.searchParams.get("machine"));
    const harness = harnessNamed(
      untrack(() => url.searchParams.get("harness"))
    );
    if (machine && harness && isSessionTab(urlId)) {
      workspace.ctx ??= {};
      workspace.ctx[urlId] ??= {
        machine,
        cwd: untrack(() => url.searchParams.get("cwd")) ?? "",
        harness,
      };
    }
  } else if (pathname === "/session" && workspace) {
    // The board's address: nothing in front of the focused group.
    const leaf = focusedIn(workspace);
    showIn(leaf, null);
    workspace.focusedLeaf = leaf.id;
  }
  const waitsRead = waitsOf(needs, movesRead);
  let landed: string[] = [];
  if (lands && board && waitsRead) {
    workspace ??= blankWorkspace();
    landed = landOnDesk(workspace, {
      rows: rowsRead.ok ? rowsRead.value : [],
      pulses: pulsesRead.ok ? pulsesRead.value : {},
      ...waitsRead,
    });
  }

  // Each open tab's name as the hub gave it, or why the hub could not: a tab
  // whose name read failed says so in the strip until the fleet names it.
  const names: Record<string, HubRead<string>> = {};
  const unresolved: string[] = [];
  if (!workspace) {
    return {
      railWidth,
      railHidden,
      presenceSettled,
      presenceDue,
      workspace,
      names,
      resolved: unresolved,
      firstScreens,
      auth,
      board: withOpenPreviews(board, workspace),
      usage,
      kept,
      landed,
      needs,
      firstRun,
    };
  }

  // Each project's tab named as the hub names the project, so its tab is
  // drawn with its name from the first paint.
  const projectTabs = leavesOf(workspace.root).flatMap((leaf) =>
    leaf.tabs.filter((tab) => !isSessionTab(tab))
  );
  for (const tab of projectTabs) {
    const project = projectsRead.ok
      ? projectsRead.value.find((row) => row.id === projectOfTab(tab))
      : undefined;
    if (project) {
      names[tab] = { ok: true, value: project.name };
    }
  }

  // The conversations open: a project's tab has no name or pulse to read.
  const open = leavesOf(workspace.root).flatMap((leaf) =>
    leaf.tabs.filter(isSessionTab)
  );
  if (open.length === 0) {
    return {
      railWidth,
      railHidden,
      presenceSettled,
      presenceDue,
      workspace,
      names,
      resolved: unresolved,
      firstScreens,
      auth,
      board: withOpenPreviews(board, workspace),
      usage,
      kept,
      landed,
      needs,
      firstRun,
    };
  }

  // What the fleet calls these conversations, off the board's rows.
  const listing = rowsRead;
  // The open tabs the hub lists as sessions under their own id: named
  // already (workspace.svelte.ts, Naming the tabs), so the client asks the
  // hub nothing of them, and the pane reading one is never left unwatched
  // mid-read while the ask is out.
  const resolved: string[] = [];
  for (const id of open) {
    if (!listing.ok) {
      names[id] = listing;
      continue;
    }
    const row = listing.value.find((instance) => instance.id === id);
    if (row) {
      resolved.push(id);
    }
    const title = row?.title?.trim();
    if (title) {
      names[id] = { ok: true, value: title };
    }
  }

  // The board is a working set: it drops a session that has not moved in a day.
  // The strip is not — it carries whatever the reader left open, so a tab on an
  // aged-out conversation has no row to read a name off. The name is not
  // missing, only filtered out of the listing, so ask for it by id: one batched
  // call, and only for the tabs the listing answered without naming.
  const unnamed = open.filter((id) => !names[id]);
  if (unnamed.length > 0) {
    const ctx = workspace.ctx ?? {};
    const titles = await hubRead(
      hub.api.instances.titles.post({
        ids: unnamed.map((id) => ({
          id,
          machine: ctx[id]?.machine ?? undefined,
          cwd: ctx[id]?.cwd,
          harness: ctx[id]?.harness,
        })),
      })
    );
    if (titles.ok) {
      for (const { id, title } of titles.value) {
        if (title?.trim()) {
          names[id] = { ok: true, value: title.trim() };
        }
      }
    } else {
      for (const id of unnamed) {
        names[id] = titles;
      }
    }
  }

  // A listed conversation that no name was found for is named as the strip
  // will name it (session-name.ts): by its folder's leaf, else its id. Left
  // unnamed, its server tab drew its id and its folder a moment later,
  // moving every control after it in the strip.
  if (listing.ok) {
    for (const id of open) {
      const row = listing.value.find((instance) => instance.id === id);
      if (row && !names[id]) {
        names[id] = {
          ok: true,
          value: resolveSessionTitle({
            cwd: startedInOf(row) || workspace.ctx?.[id]?.cwd,
            id,
          }),
        };
      }
    }
  }

  return {
    railWidth,
    railHidden,
    presenceSettled,
    presenceDue,
    workspace,
    names,
    resolved,
    firstScreens,
    auth,
    board: withOpenPreviews(board, workspace),
    usage,
    kept,
    landed,
    needs,
    firstRun,
  };
};
