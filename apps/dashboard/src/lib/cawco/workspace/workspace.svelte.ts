/**
 * The workspace: what is on screen, as state rather than as a URL.
 *
 * This is the inversion the whole pane system rests on. Before it, the active
 * conversation was `page.params.id` — which meant changing conversations was a
 * `goto()`, which ran a server load, which landed *after* whatever animation
 * had already finished, and reshuffled the transcript underneath it. A gesture
 * needs an answer in the same frame the finger moves; a router cannot give one.
 *
 * So the tree below is the truth, and the URL is a projection of it written
 * with `pushState` — shallow, no load, no `page.data` change. Nothing on the
 * render path reads the URL back. A deep link still works, because the URL is
 * read exactly once per real navigation to seed this store, and never again.
 *
 * The tabs in its leaves are also what is live: the dashboard subscribes to
 * frames for every id `openIds` names, so a tab is streaming exactly when it
 * is open. `workingSet` only remembers what a conversation is called and
 * where a stored one lives, and forgets none the tabs hold open (registered
 * once below, `workingSet.holdOpen`).
 */

import { artifactStopOf } from "@cawco/core/artifact-needs";
import { detach } from "@cawco/core/detach";
import { type HarnessKind, harnessNamed } from "@cawco/core/harness/kinds";
import { TAB_NAMES_PER_ASK, type TabNamed } from "@cawco/core/protocol";
import { untrack } from "svelte";
import { on } from "svelte/events";
import { SvelteSet } from "svelte/reactivity";
import { z } from "zod";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import { whenIdle } from "#lib/platform/idle-build.svelte.js";
import { isLeaving, toldWhileHere } from "#lib/platform/leaving.js";
import {
  APP_SCREEN_PREF,
  asPref,
  keepPrefs,
  WORKSPACE_CTX_PREF,
  WORKSPACE_PREF,
} from "#lib/platform/prefs.js";
import {
  readJson,
  store,
  stored as storedIn,
  unstore,
  writeJson,
} from "#lib/platform/storage.js";
import { browser } from "$app/env";
import { goto } from "$app/navigation";
import { navigating } from "$app/state";
import { conversationHref, isSessionRow } from "../links";
import { openArtifactIn } from "../reference-open.svelte";
import { boardStore } from "../stores/board.svelte";
import { followTabs } from "../stores/follows.svelte";
import { revealFiles } from "../stores/previews.svelte";
import { storedStore } from "../stores/stored.svelte";
import { askOpenAt, carryOpenAt, MATCH } from "../transcript/open-at.svelte";
import { workingSet } from "../working-set.svelte";
import { layoutPolicy } from "./layout-policy.svelte";
import { whenStill } from "./swiping.svelte";
import {
  isSessionTab,
  projectHref,
  projectOfTab,
  projectTab,
  tabOfPath,
} from "./tabs";
import {
  blankWorkspace,
  fillGroupsIn,
  focusedIn,
  forgetIn,
  isTree,
  type LeafNode,
  landIn,
  leavesOf,
  moveIn,
  nodeIds,
  normalized,
  type PaneNode,
  parseWorkspace,
  placeIn,
  reorderIn,
  resizeIn,
  type SessionContext,
  type SplitEdge,
  showIn,
  splitIn,
  type WorkspaceV1,
} from "./tree";

export type {
  BranchNode,
  LeafNode,
  PaneNode,
  SessionContext,
  WorkspaceV1,
} from "./tree";

/** A tab's address as it is handed over: machine and harness both named, or it is no address. */
export interface AskedContext {
  cwd?: string;
  harness?: HarnessKind;
  machine?: string | null;
}

/**
 * The group the last split made. Not state and never stored: the grid reads
 * it once, as the new group first renders, to grow it in from the edge it
 * was dropped on.
 */
let fresh: string | null = null;

const nodeId = nodeIds("p");

const emptyLeaf = (): LeafNode => ({
  t: "l",
  id: nodeId(),
  tabs: [],
  active: null,
});

/* ── Persistence ──────────────────────────────────────────────────────
   localStorage is the source, written on every mutation; the cookies are
   the copy the SERVER renders from, which only the server writes and reads
   (prefs.ts, HttpOnly), sent once the layout holds still.

   The first client render draws the tree the server drew (`serve`, from the
   layout's data), never localStorage: hydration keeps every tab the server
   drew, as it drew it. Once that has been painted, `restore` puts the tree
   localStorage keeps in front and sends its copy, and the strip moves to it
   as it moves for any change (PaneTabs: tabs open, close and slide). A copy
   behind localStorage (another window's write, one sent too late, a
   dashboard on another port of this host) is drawn first and corrected
   then, and the copy sent with it makes the next load agree. Nothing is
   written before the restore, so nothing drawn from the server's tree
   overwrites the tree localStorage keeps; a change asked for before it
   (a tap held through hydration) restores first.

   The tree and the addresses are two cookies. A browser refuses a cookie
   over 4KB outright and keeps the one it had, and an address runs to a
   hundred bytes and more: in one cookie, a strip with a couple of dozen
   stored conversations open stopped being saved for the server, which
   then drew every reload in an older order and the client reshuffled it
   on hydration. The tree alone is ~45 bytes a tab. */

