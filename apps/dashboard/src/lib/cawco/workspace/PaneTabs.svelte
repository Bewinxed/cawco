<script lang="ts" module>
  import { on } from "svelte/events";

  /**
   * Where the pointer last moved to, for every strip on the page. A tab that
   * the layout slides under a pointer at rest (a split, a tab closing, the
   * strip scrolling) is entered at exactly this point, before any move is
   * heard; a pointer that came onto a tab is entered somewhere else. One
   * listener for all strips: a strip a split has just made never heard the
   * move that put the pointer where it is.
   */
  let movedTo: { x: number; y: number } | null = null;
  if (typeof window !== "undefined") {
    const moved = on(
      window,
      "pointermove",
      (event) => {
        movedTo = { x: event.clientX, y: event.clientY };
      },
      { capture: true, passive: true }
    );
    // Heard for as long as this copy of the module lives: a reload's next one hears its own, and a story's ends with the story.
    import.meta.hot?.dispose(moved);
  }
</script>

<script lang="ts">
  import type { Activity } from "@cawco/core/activity";
  import { bringIntoStrip } from "@cawco/core/bring-into-view";
  import { startedInOf } from "@cawco/core/protocol";
  import { commonWords } from "@cawco/core/words/common";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { transcriptWords } from "@cawco/core/words/transcript";
  /**
   * One group's tabs: a segmented control (the Fluid Functionalism tabs,
   * `#lib/components/ui/fluid-tabs/index.js`) with one segment per open conversation.
   *
   * The app used to have a single strip because there was a single place a
   * conversation could be. A group owns its own now, which is what makes a
   * split two workstations rather than one view showing two things: each half
   * has its own set of things open and its own idea of which is in front.
   *
   * Each segment carries the session's activity, name and details disclosure;
   * the strip scrolls when the row cannot
   * hold them. Hosted, the strip is the top bar's content; in a group it
   * brings its own row.
   */
  import { flushSync, onMount, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { MediaQuery } from "svelte/reactivity";
  import ContextMenuCopyItem from "#lib/cawco/ContextMenuCopyItem.svelte";
  import { BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as ContextMenu from "#lib/components/ui/context-menu/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
    type TabsTravel,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import {
    HOSTED_STRIP,
    SESSION_STRIP,
  } from "#lib/components/ui/fluid-tabs/strips.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import {
    IconAddLine,
    IconArrowRight,
    IconClose,
    IconCloseOthers,
    IconCloseTab,
    IconFolder,
    IconInfo,
    IconListRows,
    IconMoveTab,
    IconSplitDown,
    IconSplitRight,
  } from "#lib/icons.js";
  import { pinned as pinnedOut, turns } from "#lib/platform/arrives.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { dragToDismiss } from "#lib/platform/motion/drag.svelte.js";
  import { land } from "#lib/platform/motion/share.svelte.js";
  import { Release } from "#lib/platform/motion/spring.js";
  import { styleRan } from "#lib/platform/motion/style-ran.js";
  import { plainClick } from "#lib/platform/plain-click.js";
  import { page } from "$app/state";
  import AccountSubmenu from "../accounts/AccountSubmenu.svelte";
  import { ACTIVITY_LABEL, FAILED_LABEL, UNKNOWN_LABEL } from "../activity";
  import { continueInNewSession, continueSourceOf } from "../continue.svelte";
  import { opensDetails } from "../details-key";
  import { conversationHref } from "../links";
  import { sessionName } from "../session-name";
  import { openNewSession } from "../spawn/new-session.svelte";
  import { asksStore } from "../stores/asks.svelte";
  import { boardStore, isFailed, isStale } from "../stores/board.svelte";
  import { projectsStore } from "../stores/projects.svelte";
  import TreeMark from "../TreeMark.svelte";
  import { workingSet } from "../working-set.svelte";
  import { dropHint, tabDropTarget } from "./dnd.svelte";
  import { layoutPolicy } from "./layout-policy.svelte";
  import SessionDetails from "./SessionDetails.svelte";
  import SessionStatus from "./SessionStatus.svelte";
  import { rebuildScheduler } from "./scheduler.svelte";
  import { RIM_INK, type StatusTone, sessionStatusOf } from "./session-status";
  import TabSwitcher from "./TabSwitcher.svelte";
  import {
    inHand,
    noNativeDrag,
    pressTab,
    swallowClick,
  } from "./tab-drag.svelte";
  import {
    arming,
    hold,
    holdBar,
    keepTouch,
    openSwitcher,
    switcher,
  } from "./tab-switcher.svelte";
  import { projectHref, projectOfTab } from "./tabs";
  import { warm } from "./warm.svelte";
  import { contextOf, type LeafNode, workspace } from "./workspace.svelte";

  let {
    leaf,
    hosted = false,
    travel = null,
  }: {
    leaf: LeafNode;
    hosted?: boolean;
    /** A swipe in progress: the indicator follows it toward the next tab. */
    travel?: TabsTravel | null;
  } = $props();

  const servedNames = $derived(page.data.names ?? {});
  /**
   * Where the conversation the server read for this page works (its served
   * page's `where`): the folder a tab with no title is named by, as the
   * page's own read of it names it once it lands (session-name.ts). Without
   * it the server named such a tab by its id and the page by its folder a
   * moment later, and the strip moved.
   */
  const servedCwd = (id: string): string | undefined => {
    const { tail } = page.data;
    return tail?.ok && tail.viewId === id ? tail.page.where.cwd : undefined;
  };

  interface Tab {
    activity: Activity;
    failed: boolean;
    href: string;
    id: string;
    /** The tab's key in the strip: its id and how often that id has left the strip (`departures`). */
    key: string;
    label: string;
    named: boolean;
    /** The project a project's tab is, or null for a conversation's. */
    projectId: string | null;
    stale: boolean;
    /** What the badge says, or '' for a tab with nothing to say. */
    status: string;
    /**
     * What the tab says its status is to a screen reader, whatever it is:
     * the badge's words where it has any, else the status glyph's own label.
     */
    statusLabel: string;
    /** The session's status on the rail's scale: the tab's rim wears it. */
    tone: StatusTone;
  }

  /**
   * A project's tab: its name, its own address as it last stood (its view,
   * the task it has open), no status of its own. It leads with the
   * project's mark as the rail draws it.
   */
  function resolveProject(id: string, projectId: string): Tab {
    const project = projectsStore.project(projectId);
    const served = servedNames[id];
    const name = project?.name ?? (served?.ok ? served.value : null);
    return {
      id,
      key: `${id}:${departures.get(id) ?? 0}`,
      href: projectHref(projectId, workspace.projectSearchOf(projectId)),
      label: name ?? "Project",
      named: name !== null,
      activity: "idle",
      failed: false,
      stale: false,
      status: "",
      statusLabel: "Project",
      tone: "quiet",
      projectId,
    };
  }

  function resolve(id: string): Tab {
    const projectId = projectOfTab(id);
    if (projectId) {
      return resolveProject(id, projectId);
    }
    const row = boardStore.instanceIndex.byId.get(id);
    const ctx = contextOf(id);
    const { label, named } = sessionName(id, servedNames, servedCwd(id));
    const activity = asksStore.activityOf(id);
    const failed = row ? isFailed(row) : false;
    const stale = row ? isStale(row) : false;
    const tool = asksStore.currentToolOf(id)?.name;
    let status = "";
    if (failed) {
      status = FAILED_LABEL;
    } else if (stale) {
      status = UNKNOWN_LABEL;
    } else if (activity !== "idle") {
      status =
        activity === "working" && tool
          ? `${ACTIVITY_LABEL.working}: ${tool}`
          : ACTIVITY_LABEL[activity];
    }
    const state = sessionStatusOf(id);
    return {
      id,
      key: `${id}:${departures.get(id) ?? 0}`,
      href: conversationHref(id, boardStore.instanceIndex, {
        machineId: ctx?.machine,
        cwd: ctx?.cwd,
      }),
      label,
      named,
      activity,
      failed,
      stale,
      status,
      statusLabel: status || state.label,
      tone: state.tone,
      projectId: null,
    };
  }

  /**
   * Every time a conversation arrives in the strip it is a new tab, keyed
   * apart from the last one it had. Keyed by id alone, a conversation opened
   * again while its closing tab was still leaving took that tab back: the
   * exit is cancelled and the element kept, still pinned where `leavingTab`
   * took it out of the flow — drawn over a neighbour at the place it was
   * closed from, and not taking clicks. Now the closing tab finishes leaving
   * and the new one arrives where the strip puts it. Counted once the strip
   * is drawn without the tab (the effect by `noteOrder`), never as the tabs
   * are worked out, which Svelte may ask for more than once.
   */
  const departures = new Map<string, number>();
  // @kept where the tabs stood is read once for each change (`flip`), and the tabs are made without it
  const tabs = $derived.by(() => {
    const ids = leaf.tabs;
    // The strip's first word of a new order, before its each block lays it
    // out (`noteOrder`).
    untrack(() => noteOrder([...ids]));
    return ids.map(resolve);
  });

  // Remember every name the strip works out, so a tab on a conversation the
  // board no longer lists is called by its name and not eight characters of
  // its id until its transcript arrives.
  $effect(() => {
    const named = tabs
      .filter((tab) => tab.named && tab.projectId === null)
      .map((tab) => [tab.id, tab.label] as const);
    untrack(() => {
      for (const [id, label] of named) {
        workingSet.setTitle(id, label);
      }
    });
  });

  /**
   * A split is offered where it can be seen: a deck shows one group at a
   * time, so a split there drew nothing (cold review 60401c37), and a
   * layout at its most groups (`maxLeaves`) makes no more.
   */
  const splits = $derived(
    !layoutPolicy.deck && workspace.leaves.length < layoutPolicy.maxLeaves
  );
  /** This group's number among the workspace's, counted from 1: the strip's name and Move to group say it. */
  const groupNumber = $derived(
    workspace.leaves.findIndex((other) => other.id === leaf.id) + 1
  );
  const otherLeaves = $derived(
    workspace.leaves.filter((other) => other.id !== leaf.id)
  );
  const touch = new MediaQuery(
    "(hover: none), (pointer: coarse), (max-width: 640px)"
  );
  /** The bar: what a hold anywhere on it takes, and what the switcher hangs from. */
  let bar = $state<HTMLElement | null>(null);
  let detailId = $state<string | null>(null);
  let detailAnchor = $state<HTMLElement | null>(null);
  let detailsOpen = $state(false);
  let pinned = $state(false);
  /** Set once the open popover retargets another tab; it glides instead of reopening. */
  let morphing = $state(false);
  /** Which way the card moved between tabs: 1 rightward, -1 leftward. */
  let detailDir = $state<1 | -1>(1);
  /**
   * The card's content height, which the morph box glides to: read as it
   * mounts, and a change in the next frame (frameSize). Written inside
   * the delivery (an offsetHeight binding), the morph's height resized the card,
   * its layer and its tab, boxes the delivery had passed, and WebKit reported
   * "ResizeObserver loop completed with undelivered notifications" as a mode
   * switch changed the card's content.
   */
  let detailsHeight = $state(0);
  const measureDetails = frameSize(
    (node: HTMLElement) => node.offsetHeight,
    (value) => {
      detailsHeight = value;
    }
  );
  let restoreFocus = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /**
   * The tab whose options menu is open, if one's is. Hovering must not open
   * the card under an open menu.
   */
  let menuFor = $state<string | null>(null);
  const menuOpen = $derived(menuFor !== null);
  /**
   * The session the card shows. With `detailId` (the tab it hangs from)
   * but a frame behind it while the card moves to another tab: the move
   * (where it hangs, how) in one frame and what it shows, with its title's
   * morph, in the next, each its own task (web.dev, "Optimize long tasks":
   * break a long task up and yield between the parts). Together they were
   * one task of 40ms, the re-placed card's measuring and the new session's
   * card built and measured in it.
   */
  let shownId = $state<string | null>(null);
  const detailTab = $derived(tabs.find((tab) => tab.id === shownId));
  /** An open card's move to another tab, waiting for the frame in hand to paint. */
  let moveFrame = 0;
  let moveTask: ReturnType<typeof setTimeout> | undefined;
  /** What the moved card shows, waiting for the frame its move paints in. */
  let showFrame = 0;
  let showTask: ReturnType<typeof setTimeout> | undefined;
  function holdMove() {
    cancelAnimationFrame(moveFrame);
    clearTimeout(moveTask);
    cancelAnimationFrame(showFrame);
    clearTimeout(showTask);
  }
  function closeDetails() {
    clearTimeout(timer);
    holdMove();
    restoreFocus = pinned;
    detailsOpen = false;
    pinned = false;
    morphing = false;
  }
  function showDetails(id: string, anchor: HTMLElement, pin: boolean) {
    if (projectOfTab(id)) {
      // A project's tab has no session card.
      closeDetails();
      return;
    }
    clearTimeout(timer);
    holdMove();
    pinned = pin;
    if (!detailsOpen) {
      detailId = id;
      detailAnchor = anchor;
      if (shownId !== id) {
        // The card is kept built while shut (`forceMount`): it takes its
        // next session at rest, unseen, so the open shows it as it stands,
        // nothing in it moving from the last one (SessionDetails `unseenIn`).
        shownId = id;
        flushSync();
      }
      detailsOpen = true;
      return;
    }
    if (detailId === id) {
      shownId = id;
      detailAnchor = anchor;
      return;
    }
    // An open card moving to another tab re-measures every line it morphs
    // (`SessionDetails`), each a layout of the whole page. Moved in the
    // change that chose the tab, that work held the tab and its
    // conversation off the screen; it follows them a frame later instead.
    // A frame's callbacks run before it paints; a task queued from them
    // runs after.
    moveFrame = requestAnimationFrame(() => {
      moveTask = setTimeout(() => {
        morphing = true;
        detailDir =
          tabs.findIndex((tab) => tab.id === id) >
          tabs.findIndex((tab) => tab.id === detailId)
            ? 1
            : -1;
        detailId = id;
        detailAnchor = anchor;
        // What it shows, the frame after it moved (`shownId`).
        showFrame = requestAnimationFrame(() => {
          showTask = setTimeout(() => {
            shownId = id;
          });
        });
      });
    });
  }

  /* ── The card and the menu stand under their tab ─────────────────
     Both are the kit's floating surfaces, detached a step under the tab's
     whole box (`.tab`), however they were opened: the card is the
     popover's, the menu the context menu's. The card renders where it opens,
     in the top layer, and takes its form from the `shell` container round
     it (the Shell's). */
  /** The tab's box, the card's anchor, by the tab's id. */
  function anchorOf(id: string): HTMLElement | null {
    return (
      document
        .querySelector(`[data-session-tab="${CSS.escape(id)}"]`)
        ?.closest<HTMLElement>('[data-slot="tab"]') ?? null
    );
  }
  /**
   * A finger dragged outside the open card closes it and carries on as the
   * scroll it is, as the iOS app's card does (a pan beside its light-dismiss
   * tap). bits-ui's dismissable layer closes a touch on its `click`, which a
   * drag never sends. A press
   * outside it (not on a tab, which chooses or keeps it, and not in a layer
   * the card opened) that travels past a held finger's slop (bits-ui's, 10px)
   * closes it; so does the browser taking that press for a scroll
   * (`pointercancel`), which can come before any move past the slop is heard.
   * Passive and never prevented: the scroll proceeds.
   */
  const DRAG_SLOP = 10;
  let cardEl = $state<HTMLElement | null>(null);
  function closeOnOutsideDrag(card: HTMLElement) {
    let press: { id: number; x: number; y: number } | null = null;
    const down = (event: PointerEvent) => {
      press = null;
      const { target } = event;
      if (
        event.pointerType === "mouse" ||
        !event.isPrimary ||
        !(target instanceof Element) ||
        card.contains(target) ||
        target.closest('[data-session-tabs] [data-slot="tab"]') ||
        target.closest("[data-kit-layer]")
      ) {
        return;
      }
      press = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const move = (event: PointerEvent) => {
      if (
        press?.id === event.pointerId &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) > DRAG_SLOP
      ) {
        press = null;
        closeDetails();
      }
    };
    const cancel = (event: PointerEvent) => {
      if (press?.id === event.pointerId) {
        press = null;
        closeDetails();
      }
    };
    const up = (event: PointerEvent) => {
      if (press?.id === event.pointerId) {
        press = null;
      }
    };
    const options = { capture: true, passive: true } as const;
    document.addEventListener("pointerdown", down, options);
    document.addEventListener("pointermove", move, options);
    document.addEventListener("pointercancel", cancel, options);
    document.addEventListener("pointerup", up, options);
    return () => {
      document.removeEventListener("pointerdown", down, options);
      document.removeEventListener("pointermove", move, options);
      document.removeEventListener("pointercancel", cancel, options);
      document.removeEventListener("pointerup", up, options);
    };
  }
  $effect(() => {
    const card = cardEl;
    if (!(detailsOpen && card)) {
      return;
    }
    return untrack(() => closeOnOutsideDrag(card));
  });
  /**
   * The open card goes back up under a finger that swipes it by its head,
   * and closes once it is off the screen, so a finger can catch it until
   * then. Its body keeps its own scroll.
   */
  const cardInHand = dragToDismiss({
    dismiss: closeDetails,
    edge: "top",
    handle: '[data-slot="head"]',
  });
  $effect(() => {
    const card = cardEl;
    if (card) {
      return untrack(() => cardInHand(card));
    }
  });
  // The morph mark changes as the surface retargets. It is set on the
  // element: as a prop of the popover's content the change re-mounts
  // bits-ui's focus scope, which runs its close auto-focus on a surface
  // that is still open. The card's layer's box (the kit's layer) is
  // marked the card's, and while the card glides it says so too: the box
  // moves to the new tab from where it was drawn (`data-anchor-glide`, kit
  // anchored.svelte.ts).
  $effect(() => {
    const card = cardEl;
    const box = card?.parentElement;
    card?.toggleAttribute("data-morph", morphing);
    box?.setAttribute("data-session-details", "");
    box?.toggleAttribute("data-anchor-glide", morphing);
  });
  function hoverTab(
    id: string,
    event: PointerEvent & { currentTarget: HTMLElement }
  ) {
    // A project's tab has no session card: its page is the project's details.
    if (
      projectOfTab(id) ||
      touch.current ||
      event.pointerType !== "mouse" ||
      pinned ||
      menuOpen
    ) {
      return;
    }
    clearTimeout(timer);
    // The handlers sit on the whole tab, its buttons included, so moving onto
    // them is not leaving it; the card hangs from the whole tab.
    const anchor = event.currentTarget;
    if (detailsOpen) {
      showDetails(id, anchor, false);
      return;
    }
    timer = setTimeout(() => showDetails(id, anchor, false), 350);
  }
  function setMenu(id: string, open: boolean) {
    if (!open) {
      if (menuFor === id) {
        menuFor = null;
      }
      return;
    }
    menuFor = id;
    clearTimeout(timer);
    if (detailsOpen && !pinned) {
      closeDetails();
    }
  }
  /**
   * The strip scrolled: a card the pointer opened by hovering its tab
   * closes, since that tab has moved out from under the pointer, and it
   * does not open again until the pointer moves (`hoverTab`, a tab come
   * under a pointer at rest). Following its tab instead, it was placed
   * again every frame of the scroll, measured, moved and repainted: two
   * thirds of the main thread's work in a tab strip's scroll. A pinned card
   * stays and follows its tab.
   */
  function scrolledUnderCard() {
    if (pinned) {
      return;
    }
    // A card about to open on hover would open on a tab that has moved on.
    clearTimeout(timer);
    if (detailsOpen) {
      closeDetails();
    }
  }
  /**
   * A press on a tab is a choice, not a look (hover intent: a tooltip hides
   * on pointerdown too). The card a resting pointer was about to open does
   * not open, and on a tab being chosen a card its hover opened closes: the
   * 350ms timer opened it just as the switch landed, 58ms of the switch's
   * frames spent on a card nobody asked for. On the chosen tab an open card
   * is the click's to pin (`clickTab`), and a pinned card follows the
   * choice; both stay.
   */
  function pressedTab(chosen: boolean) {
    clearTimeout(timer);
    if (!chosen && detailsOpen && !pinned) {
      closeDetails();
    }
  }
  function leaveDetails() {
    clearTimeout(timer);
    if (!pinned) {
      timer = setTimeout(closeDetails, 250);
    }
  }
  function clickTab(id: string, event: MouseEvent) {
    if (!plainClick(event)) {
      return;
    }
    // The tab's box, whichever of its parts was clicked: the chevron's
    // click once hung the card from the 20px chevron near the tab's end.
    const anchor = anchorOf(id);
    if (!anchor) {
      return;
    }
    if (leaf.active === id) {
      event.preventDefault();
      if (projectOfTab(id)) {
        // In front already: a project's tab opens no card.
        closeDetails();
      } else if (detailsOpen && pinned && detailId === id) {
        closeDetails();
      } else {
        showDetails(id, anchor, true);
      }
    } else if (detailsOpen) {
      showDetails(id, anchor, pinned);
    } else {
      closeDetails();
    }
  }
  $effect(() => {
    if (!detailTab) {
      closeDetails();
    }
  });
  // The bar's list standing out puts a session's card away: the list is a
  // new act on the bar, and the card, a float shown after the list was
  // built, would stand over it.
  $effect(() => {
    if (switcher.shown && switcher.leafId === leaf.id) {
      untrack(closeDetails);
    }
  });

  /** A press on a session tab's mark: its card, the tab brought in front first. */
  function markPress(id: string, chosen: boolean, event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const anchor = anchorOf(id);
    if (!anchor) {
      return;
    }
    if (!chosen) {
      workspace.activate(id, leaf.id);
    }
    if (detailsOpen && pinned && detailId === id) {
      closeDetails();
    } else {
      showDetails(id, anchor, true);
    }
  }

  /**
   * A middle click on a tab (its link, which spans it, or its close)
   * closes it, as its close button does (owner:
   * "need middle click to close a tab"). Its press takes no default either:
   * not the browser's autoscroll, not a paste of the selection, and not the
   * tab's link opening in a browser tab of its own.
   */
  function middleDown(event: MouseEvent) {
    if (event.button === 1) {
      event.preventDefault();
    }
  }
  /* ── A tab from the keyboard (WAI-ARIA APG, Tabs) ─────────────────
     The tablist holds tabs alone (axe, aria-required-children): a tab's
     close X and details chevron are a pointer's, out of the tree and the
     tab order, and the tab itself does what they do. Delete closes it
     (APG: "Delete (Optional): If deletion is allowed, deletes (closes) the
     current tab element … sets focus on the tab following the tab that was
     closed … If there is not a tab that followed … sets focus on … the tab
     that preceded"); which tab comes to the front stays the strip's rule
     (workspace `close`). Shift+F10 or the menu key opens its menu (APG:
     "Shift + F10: If the tab has an associated popup menu, opens the
     menu"), the menu a finger holds or pulls down; ArrowDown or Space its
     details. w3.org/WAI/ARIA/apg/patterns/tabs/ */
  function closeByKey(id: string) {
    const at = leaf.tabs.indexOf(id);
    const next = leaf.tabs[at + 1] ?? leaf.tabs[at - 1] ?? null;
    closeDetails();
    workspace.close(id);
    requestAnimationFrame(() => {
      const tab = next ? anchorOf(next) : null;
      tab?.querySelector<HTMLElement>('[role="tab"]')?.focus();
    });
  }
  /**
   * The tabs an arrow key lands on from `id`'s tab: the one before it and the
   * one after, round the strip's ends as TabsList's arrows go.
   */
  function besideOf(id: string): string[] {
    const at = tabs.findIndex((one) => one.id === id);
    const count = tabs.length;
    if (at < 0 || count < 2) {
      return [];
    }
    const near = [tabs[(at - 1 + count) % count].id, tabs[(at + 1) % count].id];
    return [...new Set(near)].filter((one) => one !== id);
  }
  function menuByKey(id: string, event: KeyboardEvent) {
    if (!(
      event.key === "ContextMenu" ||
      (event.key === "F10" && event.shiftKey)
    )) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    const node = anchorOf(id);
    if (node) {
      openMenu(node);
    }
    return true;
  }
  function middleClose(id: string, event: MouseEvent) {
    if (event.button !== 1) {
      return;
    }
    event.preventDefault();
    closeDetails();
    workspace.close(id);
  }

  /* ── A new session, from the strip's end ──────────────────────────
     The "+" after the last tab opens the New Session form at the "+" (the
     popover, the bottom sheet under 640px: spawn/NewSessionPopover), in the
     place of the tab in front: its machine, its folder and its project; a
     project's tab, that project.
     Harness, model and mode are the form's own: the last
     start's (the mode last chosen on its machine), else none, and Start
     says it waits for a mode. The session it starts
     arrives as any started session does.

     It stands outside the tablist, after the track, so the tablist holds
     tabs alone and the keyboard reaches it after them. It wears the tabs'
     close X's look: the X's glyph grammar, its resting ink, the strong ink
     only under the pointer. */
  function startHere(plus: HTMLElement) {
    const here = leaf.active;
    const ctx = here ? contextOf(here) : null;
    // A project's tab in front starts the session in that project.
    const row = here ? boardStore.instanceIndex.byId.get(here) : undefined;
    const projectId =
      projectOfTab(here) ?? (ctx?.cwd ? row?.projectId : undefined);
    const cwd = (row && startedInOf(row)) || ctx?.cwd;
    openNewSession(
      {
        ...(ctx?.machine ? { machineId: ctx.machine } : {}),
        ...(ctx?.machine && cwd ? { cwd } : {}),
        ...(projectId ? { projectId } : {}),
      },
      plus
    );
  }
  onMount(() => () => {
    clearTimeout(timer);
    holdMove();
  });

  /* ── Tabs arriving and leaving ────────────────────────────────────
     A tab that opens grows from nothing at its place in the strip while
     the tabs after it slide over to make room (--duration-base, --ease-out),
     unless it flies in from the row that opened it (share.svelte.ts). A
     tab that closes is taken out of the flow where it stands and narrows
     to nothing as it fades (--duration-base), while the tabs after it slide
     into the gap (--duration-base, --ease-in-out). A tab dropped at another
     place in its strip slides there with its neighbours on the flight's
     own curve (--duration-slow, --ease-drawer). A tab whose id changes in
     place — a stored session reached again by its instance — neither
     leaves nor arrives. The strip's first render is where it starts, and
     nothing in it moves. */
  const tabEls = new Map<string, HTMLElement>();
  let ready = false;
  onMount(() => {
    const frame = requestAnimationFrame(() => {
      ready = true;
    });
    return () => cancelAnimationFrame(frame);
  });
  /**
   * A change to the strip waiting for the next frame to slide its tabs:
   * where each tab stood before it, by id, and what kind of change it was.
   * Several changes inside one frame (a burst of closes) are one slide, from
   * where the tabs were last painted.
   */
  let flip: {
    added: boolean;
    frame: number;
    from: Map<string, number>;
    /** The tab the pointer just put in its place, which springs there itself (tab-drag). */
    handed: string | null;
    removed: boolean;
  } | null = null;
  /** The strip's order as last drawn. */
  let lastTabs = untrack(() => [...leaf.tabs]);
  /** The two ids of a tab re-addressed in place. */
  const renamedOut = new Set<string>();
  const renamedIn = new Set<string>();
  /** How far a clip reaches past the tab's box: its sheet's flared foot and shoulders. */
  const REACH = "-12px";
  /** The id of a tab's slide to its new place, so a later slide can take over from it. */
  const SLIDE = "tab-slide";

  /**
   * Before the strip changes: where every tab stands, read while the layout
   * is still the one on screen. Read where the strip first hears the new
   * order (the `tabs` derived, which its each block reads before it lays
   * the change out), not in an `$effect.pre`: Svelte commits the each
   * block's change, a closing tab already out of the flow (`leavingTab`)
   * and an opening one already in it, before the pre effects run, so the
   * tabs were read where they had already landed, no tab slid, and the
   * closing tab faded over neighbours that had jumped (owner: "it seems the
   * tab bar crossfades to the state where the tab isn't there").
   */
  function noteOrder(next: string[]) {
    const prev = lastTabs;
    if (prev.length === next.length && prev.every((id, i) => id === next[i])) {
      return;
    }
    if (prev.length === next.length) {
      const moved = prev.flatMap((id, i) => (next[i] === id ? [] : [i]));
      if (moved.length === 1 && !prev.includes(next[moved[0]])) {
        renamedOut.add(prev[moved[0]]);
        renamedIn.add(next[moved[0]]);
      }
    }
    if (!(ready && motionOk.current) || flip) {
      return;
    }
    const from = new Map<string, number>();
    let handed: string | null = null;
    for (const [id, el] of tabEls) {
      from.set(id, el.getBoundingClientRect().left);
      if (inHand(el)) {
        handed = id;
      }
    }
    flip = { from, handed, added: false, removed: false, frame: 0 };
  }

  // After the strip has its new shape, with any closing tab already out of
  // the flow: every tab that was there before starts where it stood. The
  // new places are read in the next frame's callbacks, where the frame lays
  // the page out anyway, rather than here, where reading them would lay it
  // out a second time inside the change — pane and all.
  $effect(() => {
    const next = [...leaf.tabs];
    untrack(() => {
      for (const id of lastTabs) {
        if (!next.includes(id)) {
          departures.set(id, (departures.get(id) ?? 0) + 1);
        }
      }
      lastTabs = next;
      const pending = flip;
      if (!pending) {
        return;
      }
      pending.removed ||= [...pending.from.keys()].some(
        (id) => !(next.includes(id) || renamedOut.has(id))
      );
      pending.added ||= next.some(
        (id) => !(pending.from.has(id) || renamedIn.has(id))
      );
      cancelAnimationFrame(pending.frame);
      pending.frame = requestAnimationFrame(() => {
        flip = null;
        // The tab a pointer let go of springs to its place on its own.
        if (pending.handed) {
          pending.from.delete(pending.handed);
        }
        slide(pending.from, pending.removed, pending.added);
      });
    });
  });

  /** A run the strip or a flight started itself, not a style's transition. */
  const owned = (run: Animation) =>
    !(run instanceof CSSTransition || run instanceof CSSAnimation);

  /** Every tab that stood somewhere else before the change slides from there to where it lies. */
  function slide(from: Map<string, number>, removed: boolean, added: boolean) {
    let duration = dur("--duration-slow");
    let easing = ease("--ease-drawer");
    if (removed) {
      duration = dur("--duration-base");
      easing = ease("--ease-in-out");
    } else if (added) {
      duration = dur("--duration-base");
      easing = ease("--ease-out");
    }
    const tabsNow = leaf.tabs.flatMap((id) => {
      const el = tabEls.get(id);
      const was = from.get(id);
      return el && was !== undefined ? [{ el, was }] : [];
    });
    // A slide still playing is replaced from where it has the tab drawn
    // (`from`, read with it applied); its own offset is not part of where
    // the tab now lies. All are stopped, then all read, then all started,
    // so the page is laid out once for the lot.
    for (const { el } of tabsNow) {
      for (const running of el.getAnimations()) {
        if (running.id === SLIDE) {
          running.cancel();
        }
      }
    }
    const moves = tabsNow.map(({ el, was }) => ({
      el,
      dx: was - el.getBoundingClientRect().left,
    }));
    for (const { el, dx } of moves) {
      if (Math.abs(dx) > 0.5) {
        // CSS can't: it slides from where it was drawn to where the strip now lays it out, both read off the page.
        const run = el.animate(
          [{ transform: `translateX(${dx}px)` }, { transform: "none" }],
          { id: SLIDE, duration, easing }
        );
        run.onfinish = () => run.cancel();
      }
    }
  }
  onMount(() => () => {
    if (flip) {
      cancelAnimationFrame(flip.frame);
    }
  });

  /**
   * A tab that opened grows from nothing at its place, unless a flight from
   * the row that opened it is landing it: that flight is started in the
   * same frame's callbacks, ahead of this one, so it is there to be seen.
   */
  function entering(id: string): Attachment<HTMLElement> {
    return (node) =>
      untrack(() => {
        tabEls.set(id, node);
        let frame = 0;
        const renamed = renamedIn.delete(id);
        if (!ready || renamed) {
          return forget(id, node, frame);
        }
        // A new tab can open past the strip's scrolled edge (after the tab
        // in front, or at the end): it is brought into view now, before a
        // flight measures where it is.
        bringIntoStrip(node, "instant");
        if (!motionOk.current) {
          return forget(id, node, frame);
        }
        frame = requestAnimationFrame(() => {
          const flying = node.getAnimations().some(owned);
          if (!flying) {
            node.dataset.opens = "";
            styleRan(node).then(() => {
              delete node.dataset.opens;
            });
          }
        });
        return forget(id, node, frame);
      });
  }

  /** The cleanup of a tab's `entering`: the tab left the strip. */
  function forget(id: string, node: HTMLElement, frame: number) {
    return () => {
      cancelAnimationFrame(frame);
      if (tabEls.get(id) === node) {
        tabEls.delete(id);
        attachments.delete(id);
      }
    };
  }

  /**
   * One pair of attachments per tab id, made once. The strip's tab objects
   * are rebuilt whenever anything about any tab changes, and Svelte tears an
   * attachment down and runs it again whenever the function it is given is a
   * new one; handed the same function, a tab already in the strip keeps its
   * attachments and does not play its arrival again.
   */
  interface TabAttachments {
    enter: Attachment<HTMLElement>;
    land: Attachment<HTMLElement>;
  }
  const attachments = new Map<string, TabAttachments>();
  function attachmentsOf(id: string): TabAttachments {
    let made = attachments.get(id);
    if (!made) {
      made = {
        enter: entering(id),
        land: land(() => `session:${id}`, { uniform: true }),
      };
      attachments.set(id, made);
    }
    return made;
  }

  /**
   * A tab that closed, taken out of the flow where it stands so the tabs
   * after it can close the gap: it narrows toward its start as it fades.
   * With less motion it only fades.
   */
  function leavingTab(node: HTMLElement, id: string) {
    if (renamedOut.delete(id)) {
      return { duration: 0 };
    }
    return turns(node, {
      cut: {
        away: `inset(${REACH} 100% ${REACH} ${REACH})`,
        stands: `inset(${REACH} 0% ${REACH} ${REACH})`,
      },
      // Taken out of the flow, it stands over its neighbours as it fades.
      lift: pinnedOut(node, () => ({ "z-index": "1" })),
      over: "--duration-base",
    });
  }

  /* ── A tab's options, held or pulled down ─────────────────────────
     One menu per tab, its context menu, with Close in it: on a phone the
     only way to close a tab. A long press opens it (bits-ui's trigger), and
     so does a finger dragged down off the tab: mostly vertical past
     PULL_SLOP takes hold, and the menu opens once the drag passes
     PULL_OPEN, or as a quick one is let go before it. A sideways drag is the strip's scroll (`touch-action:
     pan-x`). However it is opened (the chevron, a right click, a long
     press, a pull, the keyboard), it stands under the tab's box, never at
     the pointer (`customAnchor`). */
  /** Past a held finger's slop (bits-ui's trigger, 10px), so a pull is never also a hold. */
  const PULL_SLOP = 12;
  const PULL_OPEN = 24;
  /** A quick pull let go short of it opens the menu too, px/ms: a flick, as the house's drags read one. */
  const PULL_FLICK = 0.3;

  /** Opens tab's menu under its box. */
  function openMenu(tabNode: HTMLElement) {
    const hit = tabNode.querySelector("[data-session-tab]") ?? tabNode;
    const box = tabNode.getBoundingClientRect();
    hit.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: box.left,
        clientY: box.bottom,
      })
    );
  }

  /** A press's travel so far: too short to say, a pull down, or not one. */
  function pullVerdict(dx: number, dy: number): "wait" | "pull" | "not" {
    if (Math.hypot(dx, dy) < PULL_SLOP) {
      return "wait";
    }
    return dy > 0 && dy > Math.abs(dx) ? "pull" : "not";
  }

  function pullMenu(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (event.pointerType === "mouse" || !event.isPrimary) {
      return;
    }
    const node = event.currentTarget;
    const x0 = event.clientX;
    const y0 = event.clientY;
    let pulling = false;
    const hand = new Release();
    hand.push(y0, event.timeStamp);
    const move = (e: PointerEvent) => {
      const dy = e.clientY - y0;
      hand.push(e.clientY, e.timeStamp);
      // A hold that armed is the switcher's or the menu's, never a pull.
      if (!pulling && hold.phase !== "idle" && hold.phase !== "pressing") {
        stop();
        return;
      }
      if (!pulling) {
        const verdict = pullVerdict(e.clientX - x0, dy);
        if (verdict === "wait") {
          return;
        }
        if (verdict === "not") {
          stop();
          return;
        }
        pulling = true;
        node.setPointerCapture(e.pointerId);
        swallowClick(node);
      }
      if (dy >= PULL_OPEN) {
        stop();
        openMenu(node);
      }
    };
    const up = (e: PointerEvent) => {
      stop();
      if (pulling && hand.velocity(e.timeStamp) > PULL_FLICK) {
        openMenu(node);
      }
    };
    const stop = () => {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", stop);
    };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", stop);
  }
