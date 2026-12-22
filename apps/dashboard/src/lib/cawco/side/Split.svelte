<script lang="ts">
  /**
   * A page and the surface beside it, in one resizable split (paneforge):
   * the page's own content on one side, and on the other what it opened —
   * a conversation's plan or preview (SideSplit), a project's task (the
   * project page). The page stays live beside it (DESIGN.md, The Open Page
   * Rule): nothing in it is put away while the surface is open.
   *
   * The surface's width is the page's own, kept across visits under `keep`
   * (kept-split.svelte.ts), which the server draws the first paint from. It
   * can take the whole split, in place: the handle dragged past the page's
   * narrowest collapses the page to nothing, and the head's Expand
   * (expand.ts) moves the handle there. Both are one state, expanded, kept
   * with the width. Back (`backLabel`), Esc once the
   * surface's own Esc has nothing left to close (`onescape`), or the handle
   * dragged back out gives the split back: at the last width beside it, or
   * from the page's narrowest under the pointer. Closing the surface ends
   * the expansion.
   *
   * Motion: the panes always take their sizes at once, laid out once. In
   * front of the reader (the surface opened, closed, expanded or given back,
   * a pane turned to another tab's width, the handle dragged past where a
   * side collapses or back) only the edge between them travels there, from
   * where it was drawn (`trip`), by a transform on a layer; a surface
   * opening out of a row the page departed
   * (`landKey`, motion/share) clips open from it; a split sized off screen
   * takes its size at once, and so does a split taking its first measured
   * size: what it stood at before it was measured (the server's paint) is
   * where it stands, never a place it slides from.
   */
  import type { Snippet } from "svelte";
  import { untrack } from "svelte";
  import type { TransitionConfig } from "svelte/transition";
  import * as Resizable from "#lib/components/ui/resizable/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import {
    dur,
    ease,
    easeOut,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import {
    waiting as departing,
    land,
  } from "#lib/platform/motion/share.svelte.js";
  import { track } from "#lib/platform/track.js";
  import { afterPaint } from "../workspace/warm.svelte";
  import { type SideExpand, setSideExpand } from "./expand";
  import { SIDE_FLOOR_PX } from "./floor";
  import {
    type KeptSplit,
    keepSplit,
    keptSplit,
    keptWidthOf,
    SPLIT_DEFAULT_WIDTH,
    SPLIT_MAIN_MIN,
    SPLIT_SIDE_MAX,
  } from "./kept-split.svelte";

  let {
    open,
    keep,
    drawerFirst = false,
    backLabel,
    visible = true,
    active = true,
    defaultWidth = SPLIT_DEFAULT_WIDTH,
    landKey,
    onescape,
    pageAnchor,
    pageAway = $bindable(false),
    pageHold = $bindable(0),
    root = $bindable(),
    expand = $bindable(),
    landing = $bindable(),
    main,
    side,
    after,
    flush = false,
  }: {
    /** The surface is open beside the page: on a desk, with something to show. */
    open: boolean;
    /**
     * The name the surface's width and its expansion are kept under for this
     * page (kept-split.svelte.ts). Handed another while open (a pane whose
     * tabs each keep their own width), the surface goes to that name's
     * width, or to `defaultWidth` as it is then where none is kept, once
     * the frame that handed it over has painted.
     */
    keep: string;
    /**
     * The pane does not split for certain: it has not said yet whether it
     * takes its surface as the sheet instead (a conversation's, before its
     * pane is measured: layout-policy.svelte.ts `sideDrawer`), or it takes
     * the sheet. Meanwhile the surface stands away by the stylesheet wherever
     * it is the sheet (`side-drawer:`, the same line by the group's width),
     * so the server's paint, every frame until the pane says, and the frame
     * it says the sheet are the page whole, the surface never drawn at the
     * split's share between them.
     */
    drawerFirst?: boolean;
    /** What Expand's way back says: "Back to conversation", "Back to board". */
    backLabel: string;
    /** The page is on screen: a split sized off screen takes its size at once. */
    visible?: boolean;
    /** The page is its group's active tab: Esc is heard only there. */
    active?: boolean;
    /** The surface's share when none is kept, in percent. */
    defaultWidth?: number;
    /** A share key (motion/share) the surface lands from when it was departed. */
    landKey?: string;
    /** The surface's own Esc, before the split's: it marks the key used when it took it. */
    onescape?: (event: KeyboardEvent) => void;
    /** The name the page's pane goes by, for a box outside the split that is as wide as it is drawn (page-anchor.ts). */
    pageAnchor?: string;
    /** The surface has the whole split, or its edge is on its way there: the page is out of reach. */
    pageAway?: boolean;
    /**
     * The width in px the page's content keeps while the surface has the
     * whole split, the one it goes back to, so neither going nor coming back
     * lays it out; 0 beside the surface, where it is as wide as its pane.
     */
    pageHold?: number;
    root?: HTMLDivElement;
    /**
     * The surface's Expand, for a surface built outside the split and moved
     * into its side (SideSplit), which this split's context does not reach.
     */
    expand?: SideExpand;
    /**
     * The width in px the surface lands at under the name `keep`, or
     * `fallback` percent where none is kept: what is shown under that name
     * is laid out at it before the panes are, and while it is away. Null
     * under the name the panes stand at now, and before the split is
     * measured: there it is as wide as its pane.
     */
    landing?: (keep: string, fallback: number) => number | null;
    /** The page's side. */
    main: Snippet;
    /** The surface. */
    side: Snippet;
    /** What stands in the split beside its panes: a phone's sheets. */
    after?: Snippet;
    /**
     * The surface is the column beside the page itself (a conversation's
     * own pane, SideSplit), not a card set in it: no inset round it, and
     * its card meets the column's edges with no corner, edge or shadow of
     * its own (SideSurface, `in-data-split-flush`), the handle's hairline
     * the one line between page and pane (the owner's pin, 2026-12-12: "why
     * is this preview using a rounded container? we already have the pane
     * as a container").
     */
    flush?: boolean;
  } = $props();

  /** The page's narrowest share beside the surface: dragged past it, the page collapses to nothing and the surface is expanded. */
  const MAIN_MIN = SPLIT_MAIN_MIN;
  /** The surface's widest share beside the page. */
  const SIDE_MAX = SPLIT_SIDE_MAX;
  let sidePane = $state<ReturnType<typeof Resizable.Pane>>();
  /** The surface's width as `kept` says it, in percent, held to the page's narrowest; the default where none is kept. */
  const widthOf = (kept: KeptSplit | null): number =>
    keptWidthOf(
      kept,
      untrack(() => defaultWidth)
    );
  /** The surface's kept state as the split is made: the server's copy while the first paint holds. */
  const keptAtStart = untrack(() => keptSplit(keep));
  /** The page's own width for the surface, in percent: read untracked. */
  let savedWidth = widthOf(keptAtStart);
  /**
   * The name the panes stand at the sizes of, and keep them under: `keep`,
   * but for the frame between being handed another and turning to it.
   */
  let standsAt = $state(untrack(() => keep));
  /** Counts the turns to another name's width (`takeKept`): each is a size asked for. */
  let keptTurn = $state(0);
  let resizing = $state(false);
  /** The kept width when the handle was taken: a drag that ends expanded gives it back. */
  let dragFrom = untrack(() => defaultWidth);
  /**
   * A key on the handle is moving it (the APG window splitter's arrows, Home
   * and End), for the task the key's resize lands in: with `resizing` (the
   * pointer's), what says the reader moved the handle.
   */
  let keyed = false;
  /**
   * End from the far edge collapsed the surface in one step: ending the
   * expansion changes the pane's `defaultSize` (`sideSize`), and paneforge
   * rebuilds the layout from it on the width kept. Set for the key's task,
   * the split collapses it again when that rebuild lands, before anything
   * paints, as End asked.
   */
  let collapseAgain = false;
  function handleKey(event: KeyboardEvent): void {
    if (
      event.target instanceof Element &&
      event.target.closest('[role="separator"]')
    ) {
      keyed = true;
      // A key's step is taken at once, whatever was still on its way.
      trip = null;
      setTimeout(() => {
        keyed = false;
        collapseAgain = false;
      });
    }
  }
  /** The surface's share at the far edge: the whole split. */
  const WHOLE = 99.99;
  /**
   * The divider's width (the kit handle's `w-px`): the panes share what is
   * left of the split beside it, so their percentages are of that.
   */
  const DIVIDER = 1;
  /**
   * The split's width as the panes are sized from it: read as the split
   * mounts, so the first frame painted stands the panes at their sizes, and a
   * change in the next frame (frameSize). Read inside a ResizeObserver
   * delivery, the floor and the panes' sizes it sets resized the panes inside
   * that delivery.
   */
  let laidWidth = $state(0);
  const measureSplit = frameSize(
    (node: HTMLElement) => node.clientWidth,
    (value) => {
      laidWidth = value;
    }
  );
  /** The surface's floor (SIDE_FLOOR_PX), as a share of the panes' room; null until measured. */
  const sideMin = $derived(
    laidWidth > DIVIDER ? (SIDE_FLOOR_PX / (laidWidth - DIVIDER)) * 100 : null
  );
  /**
   * The split can hold the surface at its floor. Before it is measured (the
   * server's paint) it is taken to: the surface stands at its kept width,
   * its floor held by its pane's own `min-width`, as the measured split
   * holds it.
   */
  const fits = $derived(sideMin === null || sideMin <= SIDE_MAX);

  /**
   * The surface has the whole split, by Expand or by the handle dragged to
   * the far edge: one state, kept per page beside its width. Read as the
   * split is made, so its first layout is the kept one.
   */
  let expandAsked = $state(keptAtStart?.expanded === true);
  /** The surface has the whole split: asked, and open on a desk. */
  const expanded = $derived(expandAsked && open && fits);
  /** The last width beside the page, kept for the next visit and for going back. */
  function keepWidth(size: number): void {
    savedWidth = size;
    keepSplit(standsAt, {
      share: size,
      ...(expandAsked ? { expanded: true as const } : {}),
    });
  }
  function setExpanded(next: boolean): void {
    expandAsked = next;
    keepSplit(standsAt, {
      share: savedWidth,
      ...(next ? { expanded: true as const } : {}),
    });
  }
  const sideExpanding: SideExpand = {
    get available() {
      return open && fits;
    },
    get expanded() {
      return expanded;
    },
    get backLabel() {
      return backLabel;
    },
    get resizing() {
      return resizing;
    },
    toggle: () => setExpanded(!expanded),
    collapse: () => {
      if (!expanded) {
        return false;
      }
      collapseByKey();
      return true;
    },
  };
  setSideExpand(sideExpanding);
  expand = sideExpanding;
  /** The next change of size is the keyboard's: it is taken at once. */
  let snapNext = false;
  /**
   * Esc gives the split back at once: a keyboard action is not watched, and
   * it repeats (emil-design-eng). The control and the drag keep the edge's travel.
   */
  function collapseByKey(): void {
    snapNext = true;
    setExpanded(false);
  }
  // Closing the surface ends the expansion: what opens next opens beside the
  // page. Only a close counts; a page still reading what it shows after a
  // reload has not closed anything.
  let openWas = untrack(() => open);
  $effect(() => {
    const now = open;
    if (openWas && !now && untrack(() => expandAsked)) {
      setExpanded(false);
    }
    openWas = now;
  });
  /**
   * Esc puts the expansion away, after the surface's own Esc. Heard from
   * this split, or with nothing focused; a key in another group's pane is
   * that one's.
   */
  function escapeExpanded(event: KeyboardEvent): void {
    if (!(event.key === "Escape" && expanded && visible && active)) {
      return;
    }
    const { target } = event;
    if (!(
      target instanceof Node &&
      (root?.contains(target) || target === document.body)
    )) {
      return;
    }
    onescape?.(event);
    if (
      event.defaultPrevented ||
      (target instanceof Element && target.closest("dialog[open]"))
    ) {
      return;
    }
    event.preventDefault();
    collapseByKey();
  }
  /**
   * The surface's width at `share` percent, in px, to the browser's own
   * grain (1/64 px in Chromium and WebKit): the page's pane is cut down to
   * it, and the surface has the rest. A grain off, what the surface shows
   * was laid out whole again as its pane came to it.
   */
  const widthAt = (share: number): number => {
    const room = laidWidth - DIVIDER;
    return room - Math.floor(((room * (100 - share)) / 100) * 64) / 64;
  };
  /** The page's width beside the surface at `share` percent, in px. */
  const pageAt = (share: number): number =>
    laidWidth - DIVIDER - widthAt(share);
  /** A width beside the page, in percent, held to the surface's floor and the page's narrowest. */
  const heldShare = (share: number): number =>
    Math.min(SIDE_MAX, Math.max(share, sideMin ?? 0));
  /** The split's width is measured: until then it stands as the server drew it. */
  const measured = $derived(laidWidth > DIVIDER);
  /**
   * The surface's share while it is open: the page's own width, held to the
   * 320px floor and the page's narrowest, or all of it while expanded.
   * Closed, or in a split too narrow to hold the floor at all, it is 0: the
   * pane collapses.
   *
   * It is also the pane's `defaultSize`, which is what paneforge (1.0.2)
   * rebuilds the group's layout from whenever a pane's constraints change
   * (`panesArrayChanged`): the floor is a share of the measured width, so a
   * change of width is one, and with a fixed default of 0 the surface
   * snapped shut on it. Its own Reactive Size example keeps `defaultSize`
   * with a pixel floor for this reason (paneforge.com/docs/examples/reactive-size).
   * `savedWidth` is read untracked, so a drag never rebuilds the layout.
   * Expanding or going back changes it, so the rebuild lands on the whole
   * split, or on the width kept; one the handle reached is where it stands.
   */
  const sideSize = $derived.by(() => {
    // biome-ignore lint/complexity/noVoid: another name's width is a size asked for
    void keptTurn;
    if (!(open && fits)) {
      return 0;
    }
    if (expanded) {
      return 100;
    }
    return heldShare(untrack(() => savedWidth));
  });
  landing = (name, fallback) => {
    if (name === standsAt || !(measured && fits)) {
      return null;
    }
    const kept = keptSplit(name);
    return widthAt(
      kept?.expanded === true ? 100 : heldShare(keptWidthOf(kept, fallback))
    );
  };
  /**
   * The edge between the panes on its way to where they are laid out: how
   * far from there it set out, in px (over the page below 0, short of the
   * surface's place above); null at rest. What moves is the offset alone,
   * run back to nothing by a transform, so nothing is laid out or drawn
   * again on its way: the divider, and one box over the page and the
   * composer on it.
   *
   * Where the page is still drawn under the way (the surface shuts, or takes
   * the whole split), that box is the layer the surface stands on, and what
   * it holds runs the other way, so the edge passes over a surface that
   * stays where it is (`layered`). Everywhere else it is a plain panel over
   * the strip between the two places: the page's ground leaving the surface
   * as it widens, the surface's leaving the page as it narrows. A surface
   * moved for that alone had Chromium lay out a tooltip open in it (the
   * switch's, under the pointer that pressed it) on every frame.
   *
   * The panes' own shares were moved instead, and each frame laid the split
   * out on the main thread; and an offset from where they stand lets a
   * pointer go on moving the handle meanwhile.
   */
  let trip = $state.raw<{
    offset: number;
    /** The surface goes to nothing: a morph on --ease-in-out; else it decelerates into place on the drawer curve. */
    shut: boolean;
    /** The handle, dragged past where a side collapses, set it off. */
    byHand: boolean;
    /** The card's inset in px as it set out: expanded it has none, and grows to the split's edges. Null where no card stood. */
    inset: number | null;
    /** The surface's own layer carries the edge, the page still drawn under it; else a plain panel does. */
    layered: boolean;
  } | null>(null);
  /** The edge is on its way, in front of the reader. */
  const moving = $derived(trip !== null);
  /** The run that carries the edge, for how far it has got. */
  let tripRun: Animation | undefined;
  let handleBox = $state<HTMLElement | null>(null);
  /** The layer the surface stands on, and what it holds. */
  let layerBox = $state<HTMLElement>();
  let heldBox = $state<HTMLElement>();
  /** The panel that carries the edge where the layer does not. */
  let panelBox = $state<HTMLElement>();
  /** The panes' shares as they were last laid out, [page, surface], in percent. */
  let laid: number[] = [];
  /** The surface's share when it was last laid out with any room at all. */
  let surfaceStood = 0;
  /** The surface's width as it is drawn this moment, in px, its edge mid-way too: reckoned, since a box read in the middle of an update lays the page out for the reading alone. */
  function drawnWidth(): number {
    let left = 0;
    if (trip) {
      left =
        tripRun?.playState === "finished"
          ? 0
          : trip.offset *
            (1 - (tripRun?.effect?.getComputedTiming().progress ?? 0));
    }
    return widthAt(laid[1] ?? 0) - left;
  }
  /** The inset round the surface's card, in px; null for a flush one, or where none stands. */
  const insetNow = (): number | null =>
    flush || !heldBox
      ? null
      : Number.parseFloat(getComputedStyle(heldBox).paddingInlineStart);
  /** Sends the edge from the surface `from` px wide to where the panes stand now, with the card inset `inset` px there. */
  function travel(from: number, inset: number | null, byHand: boolean): void {
    const share = laid[1] ?? 0;
    const offset = widthAt(share) - from;
    trip =
      Math.abs(offset) < 1
        ? null
        : {
            byHand,
            inset,
            layered: share === 0 || share >= WHOLE,
            offset,
            shut: share === 0,
          };
  }
  $effect(() => {
    const now = trip;
    const [held, handle] = [heldBox, handleBox];
    const carrier = now?.layered ? layerBox : panelBox;
    if (!(now && carrier && held)) {
      return;
    }
    const timing = {
      duration: dur("--duration-slow"),
      easing: ease(now.shut ? "--ease-in-out" : "--ease-drawer"),
    };
    const from = { translate: `${now.offset}px` };
    const to = { translate: "0px" };
    // CSS can't: it goes on from where the edge is drawn over its own full time, and a transition turned back runs shorter.
    const run = carrier.animate([from, to], timing);
    // The card's edges go from the inset they stood at to the one it is laid out with.
    const [was, inset] = [now.inset, untrack(insetNow)];
    let scale: string | undefined;
    if (was !== null && inset !== null && was !== inset) {
      const grown = (length: number) =>
        (length - 2 * was) / (length - 2 * inset);
      scale = `${grown(held.offsetWidth)} ${grown(held.offsetHeight)}`;
    }
    // Closed, the divider is gone at once; shut by a drag, it goes with the edge.
    const drawn = untrack(() => open);
    // CSS can't: it rides the edge, from where that is drawn.
    const divider = drawn ? handle?.animate([from, to], timing) : null;
    const runs = [run, divider];
    if (now.layered || scale) {
      runs.push(
        // CSS can't: it runs the other way under the edge, and grows between two sizes read off the page.
        held.animate(
          [
            {
              ...(now.layered && { translate: `${-now.offset}px` }),
              ...(scale && { scale }),
            },
            {
              ...(now.layered && { translate: "0px" }),
              ...(scale && { scale: "1" }),
            },
          ],
          timing
        )
      );
    }
    tripRun = run;
    run.finished.then(
      () => {
        if (trip === now) {
          trip = null;
        }
      },
      () => undefined
    );
    return () => {
      for (const one of runs) {
        one?.cancel();
      }
    };
  });
  /** The width the page keeps while the surface has the whole split: the one it goes back to; 0, its pane's own, beside it. */
  const pageRest = $derived(
    expanded && measured ? pageAt(heldShare(untrack(() => savedWidth))) : 0
  );
  $effect(() => {
    pageHold = pageRest;
  });
  /**
   * The group is laid out again. A drag moves the handle one to one, until a
   * side collapses or comes back: that step is no longer the pointer's own,
   * so the edge travels it. It sets off as the pointer crosses, the button
   * still down, since that is where the handle stops answering to the hand:
   * the side shows it is going while the hand can still bring it back.
   */
  function laidOut(sizes: number[]): void {
    const was = laid;
    const from = drawnWidth();
    laid = sizes;
    surfaceStood = sizes[1] || surfaceStood;
    if (resizing && was.indexOf(0) !== sizes.indexOf(0) && motionOk.current) {
      travel(from, insetNow(), true);
    }
  }
  /**
   * A press on the handle while the edge travels takes it from where it is
   * drawn: the split goes to what a drag with its handle there would stand
   * at (a side under half its narrowest shut, under its narrowest at it),
   * laid out before the press reaches paneforge, whose drag starts from it.
   */
  function catchHandle(event: PointerEvent): void {
    if (!(
      moving &&
      event.isPrimary &&
      event.button === 0 &&
      event.target instanceof Element &&
      event.target.closest('[role="separator"]')
    )) {
      return;
    }
    const stand = (drawn: number, min: number): number => {
      if (drawn >= min) {
        return drawn;
      }
      return drawn < min / 2 ? 0 : min;
    };
    const from = drawnWidth();
    const inset = insetNow();
    const surfaceShare = (from / (laidWidth - DIVIDER)) * 100;
    const pageShare = stand(100 - surfaceShare, MAIN_MIN);
    dragFrom = savedWidth;
    resizing = true;
    sidePane?.resize(stand(100 - pageShare, sideMin ?? 0));
    travel(from, inset, true);
  }
  /** The surface's share as its pane was last laid out, in percent. */
  let laidShare = $state(untrack(() => sideSize));
  pageAway = untrack(() => laidShare >= WHOLE);
  /** The surface's width as it is laid out, in px, and the one what it shows keeps: that, or, going to nothing, its last. */
  const surfaceWidth = $derived(widthAt(laidShare));
  const heldWidth = $derived(surfaceWidth || widthAt(surfaceStood));
  /** The page laid out at nothing is still drawn, until the edge has passed over it. */
  const pageUnder = $derived(moving && laidShare >= WHOLE);
  /**
   * The surface open with no room: the handle taken to the far edge, by the
   * keyboard's End or the pointer alike, collapses its pane to nothing (the
   * APG window splitter's End "may completely collapse the secondary pane").
   * Its card is not drawn then, nor reached by the keyboard: held at its
   * narrowest it stood past the screen's edge (1440..1760 at 1440). Opening
   * and closing travel as they did; a share coming back draws it again.
   */
  const squeezed = $derived(open && laidShare === 0 && !moving);
  /** The surface is drawn: open as the split is made, it is from the first paint. */
  let mounted = $state(untrack(() => open && sideSize > 0));
  /** A surface opening out of a departed row: it clips open from it. */
  let fromRow = $state(false);

  /** Takes the state kept under `name`: its width, and whether it has the whole split. */
  function takeKept(name: string, kept: KeptSplit | null): void {
    savedWidth = widthOf(kept);
    expandAsked = kept?.expanded === true;
    if (name !== standsAt) {
      standsAt = name;
      keptTurn += 1;
    }
  }
  // The kept state as this browser keeps it, once the first paint lets go of
  // the server's copy (another window may have moved it since), and again
  // under each name it is handed. Handed one while it stands open in front
  // of the reader, it turns once that frame has painted: the frame that
  // answers the press draws what the surface shows, already at the width it
  // lands at (`landing`), and the page is laid out again in the next.
  $effect(() => {
    const name = keep;
    const kept = keptSplit(name);
    return untrack(() => {
      if (name !== standsAt && visible && settled && open && laidShare > 0) {
        return afterPaint(() => takeKept(name, kept));
      }
      takeKept(name, kept);
    });
  });
  /** The split stands where it will: measured, and its pane has said it splits. */
  const settled = $derived(measured && !drawerFirst);
  /** Whether the split had its measured size the last time it was sized: a size taken first from the measure is taken at once. */
  let sizedBefore = false;
  /** What the split was last asked to stand at: each change of it is a size to take. */
  const asked = $derived({
    opening: open && fits,
    pane: sidePane,
    share: sideSize,
    sized: settled,
    // Another name's width is a size asked for, the same as the last or not.
    turn: keptTurn,
  });
  /** The surface's width and its card's inset as they were drawn when that changed. */
  let drawnFrom = 0;
  let insetFrom: number | null = null;
  // Before the update writes anything: paneforge lays the panes out the
  // moment their `defaultSize` changes, ahead of the sizing below.
  $effect.pre(() => {
    track(asked);
    untrack(() => {
      drawnFrom = drawnWidth();
      insetFrom = insetNow();
    });
  });
  $effect(() => {
    const { opening, pane, share, sized } = asked;
    // The split's first size with its width known (the first paint's, or a
    // pane shown after it stood unmeasured) stands where the split already
    // stood: what it was before is no place in front of the reader.
    const fromUnsized = !sizedBefore;
    sizedBefore = sized;
    return untrack(() => {
      // The handle reaching the edge or leaving it is the hand's own size, the
      // pointer's or a key's: nothing moves under it, nor puts it back.
      if (!pane || resizing || keyed) {
        return;
      }
      if (opening) {
        fromRow = !mounted && landKey !== undefined && departing(landKey);
        mounted = true;
      }
      const seen =
        visible && !fromRow && motionOk.current && !snapNext && !fromUnsized;
      snapNext = false;
      // The size is this page's own, held to the floor (`sideSize`): paneforge
      // refuses a resize under a pane's `minSize` outright rather than
      // clamping it, so the size asked for is one it takes. It is taken in
      // this flush, so the frame it paints in stands at it, and only the edge
      // is still on its way there.
      pane.resize(opening ? share : 0);
      if (seen) {
        travel(drawnFrom, insetFrom, false);
      } else {
        trip = null;
      }
      if (fromRow) {
        return afterPaint(() => {
          fromRow = false;
        });
      }
    });
  });
  // Shut, the surface goes once its edge has.
  $effect(() => {
    if (!(asked.opening || moving)) {
      mounted = false;
    }
  });

  /**
   * The surface mounting already open slides 8px in from the edge it opens
   * against and fades up (--duration-slow, --ease-out), the same move its class
   * transition makes when it opens later. Reduced motion keeps the fade.
   */
  function surfaceIn(_node: Element): TransitionConfig {
    if (!open || fromRow) {
      return { duration: 0 };
    }
    const still = !motionOk.current;
    return {
      duration: dur("--duration-slow"),
      easing: easeOut,
      css: (t, u) =>
        still
          ? `opacity: ${t}`
          : `opacity: ${t}; transform: translateX(calc(var(--spacing-rise) * ${u}));`,
    };
  }