const held = $state<WorkspaceV1>(blankWorkspace());

/**
 * The groups, left to right, and the tabs they hold, walked once per change
 * to the tree rather than once per read: every row of the board asks
 * whether its session is open (follows.svelte.ts `isSubscribed`), and each
 * ask walked the tree's proxies again, 12 ms of a pane's hydration on a
 * fleet of two thousand sessions.
 */
const groups = $derived(leavesOf(held.root));
const openTabs = $derived(groups.flatMap((leaf) => leaf.tabs));
const openIds = $derived(openTabs.filter(isSessionTab));

/* ── Naming the tabs ──────────────────────────────────────────────────
   A tab kept from an earlier visit (the tree localStorage and the cookie
   keep), or one entering a group (an address, a link, a row dragged onto a
   pane or into a strip, Open in split view), may name a session the hub no
   longer holds, a session by its short id or its harness key, or something
   that is no session at all (a kind of tab CawCo no longer has). Each is
   asked of the hub before anything reads it (`POST /api/instances/named`,
   core `TabNamed`): a tab that names a session under another id takes that
   id (`retarget`), one that names nothing is dropped and the tree saved
   without it, so it never reaches the cookie again. Until the hub answers,
   nothing is read or followed for it: a read of an id that names nothing
   is a 404, and a send under a harness key is refused ("This session is
   gone"). A tab is asked once, as it enters the tree (`enter`, the one
   place a group takes a tab it did not hold; `restore`, for the tree kept).
   One the hub lists as a session under that id is named already and asked
   nothing: a tab the server drew this page with (`serve`, the layout's
   `resolved`), or a row this browser holds by that id. Asked, the pane
   reading it would be unwatched while the ask is out. */

/** Tab ids asked of the hub and not answered yet: nothing reads them. */
const unnamed = new SvelteSet<string>();
/** Tab ids the server found the hub listing as sessions under that id: named already, until `restore` has asked the rest. */
const resolved = new Set<string>();
/** Tab ids waiting for the next ask, sent together. */
const toName = new Set<string>();

/** Asks the hub what tab `id` names, beside every other tab asked in this task. */
function askName(id: string): void {
  if (
    !(browser && isSessionTab(id)) ||
    unnamed.has(id) ||
    resolved.has(id) ||
    // The hub's own row under this id: read off the event, never a reader's.
    untrack(() => boardStore.instanceIndex.byId.has(id))
  ) {
    return;
  }
  unnamed.add(id);
  toName.add(id);
  if (toName.size === 1) {
    queueMicrotask(sendNames);
  }
}

/** Sends the names waiting, as many to a request as the hub answers (core `TAB_NAMES_PER_ASK`). */
function sendNames(): void {
  const waiting = [...toName];
  toName.clear();
  for (let at = 0; at < waiting.length; at += TAB_NAMES_PER_ASK) {
    sendNamesOf(waiting.slice(at, at + TAB_NAMES_PER_ASK));
  }
}

function sendNamesOf(asked: string[]): void {
  hubData(
    hub.api.instances.named.post({
      ids: asked.map((id) => ({
        id,
        machine: held.ctx?.[id]?.machine ?? null,
      })),
    })
  )
    // Refused or not reached: each tab is read as it stands, and its read says why.
    .catch((): TabNamed[] => [])
    .then((answers) => {
      for (const answer of answers) {
        if (answer.kind === "none") {
          workspace.drop(answer.asked);
        } else if (answer.kind === "session" && answer.id !== answer.asked) {
          workspace.retarget(answer.asked, answer.id);
        }
      }
      for (const id of asked) {
        unnamed.delete(id);
      }
    });
}

/** Whether the tree localStorage keeps has been put in front (`restore`); the server's needs none. */
let restored = $state(!browser);

/** Puts the tree localStorage keeps in front of the server's, once; the URL still names what is in front. */
function restore(): void {
  if (restored) {
    return;
  }
  restored = true;
  const kept = parseWorkspace(storedIn("local", WORKSPACE_PREF));
  if (kept) {
    held.root = kept.root;
    held.focusedLeaf = kept.focusedLeaf;
    held.ctx = kept.ctx ?? {};
  }
  // The tree kept here may not hold the URL's tab yet (the server put it in
  // the cookie's): following the URL puts it back, asked nothing when the
  // server named it.
  workspace.followAddress();
  for (const id of workspace.openIds) {
    askName(id);
  }
  // What the server found holds for this first naming alone: an address
  // given later is asked as any is.
  resolved.clear();
  save();
}

function save(): void {
  if (!(browser && restored)) {
    return;
  }
  const payload = JSON.stringify(held);
  store("local", WORKSPACE_PREF, payload);
  const tree = JSON.stringify({
    v: held.v,
    root: held.root,
    focusedLeaf: held.focusedLeaf,
  });
  const ctx = JSON.stringify(held.ctx ?? {});
  // The server's copy (prefs.ts), once the layout stops moving: a drag
  // saves on every step, and only where it settles is worth sending. One
  // too long for a cookie is sent as none: the server then draws the URL's
  // tab alone (or the addresses unknown), and the rest arrive with the
  // restore, rather than an older strip drawn as this one.
  clearTimeout(keeping);
  keeping = setTimeout(
    () =>
      keepPrefs({
        [WORKSPACE_PREF]: asPref(tree),
        [WORKSPACE_CTX_PREF]: asPref(ctx),
      }),
    KEEP_AFTER_MS
  );
}

