<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  /**
   * The workspace surface: the fleet board, and the groups of conversations
   * arranged over it.
   *
   * What this file owns is small, deliberately. It reconciles the URL with
   * the workspace, holds the server's answer for whichever conversation the
   * page was entered with, and decides whether the reader gets a grid or a
   * single group. Everything about a group — its tabs, its identity bar, its
   * swipe — belongs to `PaneLeaf`, once per group rather than once per app.
   * That is what makes a split two workstations instead of one view showing
   * two things. The conversations themselves belong to `PaneHost`, mounted
   * once each and docked into whichever group holds them.
   *
   * The active conversation is `workspace.activeSessionId`, a plain piece of
   * state, not `page.params.id`. Showing one assigns it and re-renders in the
   * same frame; the URL is written afterwards with `pushState`, which runs no
   * load. Because no load runs, `page.data` cannot change on a switch, so the
   * server tail cannot land late and rebuild a transcript already on screen —
   * which is what the View-Transition suppression flag and the one-frame
   * animation guards used to be hiding.
   *
   * It is not a route's layout: the Shell mounts it the first time a
   * `/session` page shows and keeps it mounted from then on, parked under
   * whichever spoke is showing instead (`shown` false). Coming back finds
   * every transcript where it was scrolled and every disclosure as it was
   * left, because nothing was rebuilt.
   */
  import { onMount, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import Caw from "#lib/cawco/home/Caw.svelte";
  import FirstRunHere from "#lib/cawco/home/FirstRunHere.svelte";
  import { firstRunSteps } from "#lib/cawco/home/first-run.svelte.js";
  import Home from "#lib/cawco/home/Home.svelte";
  import {
    endedUnseen,
    home as fleetHome,
    markOpened,
  } from "#lib/cawco/home/home-state.svelte.js";
  import PeekSheet from "#lib/cawco/home/PeekSheet.svelte";
  import { connectionStore } from "#lib/cawco/hub/socket.svelte.js";
  import { instanceForSession } from "#lib/cawco/links.js";
  import MachinesEmpty from "#lib/cawco/MachinesEmpty.svelte";
  import { presenceWorkspace } from "#lib/cawco/presence.js";
  import { setKeptRail } from "#lib/cawco/rail-build.svelte.js";
  import { boardStore } from "#lib/cawco/stores/board.svelte.js";
  import { continuationsStore } from "#lib/cawco/stores/continuations.svelte.js";
  import { projectsStore } from "#lib/cawco/stores/projects.svelte.js";
  import { sessionsStore } from "#lib/cawco/stores/sessions.svelte.js";
  import { syncSubscriptions } from "#lib/cawco/stores/subscriptions.svelte.js";
  import {
    readTranscript,
    type ServerTail,
  } from "#lib/cawco/stores/transcript-reads.svelte.js";
  import { seedWorkItems } from "#lib/cawco/stores/work-items.svelte.js";
  import { fullSize } from "#lib/cawco/workspace/full-size.svelte.js";
  import { gridView } from "#lib/cawco/workspace/grid-view.svelte.js";
  import { layoutPolicy } from "#lib/cawco/workspace/layout-policy.svelte.js";
  import PaneGrid, {
    type GroupPlace,
    type PaneGridModel,
  } from "#lib/cawco/workspace/PaneGrid.svelte";
  import PaneHost from "#lib/cawco/workspace/PaneHost.svelte";
  import PaneLeaf from "#lib/cawco/workspace/PaneLeaf.svelte";
  import { holdProjectSeed } from "#lib/cawco/workspace/project-seed.js";
  import {
    isSessionTab,
    projectOfTab,
    tabOfPath,
  } from "#lib/cawco/workspace/tabs.js";
  import type { LeafNode } from "#lib/cawco/workspace/tree.js";
  import { workspace } from "#lib/cawco/workspace/workspace.svelte.js";
  import { IsCoarsePointer } from "#lib/hooks/is-mobile.svelte.js";
  import { firstRender } from "#lib/platform/first-render.svelte.js";
  import {
    crossIn,
    crossOut,
    dur,
    ease,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import { screenLine } from "#lib/platform/screen-line.svelte.js";
  import { browser } from "$app/env";
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";

  /** Whether a `/session` page is showing, rather than another spoke over this one parked. */
  let { shown }: { shown: boolean } = $props();

  /**
   * Where the home lives. On the app's narrow line (a phone, or a tablet
   * held upright) it is this surface's own page, under the conversations;
   * anywhere wider it is the sidebar, and the conversations own this whole
   * surface. The same query the Shell asks, so the two never disagree about
   * which of them is drawing the home.
   *
   * The server is told nothing of the screen, so until the page asks the
   * line itself (screen-line.svelte.ts) this is null, and the surface stands
   * as both sides would by the stylesheet: the board in front on the narrow
   * side, the conversations on the wide one (`sides`).
   */
  const homePage = $derived(screenLine.narrow);

  /**
   * A wide screen asked for the board: the reader went to Fleet (or walked
   * back to `/session`) while tabs stood open. The sidebar is a desk's home,
   * but a Fleet press that the groups filled straight back did nothing
   * (cold review 60401c37), so the board is drawn here as a phone draws it,
   * the groups put away behind it, until a tab comes to the front. Only a
   * press: a desk that opens on `/session` still lands on what it had open.
   */
  let deskBoard = $state(false);
  $effect(() => {
    if (workspace.activeTab !== null) {
      untrack(() => {
        deskBoard = false;
      });
    }
  });
  /** The board is this surface's page: always on a phone, on a desk when asked. */
  const boardPage = $derived(homePage === true || deskBoard);

  /**
   * Whether the conversations are a deck (one group, paged) or a grid: the
   * phone always, a tablet held upright as the `ipad` choice says.
   */
  const narrow = $derived(firstRender.held ? null : layoutPolicy.deck);

  /** What a wide screen's detail area says while nothing is open. */
  const detailState = $derived.by(() => {
    if (connectionStore.hub === "unreachable") {
      return "reconnecting";
    }
    if (!fleetHome.ready) {
      return "loading";
    }
    // He moves only while something needs the reader (owner: "it shouldn't
    // animate if there's nothing the USER has to pay attention to"). With
    // sessions merely working he is awake and still; with nothing going on
    // he sleeps.
    if (fleetHome.needs.length > 0) {
      return "needs-you";
    }
    return fleetHome.working.length > 0 ? "ready" : "sleeping";
  });
  /** The line under Caw: one per wait, and one for both of his rests. */
  const detailLine = $derived.by(() => {
    if (detailState === "reconnecting") {
      return "Reaching the hub again…";
    }
    return detailState === "loading"
      ? commonWords.readingTheFleet
      : "Open a session from the list, or start one.";
  });
  /** The fleet is read and the hub is live: no wait, whether he sleeps or not. */
  const atRest = $derived(
    detailState !== "loading" && detailState !== "reconnecting"
  );

  /* ── Caw stands in only for a real wait ──────────────────────────────────
     A wide screen with nothing open is usually a moment: the fleet is read
     and a session lands within a second. Loading and reconnecting are waits,
     so their Caw appears only once the wait has outlasted --duration-loop;
     until then the area is its plain surface. Once he appears he is kept
     until his enter has played, and what lands waits for that, so he is
     never cut off mid-entrance. After that what lands is not kept waiting:
     he fades out over it. Ready with nothing to open is no wait: it
     is where to start, and shows at once. */
  const detailEmpty = $derived(
    homePage !== true && !deskBoard && workspace.activeTab === null
  );
  const nothingToOpen = $derived(fleetHome.ready && !fleetHome.landing);
  const waiting = $derived(detailEmpty && !atRest);
  /** The wait outlasted its grace and Caw stands in for it. */
  let waitShown = $state(false);
  /** Caw is mounted and his enter has not ended: what lands waits. */
  let entering = $state(false);
  $effect(() => {
    if (!waiting || waitShown) {
      return;
    }
    const grace = setTimeout(() => {
      waitShown = true;
    }, dur("--duration-loop"));
    return () => clearTimeout(grace);
  });
  $effect(() => {
    if (!(waiting || entering)) {
      waitShown = false;
    }
  });
  const detailShown = $derived(detailEmpty || entering);

  /* ── No machine to run a session on ──────────────────────────────────
     Read and live with nothing to open, and no machine registered or none
     online: the detail area guides the reader to one (MachinesEmpty) in
     place of Caw's "Open a session" line. One Caw at a time: the other one
     comes only once this one has gone. */
  const machineless = $derived(
    fleetHome.machines === "none" || fleetHome.machines === "offline"
  );
  /**
   * A fleet with no project yet: the detail area is the first-run row
   * (FirstRunHere), the steps to a first project, in place of the machines
   * guide and Caw's line.
   */
  const firstRunning = $derived(
    detailEmpty && atRest && nothingToOpen && firstRunSteps() !== null
  );
  /**
   * The fleet state it shows: from the moment it is wanted until it has gone,
   * from the first render where the fleet's state is known then (the
   * server's, from its read of the hub's machines), so the server draws the
   * guide where it stands.
   */
  let machinesThere = $state<"none" | "offline" | null>(
    untrack(() =>
      detailEmpty &&
      atRest &&
      nothingToOpen &&
      machineless &&
      !firstRunning &&
      (fleetHome.machines === "none" || fleetHome.machines === "offline")
        ? fleetHome.machines
        : null
    )
  );

  const cawShown = $derived(
    !(machinesThere || firstRunning) &&
      (entering ||
        waitShown ||
        (detailEmpty && atRest && nothingToOpen && !machineless))
  );

  /** Caw is mounted: from the moment he is wanted until he has faded out. */
  let cawThere = $state(false);
  $effect(() => {
    if (cawShown) {
      cawThere = true;
    }
  });

  const machinesShown = $derived(
    detailEmpty &&
      atRest &&
      nothingToOpen &&
      machineless &&
      !cawThere &&
      !firstRunning
  );
  $effect(() => {
    const fleet = fleetHome.machines;
    if (machinesShown && (fleet === "none" || fleet === "offline")) {
      machinesThere = fleet;
    }
  });

  /** His slot mounting starts the hold; his `onentered` ends it. */
  const holdWhileEntering = () => {
    entering = true;
  };

  /** The home page is in front: a narrow screen with no conversation open. */
  const onBoard = $derived(boardPage && workspace.activeTab === null);

  /**
   * While the server's paint stands (`homePage` null), what each side of the
   * narrow line shows, said to the stylesheet: the wide side the
   * conversations (or the detail area), and the narrow side the board unless
   * a conversation the reader chose is open. A tab the server put in front
   * itself (`landed`, the desk's landing) is the wide side's alone: the
   * narrow side's address shows the board under it, and the page takes it
   * back once it has asked the line (below).
   */
  const narrowOnBoard = $derived(
    workspace.activeTab === null ||
      untrack(() => page.data.landed ?? []).includes(workspace.activeTab)
  );
  $effect(() => {
    if (homePage !== true) {
      return;
    }
    const active = workspace.activeTab;
    const landed = untrack(() => page.data.landed ?? []);
    if (active !== null && landed.includes(active) && picked.has(active)) {
      untrack(() => workspace.reveal(null));
    }
  });

  /**
   * What the app put in front on its own (`land`, `fillGroups`), not the
   * owner: shown, but not looked at, until the owner opens it or switches to
   * it. Seen is the owner looking (c3f704cb); a wide screen landing on the
   * latest work (c3d33dce) marked that work seen with nobody there.
   */
  const picked = new SvelteSet<string>(
    // The server's landing ((app)/+layout.server.ts `landOnDesk`) is the app's pick too.
    untrack(() => page.data.landed ?? [])
  );

  /* ── Wide screens never show an empty detail if anything can be opened ──
     With nothing open, the longest-waiting ask's session opens, else the
     most recently active one. Replaced in the history rather than pushed,
     so Back never walks into a conversation the app picked. */
  $effect(() => {
    if (!(browser && shown && workspace.restored) || boardPage) {
      return;
    }
    if (workspace.leaves.some((leaf) => !leaf.active && leaf.tabs.length > 0)) {
      untrack(() => {
        const before = new Set(workspace.leaves.map((leaf) => leaf.active));
        workspace.fillGroups();
        for (const { active } of workspace.leaves) {
          if (active && !before.has(active)) {
            picked.add(active);
          }
        }
      });
    }
    // An address that names a session is that session's to fill: arriving
    // from another route (a task's Open), the effect runs before the URL is
    // followed (onMount below), and landing here took the tab elsewhere.
    if (
      workspace.activeTab !== null ||
      tabOfPath((page.shallow?.url ?? page.url).pathname)
    ) {
      return;
    }
    const { landing } = fleetHome;
    if (landing) {
      untrack(() => {
        workspace.land(landing);
        picked.add(landing);
      });
    }
  });

  /* ── A layout that allows fewer groups folds the tree to fit ── */
  $effect(() => {
    const max = layoutPolicy.maxLeaves;
    if (browser && workspace.restored && Number.isFinite(max)) {
      untrack(() => workspace.capLeaves(max));
    }
  });

  /* ── What the owner looks at counts as opened (Finished reads it) ──
     A finished conversation is seen when it is in front where the owner can
     see it: its group's chosen tab on a grid, the focused one on a deck, in
     a page that is on screen. A tab restored behind another, or a page left
     in a hidden browser tab, sees nothing. Only one that ended since it
     was last seen (`endedUnseen`, the rule Finished lists by) is marked, so
     a turn that ends while it is watched is seen as it ends, a working one
     is never marked ahead of its end, and nothing is sent twice. */
  let pageVisible = $state(!browser || document.visibilityState === "visible");
  onMount(() => {
    const onVisibility = () => {
      pageVisible = document.visibilityState === "visible";
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  });
  /** What stands on screen here: its group's chosen tab on a grid, the focused one on a deck. */
  const drawnChats = $derived(
    (narrow === true
      ? [workspace.activeSessionId]
      : workspace.leaves.map((leaf) => leaf.active)
    ).filter((id): id is string => id !== null && isSessionTab(id))
  );
  $effect(() => {
    if (!(shown && pageVisible) || onBoard) {
      return;
    }
    for (const id of drawnChats) {
      const row = id ? boardStore.instanceIndex.byId.get(id) : undefined;
      if (row && endedUnseen(row) && !picked.has(row.id)) {
        untrack(() => markOpened(row.id));
      }
    }
  });
  // The session in front, for the hub's hold on its notifications, and every
  // chat drawn, for the person being in it (presence.ts adds whether this tab
  // is visible and focused).
  $effect(() => {
    const here = shown && !onBoard;
    presenceWorkspace(
      here ? workspace.activeSessionId : null,
      here ? drawnChats : []
    );
  });
  // One the app picked that has left the front was switched away from: the
  // app never puts one back, so in front again it is the owner's doing.
  $effect(() => {
    const front = new Set(workspace.leaves.map((leaf) => leaf.active));
    untrack(() => {
      for (const id of picked) {
        if (!front.has(id)) {
          picked.delete(id);
        }
      }
    });
  });

  /* ── The server's answer, claimed once ───────────────────────────────
     `page.data` only changes on a REAL navigation — a cold load, a deep
     link, an arrival from another route. It is captured by value at the two
     moments it can differ, and handed to the one pane it belongs to. Read
     reactively, it was the mechanism by which a late-landing tail rebuilt a
     transcript mid-animation. */

  interface EntryData {
    id: string;
    /** The first screens the server drew, the address's first, one a pane (+page.server.ts). */
    tails: ServerTail[];
  }

  /** Keyed by the first tail's own conversation: the board's address on a desk carries the landed one's (+page.server.ts). */
  const captureEntry = (): EntryData => {
    const tails = page.data.tails ?? [];
    return { id: tails[0]?.viewId ?? page.params.id ?? "", tails };
  };

  let entry = $state<EntryData>(captureEntry());
  // A project's page carries its project's server read instead: held for its
  // tab to claim once (project-seed.ts).
  if (browser) {
    holdProjectSeed(page.data.seed);
    // The delegates the server read with the page, held before any pane
    // draws them (work-items.svelte.ts `seedWorkItems`).
    seedWorkItems();
  }
  // Only a `/session` page carries a conversation's server answer; a trip to
  // another spoke leaves the one this surface holds alone.
  afterNavigate(({ to, type, shallow }) => {
    if (shallow) {
      return;
    }

    if (to?.url.pathname.startsWith("/session")) {
      entry = captureEntry();
    } else if (to?.url.pathname.startsWith("/project/")) {
      holdProjectSeed(page.data.seed);
    }
    // A real navigation is the owner's: the app moves the URL shallowly.
    // One to a conversation the app had put in front opens it.
    const opened = to?.url.pathname.split("/")[2];
    if (type !== "enter" && opened) {
      picked.delete(opened);
    }
    if (type !== "enter" && to && tabOfPath(to.url.pathname) === null) {
      deskBoard = homePage === false;
    }
    workspace.followUrl(location.href);
  });

  /* ── URL → workspace ─────────────────────────────────────────────────
     Deliberately NOT a `$effect` on `page.url`. A shallow `pushState` does
     not re-run this layout's effects — measured, not assumed: an
     instrumented effect fired twice at mount and never again across three
     tab clicks and two back presses, leaving the store a whole history entry
     behind the address bar. There are exactly two ways the URL can move
     without this store having moved first, and both are events: the browser
     walking history, and a real navigation from another route. The first
     client render's is the Shell's (`workspace.followUrl`), before the bar's
     strip reads the store. */

  onMount(() => {
    workspace.followUrl(location.href);
    const onPop = () => workspace.followUrl(location.href);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  });

  /* ── Session id → instance ──────────────────────────────────────────
     A tab opened by a conversation's session id is re-addressed to its
     instance once the instance list names one — the address every link in
     the app already uses. Until then the pane and its details cannot tell the
     conversation is running, so nothing that only a live session answers is
     ever asked. The list arrives over the socket after the first paint, so
     this follows the list rather than checking once. A tab on a former id
     (a session whose continuations the hub folded into one) is that
     session's tab, under its id now. */
  $effect(() => {
    const index = boardStore.instanceIndex;
    const former = continuationsStore.formerIds;
    if (!workspace.restored) {
      return;
    }
    untrack(() => {
      for (const id of workspace.openIds) {
        const now = former[id];
        if (now && now !== id) {
          workspace.retarget(id, now);
          continue;
        }
        const known = index.byId.get(id);
        if (known) {
          continue;
        }
        const row = instanceForSession(index, id);
        if (row) {
          workspace.retarget(id, row.id);
        }
      }
    });
  });

  /* ── A project's tab whose project is gone ──────────────────────────
     A project removed or forgotten elsewhere leaves no page to show: once
     the projects are read, its tab is taken away as a tab that names
     nothing is (workspace `drop`), never walked back to. */
  $effect(() => {
    if (!(workspace.restored && projectsStore.projectsRead)) {
      return;
    }
    const gone = workspace.openTabs.filter((tab) => {
      const projectId = projectOfTab(tab);
      return projectId !== null && !projectsStore.project(projectId);
    });
    untrack(() => {
      for (const tab of gone) {
        workspace.drop(tab);
      }
    });
  });

  const queued = new Set<string>();
  const historyQueue: string[] = [];
  let preloadReady = false;
  let preloading = false;

  async function drainHistory(): Promise<void> {
    if (!preloadReady || preloading) {
      return;
    }
    preloading = true;
    while (preloadReady && historyQueue.length > 0) {
      const [id] = historyQueue;
      historyQueue.shift();
      // A conversation the server drew a pane for is read already: its
      // pane takes the server's page as its newest read (SessionPane,
      // `keepServedPage`). Read again here, it was taken from under the
      // pane, which then pinned to the read's tail and built its rows in
      // one task (a split's second pane, 65-73ms).
      if (
        id !== workspace.activeSessionId &&
        workspace.openIds.includes(id) &&
        !entry.tails.some((tail) => tail.viewId === id)
      ) {
        await readTranscript(id);
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    }
    preloading = false;
  }

  // The other tabs read behind the active one, not behind a clock: the loop
  // starts the moment the active conversation has its first chunk (or at once,
  // when the store already holds it), so the only tap that can still find a
  // skeleton is one that beats the active tab's own read.
  $effect(() => {
    const active = workspace.activeSessionId;
    const held = active ? sessionsStore.session(active) : null;
    const ready =
      active === null ||
      (held !== null && (held.initialized || held.messages.length > 0));

    if (!ready) {
      return;
    }
    untrack(() => {
      preloadReady = true;
      drainHistory();
    });
  });

  $effect(() => {
    // A tab the hub has not named yet is queued once it has.
    const ids = workspace.openIds.filter((id) => workspace.named(id));
    untrack(() => {
      for (const id of ids) {
        if (!queued.has(id)) {
          queued.add(id);
          historyQueue.push(id);
        }
      }
      drainHistory();
    });
  });

  $effect(() => {
    syncSubscriptions();
  });

  /* ── Board ↔ conversation ───────────────────────────────────────────
     The board is the home the groups push in over: opening a conversation
     slides the groups in from 8% toward the inline end as the board recedes
     8% the other way and dims to 0.6, over --duration-slow on the drawer curve;
     going back to the board slides the groups off the way they came as the
     board returns. The one leaving stays drawn until its slide ends, then
     is hidden (below); input goes to the one arriving at once. Parked under
     another spoke, the swap is instant: nobody is watching it. */
  let boardEl = $state<HTMLElement | null>(null);
  let groupsEl = $state<HTMLElement | null>(null);
  let boardHidden = $state(untrack(() => !onBoard));
  let groupsHidden = $state(untrack(() => onBoard));
  /** The server's paint, each side shown by the stylesheet (`narrowOnBoard`), until the page asks the line: the first answer then is set, never slid to. */
  const sides = $derived(homePage === null);
  /*
   * The board stays built under a conversation on a phone, unseen and inert,
   * and its lists hold still meanwhile (rail-build `railHeld`), read again
   * as it slides back in (`push` shows it first): derived again at every
   * change of the board, its Recent, every session the person started, was
   * made again and sorted for a list nobody saw (7 to 14ms of each session
   * the hub moved, at 4x CPU in Chromium).
   */
  setKeptRail({
    get held() {
      return !sides && boardHidden;
    },
    fresh: 0,
  });
  let pushing: Animation[] = [];

  /** A surface's drawn transform and opacity, a slide in flight included. */
  const drawn = (el: HTMLElement): Keyframe => {
    const style = getComputedStyle(el);
    return { transform: style.transform, opacity: style.opacity };
  };

  function push(toBoard: boolean, board: HTMLElement, groups: HTMLElement) {
    const from = { board: drawn(board), groups: drawn(groups) };
    for (const animation of pushing) {
      animation.cancel();
    }
    boardHidden = false;
    groupsHidden = false;
    const side =
      getComputedStyle(document.documentElement).direction === "rtl" ? -1 : 1;
    const timing: KeyframeAnimationOptions = {
      duration: dur("--duration-slow"),
      easing: ease("--ease-drawer"),
      fill: "forwards",
    };
    const home: Keyframe = { transform: "none", opacity: 1 };
    const receded: Keyframe = {
      transform: `translateX(${-8 * side}%)`,
      opacity: 0.6,
    };
    const away: Keyframe = {
      transform: `translateX(${8 * side}%)`,
      opacity: 0,
    };
    const leaving = toBoard ? groups : board;
    pushing = [
      board.animate([from.board, toBoard ? home : receded], timing),
      groups.animate([from.groups, toBoard ? away : home], timing),
    ];
    const mine = pushing;
    pushing[0].finished.then(
      () => {
        if (pushing !== mine) {
          return;
        }
        if (leaving === groups) {
          groupsHidden = true;
        } else {
          boardHidden = true;
        }
        for (const animation of mine) {
          animation.cancel();
        }
        pushing = [];
      },
      () => {
        /* a newer swap took over from where this one had got to */
      }
    );
  }

  let seenBoard: boolean | null = untrack(() => (sides ? null : onBoard));
  $effect(() => {
    const toBoard = onBoard;
    const known = !sides;
    untrack(() => {
      if (!known || toBoard === seenBoard) {
        return;
      }
      const from = seenBoard;
      seenBoard = toBoard;
      if (from !== null && shown && motionOk.current && boardEl && groupsEl) {
        push(toBoard, boardEl, groupsEl);
        return;
      }
      for (const animation of pushing) {
        animation.cancel();
      }
      pushing = [];
      boardHidden = !toBoard;
      groupsHidden = toBoard;
    });
  });

  /**
   * The grid is not only a desk any more: a tablet turned landscape gets it
   * too, and a tablet has fingers. So the tab swipe is armed in the grid as
   * well, on the one group the reader is in — the same rule the deck uses,
   * for the same reason. A swipe is a claim on the whole width of a group,
   * and two groups either side of a split both answering it would make the
   * gesture mean "whichever one you happened to start over".
   *
   * Kept off a cursor rather than left harmless. Touch handlers on a mouse
   * never fire, so the gesture itself costs nothing there, but arming it also
   * mounts and builds the neighbouring tabs so a swipe reveals a transcript
   * instead of a blank frame (PaneLeaf). That work is worth paying for where
   * the swipe exists, and is pure waste where it cannot happen.
   *
   * The same line decides who draws the composer. Where a finger can swipe
   * a group's conversations, the group draws one composer outside them
   * (`PaneLeaf`), so the box never travels with a transcript; under a cursor
   * each pane keeps its own.
   */
  const coarse = new IsCoarsePointer();
  /** The workspace's tree as the grid draws it. */
  const workspaceGrid: PaneGridModel = {
    view: gridView.grid,
    resize: (branchId, sizes) => workspace.resize(branchId, sizes),
    takeFresh: (leafId) => workspace.takeFresh(leafId),
    get focusedLeafId() {
      return workspace.focusedLeafId;
    },
    get leaves() {
      return workspace.leaves;
    },
    minSize: 12,
  };
</script>

<!-- A group of the workspace's grid: its conversations, their tabs from
     the top bar where it carries them (before the page has asked the
     narrow line, on its wide side alone: PaneGrid `sides`). -->
{#snippet gridGroup(leaf: LeafNode, place: GroupPlace)}
  <PaneLeaf
    hosted={gridView.hosts(leaf.id) &&
      (place.sides ? "wide" : screenLine.narrow === false)}
    {leaf}
    near={place.near}
    swipeable={(place.deck || coarse.current) &&
      workspace.focusedLeafId === leaf.id}
  />
{/snippet}

<div class="relative flex min-h-0 min-w-0 flex-auto overflow-hidden fold-flat">
  <!-- The board is a HOME rather than a peer: it is what is there when no
       conversation is, and it holds its scroll position underneath the
       groups rather than being rebuilt on every visit. Put away, it is
       skipped and clipped to nothing (`clipped-away`), so it takes no
       pointer over the groups and leaves its rows' style alone. -->
  <div
    data-slot="board"
    class="absolute inset-0 flex min-h-0 min-w-0 data-hidden:clipped-away data-hidden:content-visibility-hidden wide:data-hidden-wide:clipped-away wide:data-hidden-wide:content-visibility-hidden narrow:data-hidden-narrow:clipped-away narrow:data-hidden-narrow:content-visibility-hidden"
    data-hidden={(!sides && boardHidden) || undefined}
    data-hidden-wide={sides || undefined}
    data-hidden-narrow={(sides && !narrowOnBoard) || undefined}
    inert={!(sides || onBoard)}
    bind:this={boardEl}
  >
    <!-- A desk's board stays drawn while the groups push in over it. While
         the server's paint stands it is the narrow side's alone, and drawn
         only where that side shows it: under a conversation the page builds
         it once it has asked its line, as it did before. -->
    {#if (sides && narrowOnBoard) || boardPage || !boardHidden}
      <Home variant="page" wide={homePage === false} />
    {/if}
  </div>

  <div
    class="absolute inset-0 flex min-h-0 min-w-0 data-hidden:pointer-events-none data-hidden:invisible narrow:data-hidden-narrow:pointer-events-none narrow:data-hidden-narrow:invisible"
    data-hidden={(!sides && groupsHidden) || undefined}
    data-hidden-narrow={(sides && narrowOnBoard) || undefined}
    inert={!sides && onBoard}
    bind:this={groupsEl}
  >
    <!-- A phone shows one group at a time; the grid is a desktop arrangement.
         The tree still holds whatever splits were made at a desk, and the
         deck makes them reachable: the groups are a vertical stack that two
         fingers page through, so widening the window restores the grid and
         narrowing it loses nothing. The grid draws the deck itself
         (PaneGrid), so the groups the server painted stay. -->
    {#if detailShown || cawThere || machinesThere}
      <!-- A wide screen with nothing open: while the fleet is first read,
           or the hub is being reached again, for longer than the grace, Caw
           says so; once it is read and nothing could be opened, the detail
           area says where to start. Before that it is its plain surface. The
           sidebar's home carries the facts either way. -->
      <!-- Caw comes in by his enter; from one state to the next the old one
           fades out and the new one comes in; and when a conversation lands
           he fades out over it: the ground clears at once and the
           conversation is never kept waiting on him. The line under him
           cross-fades in one cell. -->
      <div
        class="relative flex flex-auto items-center justify-center type-body text-tx-2 transition-[background-color] duration-(--duration-base) ease-out data-over:pointer-events-none data-over:absolute data-over:inset-0 data-over:z-1 data-over:bg-transparent"
        data-over={!detailShown || undefined}
      >
        {#if firstRunning && !machinesThere && !cawThere}
          <div
            class="max-h-full w-full self-start overflow-y-auto px-inset pt-sections fold-room-inset"
            in:crossIn
          >
            <FirstRunHere />
          </div>
        {/if}
        {#if machinesThere}
          <div
            class="max-h-full w-full self-start overflow-y-auto px-inset pt-sections fold-room-inset"
          >
            <MachinesEmpty
              fleet={machinesThere}
              ongone={() => {
                machinesThere = null;
              }}
              present={machinesShown}
            />
          </div>
        {/if}
        {#if cawThere}
          <div
            class="flex flex-col items-center gap-items"
            {@attach holdWhileEntering}
          >
            <Caw
              next={[
                "loading",
                "needs-you",
                "ready",
                "reconnecting",
                "sleeping",
              ]}
              onentered={() => {
                entering = false;
              }}
              ongone={() => {
                cawThere = false;
              }}
              present={cawShown && detailShown}
              size={150}
              status={detailState}
            />
            <div class="relative text-center">
              {#if cawShown && detailShown}
                {#key detailLine}
                  <p in:crossIn out:crossOut>{detailLine}</p>
                {/key}
              {/if}
            </div>
          </div>
        {/if}
      </div>
    {/if}
    {#if detailShown}
      <!-- The detail area stands in for the groups. -->
    {:else if narrow !== true && fullSize.on && workspace.leaves.length > 1}
      <!-- Full size in a split: the project's group alone fills the
           window, the others kept as they were for when it ends. -->
      {@const focused = workspace.leaf(workspace.focusedLeafId)}
      {#if focused}
        <PaneLeaf hosted leaf={focused} />
      {/if}
    {:else}
      <PaneGrid grid={workspaceGrid} leaf={gridGroup} node={workspace.root} />
    {/if}
    <!-- After the groups on purpose: their slots register first, so a pane
         is born straight into the group that asked for it. -->
    <PaneHost tails={entry.tails} />
  </div>
</div>

<!-- One peek for every home: the page, the rail, and each iPad arrangement. -->
<PeekSheet />