</script>

<svelte:window onkeydown={escapeExpanded} />

<!-- A layer that carries the edge runs past the split's end, and the split
     cuts it there. -->
<div
  data-slot="side-split"
  data-split-expanded={expanded || undefined}
  data-split-open={open || undefined}
  data-split-resizing={resizing || undefined}
  data-split-sliding={moving || undefined}
  class="group/split relative flex min-h-0 min-w-0 flex-1 fold-flat data-split-sliding:overflow-clip"
  onkeydowncapture={handleKey}
  onpointerdowncapture={catchHandle}
  role="presentation"
  bind:this={root}
  {@attach measureSplit}
>
  <Resizable.PaneGroup direction="horizontal" onLayoutChange={laidOut}>
    <!-- Dragged past its narrowest, the page collapses to nothing
         (expanded); dragged back out of the edge it stands at its
         narrowest, then follows the pointer. Collapsed, it is put away:
         nothing in it takes a press or the keyboard. -->
    <Resizable.Pane
      data-main-pane
      style={`--page: ${(!pageUnder && pageAnchor) || "none"}`}
      collapsedSize={0}
      collapsible
      defaultSize={100 - sideSize}
      drawer={drawerFirst ? "whole" : undefined}
      inert={expanded}
      look="split"
      minSize={MAIN_MIN}
    >
      <!-- Put away, the page keeps the width it goes back to (`pageRest`), so
           a long conversation is laid out neither as it goes nor as it comes
           back. Until the edge has passed over it, it stands out of its pane,
           which has no width left to draw it in, and goes by the pane's name
           for the box outside that is as wide as it is drawn. -->
      <div
        class="anchors-page flex min-h-0 min-w-0 flex-1 data-page-held:flex-none data-page-held:w-page-held data-page-under:absolute data-page-under:inset-y-0 data-page-under:start-0"
        data-page-held={pageRest > 0 || undefined}
        data-page-under={pageUnder || undefined}
        style:--page={pageUnder ? pageAnchor : undefined}
        style:--page-hold={pageRest > 0 ? `${pageRest}px` : undefined}
      >
        {@render main()}
      </div>
    </Resizable.Pane>
    <!-- Expanded, the handle stays on the far edge: it is how the page is
         dragged back out. Expanded, the handle stands on the page area's
         edge, where the sidebar's own grip (Shell.svelte `.grip`, 6px over
         the edge) takes the pointer: its hit area stands just inside the
         surface instead, past the grip, so the page can be dragged back
         out. While a drag sends it there it is still the line between the
         two, and can be caught on it, over the surface's layer. -->
    <Resizable.Handle
      class={moving ? "z-4" : "z-2"}
      data-expanded={(expanded && !trip?.byHand) || undefined}
      data-side-divider={open || !open || undefined}
      data-hidden={!open || undefined}
      drawerAway={drawerFirst}
      {flush}
      look="split"
      onDraggingChange={(dragging) => {
        // A handle caught mid-motion has begun its drag (`catchHandle`).
        if (dragging && !resizing) {
          dragFrom = savedWidth;
        }
        resizing = dragging;
        if (!dragging && expandAsked) {
          // A drag that ends at the edge was never a width: going back
          // gives the one it started from.
          keepWidth(dragFrom);
        }
      }}
      bind:ref={handleBox}
    />
    <!-- Before it is measured, the surface's floor is its own width
         (`floored`; the floor `minSize` holds as a share once the split's
         width is known). The surface is a layout root (`rooted`, its
         `contain`): every change inside it laid the whole page out, the
         conversation and the sidebar with it. -->
    <Resizable.Pane
      data-side-pane
      collapsedSize={0}
      collapsible
      defaultSize={sideSize}
      drawer={drawerFirst ? "away" : undefined}
      floored={!measured && sideSize > 0}
      look="split"
      maxSize={100}
      rooted
      minSize={Math.min(SIDE_MAX, sideMin ?? (sideSize || MAIN_MIN))}
      onResize={(size) => {
        laidShare = size;
        pageAway = size >= WHOLE;
        // Collapsed by the reader's hand (End, or the handle to the near edge)
        // is a size like any other; collapsed by the split (it closes, or
        // opens from nothing) is none of theirs.
        const byHand = resizing || keyed;
        if (collapseAgain && size > 0) {
          collapseAgain = false;
          queueMicrotask(() => sidePane?.resize(0));
          return;
        }
        if (!(open && fits && (size > 0 || byHand))) {
          return;
        }
        // At the far edge the surface is expanded, however it got there.
        if (size >= WHOLE) {
          if (!expandAsked) {
            setExpanded(true);
          }
          return;
        }
        // Off the edge it is not: dragged back out, Back, or collapsed. End
        // from the far edge lands here in one step, with no size between;
        // the pointer passes through them, and both end the expansion here.
        if (expandAsked) {
          collapseAgain = size === 0 && keyed;
          setExpanded(false);
        }
        if (size === 0) {
          return;
        }
        // The reader's width is kept, a size their hand set (the pointer's
        // or a key's) and nothing else: the floor holding it up in a narrow
        // split, or the width a tab stood at as the pane turned to another
        // tab, is not, so each tab opens at its own kept or default width
        // (the Files tab took Preview's width under its own name as the
        // pane turned to it).
        if (resizing || keyed) {
          keepWidth(size);
        }
      }}
      bind:this={sidePane}
    >
      {#if mounted}
        <!-- The layer the surface stands on: its pane's own box, and while it
             carries the edge (`trip.layered`) a box over the page and the
             composer on it (DockBox, `z-1`), from the surface's edge past the
             split's end, that cuts what it holds there, on the page's ground. -->
        <div
          bind:this={layerBox}
          class="h-full w-full data-over:over-page fold-flat data-over:z-3 data-over:overflow-clip data-over:ground-here"
          data-over={trip?.layered || undefined}
          style:--over-at={trip?.layered
            ? `calc(100% - ${surfaceWidth}px)`
            : undefined}
        >
          <!-- Expanded, the card meets the split's edges (SideSurface), so the
               page is drawn at the full width. An inset on every side as deep
               as the card's drop (edge-float, `groups`), so the pane, which
               paneforge clips to its box, never cuts the shadow: the card
               reads as floating. The handle's drag is moved by that inset onto
               the card's leading edge (the owner, 2026-11-12: "the resize bar
               should be on the edge of the card"). Flush, it is the card's own
               ground: a tab narrower than the pane, for the frame before the
               pane turns to it, stands on it. On a layer that carries the
               edge it stands still at the width it lands at, or was last at,
               its end on the pane's. -->
          <div
            bind:this={heldBox}
            data-split-shown={open || undefined}
            hidden={squeezed}
            data-split-flush={flush || undefined}
            data-over={trip?.layered || undefined}
            style:--over-at={trip?.layered
              ? `${surfaceWidth - heldWidth}px`
              : undefined}
            style:--over-width={trip?.layered ? `${heldWidth}px` : undefined}
            class="h-full w-full min-w-xs contain-strict data-over:over-page p-inset data-split-flush:p-0 data-split-flush:ground-above opacity-0 transform-(--surface-off) transition-[opacity] duration-(--duration-slow) ease-out group-data-split-expanded/split:p-0 motion-safe:transition-[opacity,transform] motion-safe:duration-(--duration-slow) data-split-shown:opacity-100 data-split-shown:transform-(--surface-on) data-split-shown:ease-out"
            style:--surface-off="translateX(calc(var(--spacing) * 6))"
            style:--surface-on="translateX(0)"
            in:surfaceIn
            {@attach landKey
              ? land(() => landKey, {
                  mode: "clip",
                  ms: dur("--duration-slow"),
                })
              : undefined}
          >
            {@render side()}
          </div>
        </div>
      {/if}
    </Resizable.Pane>
  </Resizable.PaneGroup>
  {#if trip && !trip.layered}
    <!-- The strip the edge travels, cut at where the panes meet: over the
         surface as it widens, over the page and its composer as it narrows. -->
    <div
      aria-hidden="true"
      class="pointer-events-none over-page z-3 overflow-clip fold-flat contain-strict"
      data-slot="split-strip"
      style:--over-at={trip.offset > 0
        ? `calc(100% - ${surfaceWidth}px)`
        : "0px"}
      style:--over-width={trip.offset > 0
        ? `${surfaceWidth}px`
        : `calc(100% - ${surfaceWidth}px)`}
    >
      <div
        bind:this={panelBox}
        class="absolute inset-y-0 w-full ground-here data-widens:right-full not-data-widens:left-full not-data-widens:data-flush:ground-above"
        data-flush={flush || undefined}
        data-widens={trip.offset > 0 || undefined}
      ></div>
    </div>
  {/if}
  {@render after?.()}
</div>