/** How long the layout holds still before its server copy is sent. Our call: past a drag's steps, before a reload. */
const KEEP_AFTER_MS = 300;
let keeping: ReturnType<typeof setTimeout> | undefined;

/* ── Tree walking ─────────────────────────────────────────────────────── */

/**
 * The groups whose top edge is the workspace's top edge, left to right: the
 * ones the top bar carries the tabs of. A group is one; a branch that lays
 * its children side by side has every child's, and one that stacks them has
 * only its first child's, since the others stand under it.
 */
export function topLeaves(node: PaneNode): LeafNode[] {
  if (node.t === "l") {
    return [node];
  }
  return node.dir === "h"
    ? node.kids.flatMap(topLeaves)
    : topLeaves(node.kids[0]);
}

function leafById(id: string): LeafNode | null {
  return groups.find((leaf) => leaf.id === id) ?? null;
}

function leafHolding(sessionId: string): LeafNode | null {
  return groups.find((leaf) => leaf.tabs.includes(sessionId)) ?? null;
}

/* ── Where a tab opens, and where closing it goes back to ─────────────
   A browser's rule: a tab opened from the tab you are on opens just after
   it, not at the strip's end, and closing it goes back to that tab while
   both are open and nothing else has been shown in between; showing any
   other tab forgets where it came from (owner: "if i open a tab from the
   tab i'm already on it should open next to it not at the end, and closing
   it returns me to the tab i was on"). */

/**
 * A tab about to enter a group: one no group holds is asked of the hub
 * (Naming the tabs), whichever way it came (`place`, `split`, `move`).
 */
function enter(sessionId: string): void {
  if (!leafHolding(sessionId)) {
    askName(sessionId);
  }
}

/** Puts a conversation in a group's strip if it is not there yet (tree `placeIn`), asked of the hub as it enters. */
function place(leaf: LeafNode, sessionId: string): void {
  if (!leaf.tabs.includes(sessionId)) {
    enter(sessionId);
  }
  placeIn(leaf, sessionId);
}

/** The group the keyboard is in. */
const focused = (): LeafNode => focusedIn(held);

function settle(): void {
  const root = normalized(held.root, held.root);
  held.root = root ?? emptyLeaf();
  if (!leafById(held.focusedLeaf)) {
    held.focusedLeaf = leavesOf(held.root)[0].id;
  }
  save();
}

/* ── The URL projection ───────────────────────────────────────────────
   One direction only. `conversationHref` builds exactly the href the tab strip
   builds, so a projected URL and a copied link are the same string. */

/** Records how a conversation is addressed, if this is news. */
function remember(sessionId: string, ctx?: AskedContext): void {
  if (!(ctx?.machine && ctx.harness)) {
    return;
  }
  held.ctx ??= {};
  held.ctx[sessionId] = {
    machine: ctx.machine,
    cwd: ctx.cwd ?? "",
    harness: ctx.harness,
  };
}

/**
 * Where a conversation lives: which machine, which folder, which harness.
 *
 * The fleet already knows this. A cawco instance carries its machine, and
 * the hub keeps the transcripts the machines store that Recent draws (hub
 * stored-recent.ts) — so an id can be RESOLVED rather than carried around. It was being carried:
 * copied into the URL, and into a most-recently-used record that evicts. Both
 * copies could go stale or be lost, and when they were, a conversation with a
 * perfectly good unique id became unreachable — not because anything was
 * missing, but because the one thing that knew where it lived had never been
 * asked.
 *
 * Asked in order of authority: the hub's own instances, then the stored
 * transcripts this page knows (`storedStore.storedOf`), then what we were told
 * when the tab was opened. The first two
 * are live, so a tab whose remembered address was lost heals itself as soon
 * as the fleet answers.
 */
export function contextOf(sessionId: string): SessionContext | null {
  const instance = boardStore.instanceIndex.byId.get(sessionId);
  if (instance?.machineId && isSessionRow(instance)) {
    return {
      machine: instance.machineId,
      cwd: instance.cwd,
      harness: instance.harness,
    };
  }
  const stored = storedStore.storedOf(sessionId);
  if (stored) {
    return {
      machine: stored.machineId,
      cwd: stored.info.cwd ?? "",
      harness: stored.info.harness,
    };
  }
  return held.ctx?.[sessionId] ?? workingSet.contextOf(sessionId);
}

