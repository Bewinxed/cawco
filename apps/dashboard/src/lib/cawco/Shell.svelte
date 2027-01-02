<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import {
    type ShellShortcut,
    shellShortcutOf,
  } from "@cawco/core/shell-shortcuts";
  import { commonWords } from "@cawco/core/words/common";
  import { configureWords } from "@cawco/core/words/configure";
  import { sessionSideWords } from "@cawco/core/words/session-side";
  import { shellWords } from "@cawco/core/words/shell";
  import { sidebarWords } from "@cawco/core/words/sidebar";
  /**
   * The app chrome: the management rail on the left, a slim bar across the top,
   * and everything else underneath. Ported from mocks/v2-fleet.html (`aside` +
   * `main .top`) and mocks/v5-workspace.html (the tab strip).
   *
   * On a phone the rail is a sheet the bar's burger opens; on a desktop it is a
   * resizable column whose width is this browser's, not the fleet's.
   */
  import { flushSync, onMount, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { MediaQuery } from "svelte/reactivity";
  import cawcoIcon from "#lib/assets/brand/cawco-icon.png";
  import { sendKept } from "#lib/cawco/kept.svelte.js";
  import { gridView } from "#lib/cawco/workspace/grid-view.svelte.js";
  import { BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { buttonVariants } from "#lib/components/ui/button/index.js";
  import { PANE_FRAME_LEVEL } from "#lib/components/ui/ladder-root/pane-level.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import ResizableCover from "#lib/components/ui/resizable/resizable-cover.svelte";
  import HeadFade from "#lib/components/ui/scroll-edge/head-fade.svelte";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import { DRAWER_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import {
    IconChevronLeft,
    IconLayersMinimal,
    IconPlus,
    IconSearch,
    IconSidebar,
    IconSidebarToggle,
  } from "#lib/icons.js";
  import { crossOut, turns } from "#lib/platform/arrives.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { IdleBuild, whenIdle } from "#lib/platform/idle-build.svelte.js";
  import { navSheet } from "#lib/platform/motion/clock.svelte.js";
  import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { inHand, surfacesSent } from "#lib/platform/motion/drag.svelte.js";
  import { pageIn, pageOut, route } from "#lib/platform/motion/route.svelte.js";
  import { reflow, reflowOn } from "#lib/platform/motion/rows.svelte.js";
  import { sideDrag } from "#lib/platform/motion/side-drag.js";
  import { styleRan } from "#lib/platform/motion/style-ran.js";
  import {
    clampRail,
    keepPrefs,
    RAIL_HIDDEN_PREF,
    RAIL_MAX,
    RAIL_MIN,
    RAIL_PREF,
  } from "#lib/platform/prefs.js";
  import OwnRoot from "#lib/platform/served-root/OwnRoot.svelte";
  import { claimServed } from "#lib/platform/served-root/served-root.js";
  import { fieldKeeps } from "#lib/utils/typing.js";
  import { browser } from "$app/env";
  import { beforeNavigate, goto, onNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import type { RouteId } from "$app/types";
  import { firstRender } from "../platform/first-render.svelte";
  import { keyboardRoom } from "../platform/keyboard.svelte";
  import { landKey } from "../platform/motion/keyed.svelte";
  import { hold } from "../platform/page-marks";
  import { raisesKeyboard } from "../platform/raises-keyboard";
  import { screenLine } from "../platform/screen-line.svelte";
  import { store, stored } from "../platform/storage";
  import { barGlass, focusedOpener, type ShellCard } from "./bar-glass.svelte";
  import CawDeskPanel from "./CawDeskPanel.svelte";
  import { cawPanel, toQuiet } from "./caw-panel.svelte";
  import { SECTIONS } from "./config/sections";
  import ConnectWindow from "./connect/ConnectWindow.svelte";
  import { connect } from "./connect/installs.svelte";
  import { continuing } from "./continue.svelte";
  import DeskRail from "./DeskRail.svelte";
  import { edgePull, pullsOut } from "./edge-pull";
  import { findIn } from "./find/conversation-find.svelte";
  import HubBand from "./HubBand.svelte";
  import { peekBeside } from "./home/peek.svelte";
  import { hubBand } from "./hub-band.svelte";
  import { guardDrops } from "./internal-drag";
  import NeedsCaw from "./NeedsCaw.svelte";
  import Overlays from "./Overlays.svelte";
  import { phoneRail } from "./phone-rail.svelte";
  import RailToggle from "./RailToggle.svelte";
  import RegionBoundary from "./RegionBoundary.svelte";
  import { RAIL_STAGES } from "./rail-build.svelte";
  import { readAtLanding } from "./read-ahead";
  import SessionSurface from "./SessionSurface.svelte";
  import ShellCards from "./ShellCards.svelte";
  import Sidebar from "./Sidebar.svelte";
  import { sessionLabel } from "./session-name";
  import { sideData } from "./session-side/side-data.svelte";
  import {
    keepPaneOpen,
    paneStandOf,
    type SideToggle,
    sideTabsOf,
    sideToggles,
  } from "./session-side/side-state.svelte";
  import { runShellShortcut, shellShortcutsAre } from "./shell-shortcut";
  import NewSessionPopover from "./spawn/NewSessionPopover.svelte";
  import {
    newSession,
    openNewSession,
    spawning,
  } from "./spawn/new-session.svelte";
  import { placeOfSource } from "./spawn/new-session-draft.svelte";
  import { parkedStart } from "./spawn/parked-list.svelte";
  import { projectsStore } from "./stores/projects.svelte";
  import { composerBindings } from "./workspace/composer-dock.svelte";
  import FocusRail from "./workspace/FocusRail.svelte";
  import { fullSize } from "./workspace/full-size.svelte";
  import PaneTabs from "./workspace/PaneTabs.svelte";
  import { regionFailed } from "./workspace/pane-root";
  import { projectOfTab, tabOfPath } from "./workspace/tabs";
  import { afterPaint } from "./workspace/warm.svelte";
  import { workspace } from "./workspace/workspace.svelte";

  /** A route under the app's layout, by its path's first segment: "" for home. */
  type AppSection =
    Extract<RouteId, `/(app)${string}`> extends infer R
      ? R extends `/(app)/${infer S}/${string}`
        ? S
        : R extends `/(app)/${infer S}`
          ? S
          : ""
      : never;

  /**
   * The default width is the `--spacing-rail` token, 65 steps (the reader's
   * own width wins); the stylesheet draws
   * it, and this reads its step back for the handle's arithmetic (an
   * unregistered custom property reads back as its calc, not a length).
   */
  const tokenWidth = () =>
    65 *
    Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue(
        "--spacing-inside"
      )
    );

  let {
    children,
    /** Read from the `RAIL_PREF` cookie server-side (see
     *  +layout.server.ts) so the first paint is already the resolved width —
     *  the rail no longer renders the default and jumps on hydration. Null
     *  when the reader has no width of their own: the token's stands. */
    railWidth: initialRailWidth = null,
    /** Read from the `cawco-rail-hidden` cookie server-side, as the width is: the sidebar put away on a desk is away from the first paint. */
    railHidden: initialRailHidden = false,
    homePage = false,
  }: {
    children: import("svelte").Snippet;
    railWidth?: number | null;
    railHidden?: boolean;
    /**
     * Home stands in front as the page the Shell holds (its `children`), as
     * a states file of Home draws it, listing what needs him: Caw's panel
     * then lists none of it (CawDeskPanel).
     */
    homePage?: boolean;
  } = $props();

  /** Caw's panel on a desk, while it stands open. */
  let cawDeskPanel = $state<HTMLElement | null>(null);

  // Seeded once from the server's reading; dragging owns it after that.
  let railWidth = $state<number | null>(
    untrack(() =>
      initialRailWidth === null ? null : clampRail(initialRailWidth)
    )
  );
  /**
   * The width the first paint draws, the server's: the rail's
   * `--sidebar-width` falls back to it under the stored `--rail-w`. Never
   * written again: a width after it is the rail's own (`showRail`), and
   * rewritten here it would rewrite the rail's style attribute over it.
   */
  const firstWidth = untrack(() => railWidth);
  /** The width the rail is drawn at, as a number. */
  const drawnWidth = () => railWidth ?? tokenWidth();
  /** The sheet opens on its machines (Sidebar `machinesAsked`). */
  let railMachines = $state(false);
  /**
   * A card opened from inside the phone's sheet: the sheet closes as
   * the card opens, taking the field that invoked it, so the card is handed
   * what invoked the sheet, its toggle, to give the focus back to (bar-glass
   * `invoker`, WAI-ARIA APG's dialog pattern).
   */
  function fromSheet(card: ShellCard) {
    barGlass.invoker = phoneRail.invoker;
    phoneRail.open = false;
    barGlass.show(card, null);
  }

  /**
   * The rail's width is settled before the first paint, in two places at once.
   *
   * SSR draws it from the `RAIL_PREF` cookie (platform/prefs.ts), and the inline script in
   * `app.html` overwrites `--rail-w` from localStorage — which is where the
   * width is actually authored, and which the server cannot read. A browser with
   * a stored width and no cookie (a fresh profile, or the pre-cookie migration)
   * used to paint the default and snap once this component mounted; now the
   * property is already right when the first pixel goes down and this only
   * adopts it.
   *
   * From here on the property is this component's: `setRail` writes it, so the
   * drag handle and the cookie and localStorage never disagree.
   */
  onMount(() => {
    const kept = Number(stored("local", RAIL_PREF));
    const own = Number.isFinite(kept) && kept > 0 ? kept : railWidth;
    if (own === null) {
      // No width of the reader's: the token's stands, and is not stored as
      // theirs. Its number (the handle's `aria-valuenow`) is read once the
      // page is idle: read here, the style read laid the page out in the
      // middle of hydration (32ms at 1x).
      return whenIdle(() => {
        railWidth ??= tokenWidth();
      });
    }
    setRail(own);
  });

  /** The rail: its own width and flex-basis are what a width changes. */
  let railBox = $state<HTMLElement | null>(null);

  /**
   * Show a width: written on the rail itself, as its own width and
   * flex-basis, which nothing inherits. `--rail-w` on the root is the first
   * paint's alone (app.html sets it before the body parses, and the rail's
   * `--sidebar-width` resolves through it until this writes over it): a
   * custom property on the root is inherited by the whole document, so
   * writing it again restyled every element on the page (a rail drag's
   * release on conversation-frames: 1,794 elements, 105ms at 4x).
   */
  function showRail(px: number) {
    railWidth = clampRail(px);
    if (railBox) {
      railBox.style.width = `${railWidth}px`;
      railBox.style.flexBasis = `${railWidth}px`;
    }
  }

  /**
   * Remember the width the reader settled on. Called once, when they let go.
   *
   * Separated from showing it because these writes are not cheap where it
   * matters: localStorage is synchronous, in WebKit a round trip to another
   * process, and the server's copy is a request. Doing them per
   * `pointermove` — 120 a second on an iPad — is what made dragging this
   * handle unusable on one, while staying fast enough on a desktop to hide.
   * The width is a preference; it is worth storing when it stops changing,
   * not while it is changing.
   */
  function rememberRail() {
    store("local", RAIL_PREF, String(railWidth));
    // +layout.server.ts renders the first paint at this width (prefs.ts).
    keepPrefs({ [RAIL_PREF]: String(railWidth) });
  }

  /** Both, for the callers that change the width one step at a time. */
  function setRail(px: number) {
    showRail(px);
    rememberRail();
  }

  /** The edge is being drawn: the page is covered by the resize cursor (ResizableCover). */
  let railDragged = $state(false);
  /** A pointer or a finger has the edge: no other takes it. */
  let railHeld = false;
  /**
   * Dragging the handle writes the width onto the rail itself, not through
   * `--rail-w`.
   *
   * `--rail-w` lives on the root so that the inline script in `app.html` can
   * set it before the body parses, and that is the right home for a value
   * settled once. It is the wrong one for a value changing every frame: a
   * custom property on the root is inherited by the whole document, so each
   * write invalidates every element's style, and the transcript's and the
   * panes' ResizeObservers all fire behind it. Measured on this page in
   * WebKit, per frame of a drag:
   *
   *   root `--rail-w`              682 ms   1050 ResizeObserver entries
   *   shell `--sidebar-width`      557 ms    960
   *   rail's own width              74 ms    733
   *
   * against 17 ms for a frame that forces layout and changes nothing. The
   * rail's width and flex-basis are the two things that actually have to
   * change, so they are set directly and the cascade is left out of it, on
   * every frame of the drag and on release (`showRail`).
   *
   * `railWidth` is NOT written while dragging: it is what `aria-valuenow`
   * says, and a state write a frame would render the slider for nothing. It
   * catches up on release.
   *
   * The edge is taken where it stands: `move` puts it `travel` px from
   * there, so it keeps its distance from the hand. Let go, the width is
   * kept if the hand moved; a press that moved nothing chose nothing.
   */
  function holdRail(): {
    move: (travel: number) => void;
    end: () => void;
  } | null {
    const rail = railBox;
    if (railHeld || !rail) {
      return null;
    }
    railHeld = true;
    const from = drawnWidth();
    // Coalesced to a frame: a 120 Hz pointer emitting two moves in one frame
    // would otherwise pay for the layout twice and show one of them.
    let frame = 0;
    let latest = from;
    let moved = false;
    const paint = () => {
      frame = 0;
      rail.style.width = `${latest}px`;
      rail.style.flexBasis = `${latest}px`;
      // The brand over the rail follows it, frame by frame.
      brand?.style.setProperty("--brand-rail", `${latest}px`);
    };
    return {
      move(travel) {
        // A browser sends a move of nothing as the button goes down.
        if (!moved && travel === 0) {
          return;
        }
        latest = clampRail(from + travel);
        moved = true;
        railDragged = true;
        frame ||= requestAnimationFrame(paint);
      },
      end() {
        railHeld = false;
        railDragged = false;
        cancelAnimationFrame(frame);
        if (moved) {
          setRail(latest);
          brand?.style.removeProperty("--brand-rail");
        }
      },
    };
  }

  function startDrag(event: PointerEvent & { currentTarget: HTMLElement }) {
    // The primary button alone drags. On Linux a secondary press opens the
    // context menu on its way down and its release never reaches the page.
    // A second finger is nobody's drag: the first keeps the edge.
    if (event.button !== 0 || !event.isPrimary) {
      return;
    }
    const held = holdRail();
    if (!held) {
      return;
    }
    const handle = event.currentTarget;
    const { pointerId, clientX } = event;
    handle.setPointerCapture(pointerId);
    const move = (e: PointerEvent) => {
      if (e.pointerId === pointerId) {
        held.move(e.clientX - clientX);
      }
    };
    const stop = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) {
        return;
      }
      held.end();
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("lostpointercapture", stop);
    };
    // The capture ends with the drag however it ends: a release, a cancel,
    // or the browser taking it back.
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", stop);
  }

  /** How far either side of the rail's edge a finger finds it: 44px across. */
  const RAIL_REACH = 22;
  /**
   * A finger beside the grip, within reach of the edge, takes it by moving
   * sideways. Read off the page (motion/side-drag) with nothing laid over
   * it: a tap there is the row's or the trailing button's under it, and an
   * up and down stroke scrolls what it is on.
   */
  const railReach: Attachment<HTMLElement> = (row) => {
    let held: ReturnType<typeof holdRail> = null;
    const unread = sideDrag(
      row,
      {
        land: (touch) =>
          !(railHeld || railHidden) &&
          railBox !== null &&
          // On the grip itself it is the grip's, from its first pixel.
          !(
            touch.target instanceof Element &&
            touch.target.closest("[data-rail-grip]")
          ) &&
          Math.abs(touch.clientX - railBox.getBoundingClientRect().right) <=
            RAIL_REACH,
        takes: () => true,
        take() {
          held = holdRail();
        },
        move: (travel) => held?.move(travel),
        release() {
          held?.end();
          held = null;
        },
      },
      { first: true }
    );
    return () => {
      unread();
      held?.end();
    };
  };

  /** A key steps the width, landing at once as every key's action does (motion/keyed). */
  function resizeKey(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    const step = event.shiftKey ? 32 : 8;
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
        next = drawnWidth() - step;
        break;
      case "ArrowRight":
        next = drawnWidth() + step;
        break;
      case "Home":
        next = RAIL_MIN;
        break;
      case "End":
        next = RAIL_MAX;
        break;
      default:
        return;
    }
    event.preventDefault();
    setRail(next);
  }

  /**
   * The sidebar put away on a desk, kept per browser and for the server's
   * first paint. Its one toggle (`rail-toggle`) stands in the shell's top
   * leading corner whether the sidebar stands or is away.
   */
  let railHidden = $state(untrack(() => initialRailHidden));
  /** The brand over the rail, whose width a drag of the rail moves (`--brand-rail`). */
  let brand = $state<HTMLElement | null>(null);
  /** The rail on its way out: drawn over the page, out of its layout, as it slides. */
  let railLeaving = $state(false);
  /** The page beside the rail: it slides as the rail does. */
  let mainBox = $state<HTMLElement | null>(null);
  /** The top bar, a reflow container: it makes the toggle's room (`reflowOn`). */
  let topBar = $state<HTMLElement | null>(null);
  /** The sidebar toggle's corner: its glyph and its glass turn on the slide's clock. */
  let railCorner = $state<HTMLElement | null>(null);
  /**
   * The bar's tab layer (followPanes) and its placing, done now: the tabs
   * stand over their groups by layout, so a rail slide places them at once
   * and slides their layer on the page's own move.
   */
  let tabLayer: { node: HTMLElement; place: () => void } | null = null;
  let railMoves: Animation[] = [];
  /** With less motion, a rail just shown fades in where it stands. */
  let railFades = $state(false);

  /**
   * Hides or shows the sidebar. The page is laid out at its new width once,
   * and then only transforms move: the rail slides between
   * `translateX(-100%)` and its place (mirrored right to left) and the page
   * slides from where it was drawn to its own place, on one curve both
   * ways, `--ease-drawer`: showing is an entrance, over `--duration-slow`;
   * hiding is the rail's exit, over the shorter `--duration-slow`
   * (DESIGN.md, The Fast Exit Rule). A press
   * mid-slide turns both back from where they are drawn, never from the
   * slide's start (The Interruptible Rule). The rail's width and the page's
   * place are never animated: each frame of that laid out the transcript
   * and the panes. With less motion the rail fades instead.
   *
   * The toggle never moves (macOS's sidebar toggle): the rail and the page
   * slide out from under it, its glass forms round it or fades away, and
   * its glyph's chevron turns to point out of the panel or back into it,
   * the two its own transitions, all on the slide's clock from the frame of
   * the press
   * (`railTurn`). The top bar makes room for it, or closes it, as a reflow
   * (`data-flip`). What is drawn is read before the press changes
   * anything, on the last frame's layout.
   */
  function toggleRail(): void {
    const rail = railBox;
    const main = mainBox;
    const hide = !railHidden;
    // The one start everything this press moves runs from: the frame the
    // press came in, so the first frame drawn after it already shows them
    // under way together, whatever that frame costs.
    const start = Number(document.timeline.currentTime);
    const rtl = main ? getComputedStyle(main).direction === "rtl" : false;
    // Where the rail and the page are drawn now, mid-slide or at rest; a
    // rail put away is not drawn at all.
    const railWas = drawnLeft(rail);
    const mainWas = drawnLeft(main);
    const tabCol =
      tabLayer?.node.querySelector<HTMLElement>('[data-slot="col"]');
    const tabsWas = drawnLeft(tabCol ?? null);
    for (const move of railMoves) {
      move.cancel();
    }
    railMoves = [];
    railHidden = hide;
    railFades = !(hide || motionOk.current);
    railLeaving = hide && motionOk.current && rail !== null && main !== null;
    // The page takes its new width in this one layout, before anything moves,
    // and the tabs over it their new places.
    flushSync();
    tabLayer?.place();
    store("local", RAIL_HIDDEN_PREF, hide ? "1" : "0");
    keepPrefs({ [RAIL_HIDDEN_PREF]: hide ? "1" : null });
    // Each slides from where it was drawn to where it now rests.
    const starts = {
      rail: offFrom(rail, railWas),
      main: offFrom(main, mainWas) ?? 0,
      tabs: offFrom(tabCol ?? null, tabsWas),
    };
    railTurn(hide, start);
    // The top bar makes or closes the toggle's room on the slide's clock.
    if (topBar && motionOk.current) {
      reflowOn(topBar, { start, ...railClock(hide) });
    }
    if (!(rail && main && motionOk.current)) {
      return;
    }
    railMoves = slideRail(rail, main, hide, rtl, starts, tabLayer?.node);
    // Out of the page's way once its own slide away has ended: a slide a
    // later press cancelled leaves that press's state as it set it.
    const [slide] = railMoves;
    const gone = () => {
      if (hide && railMoves[0] === slide) {
        railLeaving = false;
      }
    };
    slide?.finished.then(gone, gone);
    fromStart(railMoves, start);
  }

  /** Every run started at `start` on the document timeline: one clock. */
  const fromStart = (runs: Animation[], start: number) => {
    for (const run of runs) {
      run.startTime = start;
    }
  };

  /** Where an element's leading box edge is drawn, its slide included; null when it is not drawn. */
  const drawnLeft = (node: HTMLElement | null): number | null => {
    const rect = node?.getBoundingClientRect();
    return rect && rect.width > 0 ? rect.left : null;
  };

  /** How far from its place an element was drawn at `was` (`drawnLeft`), read where it now rests. */
  const offFrom = (node: HTMLElement | null, was: number | null) =>
    node && was !== null ? was - node.getBoundingClientRect().left : null;

  /**
   * The sidebar's slide, which the toggle's glyph and glass share: hiding
   * is its exit, showing its entrance (DESIGN.md, The Fast Exit Rule).
   */
  const railClock = (hide: boolean) =>
    hide
      ? {
          duration: dur("--duration-slow"),
          easing: ease("--ease-drawer"),
        }
      : { duration: dur("--duration-slow"), easing: ease("--ease-drawer") };

  /**
   * The toggle's chevron turning and its glass fading (the corner's own CSS
   * transitions, started by the press's new state) put on the slide's
   * clock: its start, its length and its curve. A turn turned back mid-way
   * would otherwise run back only as far as CSS shortens a reversed
   * transition.
   */
  function railTurn(hide: boolean, start: number): void {
    const runs = (railCorner?.getAnimations({ subtree: true }) ?? []).filter(
      (run) =>
        run instanceof CSSTransition &&
        (run.transitionProperty === "opacity" ||
          run.transitionProperty === "rotate")
    );
    const clock = railClock(hide);
    for (const run of runs) {
      run.effect?.updateTiming(clock);
    }
    fromStart(runs, start);
  }

  /**
   * The rail and the page slide from `starts` (px off their places, as
   * drawn when pressed; a rail that was not drawn starts put away) to their
   * places, the rail to its place or away.
   */
  function slideRail(
    rail: HTMLElement,
    main: HTMLElement,
    hide: boolean,
    rtl: boolean,
    starts: { main: number; rail: number | null; tabs: number | null },
    tabs: HTMLElement | undefined
  ): Animation[] {
    const timing = railClock(hide);
    const away = `translateX(${rtl ? 100 : -100}%)`;
    const railFrom =
      starts.rail === null ? away : `translateX(${starts.rail}px)`;
    const runs = [
      // CSS can't: it sets out from where it is drawn, a place read off the page, on the page's own clock.
      rail.animate(
        [{ transform: railFrom }, { transform: hide ? away : "none" }],
        timing
      ),
      // CSS can't: both its rests are `none`, so nothing changes for a transition to run on.
      main.animate(
        [{ transform: `translateX(${starts.main}px)` }, { transform: "none" }],
        timing
      ),
      // The tabs over the page ride its move from where they were drawn,
      // so they arrive with it.
      ...(tabs && starts.tabs !== null
        ? [
            // CSS can't: both its rests are `none`, so nothing changes for a transition to run on.
            tabs.animate(
              [
                { transform: `translateX(${starts.tabs}px)` },
                { transform: "none" },
              ],
              timing
            ),
          ]
        : []),
    ];
    for (const run of runs) {
      run.onfinish = () => run.cancel();
    }
    return runs;
  }

  /** The sheet is leaving for a navigation, which puts the focus where the page it arrives at wants it. */
  let railLeftByNavigation = false;
  // The sheet is a place you go through, not one you stay in. It leaves as
  // the navigation it started sets out, in the press's own task, so its
  // slide is under way before the page the navigation brings is built:
  // left as the navigation swapped the page (`onNavigate`), it waited on
  // all the navigation did first, the conversation's tab opened and laid
  // out, and set out 800ms after the click (a phone's sidebar press,
  // Chromium at 4x CPU).
  beforeNavigate(({ shallow, type, willUnload }) => {
    if (shallow || type === "leave" || willUnload) {
      return;
    }
    railLeftByNavigation = phoneRail.open;
    phoneRail.open = false;
  });
  // What the navigation brings is put in once the sheet's slide is the
  // compositor's: put in first, its work held the slide at its start.
  onNavigate(({ shallow }) => (shallow ? undefined : surfacesSent()));

  /**
   * The shell's shortcuts (core `SHELL_SHORTCUTS`), from the dashboard's own
   * keys or forwarded from an artifact's page (shell-shortcut.ts): whether
   * it acted. Each is a key, so a card it opens takes the focus with its
   * ring.
   */
  function act(name: ShellShortcut): boolean {
    barGlass.byPointer = false;
    switch (name) {
      case "new-session":
        openNewSession();
        return true;
      // ⌘K opens and closes Jump, from the composer or the search control he
      // is on, else in the screen's middle.
      case "jump":
        barGlass.toggle("jump", focusedOpener());
        return true;
      // Split the focused group, putting the conversation in front into the
      // new half. `mod+\` is the binding VS Code uses for exactly this, and
      // this is a straight copy of that model — borrowing the gesture's name
      // too costs nothing and saves the reader learning a second one.
      case "split-right":
      case "split-down": {
        const here = workspace.activeTab;
        if (!(onSession && here && workspace.openTabs.length >= 2)) {
          return false;
        }
        workspace.split(
          workspace.focusedLeafId,
          name === "split-down" ? "bottom" : "right",
          here
        );
        return true;
      }
      default:
        return false;
    }
  }
  $effect(() => shellShortcutsAre(act));

  /**
   * The conversation Command-F finds in: the one the keyboard is in (its
   * pane or its composer, `data-find-view`; Caw's panel too), else the
   * conversation that is the workspace's tab in front. Any other view (the
   * board, a project, a task, settings, an artifact) has none, and the
   * browser's own find takes the key.
   */
  function findView(): string | null {
    const at =
      document.activeElement instanceof HTMLElement
        ? document.activeElement.closest<HTMLElement>("[data-find-view]")
            ?.dataset.findView
        : undefined;
    if (at) {
      return at;
    }
    const front = workspace.activeSessionId;
    return onSession && front && composerBindings.has(front) ? front : null;
  }

  /**
   * Command-F opens find in a conversation (`findView`). Pressed while that
   * find stands open, it is the browser's own find, as in other apps. A
   * key: what it opens lands at once (motion/keyed). Never forwarded from an
   * artifact's page, whose own find it is.
   */
  function findKey(event: KeyboardEvent): boolean {
    if (
      !(event.metaKey || event.ctrlKey) ||
      event.shiftKey ||
      event.altKey ||
      event.key.toLowerCase() !== "f" ||
      event.defaultPrevented
    ) {
      return false;
    }
    const viewId = findView();
    if (!viewId) {
      return false;
    }
    const find = findIn(viewId);
    if (find.open) {
      return false;
    }
    event.preventDefault();
    landKey();
    find.show();
    return true;
  }

  /**
   * A shell combo (each one a ⌘ or Ctrl chord) is the shell's from anywhere,
   * a text field included, as an artifact's page leaves it (preview overlay/
   * page.ts): the field gets first claim, and one it handled
   * (`defaultPrevented`) stays its own. On Apple's systems ⌃ in a field is
   * the field's text key (`fieldKeeps`).
   */
  function shortcut(event: KeyboardEvent) {
    // Escape takes Full size back, where nothing nearer took the key (an
    // open menu or card, a field's own Escape).
    if (
      event.key === "Escape" &&
      full &&
      !event.defaultPrevented &&
      !fieldKeeps(event)
    ) {
      event.preventDefault();
      fullSize.exit();
      return;
    }
    if (findKey(event)) {
      return;
    }
    const name = shellShortcutOf(event);
    if (!name || event.defaultPrevented || fieldKeeps(event)) {
      return;
    }
    if (runShellShortcut(name)) {
      event.preventDefault();
    }
  }

  /**
   * Whether the workspace is in front: the board, a conversation's tab or a
   * project's (workspace/tabs.ts `tabOfPath`), read off the URL shown, as
   * the workspace moves between them shallowly. A route's own failure (a
   * project the hub would not read) is its error page, not the workspace.
   */
  const onSession = $derived(
    !(page.error && !page.error.region) &&
      tabOfPath((page.shallow?.url ?? page.url).pathname) !== undefined
  );
  const frontId = $derived(onSession ? workspace.activeSessionId : null);
  const frontHolds = sideData(() => frontId ?? "");
  /**
   * The pane of the conversation in front, while it has anything to show, as
   * it says it (SideSplit). On the server's paint, and until that pane is
   * live, as it will (side-state.svelte.ts `paneStandOf`): its toggle come in
   * after it moved Caw's face a toggle's width along the bar.
   */
  const paneInFront = $derived.by((): SideToggle | undefined => {
    if (!frontId) {
      return;
    }
    const said = sideToggles.get(frontId);
    if (said || !firstRender.held) {
      return said;
    }
    const tabs = sideTabsOf(frontHolds, false);
    const stand = paneStandOf(frontId, tabs, frontHolds.hasArtifacts);
    return tabs.length > 0
      ? {
          open: stand.open,
          sheet: true,
          toggle: () => keepPaneOpen(frontId, stand, !stand.open),
        }
      : undefined;
  });
  // "Spawn here" from anywhere in the app arrives as `?spawn=<machine>`;
  // consumed once and cleared, so a reload is not a second spawn.
  $effect(() => {
    const machineId = page.url.searchParams.get("spawn");
    if (!machineId) {
      return;
    }
    untrack(() => {
      newSession({
        machineId,
        cwd: page.url.searchParams.get("cwd") ?? undefined,
      });
      const url = new URL(page.url.href);
      url.searchParams.delete("spawn");
      url.searchParams.delete("cwd");
      // The dialog has the focus by now: a navigation hands it to <body>
      // unless told to leave it alone (SvelteKit 3's `reset: false`, which
      // leaves the scroll where it is too).
      detach(goto(url, { replace: true, reset: false }), "goto");
    });
  });
  /**
   * The session surface (board, groups, panes) is mounted the first time a
   * `/session` page shows and never again after that: under another spoke it
   * is parked, still laid out but hidden and inert, so coming back finds
   * every transcript scrolled and every disclosure open as it was left.
   */
  /**
   * Full size (workspace/full-size.svelte.ts): the project in front fills
   * the window, the rail and the bar put away. It ends by itself once no
   * project is in front.
   */
  const full = $derived(
    fullSize.on && onSession && projectOfTab(workspace.activeTab) !== null
  );
  $effect(() => {
    if (fullSize.on && !full) {
      untrack(() => fullSize.exit());
    }
  });
  /**
   * The page the rail and the bar leave room for glides to where it stands
   * now, from where it stood: its box is read before the change is drawn
   * and after, and the page travels the difference on the drawer curve
   * over --duration-slow (motion/route's page travel). It is one object on both
   * sides (DESIGN.md, The One Object Rule); the rail and the bar fade as
   * they go and come. With less motion, the page only fades (`pageFades`,
   * until its fade has run).
   */
  let content = $state<HTMLElement | null>(null);
  let pageFades = $state(false);
  let fullFrom: DOMRect | null = null;
  $effect.pre(() => {
    // biome-ignore lint/complexity/noVoid: read-only dependency
    void full;
    fullFrom = untrack(() => content?.getBoundingClientRect() ?? null);
  });
  $effect(() => {
    // biome-ignore lint/complexity/noVoid: read-only dependency
    void full;
    const from = fullFrom;
    const node = untrack(() => content);
    if (!(from && node)) {
      return;
    }
    if (!motionOk.current) {
      pageFades = true;
      return;
    }
    const to = node.getBoundingClientRect();
    if (from.left !== to.left || from.top !== to.top) {
      // CSS can't: it sets out from the box it had before the change, read off the page.
      const run = node.animate(
        [
          {
            transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)`,
          },
          { transform: "none" },
        ],
        {
          duration: dur("--duration-slow"),
          easing: ease("--ease-drawer"),
        }
      );
      run.onfinish = () => run.cancel();
    }
  });
  let surfaceMounted = $state(untrack(() => onSession));
  $effect(() => {
    if (onSession) {
      surfaceMounted = true;
    }
  });

  /**
   * Parking the surface moves it the way the route moves (motion/route): out
   * with the page it leaves with, back in with the page it arrives with, on
   * the plan `onNavigate` wrote. Input leaves it at once; it is hidden only
   * once it has travelled out (`parked`), and shown before it travels back.
   * Turned back while it comes in, it leaves from where it is drawn
   * (design.css `travels`). Parked, it stands in its own place: left off it,
   * it would reach past the page's foot and give the page in front a scroll
   * of its own. With less motion it only fades, over --duration-fast. Its first showing is the
   * page's own (`pageIn`).
   */
  let surface = $state.raw<{
    arriving?: { at: string; fade: number; over: string };
    leaving?: { at: string; fade: number; over: string };
    parked: boolean;
  }>({ parked: false });
  let surfaceSeen = untrack(() => onSession);
  $effect.pre(() => {
    const showing = onSession;
    untrack(() => {
      if (showing === surfaceSeen) {
        return;
      }
      surfaceSeen = showing;
      if (!surfaceMounted) {
        return;
      }
      const { enter, leave, over } = route.travel;
      const { x, y, opacity } = showing ? enter : leave;
      const end = motionOk.current
        ? { at: `${x}% ${y}%`, fade: opacity, over: `var(${over})` }
        : { at: "none", fade: 0, over: "var(--duration-fast)" };
      surface = {
        ...(showing
          ? { arriving: end }
          : { arriving: surface.arriving, leaving: end }),
        parked: false,
      };
    });
  });
  let surfaceBox = $state<HTMLElement>();
  /**
   * The surface's travel has run, been cut short or never started: arrived,
   * it stands; gone, it is parked. Read off the run (`styleRan`): an
   * `animationend` that never came would leave it over the page in front.
   */
  $effect(() => {
    const travel = surface;
    if (!(surfaceBox && (travel.arriving || travel.leaving))) {
      return;
    }
    styleRan(surfaceBox).then(() => {
      if (surface === travel) {
        surface = { parked: travel.leaving !== undefined };
      }
    });
  });
  /** What a page swap is keyed on: every conversation and all of Configure are one page each here. */
  const pageKey = $derived.by(() => {
    const path = page.url.pathname;
    if (onSession) {
      return "session";
    }
    return path.startsWith("/config") ? "config" : path;
  });

  /* ── The tabs, in the bar ──────────────────────────────────────────
     A workspace that is one group has one strip, and the bar is where it
     goes: the crumb it replaces said "Fleet" on every conversation, which
     told the reader nothing the rail did not. A split keeps a strip per
     group, on the group; a phone keeps its own row too, since the bar there
     is the burger's. The same width line the session layout draws — and, on
     the server, the same cookie — so the bar and the groups agree on who
     draws the tabs before anything is painted. */
  // The first render on both sides draws the tree the server drew
  // (workspace.svelte.ts, Persistence): hydration keeps every tab it drew,
  // the URL's conversation among them (the server placed it in the
  // cookie's tree), so a menu opened on that tab before hydration stays
  // with it. The URL is the address, and the browser follows it before
  // anything is drawn, as the server did; unless the server landed the
  // board's address on what a desk puts in front, whose address the
  // workspace writes in its place.
  const landed = workspace.serve(
    page.data.workspace ?? null,
    page.data.resolved ?? [],
    page.data.landed ?? []
  );
  if (browser && !landed) {
    workspace.followUrl(location.href);
  }
  // Once the first paint is up, the page's own answers: the tree
  // localStorage keeps and the media queries (first-render.svelte.ts). In
  // a task after the frame, so the strip has had its first frame and moves
  // to the tree as it does for any change; at once in a hidden page, which
  // draws no frame.
  onMount(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      firstRender.release();
      workspace.restore();
      sendKept();
    };
    if (document.hidden) {
      release();
      return;
    }
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(release);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  });
  /** Under the app's narrow line; null while the server's paint stands (screen-line.svelte.ts). */
  const narrow = $derived(screenLine.narrow);

  /* ── One rail ────────────────────────────────────────────────────────
     The server cannot know the width, so it always draws the rail and the
     styles hide it under the drawer's line: a wide screen's first paint is
     the rail, a phone's is without it, and neither waits for a script. In
     the browser only the rail that is shown is mounted: the wide screen's
     at the drawer's line and over, the drawer's under it, and neither is
     hydrated, measured or animated while it is not drawn (the drawer's,
     kept in its closed sheet once opened, is skipped there). A rail that was
     left mounted and hidden opened every tree the drawer opened, with no
     layout to open it in. What a rail shows is kept outside it (which trees
     are open, the row in front, the dialog it starts a session in), and the
     wide screen's scroll is kept here, so crossing the line either way
     brings it back as it was left.

     The one part the first client render draws other than the server did,
     on purpose: under the drawer's line the server's rail (hidden there by
     its `hidden desk:flex`) is dropped as the page hydrates, through
     Svelte's block repair, rather than hydrated for a frame. It is stored
     nowhere, so nothing the reader kept is lost, and it is never seen. */
  /** The wide screen's rail is drawn (true), the drawer's (false), or both stand to the stylesheet (null, the server's paint). */
  const railed = $derived(
    screenLine.drawer === null ? null : !screenLine.drawer
  );
  /**
   * The wide rail's root (DeskRail) is live where the window is at the
   * drawer's line or over, asked of the window itself from the page's first
   * render: taken in the page's own hydration while the first paint still
   * holds (so its lists draw the server's answers and its nodes are kept),
   * and never on a phone, whose page drops the server's copy once it has
   * asked its line.
   */
  const DESK_RAIL = "desk-rail";
  const drawerNow = new MediaQuery(DRAWER_QUERY);
  const deskRailShown = $derived(browser && !drawerNow.current);
  const deskRailProps = {
    get narrow() {
      return narrow;
    },
    scroller: (node: HTMLElement) => keepScroll(node),
  };
  $effect(() => {
    if (railed === false) {
      claimServed(DESK_RAIL)?.remove();
    }
  });

  /**
   * The drawer's rail is kept, under the drawer's line: closed, it stands
   * skipped and held still in its kept sheet (Sheet.Content `keep`), so an
   * open only shows it. Built again at every open, every project, session
   * and tree mark in it was made in the tap's own frame, and the sheet began
   * to move only once that was done (on 29 open tabs at 4x CPU in Chromium,
   * an 871ms task, 208ms kept). Over the line it goes, as the wide rail
   * comes, and is built again under it.
   *
   * It is built before its first open, once the page is idle, a part and a
   * few rows a slice (IdleBuild; rail-build's stages), so the first tap
   * only shows it as every later one does. Built in the first tap, the tap
   * waited on it: on 29 open tabs at 4x CPU in Chromium the sheet began to
   * move 1,076ms after the first tap and 457ms after a later one; built
   * ahead, 577ms and 486ms (sidebar-lab sheet, median of 5 loads). Opened
   * before it is whole, what is left is built in the tap. Closed, its lists
   * stand as they were (Sidebar `held`, rail-build `railHeld`) and are read
   * again as it opens.
   */
  const railBuild = new IdleBuild(RAIL_STAGES);
  /** The phone's sheet, kept: its own element. */
  let railSheet = $state<HTMLElement | null>(null);

  /**
   * The sheet's first control takes the focus as it opens, the one the
   * kit's focus scope gives it (bits-ui FocusScope: tabbable's first, the
   * brand link), found by walking its controls in document order to the
   * first one drawn. tabbable read every element of the rail first, its
   * style and its boxes, about 1,800 at 29 tabs, in the frame that draws
   * the sheet's first step: 31ms at 4x CPU in Chromium at the first open
   * (sidebar-lab cprof, one tab). It is walked once the sheet's first frame
   * has painted, so a focus ring or a control's focus style never holds
   * that frame back.
   *
   * Under a finger it passes over the fields that raise a keyboard (the
   * rail's search): a navigation sheet that opened with the keyboard up
   * covered half of what it had opened to show (the owner's recording, the
   * sheet open with the keyboard up at its first frame). A keyboard at a
   * desk still lands on the first control, whatever it is.
   *
   * A sheet a finger is drawing out takes it once it stands (`onstood`):
   * let go shut, it never had the focus, nor put away a keyboard under it.
   */
  const coarseQuery = new MediaQuery("(pointer: coarse)");
  function focusRailFirst(): void {
    afterPaint(() => {
      const sheet = railSheet;
      if (!sheet || sheet.contains(document.activeElement)) {
        return;
      }
      if (inHand(sheet)) {
        return;
      }
      for (const control of sheet.querySelectorAll<HTMLElement>(
        "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex], [contenteditable]"
      )) {
        if (
          control.tabIndex >= 0 &&
          !(coarseQuery.current && raisesKeyboard(control)) &&
          !control.closest("[inert]") &&
          control.checkVisibility({ visibilityProperty: true })
        ) {
          control.focus({ preventScroll: true });
          return;
        }
      }
      sheet.focus({ preventScroll: true });
    });
  }
  /** A finger on the screen's edge may be about to draw the sheet out. */
  let railWarm = $state(false);
  /** A finger from the screen's left edge draws the sheet out (edge-pull). */
  $effect(() => {
    if (railed !== false) {
      return;
    }
    return pullsOut({
      open: () => {
        phoneRail.open = true;
      },
      sheet: () => railSheet,
      warm: (on) => {
        railWarm = on;
      },
    });
  });
  $effect(() => {
    if (railed !== false) {
      railBuild.reset();
    } else if (phoneRail.open || railWarm) {
      railBuild.finish();
    } else {
      railBuild.start();
    }
  });

  /**
   * The sheet's own open state, published for the clocks under it: an elapsed
   * label nobody can see does not tick or morph (motion/clock). It is the state
   * the `Sheet.Root` below already binds, read by the clocks rather than kept
   * twice.
   */
  $effect(() => {
    navSheet.open = phoneRail.open && railed === false;
  });

  /** Where each of the rail's scroll boxes stood, by name ("" its own). */
  const railScroll = new Map<string, number>();
  const nameOf = (box: HTMLElement) => box.dataset.keepScroll ?? "";
  /** Puts the wide screen's rail back where it was scrolled to, and keeps up with it. */
  const keepScroll: Attachment<HTMLElement> = (node) => {
    // Only a box that was scrolled before: a box mounting fresh stands at
    // its top already, and a scroll written as the page hydrated laid the
    // page out under the hydration (8 ms of it).
    for (const box of [
      node,
      ...node.querySelectorAll<HTMLElement>("[data-keep-scroll]"),
    ]) {
      const kept = railScroll.get(nameOf(box));
      if (kept) {
        box.scrollTop = kept;
      }
    }
    // Scrolls do not bubble; they are heard on their way down.
    const heard = ({ target }: Event) => {
      if (!(target instanceof HTMLElement)) {
        return;
      }
      const box = target;
      if (box === node || box.dataset.keepScroll !== undefined) {
        railScroll.set(nameOf(box), box.scrollTop);
      }
    };
    const options = { capture: true, passive: true } as const;
    node.addEventListener("scroll", heard, options);
    return () => node.removeEventListener("scroll", heard, options);
  };

  /** The groups whose tabs the bar carries, once the session has shown, on any route: those along the workspace's top edge. */
  const barLeaves = $derived(
    surfaceMounted && narrow !== true ? gridView.tops : []
  );
  /** Groups to tell apart: the focus rail marks one of two or more. */
  const groupsApart = $derived(barLeaves.length >= 2);
  /** Whether the bar shows them: on a session page. */
  const hosting = $derived(onSession && barLeaves.length > 0);
  /**
   * The route's own failure, the one its +error page shows. `page.error`
   * also carries an error one part of the page held in its boundary
   * (SvelteKit 3 sets it from every boundary's catch), and that one changes
   * nothing outside its part (region-held.ts).
   */
  const routeError = $derived(
    page.error && !page.error.region ? page.error : null
  );
  // A row or card dragged inside the page never types into a field, and a
  // file let go off a composer never opens in the tab (internal-drag.ts).
  onMount(guardDrops);
  // A conversation a finger or the pointer lands on the link to is read as
  // it lands, a tap's length before its click opens it (read-ahead.ts).
  onMount(() => readAtLanding(document));

  /* ── The bar's slot ──────────────────────────────────────────────────
     The hosted tabs, a page's strip, the crumb and Configure's back link
     take turns in one slot. The one leaving is lifted out of the row where
     it stands and fades over --duration-fast; the one arriving rises 8px as
     it fades in over the same length, and a hosted strip comes down 8px
     from the bar's edge instead. With less motion, only the fades run.
     The session's strip is the session surface's, so like the surface it
     is kept once it has been drawn: under another spoke it is lifted out
     of the row and hidden, not unmounted, and comes back as it was left.
     A page's strip has a place kept the same way, which holds whatever
     the page in front hands it. */
  const riseIn = (node: HTMLElement) =>
    turns(node, {
      over: "--duration-fast",
      translate: "0 var(--spacing-rise)",
    });

  /**
   * Each column of the bar stands exactly over its group: its left edge and
   * width are the group's (the width held to what the bar's own controls
   * leave). They are read off the groups themselves, in the frame a size
   * observer reports a change, so whatever moves a group (a split opening, a
   * divider dragged, the window) moves its column with it, and nothing here
   * knows a size.
   *
   * It cannot loop. What it observes is the strip's box and the groups'
   * boxes; what it writes is the columns' custom properties, and a column is
   * not observed and cannot change the box of either: the strip is
   * layout-contained (`.slot-tabs`), so nothing in it reaches its own size
   * or its surroundings, and the groups are not inside the bar. A column
   * whose reading has not changed is not written at all.
   */
  /**
   * An element's left edge in the page's layout: its offsets summed up its
   * offset parents, each parent's border included. Transforms are not in it,
   * so a surface sliding in (a route's page-in) is placed where it lands, not
   * where the slide has it in the frame the column happens to be measured.
   */
  const layoutLeft = (node: HTMLElement): number => {
    let left = 0;
    for (
      let at: HTMLElement | null = node;
      at;
      at = at.offsetParent instanceof HTMLElement ? at.offsetParent : null
    ) {
      left += at.offsetLeft + (at === node ? 0 : at.clientLeft);
    }
    return left;
  };

  /** A column, its start and width, where its group's side pane starts in it (none while it is shut), and where its focus rail does. */
  type Place = [HTMLElement, string, string, string | null, string];

  const followPanes: Attachment<HTMLElement> = (slot) => {
    const written = new WeakMap<HTMLElement, string>();
    /** The side panes observed, each from the measure that first finds it. */
    const watched = new WeakSet<HTMLElement>();
    /**
     * Where `group`'s own side pane starts in its column (whose start is
     * `columnLeft`), its divider's edge, while it stands beside the conversation;
     * null while it is shut. No tab opens into a pane that is not its
     * conversation's, so the bar's seam runs whole from there (`side-seam`).
     * Its side pane is observed from the reading that first finds it, so a
     * drag of its divider places the seam again.
     */
    const sideStart = (
      group: HTMLElement,
      columnLeft: number
    ): string | null => {
      const divider = group.querySelector<HTMLElement>("[data-side-divider]");
      const side = divider?.nextElementSibling;
      if (!(divider && side instanceof HTMLElement)) {
        return null;
      }
      if (!watched.has(side)) {
        watched.add(side);
        sizes.observe(side);
      }
      return divider.hasAttribute("data-hidden") || !divider.offsetParent
        ? null
        : `${Math.max(0, layoutLeft(divider) - columnLeft)}px`;
    };
    /** Where each column goes, read off the groups as they are laid out. */
    const measure = (): Place[] => {
      const areaLeft = layoutLeft(slot);
      const areaRight = areaLeft + slot.offsetWidth;
      const places: Place[] = [];
      for (const col of slot.querySelectorAll<HTMLElement>(
        ':scope > [data-slot="col"]'
      )) {
        const group = col.dataset.col && gridView.boxOf(col.dataset.col);
        if (!group) {
          continue;
        }
        // Its group's box, cut to the slot at both ends: the first
        // column starts past what leads the bar (Show sidebar). A group at
        // the page's leading edge starts its column on the page's own
        // hairline, so the first tab's side runs on down that line.
        const groupLeft = layoutLeft(group);
        const pane = content;
        const paneLeft = pane ? layoutLeft(pane) : groupLeft;
        const atEdge =
          pane !== null &&
          Math.abs(groupLeft - (paneLeft + pane.clientLeft)) < 0.5;
        const left = Math.max(atEdge ? paneLeft : groupLeft, areaLeft);
        const right = Math.min(groupLeft + group.offsetWidth, areaRight);
        places.push([
          col,
          `${left - areaLeft}px`,
          `${Math.max(0, right - left)}px`,
          sideStart(group, left),
          // A column on the page's hairline starts before its group: its
          // rail still stands on the group's edge, where the group's own runs on.
          `${Math.max(0, groupLeft - left)}px`,
        ]);
      }
      return places;
    };
    const write = (places: Place[]) => {
      for (const [col, x, w, sideAt, railAt] of places) {
        const now = `${x} ${w} ${sideAt} ${railAt}`;
        if (written.get(col) === now) {
          continue;
        }
        written.set(col, now);
        // The box's own start and width, not custom properties: one of
        // those, inherited by every tab in the column, restyled them all
        // when it changed (a rail drag on nightly 7148, 151 elements a
        // frame, laid out again under the swipe's read).
        col.style.insetInlineStart = x;
        col.style.width = w;
        const seam = col.querySelector<HTMLElement>(
          ':scope > [data-slot="side-seam"]'
        );
        if (seam) {
          seam.hidden = sideAt === null;
          seam.style.insetInlineStart = sideAt ?? "";
        }
        const rail = col.querySelector<HTMLElement>(
          ':scope > [data-slot="focus-rail"]'
        );
        if (rail) {
          rail.style.insetInlineStart = railAt;
        }
      }
    };
    const place = () => write(measure());
    // Placed by the effect below as the groups stand; a change is measured
    // and written inside the delivery, on the layout the frame has just done
    // (frameObserver `inside`), so the columns are drawn where the groups
    // stand in the same frame. Measured in the next frame's callbacks, it
    // laid the page out there on every frame of a rail drag, under the other
    // callbacks' writes; written there, the tabs trailed the divider a frame.
    const sizes = frameObserver(null, {
      inside: () => {
        const places = measure();
        return () => write(places);
      },
    });
    sizes.observe(slot);
    tabLayer = { node: slot, place };
    // A column that comes or goes is a group that does: watch the groups the
    // columns stand over, each from the moment its box mounts (`boxOf` is
    // state, so a group that mounts after its column runs this again).
    $effect(() => {
      const groups = barLeaves.flatMap((leaf) => gridView.boxOf(leaf.id) ?? []);
      // Each group observed reports its size in the next delivery, where
      // the columns are measured and written on the layout that frame has
      // done: measured here, as the effect ran, it
      // laid out the page the hydration was still building (4% of a session
      // page's hydration task).
      for (const group of groups) {
        sizes.observe(group);
      }
      sizes.readNext();
      return () => {
        for (const group of groups) {
          sizes.unobserve(group);
        }
      };
    });
    return () => {
      sizes.disconnect();
      if (tabLayer?.node === slot) {
        tabLayer = null;
      }
    };
  };

  /* ── The phone's one row ─────────────────────────────────────────────
     Under the drawer's line the bar is one row: the sidebar toggle (on a
     phone with tabs in front, floating under the row instead: RailFloat),
     then the tabs, then Caw's head (NeedsCaw). Search and Machines are in the
     sidebar, and there is no title: the tabs say where you are. With a
     conversation in front the group's own tab strip is that row, and the
     bar floats over its two ends (the strip leaves them room); anywhere
     else the bar is the row, with the page's name where tabs would be.
     While the server's paint stands (`railed` null), a tab the server put
     in front itself (`landed`, the desk's landing) is in front on the wide
     side alone: under the drawer's line the stylesheet shows the board
     over it (SessionSurface `narrowOnBoard`), and the bar is the board's
     row, the board padded under it from the first paint. */
  const floating = $derived(
    railed !== true &&
      onSession &&
      workspace.activeTab !== null &&
      !(
        railed === null &&
        untrack(() => page.data.landed ?? []).includes(workspace.activeTab)
      )
  );
  /**
   * The bar floats over the page (DESIGN.md, The Title Bars Follow Liquid
   * Glass Rule: "content runs to the top edge and the scroll edge effect
   * blurs it under the controls"): wherever it hosts no conversation's
   * tabs and floats over none of theirs, the page runs to the content's top
   * beneath it, its scroller padding its top by the bar's height. Hosting
   * the tabs on a desk it is their shelf, the chosen tab at the pane's
   * ground (fluid-tabs strips.ts).
   */
  const under = $derived(!(full || floating || hosting));
  /**
   * While the server's paint stands (`narrow` null), whether the bar floats
   * over the page on each side (the `under:` variant): the wide screen's
   * where it hosts no tabs, the drawer's where no conversation's row stands
   * under it, and a touch screen held upright, which hosts none.
   */
  const underSides = $derived(
    narrow === null
      ? {
          wide: !(full || hosting),
          drawer: !(full || floating),
          upright: !full,
        }
      : null
  );
  /* While the shell stands, the document scrolls nothing of its own
     (design.css `html[data-shell]`). */
  onMount(() => hold("root", "data-shell", "standing"));
  /* What the bar is, floating or hosting the tabs, said on the root for the
     screen's top edge (ScreenEdges, page-marks). */
  $effect(() => {
    const releases = [
      floating && hold("root", "data-bar", "floating"),
      hosting && hold("root", "data-bar", "hosting"),
    ];
    return () => {
      for (const release of releases) {
        if (release) {
          release();
        }
      }
    };
  });

  /* The home's Check machines opens the machines where a phone keeps them:
     the sidebar. */
  $effect(() => {
    if (railed === false && barGlass.open === "machines") {
      untrack(() => {
        barGlass.shut();
        railMachines = true;
        phoneRail.open = true;
      });
    }
  });

  /**
   * Add machine's window, opened from the machines in the phone's sheet (a
   * way in, an install's row): the sheet goes as its drawer rises, and the
   * window gives the focus back to what invoked the sheet, the burger.
   */
  $effect(() => {
    if (!connect.open) {
      return;
    }
    untrack(() => {
      if (phoneRail.open && railed === false) {
        if (connect.anchor?.closest("[data-rail-sheet]")) {
          connect.anchor = phoneRail.invoker;
        }
        phoneRail.open = false;
      }
    });
  });

  /** The parked start the form shows: it opens on what that was started with. */
  const left = $derived(parkedStart(spawning.shown));
  const opensOn = $derived.by(() => {
    if (left) {
      return { continueFrom: left.continueFrom, prefill: left.prefill };
    }
    return continuing.source
      ? { continueFrom: continuing.source }
      : { prefill: spawning.prefill };
  });

  /**
   * The New Session form, opened from the phone's sheet (its header's Start
   * session, the Working list's empty state, a project's +): the sheet goes
   * as the form's sheet rises, as it does for Add machine, so one modal
   * stands at a time, and the form gives the focus back to the burger.
   */
  $effect(() => {
    if (!(spawning.open || continuing.source !== null)) {
      return;
    }
    // biome-ignore lint/complexity/noVoid: read-only dependency, a reopen while open
    void spawning.opening;
    untrack(() => {
      if (phoneRail.open && railed === false) {
        if (!spawning.anchor || spawning.anchor.closest("[data-rail-sheet]")) {
          spawning.anchor = phoneRail.invoker;
        }
        phoneRail.open = false;
      }
    });
  });

  /**
   * What the bar names: the page's own name where it has one (a
   * conversation's title, a project's name), else its section.
   */
  /** The Configure section the page is in, named in a phone's bar beside Back. */
  const configSection = $derived(
    SECTIONS.find((one) => one.slug === page.url.pathname.split("/")[2])
      ?.label ?? null
  );
  /**
   * The bar's name for each section of the app: every route under the
   * app's layout, by its path's first segment (SvelteKit's route ids,
   * `$app/types`), so a route added without a name is a type error here;
   * and the benches that draw the Shell under their own paths.
   */
  const CRUMBS: Record<
    AppSection | "motion" | "dev",
    (id: string | undefined) => string
  > = {
    session: (id) => sessionLabel(id),
    project: (id) =>
      id === "new"
        ? "New project"
        : ((id ? projectsStore.project(id)?.name : undefined) ?? "Project"),
    // Configure's rail names Configure and the section chosen in it: the
    // bar repeats neither (DESIGN.md, The Title Bars Follow Liquid Glass
    // Rule); on a phone, where the rail is a page of its own, the bar
    // leads Back to it with the section's name (configSection).
    config: () => "",
    usage: () => "Usage",
    // The MCP server sign-in's return (its page: "Finishing sign-in").
    oauth: () => "MCP sign-in",
    // A path nothing answers is the route's error, named above.
    "[...missing]": () => "Not found",
    // The motion benches (`vite dev` and the probe kit's bench build), and
    // the dev benches in the shell.
    motion: benchCrumb,
    dev: benchCrumb,
  };
  /** Whether the bar has a name for `section`. */
  const named = (section: string): section is keyof typeof CRUMBS =>
    Object.hasOwn(CRUMBS, section);
  /** A bench's name: Command-line tools' stands for Configure, whose bar names nothing; Helpers & step lists' for Configure or the fleet board. */
  function benchCrumb(id: string | undefined): string {
    if (id === "own-tools") {
      return page.url.searchParams.get("place") === "settings" ? "" : "Fleet";
    }
    return id === "tool-updates" ? "" : "Bench";
  }
  const crumb = $derived.by(() => {
    // A path nothing answers is not a section: the bar says what happened.
    if (routeError) {
      return page.status === 404 ? "Not found" : "Error";
    }
    // The URL shown: a shallow move between conversations (workspace
    // `project`) leaves `page.url` where the route was entered.
    const [section = "", id] = (page.shallow?.url ?? page.url).pathname
      .split("/")
      .filter(Boolean)
      .map(decodeURIComponent);
    // A path no section answers names nothing rather than guess.
    return named(section) ? CRUMBS[section](id) : "";
  });
</script>

<svelte:window onkeydown={shortcut} />

<a
  data-slot="skip"
  class={buttonVariants({
    variant: "neutral",
    class:
      "sr-only z-(--layer-skip) focus:not-sr-only focus:absolute focus:start-inset focus:top-inset",
  })}
  href="#main-content">Skip to content</a
>

<!-- `--rail-w` is set before the body parses (app.html) from the same key this
     component writes; the server's cookie width is the fallback under it, and
     the `c-sidebar-w` token under that when the reader has none. SSR
     therefore emits no committed width of its own, and there is nothing to
     snap away from on hydration. -->
<!-- The tooltip provider and the lightbox, shared with an artifact's own tab. -->
<!-- The page's name in the bar. Padding, not margin: the crumb leaving is
     pinned where its border box stands (crossOut), and a margin would carry
     it along. A long name (a session's, a project's) ends in an ellipsis and
     keeps clear of the cluster beside it: the bar's own gap plus
     12px of margin, outside the box its text is clipped to,
     past the 16px a name needs from a control. `side` stands it on one side
     of a line only, while the server's paint stands for both. -->
{#snippet crumbName(side?: string)}
  <!-- Over a desk's rail the brand stands absolute across the rail's
       stretch of the bar (`brand`), so the crumb starts past it, at the
       rail's edge and the page's own inset after it (`data-over-rail`). -->
  <span
    data-slot="crumb"
    data-led={railed !== false || undefined}
    data-over-rail={(railed !== false && !railHidden) || undefined}
    class={[
      "min-w-0 truncate ps-inset data-led:ps-inside desk:data-over-rail:ps-crumb-in me-items max-desk:ps-0 coarse:portrait:ps-0",
      side,
    ]}
    in:riseIn
    out:crossOut
  >
    <MorphText text={crumb} />
  </span>
{/snippet}

<Overlays>
  <!-- A fixed box as tall as the window (`100dvh`), with no script in its
       place or size: a software keyboard is the platform's to make room
       for. Where the viewport takes `interactive-widget=resizes-content`
       (app.html) the keyboard shrinks the layout viewport and `100dvh` with
       it, so the composer rides up with the keyboard as it moves; on an
       iPhone or iPad (`resizes-visual` there) the keyboard covers the screen's foot:
       the boxes on its foot holding the focused field rise by what it
       covers, measured against this box's foot as the keyboard starts and
       eased on its curve, and those that ride it by themselves take the
       focus with no pan of Safari's (`keyboardRoom`,
       platform/keyboard.svelte.ts), so this box never moves. Its own size
       or place written from `visualViewport` stood the app shifted down,
       black above it, once the keyboard had gone (the owner's recording,
       2026-12-11: Safari's pan, reverting, ran under it). Out of
       the page's flow, it never makes the page taller than the window, so
       no scroll is left once a keyboard goes. While an iPhone's Home Screen
       app launches, iOS has not sized the window yet and the page says its
       height (app.html, `cawco-launch`). As wide as the window, it is
       the `shell` container the bar takes its form from (its
       `@max-desk/shell`): the bar beside a docked rail is narrower than
       the window, so it could not be. `data-first-paint` while it still
       draws the server's answers (first-render.svelte.ts), until the
       release a frame after mount; `data-first-render` from that release
       on, the page drawing its own answers (what the probe kit's page-ready
       waits for). -->
  <div
    data-slot="app-shell"
    data-first-paint={firstRender.held || undefined}
    data-first-render={!firstRender.held || undefined}
    data-under={(!underSides && under) || undefined}
    data-under-wide={underSides?.wide || undefined}
    data-under-drawer={underSides?.drawer || undefined}
    data-under-upright={underSides?.upright || undefined}
    {@attach keyboardRoom}
    class="@container/shell fixed inset-x-0 top-0 flex flex-col h-dvh ground-here overflow-hidden fold-flat under:head-fade-scope"
  >
    <!-- The bar: the comp's height (`--spacing-top-bar`, so what floats under
         it lands under it); hosted tabs stand on its floor. The
         right inset is the content's right pad, so the cluster's edge
         stands over the page's; the left inset is the crumb's own, so the
         slot starts at the bar's edge whether it holds the crumb or the
         tabs. Under the narrow query (NARROW_QUERY) its first paint is the
         narrow bar already, its inset and ground. On the phone's one row
         (44px, the compact bar's) the toggle's glyph and the trailing items each
         stand c-bar-phone-edge in from the screen's edge, inside a
         landscape notch's inset: the toggle's touch area starts at the
         screen's edge and pads its glyph in, so the row's leading pad is
         only the notch's; its trailing pad is the margin and the notch,
         and Caw's touch area reaches back across it to the screen's edge
         (each draws its focus ring inside its box, so neither ring runs
         past the screen); with a conversation in front the bar
         floats over the group's own tab row and takes only its two
         controls' touches. Hosting the tabs, the bar stands at the pane's
         frame, a step below the pane as the sidebar is (`PANE_FRAME_LEVEL`),
         and is the shelf they stand on, its ground a step below that: an
         unchosen tab on the frame's ground and the chosen tab in the
         transcript's own (fluid-tabs strips), so it reads as the page it
         opens. The hairline sits in the
         bar's bottom pixel, where the sheet ends and covers it. The shelf
         is the wide bar's alone (`desk:` with `not-coarse:` or
         `not-portrait:`); anywhere else the bar draws no ground of its
         own, no fill and no hairline (DESIGN.md, No bar ground): the
         field it stands on is its ground. Hosting them on a desk, its
         trailing glass stands in from the edge of the screen as far as
         the body of the first tab stands in from its pane: the flare of
         a tab (`--radius-sm` at a desk; fluid-tabs Tabs.svelte), its foot running out to the edge as the
         join of the glass does, so the shelf holds one inset at both
         ends. -->
    <header
      data-chrome
      data-slot="top-bar"
      data-full={full || undefined}
      data-peek-beside={peekBeside() || undefined}
      data-floating={floating || undefined}
      data-hosting={hosting || undefined}
      data-under={(!underSides && under) || undefined}
      data-under-wide={underSides?.wide || undefined}
      data-under-drawer={underSides?.drawer || undefined}
      data-under-upright={underSides?.upright || undefined}
      class={[
        "group/top @container/top relative h-top-bar shrink-0 flex data-peek-beside:me-peek-sheet-w data-full:hidden under:relative under:-mbe-top-bar under:z-(--layer-bar) under:pointer-events-none items-center gap-items py-0 ps-0 desk:ps-rail-notch pe-top-inset-end desk:not-coarse:data-hosting:pe-shelf-end desk:not-portrait:data-hosting:pe-shelf-end coarse:portrait:desk:ps-inset max-desk:ps-top-inset-start max-desk:pe-top-inset-end max-desk:data-floating:relative max-desk:data-floating:-mbe-top-bar max-desk:data-floating:z-(--layer-bar) max-desk:data-floating:pointer-events-none desk:not-coarse:data-hosting:shelf-ground desk:not-portrait:data-hosting:shelf-ground desk:not-coarse:data-hosting:shelf-line desk:not-portrait:data-hosting:shelf-line",
        hosting && PANE_FRAME_LEVEL,
      ]}
      {...reflow()}
      bind:this={topBar}
    >
      <!-- The sidebar's own item on the phone's row; at the 900px line the
           rail returns and it retires. A bare glyph (owner, variant B), its
           centre on the tabs' centre line (the row's floor, a step down),
           its 44px touch area starting at the screen's edge. With a
           conversation's tabs in front on a phone, the tabs start the row
           and it floats at the group's leading corner (RailFloat). -->
      <div
        class="flex h-top-bar flex-none items-center ps-items pt-items desk:hidden max-phone:group-data-floating/top:hidden max-desk:group-data-floating/top:pointer-events-auto group-data-under/top:pointer-events-auto"
        {@attach phoneRail.toggle}
      >
        <BarItem
          data-slot="burger"
          icon={IconSidebar}
          label={sidebarWords.openNavigation}
          onclick={(event: MouseEvent) => phoneRail.show(event)}
          tip={false}
        />
      </div>
      {#if railed !== false}
        <!-- On a desk the bar keeps the room
             its toggle stands over at the page's leading edge, in the
             shell's corner (`rail-toggle`), as wide as the toggle (a bar
             item) in its pad, past the bar's own leading pad
             wherever the bar has one. Hosted tabs start past it
             (followPanes). -->
        <div
          data-slot="rail-show"
          aria-hidden="true"
          class="box-content flex-none size-glass-item ps-items max-desk:hidden coarse:portrait:desk:-ms-inset"
        ></div>
        <!-- The app's mark and wordmark beside the toggle, over the rail,
             and what is started from anywhere at the rail's end: a session
             (⇧⌘N). While the rail stands it lies over the rail's stretch of
             the bar, out of the row (absolute), so the tabs keep their
             columns over the panes: from past the toggle's room to the
             rail's edge (`--brand-rail` while a drag moves it), Start
             session ending the rows' own inset short of it. With the rail
             away it stands in the row before the tabs. Its items centre on
             the tabs' line, as the toggle's do (`top-bar-drop`; owner: "this
             icon is misaligned with the rest of the tab bar"). Where the bar
             floats over the page and lets presses through (`under`), its
             items take theirs back. The phone's sheet carries its own
             (Sidebar). -->
        <div
          class="flex flex-none items-center justify-between gap-inside self-stretch pt-top-bar-drop max-desk:hidden data-railed:absolute data-railed:inset-y-0 data-railed:start-brand-in data-railed:z-1 data-railed:w-brand-w data-railed:pe-inside group-data-under/top:[&>*]:pointer-events-auto"
          data-railed={!railHidden || undefined}
          data-slot="brand"
          style:--brand-start={"var(--spacing-shell-brand-start)"}
          bind:this={brand}
        >
          <a
            class="flex items-center mark-inside rounded-xs px-inside no-underline focus-inset"
            href="/session"
          >
            <img
              alt=""
              class="size-4 flex-none rounded-xs outline -outline-offset-1 outline-image-edge"
              height="18"
              src={cawcoIcon}
              width="18"
            />
            <span class="wordmark whitespace-nowrap text-tx">Caw&amp;Co</span>
          </a>
          <BarItem
            data-start-session
            icon={IconPlus}
            keys="⇧⌘N"
            label="Start session"
            onclick={(event) => openNewSession(undefined, event.currentTarget)}
          />
        </div>
      {/if}
      <!-- The one "where am I" label, now visible at every width — the brand
         lives in the rail, and the crumb is what the top bar owes a reader
         who arrived by URL. One slot for the bar's left-hand content,
         positioned so the one leaving can be lifted out of the row where
         it stands (crossOut). It takes the room the hosted strip fills; a
         crumb just sits at its start. It slides aside as the sidebar's
         toggle arrives before it and back as the toggle leaves (the bar's
         `reflow`), so its tabs and crumb never jump. A long name ends in an ellipsis,
         and on the narrow bar stands at least 16px clear of the first
         control: the bar's gap and the slot's own end inset (7 + 11). -->
      <div
        data-slot="slot"
        data-flip
        class="relative flex grow shrink basis-0 items-center self-stretch min-w-0 max-desk:pe-inset coarse:portrait:pe-inset max-desk:group-data-floating/top:invisible group-data-under/top:[&>*]:pointer-events-auto"
      >
        {#if barLeaves.length > 0}
          <!-- Nothing inside reaches the strip's own size or what is
               around it: the columns are placed by script from the
               groups' boxes, so they must not be able to feed back into
               the boxes that script observes. Leaving, it keeps its box
               but gives up the row; gone, it is not drawn. -->
          <div
            data-slot="slot-tabs"
            class="contain-layout contain-size relative grow shrink basis-0 self-stretch min-w-0 overflow-clip fold-flat slot-take-turns data-shell-away:absolute data-shell-away:inset-0 max-desk:group-data-hosting/top:hidden coarse:portrait:group-data-hosting/top:hidden"
            data-shell-away={!hosting || undefined}
            inert={!hosting}
            {@attach followPanes}
          >
            {#each barLeaves as leaf, i (leaf.id)}
              <!-- Each group's tabs, standing over the group they belong
                 to: its box follows the group's (followPanes writes its
                 inline start and width, which nothing under it inherits:
                 custom properties there restyled every tab in it on each
                 frame of a rail drag). The divider between two
                 groups goes on up through the bar as the line between
                 their columns, where the grid's own stands (the 1px
                 between the groups): the column's shadow, outside its
                 box. -->
              <!-- A lone group's column stands over its pane from the
                   server's paint, before followPanes has measured
                   anything (`data-lone`): from the rail's edge, less the
                   slot's own start past the toggle's room (`rail-show`
                   in its pad, and the row's gap), to the pane's end short of Caw's
                   column, read in the bar's width (`@container/top`).
                   The script then writes the same box. -->
              <div
                data-slot="col"
                class="absolute inset-y-0 start-0 w-full flex min-w-0 overflow-hidden fold-flat data-seam:shadow-(--seam-line) data-lone:start-lone-start data-lone:w-(--lone-w)"
                data-col={leaf.id}
                data-lone={(barLeaves.length === 1 && !railHidden) || undefined}
                style:--lone-start={"calc(var(--rail-w, var(--spacing-rail)) - var(--spacing-glass-item) - 2 * var(--spacing-items))"}
                style:--lone-w={"min(100% - var(--lone-start), 100cqi - var(--rail-w, var(--spacing-rail)))"}
                data-seam={i > 0 || undefined}
                style:--seam-line="-1px 0 0 var(--color-seam)"
              >
                <!-- The group the keyboard belongs to, as the group says
                     it, where there are groups to tell apart (one alone
                     drew a stray line at the start of the shelf). It
                     stands over the group's own rail (followPanes writes
                     its start). -->
                <FocusRail
                  shown={groupsApart && workspace.focusedLeafId === leaf.id}
                />
                <RegionBoundary face="strip" part="tabs">
                  <PaneTabs hosted {leaf} />
                </RegionBoundary>
                <!-- The bar's seam whole over the group's side pane
                     (followPanes writes its start): a tab standing over
                     the side pane belongs to the conversation beside it,
                     and opens into no pane but its own. -->
                <span
                  aria-hidden="true"
                  data-slot="side-seam"
                  class="pointer-events-none absolute end-0 bottom-0 z-1 h-px bg-seam"
                  hidden
                ></span>
              </div>
            {/each}
          </div>
        {/if}
        {#if hosting || (railed === false && onSession)}
          <!-- The tabs above have the slot; on a phone the workspace's tabs
             are its own row, and the board needs no name over it. -->
        {:else if narrow !== false && page.url.pathname.startsWith("/config/")}
          <!-- Inside a section on a phone the rail is its own page, so the bar
             leads back to it: Back, the chevron alone in its glass group,
             named by where it goes (DESIGN.md, The Title Bars Follow
             Liquid Glass Rule: "Back and Close are symbols"). -->
          <!-- Before the page asks the line (`narrow` null) the wide
               screen's crumb stands beside it, each shown on its own side
               of the line by the stylesheet. -->
          <div
            data-slot="crumb"
            class={["flex min-w-0", narrow === null && "wide:hidden"]}
            in:riseIn
            out:crossOut
          >
            <BarItem
              href="/config"
              icon={IconChevronLeft}
              label={configureWords.backTo(configureWords.title)}
            />
            {#if configSection}
              <span
                data-slot="title"
                class="ms-items min-w-0 self-center truncate type-label text-tx"
                >{configSection}</span
              >
            {/if}
          </div>
          {#if narrow === null}
            {@render crumbName("narrow:hidden")}
          {/if}
        {:else}
          <!-- Before the page asks the line, a conversation's address on a
               phone shows no name: the workspace's tabs are its row. -->
          {@render crumbName(
            railed === null && onSession ? "max-desk:hidden" : undefined
          )}
        {/if}
      </div>

      <!-- The trailing edge: the bar's own controls, one row of the kit's bar
           item at every width. Over a conversation's tab row on a phone the
           floating bar passes touches through, and they take their own
           back, as the toggle does. -->
      <div
        data-slot="right"
        class="relative ms-auto flex min-w-0 items-center desk:self-stretch group-data-hosting/top:flex-none group-data-hosting/top:ps-inset max-desk:self-stretch max-desk:group-data-hosting/top:flex-initial max-desk:group-data-hosting/top:ps-0 coarse:portrait:group-data-hosting/top:flex-initial coarse:portrait:group-data-hosting/top:ps-0 max-desk:group-data-floating/top:[&>*]:pointer-events-auto group-data-under/top:[&>*]:pointer-events-auto"
      >
        <!-- One row, one part, at every width (the owner's pins 38, 44 and
             47, 2026-12-17: "make it next to caw's icon"; "each of them has a
             completely different container"; "why does this still look like
             the old way on mobile?"), centred on the tabs' line: Search, a
             desk's alone (a phone's is its sidebar's), Jump hanging from it
             by a press; Caw's face, what waits
             on the person counted on it; then the pane of the conversation in
             front, opened or put away, while it has anything to show: beside
             the page on a desk, as the sidebar's own toggle stands in the
             leading corner (RailToggle). On a phone the bar holds Caw alone,
             compact (BarItem `size`), so the tabs keep their room: the
             pane's sheet has its toggle floating at the conversation's
             corner (SideSplit). Wider than a phone and under the desk's line
             the toggle is back beside him, `groups` clear: his count stands
             past his compact box by a figure or two, and at `inside` it
             covered the toggle's glyph. -->
        <div
          class="flex h-top-bar items-center gap-inside pt-top-bar-drop max-desk:gap-groups max-desk:pt-items"
          style:--bar-room="var(--spacing-bare-bar-room)"
          style:--turn-dur="var(--duration-slow)"
        >
          <BarItem
            aria-haspopup="dialog"
            data-glass-opens="jump"
            expanded={barGlass.open === "jump"}
            icon={IconSearch}
            keys="⌘K"
            label={shellWords.search}
            layout="desk"
            onclick={() => barGlass.toggle("jump")}
          />
          <NeedsCaw
            controls="caw-desk-panel"
            size="compact"
            open={railed === false ? barGlass.open === "caw" : cawPanel.open}
            toggle={() => {
              if (railed === false) {
                barGlass.toggle("caw");
              } else {
                cawPanel.open = !cawPanel.open;
              }
            }}
          />
          {#if paneInFront}
            <BarItem
              expanded={paneInFront.open}
              label={paneInFront.open
                ? sessionSideWords.hide
                : sessionSideWords.show}
              layout={paneInFront.sheet ? "desk" : "all"}
              onclick={paneInFront.toggle}
              size="compact"
            >
              <IconSidebarToggle
                away={!paneInFront.open}
                class="rotate-180 rtl:rotate-0 max-desk:hidden"
                data-slot="bar-symbol"
              />
              <IconLayersMinimal class="desk:hidden" data-slot="bar-symbol" />
            </BarItem>
          {/if}
        </div>
        <!-- No always-on hub dot: a green light that is green 99% of the time
           says nothing. Connection health is the band below (HubBand) and a
           conversation's own wave, shown only when the hub is NOT connected. The theme toggle
           lives in the rail's footer with the account row. -->
      </div>
    </header>
    <!-- Under the bar, the screen's width: the rail, then the page. -->
    <div
      data-slot="shell-row"
      class="relative flex flex-auto min-h-0"
      {@attach railed ? railReach : undefined}
    >
      <!-- The rail holds the screen's leading edge, so it keeps a landscape
         notch's inset clear inside its own width, in the sidebar's ground:
         its outer edge stays where a drag puts it (`startDrag`). -->
      <!-- Where the bar floats over the page (`under:`), the row starts
           at the screen's top behind it: the rail starts its rows the
           bar's height down, under the brand, as the page's scroller pads
           its own top. -->
      <aside
        data-slot="rail"
        data-full={full || undefined}
        data-away={(railHidden && !railLeaving) || undefined}
        data-leaving={railLeaving || undefined}
        data-fades={railFades || undefined}
        data-under={(!underSides && under) || undefined}
        data-under-wide={underSides?.wide || undefined}
        data-under-drawer={underSides?.drawer || undefined}
        data-under-upright={underSides?.upright || undefined}
        class="{PANE_FRAME_LEVEL} ground-here hidden desk:flex data-full:hidden data-away:hidden relative data-leaving:absolute data-leaving:inset-y-0 data-leaving:start-0 data-leaving:z-(--layer-leaving) data-fades:animate-fade-in w-(--sidebar-width) grow-0 shrink-0 basis-(--sidebar-width) min-w-0 box-content ps-rail-notch under:pt-top-bar"
        style="--sidebar-width: var(--rail-w, {firstWidth === null
          ? 'var(--spacing-rail)'
          : `${firstWidth}px`})"
        onanimationend={(event) => {
          if (event.target === event.currentTarget) {
            railFades = false;
          }
        }}
        bind:this={railBox}
      >
        <!-- A root of its own (DeskRail): the server draws it on every
             screen, and the page makes it live only where it is shown, so a
             phone neither hydrates nor builds the rail it never shows. Its
             host and box are boxes of the rail's width: drawing none
             (`contents`) in the aside's flex row, each restyled every row of
             the rail in WebKit once a selection's style had been read there
             (4 s at 2,000 rows). -->
        <OwnRoot
          about="Desk rail"
          boxClass="flex min-w-0 flex-1"
          component={DeskRail}
          failed={regionFailed}
          hostClass="flex min-w-0 flex-1"
          key={DESK_RAIL}
          live={deskRailShown}
          props={deskRailProps}
        />
        <!-- A grip's width on the rail's edge, drawing nothing of its own:
           the edge stays the pane's hairline at rest and through a drag,
           the resize cursor saying what a press does here, and keyboard
           focus shows as a slider's does (`focus-halo`). Under a fine
           pointer it takes presses up to its midpoint stops (DESIGN.md, The
           24 Pointer Rule): 2px past either side, short of the rail rows'
           edge 8px in and of a stroke begun 6px into the page beside it (ink
           8), which draws and does not resize. A finger takes the edge from
           22px either side (`railReach`). -->
        <div
          aria-label="Resize sidebar"
          aria-orientation="vertical"
          aria-valuemax={RAIL_MAX}
          aria-valuemin={RAIL_MIN}
          aria-valuenow={railWidth}
          data-rail-grip
          class="hitbox pointer-fine:hitbox:pointer-area hit-gap-x-inside absolute inset-y-0 end-0 w-1.5 translate-x-1/2 cursor-ew-resize touch-none select-none z-5 focus-halo"
          onkeydown={resizeKey}
          onpointerdown={startDrag}
          role="slider"
          tabindex="0"
        ></div>
        {#if railDragged}
          <ResizableCover />
        {/if}
      </aside>

      <!-- Open only under the drawer's line: widened past it while open, the
         sheet's scrim stood over the whole wide screen with nothing in it.
         Narrowed again, it is open as it was left. -->
      {#if railed === false}
        <Sheet.Root
          bind:open={
            () => phoneRail.open && railed === false,
            (open) => {
              phoneRail.open = open;
            }
          }
        >
          <!-- Closed by its search field, the focus stays in the Jump it
             opened, in the screen's middle; closed by New
             Session rising from it, the focus is the form's, which puts it in
             the prompt in the same press. Given back to the burger first, a
             field's keyboard was put away and raised again under the sheet
             as it opened. Its brand row names it on screen, so no header row
             stands and the row draws the kit's Close as its last control,
             after Start session (Sidebar). -->
          <Sheet.Content
            data-rail-sheet
            class="w-rail-sheet"
            keep
            narrow
            warm={railWarm}
            bind:ref={
              () => railSheet,
              (node) => {
                railSheet = node;
                phoneRail.sheet = node;
              }
            }
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              focusRailFirst();
            }}
            onstood={focusRailFirst}
            onCloseAutoFocus={(event) => {
              // Left for a navigation: SvelteKit puts the focus on the page
              // it arrives at once it has. Given to the burger first, the
              // focus restyled the page in the press's task, before its
              // frame (135ms of style at 4x CPU, a phone's sidebar press).
              const navigated = railLeftByNavigation;
              railLeftByNavigation = false;
              if (
                navigated ||
                barGlass.open === "jump" ||
                spawning.open ||
                continuing.source !== null
              ) {
                event.preventDefault();
              }
            }}
            side="left"
            title="Navigation"
            titleHidden
          >
            {#if railed === false && railBuild.has(0)}
              <RegionBoundary face="line" part="sidebar">
                <Sidebar
                  build={railBuild}
                  held={!(phoneRail.open || railWarm)}
                  bind:machinesAsked={railMachines}
                  {narrow}
                  onsearch={() => fromSheet("jump")}
                  sheet
                />
              </RegionBoundary>
            {/if}
          </Sheet.Content>
        </Sheet.Root>
      {/if}

      <!-- While the peek stands open beside the page (a fine pointer's sheet
         from the right, peek.svelte.ts `peekBeside`) the page, its bar
         included, ends where the sheet begins: what it holds (the glass
         group, a docked card) stays whole and usable beside the sheet
         (the peek's surface brief, Peek), never cut under it. -->
      <div
        data-slot="shell-main"
        class="relative flex-auto min-w-0 flex flex-col overflow-hidden fold-flat data-peek-beside:pe-peek-sheet-w under:bar-over max-desk:data-floating:bar-over-tabs max-phone:data-floating:bar-over-float"
        data-floating={floating || undefined}
        data-peek-beside={peekBeside() || undefined}
        data-under={(!underSides && under) || undefined}
        data-under-wide={underSides?.wide || undefined}
        data-under-drawer={underSides?.drawer || undefined}
        data-under-upright={underSides?.upright || undefined}
        style:--band-takes="{hubBand.takes}px"
        bind:this={mainBox}
      >
        <!-- The hub connection's band (HubBand), over the page's top, under
           the bar and whatever else floats at the column's top.
           A conversation in front says the hub's drops itself
           (pane-said.svelte.ts). -->
        {#if under}
          <!-- The scroll edge effect under the bar floating over the page:
             what scrolls beneath it blurs and fades into the shell's ground,
             from the first scroll (HeadFade, as BarFloat draws it). -->
          <HeadFade band="var(--spacing-top-bar)" tint="ground-here" />
        {/if}
        <HubBand
          conversation={onSession && workspace.activeSessionId !== null}
        />

        <!-- The old thumb bar is gone, so this region reclaims its height. On a
         session route the composer owns its own bottom inset; everywhere else
         the scroll region pads the home-indicator safe area itself so the last
         row is never tucked under it. -->
        <!-- A page sliding in sideways must not open a horizontal scrollbar
           for the length of its travel; wide content scrolls in its own box.
           Clear of a landscape notch's inset on the trailing side (and on a
           phone the leading one too); the rail holds the leading one where
           it stands. Page grounds are the shell's own (surface-recess), so
           the inset beside them is the same ground. Under a finger it owns
           the home-indicator inset where no composer is present to own it
           (`data-safe`), read off this box itself (data-safe-bottom). Under
           the floating bar the session's tab row is the screen's top row:
           the insets beside it are its shelf, the rest the shell's ground
           the transcript stands on. -->
        <!-- The pane, under the bar. On a desk Caw's panel (CawDeskPanel)
           floats over it from the bar. -->
        <div class="flex min-h-0 flex-auto" data-slot="shell-body">
          <main
            data-chrome
            data-slot="shell-content"
            data-floating={floating || undefined}
            data-under={(!underSides && under) || undefined}
            data-under-wide={underSides?.wide || undefined}
            data-under-drawer={underSides?.drawer || undefined}
            data-under-upright={underSides?.upright || undefined}
            class="flex-auto min-w-0 min-h-0 flex flex-col overflow-x-hidden overflow-y-auto data-fades:animate-page-settle desk:border-s desk:border-seam under:head-fade-scroller-top-bar pe-content-end max-desk:ps-content-start coarse:data-safe:fold-room-safe-bottom max-desk:data-floating:bg-linear-to-b max-desk:data-floating:from-ground-here max-desk:data-floating:to-ground-here max-desk:data-floating:bg-top max-desk:data-floating:bg-size-(--shelf-band-size) max-desk:data-floating:bg-no-repeat"
            data-safe={!onSession || undefined}
            data-safe-bottom
            data-fades={pageFades || undefined}
            id="main-content"
            onanimationend={(event) => {
              if (event.target === event.currentTarget) {
                pageFades = false;
              }
            }}
            bind:this={content}
            style:--shelf-band-size="100% var(--spacing-top-bar)"
            {@attach edgePull}
          >
            <!-- The page is keyed on its route, so a navigation swaps one page for
           the next through their own transitions (motion/route.svelte.ts):
           both stand in this one grid cell while they overlap. Every
           conversation is one key, and so is Configure, which keys its own
           pane so its rail holds still. A page taller than the screen
           overflows the cell into the content's scroll exactly as it did as
           a flex child of the content. -->
            <div
              data-slot="swap"
              data-words
              class="grid grid-rows-1 grid-cols-1 flex-auto min-h-0"
            >
              {#key pageKey}
                <div
                  class="row-start-1 col-start-1 flex flex-col min-w-0 min-h-0"
                  in:pageIn
                  out:pageOut
                >
                  <RegionBoundary face="page" part="page"
                    >{@render children()}</RegionBoundary
                  >
                </div>
              {/key}
              <!-- After the keyed page, so it is drawn over the empty one a
             `/session` route renders. Under another spoke it is parked
             (`data-parked`): laid out, so its virtualisers keep their
             measurements and its scroll offsets stand, but not drawn. -->
              {#if surfaceMounted}
                <div
                  class="row-start-1 col-start-1 flex flex-col min-w-0 min-h-0 travels data-parked:invisible"
                  inert={!onSession}
                  data-arriving={surface.arriving !== undefined || undefined}
                  data-leaving={surface.leaving !== undefined || undefined}
                  data-parked={surface.parked || undefined}
                  in:pageIn
                  bind:this={surfaceBox}
                  style:--arrive-at={surface.arriving?.at}
                  style:--arrive-fade={surface.arriving?.fade}
                  style:--arrive-over={surface.arriving?.over}
                  style:--leave-at={surface.leaving?.at}
                  style:--leave-fade={surface.leaving?.fade}
                  style:--leave-over={surface.leaving?.over}
                >
                  <RegionBoundary face="page" part="workspace">
                    <SessionSurface shown={onSession} />
                  </RegionBoundary>
                </div>
              {/if}
            </div>
          </main>
          {#if railed !== false}
            <!-- Caw floats over the screen from the bar's Ask Caw. -->
            <Popover.Root bind:open={cawPanel.open}>
              <Popover.Content
                id="caw-desk-panel"
                align="end"
                aria-label={commonWords.needsYou}
                bind:ref={cawDeskPanel}
                onOpenAutoFocus={toQuiet(() => cawDeskPanel)}
                customAnchor={'[aria-controls="caw-desk-panel"]'}
                height="available"
                pad="none"
                width="panel"
              >
                <RegionBoundary face="line" part="caw">
                  <CawDeskPanel
                    homeInFront={homePage}
                    onchoose={() => {
                      cawPanel.open = false;
                    }}
                  />
                </RegionBoundary>
              </Popover.Content>
            </Popover.Root>
          {/if}
        </div>
      </div>
    </div>
    <!-- The desk's one sidebar toggle (RailToggle), over the rail and the
         page in the shell's top leading corner. -->
    {#if railed !== false && !full}
      <RailToggle
        away={railHidden}
        onclick={toggleRail}
        bind:ref={railCorner}
      />
    {/if}
  </div>

  <!-- Caw's panel on a phone, the machines and Jump (bar-glass), each a
       float from the control that opened it. -->
  <ShellCards />
  <!-- One Add machine window for every entry that adds one, and every
       install's row that opens it again (connect/installs.svelte.ts). -->
  <ConnectWindow />
  <!-- One New Session form for every opener (the rail's rows, the phone's
       Start session, a `?spawn=` link, the session strip's "+", a project's
       Spin off) and every session menu's Continue (spawn/new-session,
       continue.svelte.ts): a popover hanging from the trigger pressed on a
       desk, the bottom sheet on a phone. Its roots stand from the page's
       start, as every drawer's do, and hold no element: the form is built
       where it opens and goes as it closes (the kit popover's content and
       the kit drawer's), so no load builds a form it never opens. -->
  <NewSessionPopover
    anchor={spawning.anchor}
    continueFrom={opensOn.continueFrom}
    onclose={() => {
      spawning.open = false;
      spawning.anchor = null;
      spawning.shown = null;
      continuing.source = null;
    }}
    onexitcontinue={() => {
      const source = opensOn.continueFrom;
      const place = source && placeOfSource(source);
      if (left) {
        left.continueFrom = undefined;
        left.prefill = place;
      } else {
        spawning.prefill = place;
      }
      spawning.open = true;
      continuing.source = null;
    }}
    open={spawning.open || continuing.source !== null}
    prefill={opensOn.prefill}
  />
</Overlays>