</script>

<!-- What parts a tab from the one before it, and the last from the "+":
     half the strip's height at rest, the whole of it while a pointer is on
     the tabs (the owner's pins 35 and 41, 2026-12-17: "subtle dividers
     between each tab, not full height, only animates to full hight
     seamlessly when the tabs are hovered"). On a transform alone, over the
     chosen tab's fill and under the drop's rule; hidden at the chosen tab's
     own edges (`data-beside-chosen`), where its seam stands (design.css
     `tab-line`). `place`: where it stands, and what says the tabs are
     hovered from there. -->
{#snippet divider(place: string)}
  <span
    aria-hidden="true"
    class={[
      "pointer-events-none z-2 w-px scale-y-50 bg-ui-2 mask-top-dissolve-2 motion-safe:transition-[scale] motion-safe:duration-(--duration-base) motion-safe:ease-out",
      place,
    ]}
    data-slot="divider"
  ></span>
{/snippet}

<!-- `''` when the board is showing: a value no segment carries, so nothing
     is drawn as chosen. -->
<!-- A finger's hold anywhere on the bar, on a tab or in its own room, is
     the switcher's (tab-switcher `holdBar`, the owner, 18 Dec: "make the
     gesture work by long holding on the tab bar itself"). -->
<Tabs
  class="group/bar relative"
  data-armed={(hold.leafId === leaf.id &&
    hold.tab === null &&
    hold.phase !== "pressing" &&
    hold.phase !== "idle") ||
    undefined}
  data-arming={(hold.leafId === leaf.id &&
    hold.tab === null &&
    hold.phase === "pressing") ||
    undefined}
  data-session-tabs
  data-strip={leaf.id}
  onpointerdown={(event: PointerEvent & { currentTarget: HTMLElement }) => {
    if (touch.current) {
      holdBar(event, {
        closeMenu: () => {
          menuFor = null;
        },
        leafId: leaf.id,
        openMenu,
      });
    }
  }}
  onValueChange={(id) => workspace.activate(id, leaf.id)}
  style="--arm-ms: {arming.ms}ms"
  {@attach keepTouch}
  {@attach (node) => {
    bar = node;
    return () => {
      if (bar === node) {
        bar = null;
      }
    };
  }}
  strip={hosted ? HOSTED_STRIP : SESSION_STRIP}
  {travel}
  value={leaf.active ?? ""}
  values={leaf.tabs}
  variant="flat"
>
  <!-- The hold's fill across the bar's own room, under its tabs, as the
       tab's own fill runs (above). -->
  <span
    aria-hidden="true"
    class="pointer-events-none absolute inset-0 origin-left scale-x-0 bg-ui-2 opacity-0 rtl:origin-right motion-safe:transition-[scale,opacity,background-color] motion-safe:duration-(--duration-fast) motion-safe:ease-out group-data-arming/bar:scale-x-100 group-data-arming/bar:opacity-100 motion-safe:group-data-arming/bar:duration-(--arm-ms) motion-safe:group-data-arming/bar:ease-linear motion-reduce:group-data-arming/bar:opacity-0 group-data-armed/bar:scale-x-100 group-data-armed/bar:bg-ui-3 group-data-armed/bar:opacity-100"
    data-slot="bar-hold-fill"
  ></span>
  <TabsList
    aria-label={transcriptWords.openTabs(groupNumber, workspace.leaves.length)}
    onscroll={scrolledUnderCard}
    scrollable
  >
    {#each tabs as tab, i (tab.key)}
      {const chosen = $derived(leaf.active === tab.id)}
      <!-- The caret marks where a drop would land, drawn on the side the
           pointer is nearest. Graphite, like every structural mark here:
           the one loud colour belongs to a session asking for something. -->
      <!-- Hovering the whole tab (its buttons too) times the details card;
           the keyboard reaches the same card from the tab's link. -->
      <!-- As wide as its title, its pad and its controls, up to the cap (on a
           phone half the strip, so two tabs stand whole side by side); only
           a title past the cap ends in an ellipsis, and a strip that will
           not fit scrolls (TabsList) rather than squeezing its tabs. A
           finger's sideways drag is the strip's scroll; a downward one is
           the tab's (`pullMenu`), never the page's. Where a drop would land:
           a 2px rule in the gap, on the near side; the tab that draws it
           stands over the strip while it does, so no neighbour's shape
           covers the rule. -->
      <!-- svelte-ignore a11y_no_static_element_interactions: a press here drags the tab or pulls its menu; the keyboard reaches the tab by its link -->
      <div
        data-slot="tab"
        data-beside-chosen={chosen ||
          (i > 0 && tabs[i - 1]?.id === leaf.active) ||
          undefined}
        data-needs={tab.activity === "blocked" || undefined}
        data-drop-before={dropHint.tabIndexIn(leaf.id) === i || undefined}
        data-drop-after={(dropHint.tabIndexIn(leaf.id) === i + 1 &&
          i === tabs.length - 1) ||
          undefined}
        class="group/tab pane-tab-pads pane-tab-needs data-opens:animate-tab-open relative flex max-w-60 max-desk:max-w-1/2 min-w-0 flex-none touch-pan-x select-none touch-callout-none data-following:z-4 data-drop-after:z-5 data-drop-before:z-5 motion-safe:reordering:not-data-following:transition-[translate] motion-safe:reordering:not-data-following:duration-(--duration-slow) motion-safe:reordering:not-data-following:ease-drawer data-drop-before:before:absolute data-drop-before:before:inset-y-1 data-drop-before:before:-start-1 data-drop-before:before:z-4 data-drop-before:before:w-1 data-drop-before:before:rounded-pill data-drop-before:before:bg-tx data-drop-after:after:absolute data-drop-after:after:inset-y-1 data-drop-after:after:-end-1 data-drop-after:after:z-4 data-drop-after:after:w-1 data-drop-after:after:rounded-pill data-drop-after:after:bg-tx"
        data-chosen={chosen ? "" : undefined}
        data-arming={(hold.tab === tab.id && hold.phase === "pressing") ||
          undefined}
        data-armed={(hold.tab === tab.id &&
          hold.phase !== "pressing" &&
          hold.phase !== "idle") ||
          undefined}
        data-tone={tab.tone}
        onpointerdown={(event) => {
          pressedTab(chosen);
          // The close's press is its own, so a hand that slips on the X still
          // closes the tab: a drag's release swallows the click (tab-drag).
          if (
            event.target instanceof Element &&
            event.target.closest('[data-slot="tclose"]')
          ) {
            return;
          }
          if (!chosen) {
            warm.reach(leaf.id, tab.id);
          }
          pullMenu(event);
          // A finger's hold is the bar's (`holdBar`); a mouse carries the tab.
          if (touch.current) {
            return;
          }
          pressTab(event, {
            leafId: leaf.id,
            sessionId: tab.id,
            onlift: () => {
              clearTimeout(timer);
              closeDetails();
            },
          });
        }}
        onpointerenter={(event) => {
          // A tab that came under a pointer at rest was not pointed at:
          // nothing to warm and no card to open. Clicking a tab and then
          // splitting (`mod+\`) slid its neighbour under the pointer and
          // opened that neighbour's card; a scroll of the strip carried
          // tab after tab under it and warmed each one's conversation.
          if (movedTo?.x === event.clientX && movedTo.y === event.clientY) {
            return;
          }
          rebuildScheduler.prepare(tab.id);
          if (!chosen) {
            warm.reach(leaf.id, tab.id);
          }
          hoverTab(tab.id, event);
        }}
        onpointerleave={() => {
          warm.leave(leaf.id, tab.id);
          leaveDetails();
        }}
        style:--tone={RIM_INK[tab.tone]}
        out:leavingTab={tab.id}
        {@attach tabDropTarget(() => ({ leafId: leaf.id, index: i }))}
        {@attach attachmentsOf(tab.id).enter}
        {@attach attachmentsOf(tab.id).land}
        {@attach noNativeDrag}
      >
        <!-- The hold's fill on the tab under the finger: it runs across the
             tab at the hold's own pace, and stands whole, a step stronger,
             once the hold has armed; let go, it is gone at once
             (tab-switcher, the arming seen, never felt). With less motion it
             does not run: it stands whole at the arming. -->
        <span
          aria-hidden="true"
          class="pointer-events-none absolute inset-0 origin-left scale-x-0 bg-ui-2 opacity-0 rtl:origin-right motion-safe:transition-[scale,opacity,background-color] motion-safe:duration-(--duration-fast) motion-safe:ease-out z-1 group-data-arming/tab:scale-x-100 group-data-arming/tab:opacity-100 motion-safe:group-data-arming/tab:duration-(--arm-ms) motion-safe:group-data-arming/tab:ease-linear motion-reduce:group-data-arming/tab:opacity-0 group-data-armed/tab:scale-x-100 group-data-armed/tab:bg-ui-3 group-data-armed/tab:opacity-100"
          data-slot="hold-fill"
        ></span>
        {#if i > 0}
          {@render divider(
            "absolute inset-y-0 start-0 group-hover/strip:scale-y-100"
          )}
        {/if}
        <!-- The tab's options: a finger's hanging menu and a mouse's both. -->
        {#snippet options()}
          <!-- Every open conversation, with a tap: the switcher a hold
               and a slide open, for a hand that does not slide (WCAG 2.5.7). -->
          {#if touch.current}
            <ContextMenu.Item onSelect={() => openSwitcher(leaf.id, "tapped")}>
              <IconListRows />
              <span>{transcriptWords.openConversations}</span>
            </ContextMenu.Item>
            <ContextMenu.Separator />
          {/if}
          <!-- A conversation's own; a project's tab moves, splits and
               closes as one does. -->
          {#if !tab.projectId}
            <ContextMenu.Item
              onSelect={() => {
                const anchor = anchorOf(tab.id);
                if (anchor) {
                  showDetails(tab.id, anchor, true);
                }
              }}
            >
              <IconInfo />
              <span>{transcriptWords.sessionDetails}</span>
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() =>
                continueInNewSession(continueSourceOf(tab.id, tab.label))}
            >
              <IconArrowRight />
              <span>{transcriptWords.continueInNew}</span>
            </ContextMenu.Item>
          {/if}
          {const row = $derived(boardStore.rowOf(tab.id))}
          {#if row}
            <AccountSubmenu instance={row} />
          {/if}
          <!-- Every gesture has a command that does the same thing. Splitting
                 and moving are reachable from here before drag-and-drop exists,
                 and stay reachable for anyone not using a pointer. -->
          {#if splits}
            <ContextMenu.Item
              onSelect={() => workspace.split(leaf.id, "right", tab.id)}
            >
              <IconSplitRight />
              <span>{transcriptWords.splitRight}</span>
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => workspace.split(leaf.id, "bottom", tab.id)}
            >
              <IconSplitDown />
              <span>{transcriptWords.splitDown}</span>
            </ContextMenu.Item>
          {/if}
          {#if otherLeaves.length > 0}
            <ContextMenu.Separator />
            {#each otherLeaves as other (other.id)}
              <ContextMenu.Item
                onSelect={() => workspace.move(tab.id, other.id)}
              >
                <IconMoveTab />
                <span
                  >{transcriptWords.moveToGroup(
                    workspace.leaves.findIndex((one) => one.id === other.id) + 1
                  )}</span
                >
              </ContextMenu.Item>
            {/each}
          {/if}
          <ContextMenu.Separator />
          <ContextMenu.Item onSelect={() => workspace.close(tab.id)}>
            <IconCloseTab />
            <span>{transcriptWords.closeTab}</span>
          </ContextMenu.Item>
          <ContextMenu.Item
            disabled={leaf.tabs.length < 2}
            onSelect={() => {
              for (const id of [...leaf.tabs]) {
                if (id !== tab.id) {
                  workspace.close(id);
                }
              }
            }}
          >
            <IconCloseOthers />
            <span>{transcriptWords.closeOthers}</span>
          </ContextMenu.Item>
          <ContextMenu.Separator />
          <ContextMenuCopyItem
            text={new URL(tab.href, location.origin).href}
            what="Link"
          >
            {commonWords.copyLink}
          </ContextMenuCopyItem>
        {/snippet}
        <ContextMenu.Root
          bind:open={() => menuFor === tab.id, (open) => setMenu(tab.id, open)}
        >
          <!-- No tabindex of its own: the box is `display: contents` and
               never takes focus, and one made it a focusable child of the
               tablist that is not a tab (axe, aria-required-children). -->
          <ContextMenu.Trigger box="none" tabindex={null}>
            <TabItem
              aria-expanded={menuFor === tab.id}
              aria-haspopup="menu"
              aria-keyshortcuts="Delete Shift+F10"
              aria-label={tab.projectId
                ? `${tab.label}, ${tab.statusLabel}`
                : `${tab.label}, ${tab.statusLabel}${chosen ? ", open session details" : ""}`}
              data-session-tab={tab.id}
              href={tab.href}
              label={tab.label}
              onauxclick={(event) => middleClose(tab.id, event)}
              onblur={() => {
                warm.leave(leaf.id, tab.id);
                warm.besides([]);
              }}
              onclick={(event) => clickTab(tab.id, event)}
              onfocus={(event) => {
                // The pane is laid out while the focus rests on its tab.
                if (!chosen) {
                  warm.reach(leaf.id, tab.id);
                }
                // The keyboard's focus: the tabs the next arrow key lands on
                // are reached for now, ahead of the key that chooses one
                // (warm.svelte.ts). A pressed tab is focused too, and its
                // pointer reached for it by hovering: its neighbours stay held.
                warm.besides(
                  event.currentTarget.matches(":focus-visible")
                    ? besideOf(tab.id)
                    : []
                );
              }}
              onkeydown={(event) => {
                // A key on a tab the focus already rests on makes it the
                // keyboard's focus with no focus event (a pressed tab, a
                // focus a script set): its neighbours are reached for from here.
                warm.besides(besideOf(tab.id));
                if (opensDetails(event)) {
                  event.preventDefault();
                  event.stopPropagation();
                  const anchor = anchorOf(tab.id);
                  if (anchor) {
                    showDetails(tab.id, anchor, true);
                  }
                } else if (event.key === "Delete") {
                  event.preventDefault();
                  event.stopPropagation();
                  closeByKey(tab.id);
                } else {
                  menuByKey(tab.id, event);
                }
              }}
              onmousedown={middleDown}
              onpointerdown={() => rebuildScheduler.prepare(tab.id)}
              value={tab.id}
            >
              {#snippet lead()}
                <!-- The status glyph, at every width: the flat tab draws no
                     rim, so the glyph is the one place its status shows
                     (the phone hid it only while the rim said it: owner,
                     "why does it still have the icon if the rim is
                     there"); the tab's label says it in words too. -->
                {#if tab.projectId}
                  <!-- A project's tab leads with its mark as the rail draws
                       it, bare, on every width. -->
                  <TreeMark faceAlways>
                    {#snippet face()}
                      <IconFolder aria-hidden="true" class="size-icon-16" />
                    {/snippet}
                  </TreeMark>
                {:else}
                  <!-- The session's mark is its details' switch: a press
                       on it brings the tab in front and opens its card,
                       and a press on the open card's tab's mark shuts it
                       (owner: "make it clicking on the avatar of the
                       session"). A pointer's alone, as the close is: the
                       keyboard opens the card from the tab (ArrowDown). -->
                  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions: the keyboard reaches the card from the tab itself (ArrowDown), and a button cannot nest in the tab's link -->
                  <span
                    aria-hidden="true"
                    class="flex flex-none cursor-pointer"
                    data-slot="tmark"
                    onclick={(event) => markPress(tab.id, chosen, event)}
                  >
                    <SessionStatus compact sessionId={tab.id} />
                  </span>
                {/if}
              {/snippet}
              {#snippet over()}
                <!-- A mouse's close. A finger's is in the tab's options,
                     held or pulled down from the tab, and the phone's row
                     draws none. The keyboard's and a screen reader's is the
                     tab's own Delete (`closeByKey`), so this one is not in
                     the tablist's tree. -->
                <!-- The kit's xs icon button, a row's step from the title's
                     end; at 24px it is the fine pointer's floor itself (The
                     24 Pointer Rule). A finger closes a tab from its options
                     (owner: "remove the x make it close on hold menu then
                     close"). It shows only while the pointer rests on its
                     tab or the focus is in it (owner, on the reference
                     layout: "make this only appear on hover"), and takes no
                     room of its own (owner: "this part shouldn't be
                     reserving space when not hovered"): the tab's `over`,
                     the title fading out under it. -->
                <Button
                  data-slot="tclose"
                  aria-hidden="true"
                  onauxclick={(event) => middleClose(tab.id, event)}
                  onclick={() => {
                    closeDetails();
                    workspace.close(tab.id);
                  }}
                  onmousedown={middleDown}
                  size="icon-xs"
                  tabindex={-1}
                  tone="quiet"
                  variant="ghost"
                >
                  <IconClose />
                </Button>
              {/snippet}
            </TabItem>
          </ContextMenu.Trigger>
          <ContextMenu.Content
            align="start"
            collisionPadding={12}
            customAnchor={menuFor === tab.id ? anchorOf(tab.id) : undefined}
            fixedSide
            side="bottom"
            sideOffset={4}
          >
            {@render options()}
          </ContextMenu.Content>
        </ContextMenu.Root>
      </div>
    {/each}
  </TabsList>
  {#if tabs.length > 0}
    {@render divider(
      "relative h-strip-item flex-none peer-hover/strip:scale-y-100 max-desk:hidden"
    )}
  {/if}
  <!-- The New Session form in the front tab's place: after the tabs,
       outside the tablist (`startHere`). -->
  <!-- The "+": a tab's inner pad after the last tab's edge, centred on
       the tabs' row. A phone's strip has none: its room is the tabs', and a
       session starts from its sidebar (the owner, 2026-12-17). -->
  <div
    data-slot="strip-new"
    class="ms-strip-px flex h-strip-item flex-none items-center max-desk:hidden"
  >
    <BarItem
      aria-haspopup="dialog"
      data-tnew
      icon={IconAddLine}
      label={spawnWords.startSession}
      onclick={(event) => startHere(event.currentTarget)}
    />
  </div>
</Tabs>

<!-- The bar's list, built out of sight once the page is idle, on a phone. -->
{#if touch.current && bar}
  <TabSwitcher {bar} leafId={leaf.id} />
{/if}

<Popover.Root
  onOpenChange={(open) => {
    if (!open) {
      closeDetails();
    }
  }}
  open={detailsOpen}
>
  <!-- Where it opens (ui/top-layer), its screen the `shell` container round
       it (the Shell's, or a frame's hang layer). 416px wide, the screen less its margins on a phone;
       never taller than its cap, and its layer caps it where it would run
       past the screen's foot. -->
  <Popover.Content
    data-session-details-popover
    forceMount
    align="start"
    aria-label={transcriptWords.sessionDetails}
    collisionPadding={12}
    customAnchor={detailAnchor}
    fixedSide
    gap="none"
    overflow="clip"
    pad="none"
    side="bottom"
    sideOffset={4}
    class="z-(--layer-float)"
    height="room"
    style="--pop-w: var(--spacing-pane-tabs-pop-w); --pop-max-h: var(--spacing-pane-tabs-pop-max-h)"
    width="room"
    onCloseAutoFocus={(event) => {
      event.preventDefault();
      if (restoreFocus) {
        detailAnchor?.focus();
      }
    }}
    onfocusin={() => {
      clearTimeout(timer);
      pinned = true;
    }}
    onInteractOutside={(event) => {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-session-tab]")
      ) {
        event.preventDefault();
      }
    }}
    onOpenAutoFocus={(event) => {
      if (!pinned) {
        event.preventDefault();
      }
    }}
    onpointerdowncapture={() => {
      clearTimeout(timer);
      pinned = true;
    }}
    onpointerenter={() => clearTimeout(timer)}
    onpointerleave={leaveDetails}
    trapFocus={pinned}
    bind:ref={cardEl}
  >
    <div
      data-slot="details-morph"
      class="max-h-inherit w-full h-fold overflow-hidden fold-room-0 motion-safe:details-gliding:transition-[height] motion-safe:details-gliding:duration-(--duration-slow) motion-safe:details-gliding:ease-drawer"
      style:--fold-h={detailsHeight ? `${detailsHeight}px` : undefined}
    >
      <div
        data-slot="details-measure"
        class="flex max-h-inherit w-full flex-col"
        {@attach measureDetails}
      >
        {#if detailTab}
          <SessionDetails
            dir={detailDir}
            href={detailTab.href}
            onclose={closeDetails}
            open={detailsOpen}
            sessionId={detailTab.id}
            title={detailTab.label}
          />
        {/if}
      </div>
    </div>
  </Popover.Content>
</Popover.Root>