/**
 * Write the URL without running a load.
 *
 * `pushState` for a session the reader chose to visit, `replaceState` for
 * moves that are not destinations of their own (focusing another pane). Our
 * choice: Back should walk the conversations you went to, not every click
 * that moved focus. Guarded on `browser` because the router does not exist
 * during a render, and wrapped because SvelteKit throws if it is called
 * before the router has initialised — a throw here would take the whole
 * synchronous mutation down with it, and the URL is the one part of this
 * that is allowed to be best-effort.
 *
 * Written once the page is idle after the frame that draws the move, and
 * after any swipe that made it has landed (swiping.svelte.ts `whenStill`),
 * in the order the moves were made: nobody waits on the address. Written in
 * the task after a swipe's release frame, its shallow navigation (the
 * router's hooks, `page` turning for everything that reads it) took 8-12ms
 * of the settle's first frames on the phone (WebKit). A pushed entry keeps the scroll it leaves (SvelteKit's
 * `capture_scroll` reads `pageXOffset`), and read in the switch's own task
 * that laid out the pane coming in, in the middle of the switch, for a
 * second time before its frame did. With no frame coming (the page hidden)
 * nothing is drawn to wait for, and it is written at once — so is what was
 * waiting on a frame when the page was hidden, which no frame will come for.
 * A page too busy to be idle writes it `WRITE_WITHIN_MS` after the gesture
 * has landed.
 */
const unwritten: Unwritten["moves"] = [];

/** How long a busy page may keep an address from the bar, ms. Our call: a page streaming a turn may not be idle for many seconds, and an address copied then named the tab before. */
const WRITE_WITHIN_MS = 1000;

/**
 * The addresses on their way to the bar, kept with the one it stands at
 * (`at`) in this browser tab's own storage until they are written. A reload
 * asks for the address the bar has, and a write as the page goes changes
 * nothing about that (Chromium and WebKit, measured): a tab closed or left a
 * moment before came back in front. The page the reload brings takes them up
 * where they stood (`startWorkspace`).
 */
const UNWRITTEN_KEY = "cawco.unwritten";
const unwrittenKept = z.object({
  at: z.string(),
  moves: z.array(
    z.object({ url: z.string(), mode: z.enum(["push", "replace"]) })
  ),
});
type Unwritten = z.infer<typeof unwrittenKept>;

/** Keeps the addresses still on their way, or that none are: after every change to them. */
function keepUnwritten(): void {
  if (unwritten.length === 0) {
    unstore("session", UNWRITTEN_KEY);
    return;
  }
  const kept: Unwritten = { at: location.href, moves: unwritten };
  writeJson(UNWRITTEN_KEY, kept, "session");
}

/**
 * What the page before this one had not written, when this one is its reload
 * at the same address. A link, a typed address or Back opens the address it
 * names, and another window has storage of its own.
 */
function leftUnwritten(): Unwritten["moves"] {
  const kept = readJson(
    UNWRITTEN_KEY,
    unwrittenKept.nullable(),
    null,
    "session"
  );
  const [load] = performance.getEntriesByType("navigation");
  return load instanceof PerformanceNavigationTiming &&
    load.type === "reload" &&
    kept?.at === location.href
    ? kept.moves
    : [];
}

/** The tab this page's load came back to (`leftUnwritten`): the reader's own, whatever the server landed on. */
let returned: string | null = null;

/** The page's address: the last one on its way to the bar, else the bar's. */
function address(): URL {
  return new URL(unwritten.at(-1)?.url ?? location.href, location.href);
}

/**
 * When the reader last put a tab in front here, on the clock their presses
 * are stamped by (`Event.timeStamp`).
 */
let choseAt = 0;

async function writeUrls(): Promise<void> {
  if (isLeaving()) {
    // Too late for the bar: they stay kept for the page a reload brings,
    // and are written if this one comes back.
    await toldWhileHere(() => detach(writeUrls(), "writeUrls"));
    return;
  }
  // Settled, whatever the router says: before it is ready the URL is already
  // correct, and a refusal is a no-op, not a failure.
  await Promise.allSettled(
    unwritten
      .splice(0)
      .map(({ url, mode }) =>
        goto(url, { shallow: true, replace: mode === "replace" })
      )
  );
  keepUnwritten();
}

/** The addresses waiting, written once no gesture moves and the page is idle. */
function writeSoon(): void {
  whenStill(() =>
    whenIdle(() => detach(writeUrls(), "writeUrls"), WRITE_WITHIN_MS)
  );
}

function project(sessionId: string | null, mode: "push" | "replace"): void {
  if (!browser) {
    return;
  }
  const projectId = projectOfTab(sessionId);
  const ctx = sessionId && !projectId ? contextOf(sessionId) : null;
  const url = projectId
    ? projectHref(projectId, projectSearch.get(projectId))
    : conversationHref(sessionId, boardStore.instanceIndex, {
        machineId: ctx?.machine,
        cwd: ctx?.cwd,
      });
  write(url, mode);
}

/** `url` on its way to the bar ({@link writeUrls}). */
function write(url: string, mode: "push" | "replace"): void {
  // A replacement of an address not written yet is that address: a landing
  // taken back (`unland`) never shows in the bar.
  const last = unwritten.at(-1);
  if (last && mode === "replace") {
    last.url = url;
    keepUnwritten();
    return;
  }
  unwritten.push({ url, mode });
  keepUnwritten();
  if (document.hidden) {
    detach(writeUrls(), "writeUrls");
  } else if (unwritten.length === 1) {
    writeSoon();
  }
}

/**
 * Each open project's own address past its path (its view, the task or
 * file it has open, its filter: `?view=board&task=tsk-4`), as it last stood
 * in front: the URL names only the tab in front, and a project shown again
 * comes back as it was left. Kept for this page's life; a reload opens the
 * one in front from the URL, the others on their board.
 */
const projectSearch = new Map<string, string>();

/** A tab out of its group (`close`, `drop`); `mode` is how the URL comes to name what is in front. */
function remove(sessionId: string, mode: "push" | "replace"): void {
  restore();
  const leaf = leafHolding(sessionId);
  if (!leaf) {
    return;
  }
  const at = leaf.tabs.indexOf(sessionId);
  const back =
    leaf.active === sessionId && leaf.opened?.id === sessionId
      ? leaf.opened.from
      : null;
  leaf.tabs.splice(at, 1);
  forgetIn(leaf, sessionId);
  if (isSessionTab(sessionId)) {
    workingSet.forget(sessionId);
  } else {
    projectSearch.delete(projectOfTab(sessionId) ?? "");
  }
  if (held.ctx) {
    delete held.ctx[sessionId];
  }
  if (leaf.active === sessionId) {
    leaf.active =
      (back && leaf.tabs.includes(back) ? back : null) ??
      leaf.tabs[at] ??
      leaf.tabs[at - 1] ??
      null;
  }
  // Closing the last tab of a split half closes the half: a group with
  // nothing in it is a divider with a blank on one side, which is not a
  // state worth being able to reach.
  settle();
  if (leaf.id === held.focusedLeaf || !leafById(leaf.id)) {
    project(focused().active, mode);
  }
}

/* ── The store ────────────────────────────────────────────────────────── */

export const workspace = {
  /** Every open conversation, in tab order, across every group: no project's tab. */
  get openIds(): string[] {
    return openIds;
  },

  /** Every open tab, conversations and projects, in tab order across every group. */
  get openTabs(): string[] {
    return openTabs;
  },

  /** The groups, left to right, for the grid and the mobile pager. */
  get leaves(): LeafNode[] {
    return groups;
  },

  get root(): PaneNode {
    return held.root;
  },

  get focusedLeafId(): string {
    return focused().id;
  },

  /** The tab the reader is looking at, a conversation's or a project's; `null` is the fleet board. */
  get activeTab(): string | null {
    return focused().active;
  },

  /** The conversation the reader is looking at: `null` for the board, and for a project in front. */
  get activeSessionId(): string | null {
    const { active } = focused();
    return active && isSessionTab(active) ? active : null;
  },

  /** Which conversation a given group is showing. */
  activeOf(leafId: string): string | null {
    return leafById(leafId)?.active ?? null;
  },

  leaf(leafId: string): LeafNode | null {
    return leafById(leafId);
  },

  /** The group holding a conversation, for a tab that names no group. */
  leafOf(sessionId: string): LeafNode | null {
    return leafHolding(sessionId);
  },

  /**
   * Show a conversation. The synchronous half of every tab click, swipe
   * commit and drop — the re-render happens on this assignment, and the URL
   * catches up afterwards without a load. A link followed before it may still
   * be on its way (a rail row's): the address is written at once then, which
   * ends that navigation (Kit's `navigation_token`), or its arrival would put
   * the older press back in front.
   */
  activate(sessionId: string | null, leafId?: string): void {
    restore();
    const leaf =
      (leafId ? leafById(leafId) : leafHolding(sessionId ?? "")) ?? focused();
    if (sessionId) {
      place(leaf, sessionId);
    }
    showIn(leaf, sessionId);
    held.focusedLeaf = leaf.id;
    save();
    choseAt = performance.now();
    project(sessionId, "push");
    // This store's own writes are navigations too, each a shallow `goto`.
    const underWay = untrack(() => navigating.type);
    if (underWay !== null && underWay !== "goto") {
      detach(writeUrls(), "writeUrls");
    }
  },

  /**
   * Whether the reader has put a tab in front since `press`: Kit starts a
   * link's navigation a frame after its press, behind a tab pressed meanwhile.
   */
  choseSince(press: Event): boolean {
    return choseAt > press.timeStamp;
  },

  /**
   * Open a project's tab, as a conversation's opens: just after the tab in
   * front, or brought forward where it already stands.
   */
  openProject(projectId: string, into?: string): void {
    this.open(projectTab(projectId), undefined, into);
  },

  /** A project's own address past its path as its page last wrote it, kept for when it is shown again. */
  keepProjectSearch(projectId: string, search: string): void {
    projectSearch.set(projectId, search);
  },

  /** A project's own address past its path as it last stood in front, or none. */
  projectSearchOf(projectId: string): string {
    return projectSearch.get(projectId) ?? "";
  },

  /** Move keyboard focus between groups without changing what is shown. */
  focus(leafId: string): void {
    restore();
    const leaf = leafById(leafId);
    if (!leaf || held.focusedLeaf === leafId) {
      return;
    }
    held.focusedLeaf = leafId;
    save();
    project(leaf.active, "replace");
  },

  /**
   * Open a conversation, adding it to a group (`into`, else the focused one)
   * if it is not already held somewhere. `ctx` is the machine/folder a
   * STORED session is known to live on — a hint that names the pane before
   * the transcript answers, not an address: the URL is the bare id either
   * way, and the hub resolves it.
   */
  open(sessionId: string, ctx?: AskedContext, into?: string): void {
    restore();
    remember(sessionId, ctx);
    if (isSessionTab(sessionId)) {
      workingSet.visit(sessionId, ctx);
    } else {
      // A project's tab: no conversation to visit.
    }
    this.activate(sessionId, leafHolding(sessionId)?.id ?? into);
  },

  /**
   * Bring a conversation on screen because the URL now names it — a deep
   * link, a back button, a link from another route. Same shape as `open`,
   * but it never writes the URL back: the URL is already what it is, and
   * projecting it again would push a duplicate history entry.
   */
  reveal(sessionId: string | null, ctx?: AskedContext): void {
    restore();
    if (sessionId && isSessionTab(sessionId)) {
      remember(sessionId, ctx);
      workingSet.visit(sessionId, ctx);
    }
    const leaf = (sessionId ? leafHolding(sessionId) : null) ?? focused();
    if (sessionId) {
      // An address can name anything: asked of the hub as it enters (`place`).
      place(leaf, sessionId);
    }
    showIn(leaf, sessionId);
    held.focusedLeaf = leaf.id;
    save();
  },

  /**
   * The address bar into the store: a `/session[/<id>]` address puts its
   * conversation in front (`reveal`), as the server's first paint already
   * did from the cookie ((app)/+layout.server.ts). Any other route leaves
   * the workspace holding what it holds, so a trip to Usage and back does
   * not cost the reader their place.
   *
   * The Shell calls it before anything is drawn (the bar's strip reads the
   * workspace ahead of the session surface), so the first client render
   * holds the tab the server drew, under the same key; it is called again
   * on each history move and real navigation (SessionSurface).
   */
  followUrl(href: string): void {
    const url = new URL(href);
    const tab = tabOfPath(url.pathname);
    if (tab === undefined) {
      return;
    }
    const projectId = projectOfTab(tab);
    if (projectId) {
      // A project's address: its view and what it has open are its own.
      projectSearch.set(projectId, url.search);
      if (tab !== this.activeTab) {
        this.reveal(tab);
      }
      return;
    }
    const urlId = tab;
    // A record to open at (`?at=`) and the words it matched on (`&match=`),
    // asked of the conversation whether or not it is already in front: its
    // transcript seeks there either way.
    const at = url.searchParams.get("at");
    if (urlId && at) {
      askOpenAt(urlId, at, url.searchParams.getAll(MATCH));
    }
    // An artifact to open in its panel at its first pending stop
    // (`?artifact=`, a Needs-you row's address), asked whether or not the
    // conversation is in front.
    const artifact = url.searchParams.get("artifact");
    const holder = urlId;
    if (browser && holder && artifact) {
      detach(
        openArtifactIn(
          holder,
          artifact,
          artifactStopOf(url.searchParams.get("stop"))
        ).then((refused) => {
          // Said in Library, whatever the pane stood on: whoever followed
          // the address left the place that asked behind.
          if (refused) {
            revealFiles(holder);
          }
        }),
        "openArtifactIn"
      );
    }
    if (urlId === this.activeTab) {
      return;
    }
    // Only carry context when the URL actually names a machine. A stored
    // conversation's machine and folder are how it is addressed at all, and
    // `workingSet.visit` SPREADS what it is given over what it holds — so a
    // blank context from a URL with no query string erases the real one, and
    // a pane that was reading a transcript reports itself unreachable.
    const machine = url.searchParams.get("machine");
    this.reveal(
      urlId,
      urlId && machine
        ? {
            machine,
            cwd: url.searchParams.get("cwd") ?? "",
            harness: harnessNamed(url.searchParams.get("harness")),
          }
        : undefined
    );
  },

  /**
   * The page's own address into the store (`followUrl`), as the page comes
   * up: the server's landing (`serve`) has its address still on its way
   * then, and the bar names the board. Followed there, it took the landed
   * conversation out of the front, and its group down with the pane the
   * server drew in it, and both were built again. History's moves and real
   * navigations are the bar's.
   */
  followAddress(): void {
    this.followUrl(address().href);
  },

  /**
   * The reader scrolled on from the record `viewId` was opened at (`?at=`,
   * open-at.svelte.ts): its address names the conversation alone from then
   * on, so a reload, or Back to it, comes to where they are (first-screen-fit.ts)
   * and not to the record again.
   */
  movedOn(viewId: string): void {
    const url = address();
    if (
      tabOfPath(url.pathname) !== viewId ||
      viewId !== this.activeTab ||
      !url.searchParams.has("at")
    ) {
      return;
    }
    url.searchParams.delete("at");
    url.searchParams.delete(MATCH);
    write(`${url.pathname}${url.search}`, "replace");
  },

  /**
   * A navigation of the reader's own is on its way (a link, Back): the
   * addresses still waiting for the bar are older than it. Written behind
   * it, they stood over its own: a conversation tapped as Home came up was
   * in front under Home's address.
   */
  overtaken(): void {
    unwritten.length = 0;
    keepUnwritten();
  },

  /**
   * The tab a reload came back to, its address not written before it
   * (`leftUnwritten`): in front by the reader's hand, where the server,
   * which knew the bar's address alone, may have landed on it itself.
   */
  get returned(): string | null {
    return returned;
  },

  /**
   * Re-address a tab without moving it. A conversation opened by its session
   * id — an old link, a message from the phone — lives at its instance's
   * address once the instance list names one, the same address every link in
   * the app already points at; until then the pane cannot tell it is live.
   * The tab keeps its place and, if it was showing, keeps showing.
   */
  retarget(from: string, to: string): void {
    restore();
    const leaf = leafHolding(from);
    if (!leaf) {
      return;
    }
    carryOpenAt(from, to);
    const at = leaf.tabs.indexOf(from);
    if (leaf.tabs.includes(to)) {
      leaf.tabs.splice(at, 1);
    } else {
      leaf.tabs[at] = to;
    }
    if (leaf.active === from) {
      leaf.active = to;
    }
    // Still the same conversation: where it was opened from holds.
    if (leaf.opened?.id === from) {
      leaf.opened.id = to;
    }
    if (leaf.opened?.from === from) {
      leaf.opened.from = to;
    }
    workingSet.forget(from);
    workingSet.visit(to);
    if (held.ctx) {
      delete held.ctx[from];
    }
    save();
    if (leaf.id === held.focusedLeaf && leaf.active === to) {
      project(to, "replace");
    }
  },

  /**
   * Close a tab. The tab in front goes back to the tab it was opened from
   * (`opened`), while that is still open and nothing else was shown since;
   * otherwise the group falls back to its neighbour, the right one, else the
   * left, rather than to the board — closing the third of four
   * conversations should leave you in the strip, not back at the fleet.
   * Closing a tab that is not in front changes nothing about what is shown.
   */
  close(sessionId: string): void {
    remove(sessionId, "push");
  },

  /**
   * Take away a tab that names nothing (the hub's `TabNamed` none) as
   * `close` does, but as no move of the reader's: Back never walks to it.
   */
  drop(sessionId: string): void {
    remove(sessionId, "replace");
  },

  /**
   * Whether the hub has named tab `id` (Naming the tabs): until it has,
   * nothing reads it. Before `restore` has asked, a tab of the tree the
   * server drew is named only when the server found the hub listing it
   * (`serve`): the other tabs read behind the active one from its first
   * paint (SessionSurface), and one that names nothing was read, a 404,
   * before its name was asked. An id no tab holds is no tab's to name.
   */
  named(id: string): boolean {
    if (unnamed.has(id)) {
      return false;
    }
    return restored || resolved.has(id) || leafHolding(id) === null;
  },

  /**
   * Show a conversation the reader did not pick: what a wide screen opens
   * when nothing is open. Same as `open`, but the URL is replaced rather than
   * pushed, so Back never walks into a conversation the app chose.
   */
  land(sessionId: string): void {
    restore();
    workingSet.visit(sessionId);
    enter(sessionId);
    landIn(held, sessionId);
    save();
    project(sessionId, "replace");
  },

  /**
   * Take back what the app landed: the board is in front again, and the
   * address names it. A landing replaces the board's address with its own
   * (`land`, `serve`); left there with the board in front, Back from the
   * next conversation led to the one landed, and a reload opened it.
   */
  unland(): void {
    this.reveal(null);
    project(null, "replace");
  },

  /**
   * Give every group that holds tabs a conversation in front. A phone's
   * home is the focused group showing nothing (`reveal(null)`); on a wide
   * screen there is no home in the detail area, so a group left that way
   * would draw blank beside the others. Its first tab comes forward, and
   * the URL is replaced (not pushed) to name what is now in front.
   */
  fillGroups(): void {
    restore();
    if (fillGroupsIn(held).length > 0) {
      save();
      project(focused().active, "replace");
    }
  },

  /**
   * Fold the tree down to at most `max` groups, the extra groups' tabs moving
   * into the last group kept. What a layout that allows fewer groups (a
   * tablet's two, a single wide transcript) does to a tree made at a desk.
   */
  capLeaves(max: number): void {
    restore();
    const leaves = leavesOf(held.root);
    if (leaves.length <= max) {
      return;
    }
    const kept = leaves.slice(0, max);
    const into = kept.at(-1);
    if (!into) {
      return;
    }
    for (const extra of leaves.slice(max)) {
      for (const id of extra.tabs) {
        if (!into.tabs.includes(id)) {
          into.tabs.push(id);
        }
      }
      if (extra.id === held.focusedLeaf) {
        showIn(into, extra.active ?? into.active);
        held.focusedLeaf = into.id;
      }
      extra.tabs = [];
      extra.active = null;
    }
    settle();
  },

  /**
   * Split a group, putting a conversation in the new half. Refused when the
   * layout already holds as many groups as `maxLeaves` allows.
   *
   * "Always move": a conversation lives in exactly one group, so it leaves
   * wherever it was. That is the invariant that keeps session state keyed by
   * id alone — no pane owns a private copy of a scroll position or a draft,
   * because no conversation is ever in two places to disagree about.
   */
  split(leafId: string, edge: SplitEdge, sessionId: string): void {
    restore();
    const target = leafById(leafId);
    if (!target || leavesOf(held.root).length >= layoutPolicy.maxLeaves) {
      return;
    }
    const from = leafHolding(sessionId);
    // Splitting a group against its only tab would leave an empty half.
    if (from === target && target.tabs.length < 2) {
      return;
    }
    enter(sessionId);
    const made = splitIn(held, target, edge, sessionId, {
      made: nodeId(),
      branch: nodeId(),
    });
    held.focusedLeaf = made.id;
    fresh = made.id;
    settle();
    project(sessionId, "push");
  },

  /**
   * Move a conversation into a group that already exists, at an index in its
   * strip. Same invariant as `split`: it leaves where it was first.
   */
  move(sessionId: string, leafId: string, index?: number): void {
    restore();
    const target = leafById(leafId);
    if (!target) {
      return;
    }
    enter(sessionId);
    moveIn(held, sessionId, target, index);
    held.focusedLeaf = target.id;
    settle();
    project(sessionId, "push");
  },

  /** Reorder within one group's strip, for a drag that never left it. */
  reorder(leafId: string, sessionId: string, index: number): void {
    restore();
    const leaf = leafById(leafId);
    if (leaf && reorderIn(leaf, sessionId, index)) {
      save();
    }
  },

  /** Whether `leafId` is the group a split just made; true once, to the grid rendering it. */
  takeFresh(leafId: string): boolean {
    if (fresh !== leafId) {
      return false;
    }
    fresh = null;
    return true;
  },

  /** Record a resize. Written by paneforge as the divider moves. */
  resize(branchId: string, sizes: number[]): void {
    restore();
    if (resizeIn(held.root, branchId, sizes)) {
      save();
    }
  },

  /**
   * The tree the server drew this page from (the layout's data, from its
   * cookie), for the first render on both sides: on the server every
   * render, because the module is shared across requests; in the browser
   * until `restore`, so the Shell coming back later (an artifact's own
   * route left) never sets the reader's tree back to the server's.
   * `named`: the tabs the server found the hub listing as sessions under
   * their own id, which `restore` asks nothing of (Naming the tabs); kept in
   * the browser alone, since on the server the module is every request's.
   * `landed`: the tabs the server put in front of the board's address on a
   * desk, as `fillGroups` and `land` would ((app)/+layout.server.ts
   * `landOnDesk`): the address is replaced with the one in front, as theirs
   * is, unless a reload left addresses to write (`leftUnwritten`), which are
   * the reader's. Whether it landed: the Shell then has no address to follow.
   */
  serve(
    served: WorkspaceV1 | null,
    named: readonly string[],
    landed: readonly string[]
  ): boolean {
    if (browser && restored) {
      return false;
    }
    if (browser) {
      for (const id of named) {
        resolved.add(id);
      }
    }
    const next = served && isTree(served.root) ? served : blankWorkspace();
    held.root = next.root;
    held.focusedLeaf = next.focusedLeaf;
    held.ctx = next.ctx ?? {};
    if (landed.length === 0) {
      return false;
    }
    if (unwritten.length === 0) {
      project(focused().active, "replace");
    }
    return true;
  },

  /** Whether the tree localStorage keeps is in front yet: what happens of itself (a group filled, a tab re-addressed) waits for it. */
  get restored(): boolean {
    return restored;
  },

  /** Once the first paint is up: the tree localStorage keeps, in front of the server's (Persistence above). */
  restore,
};

/**
 * The workspace, started: its open tabs held open in the working set and
 * followed for frames (follows.svelte.ts), and the URLs a hidden page will
 * draw no frame for written at once, with the Home Screen app's screen in
 * front kept for its next launch, and the addresses the page before a
 * reload had not written taken up (`leftUnwritten`). The app starts it once (start.ts
 * `startApp`); importing this module starts none of it. Until then the
 * working set refuses a visit by name, no tab is followed, and a URL waits
 * for its frame. Returns its stop.
 */
export function startWorkspace(): () => void {
  if (unwritten.length === 0) {
    unwritten.push(...leftUnwritten());
    keepUnwritten();
    if (unwritten.length > 0) {
      returned = tabOfPath(address().pathname) ?? null;
      writeSoon();
    }
  }
  const release = workingSet.holdOpen(() => workspace.openIds);
  const unfollow = followTabs({
    get openIds() {
      return workspace.openIds;
    },
    named: (id) => workspace.named(id),
    machineOf: (id) => contextOf(id)?.machine,
  });
  const offHidden = on(document, "visibilitychange", () => {
    if (!document.hidden) {
      return;
    }
    const { pathname, search } = address();
    detach(writeUrls(), "writeUrls");
    // The Home Screen app keeps the screen in front for its next launch
    // (prefs.ts `APP_SCREEN_PREF`): going to the background is the last
    // moment iOS lets it run before it may close it, with no pagehide.
    if ((navigator as Navigator & { standalone?: boolean }).standalone) {
      keepPrefs({ [APP_SCREEN_PREF]: `${pathname}${search}` });
    }
  });
  return () => {
    offHidden();
    unfollow();
    release();
  };
}
