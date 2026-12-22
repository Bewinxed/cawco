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
   * Motion: opening or closing in front of the reader grows one side into
   * the other (`sliding`); handed another name to keep its width under, the
   * panes take that name's sizes at once and only the edge between them
   * travels (`turn`, `shutter`); the handle dragged past where a side collapses
   * glides it shut as the pointer crosses, and open again as it comes back
   * (`glide`); a surface opening out of a row the page departed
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
  import { animate } from "#lib/platform/motion/animate.js";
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
     * the frame that handed it over has painted (`turn`).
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
    /** The surface has the whole split, or is sliding to it: the page is out of reach. */
    pageAway?: boolean;
    /**
     * While it slides, the width the page's content keeps, in px: the one the
     * slide lands it at, or the one it had where it lands at nothing
     * (`holdPanes`). It is laid out there once, as the slide starts, and only
     * the panes' boxes move under it. Laid out at
     * the page pane's width on every frame instead, a long conversation's
     * lines rewrapped through the whole slide (SplitSlide.stories.ts at 4x: a
     * frame dropped each way, layout in every frame). While the surface has
     * the whole split it stays held at the width it goes back to, so neither
     * going nor coming back lays it out. 0: held at nothing.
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
  let mainBox = $state<HTMLElement | null>(null);
  let sideBox = $state<HTMLElement | null>(null);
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
  /** Counts the turns to another name's width (`turn`): each is a size asked for. */
  let keptTurn = $state(0);
  /** The next change of size is a turn's: taken at once, its edge drawn by the shutter. */
  let turning = false;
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
      // A key's step is taken at once, whatever was still gliding.
      endGlide();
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
   * it repeats (emil-design-eng). The control and the drag keep the slide.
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
  /** The split is sliding: the reader is watching it open or close. */
  let sliding = $state(false);
  /**
   * A side the handle was dragged past its collapse point is gliding shut,
   * or open again (`glide`).
   */
  let gliding = $state(false);
  /** One side is growing into the other in front of the reader. */
  const moving = $derived(sliding || gliding);
  let glides: Animation[] = [];
  /** The panes' shares as they were last laid out, [page, surface], in percent. */
  let laid: number[] = [];
  /** The surface's share when it, and when the page, was last laid out with any room at all. */
  let surfaceStood = 0;
  let pageStood = 0;
  /** A pane's share as it is drawn this moment, mid-motion or at rest. */
  const drawnShare = (box: HTMLElement): number =>
    Number(getComputedStyle(box).flexGrow);
  /**
   * The width the surface keeps while its pane moves over it, px; 0 at
   * rest (`holdPanes`).
   */
  let surfaceHold = $state(0);
  /**
   * The page's words and the surface each keep one width while their boxes
   * move over them, on every slide and glide: the one they land at, or,
   * landing at nothing, the one they were last laid out at: reckoned, never
   * measured, since a box read here laid the conversation out for the
   * reading alone. `share` is the surface's there, in percent. The surface
   * stands on its pane's far end (design.css `w-surface-held`), so the
   * pane's edge moves over it. Shut, the divider goes too, and the page has
   * its pixel.
   * Laid out at the pane's width as it moved, every frame of a slide laid
   * out the whole surface: Library's cards changed columns, and its "N more"
   * counted again, at each of them.
   */
  function holdPanes(share: number): void {
    pageHold =
      share === 0 && !open ? laidWidth : pageAt(share) || pageAt(pageStood);
    surfaceHold = widthAt(share) || widthAt(surfaceStood);
  }
  /** The width the page keeps at rest: the one it goes back to while the surface has the whole split; 0, its pane's own, beside it. */
  const pageRest = $derived(
    expanded && measured ? pageAt(heldShare(untrack(() => savedWidth))) : 0
  );
  /** Both panes take the widths they rest at again. */
  function letPanesGo(): void {
    pageHold = pageRest;
    surfaceHold = 0;
  }
  function endGlide(): void {
    if (!gliding) {
      return;
    }
    const runs = glides;
    glides = [];
    for (const run of runs) {
      run.cancel();
    }
    gliding = false;
    letPanesGo();
  }
  /**
   * The panes go from where they are drawn to where they are laid out, on the
   * slide's clock and curves. Only the start is a keyframe: the end is the
   * panes' own share, so a pointer that goes on moving the handle meanwhile
   * moves what they glide to, and a glide begun over another starts from
   * where that one had got to.
   */
  function glide(): void {
    if (!(mainBox && sideBox)) {
      return;
    }
    const from = [mainBox, sideBox].map((box) => ({
      box,
      drawn: drawnShare(box),
    }));
    const [, surfaceShare] = laid;
    holdPanes(surfaceShare);
    for (const run of glides) {
      run.cancel();
    }
    const timing = {
      duration: dur("--duration-slow"),
      easing: ease(surfaceShare === 0 ? "--ease-in-out" : "--ease-drawer"),
    };
    const runs = from.map(({ box, drawn }) =>
      animate(box, [{ flexGrow: `${drawn}`, offset: 0 }], timing)
    );
    glides = runs;
    gliding = true;
    Promise.allSettled(runs.map((run) => run.finished)).then(() => {
      if (glides === runs) {
        endGlide();
      }
    });
  }
  /**
   * The group is laid out again. A drag moves the handle one to one, until a
   * side collapses or comes back: that step is no longer the pointer's own,
   * so it glides. It glides as the pointer crosses, the button still down,
   * since that is where the handle stops answering to the hand: the side
   * shows it is going while the hand can still bring it back.
   */
  function laidOut(sizes: number[]): void {
    const was = laid;
    laid = sizes;
    const [page, surface] = sizes;
    if (page > 0) {
      pageStood = surface;
    }
    if (surface > 0) {
      surfaceStood = surface;
    }
    if (!resizing) {
      return;
    }
    const shutBefore = was.indexOf(0);
    const shutNow = sizes.indexOf(0);
    if (shutBefore !== shutNow && motionOk.current) {
      glide();
    } else if (gliding && sizes[0] > 0) {
      pageHold = pageAt(surface);
      if (surface > 0) {
        surfaceHold = widthAt(surface);
      }
    }
  }
  /**
   * A press on the handle while the split moves takes it from where it is
   * drawn: the split goes to what a drag with its handle there would stand
   * at (a side under half its narrowest shut, under its narrowest at it),
   * laid out before the press reaches paneforge, whose drag starts from it.
   */
  function catchHandle(event: PointerEvent): void {
    if (!(
      moving &&
      mainBox &&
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
    const pageShare = stand(drawnShare(mainBox), MAIN_MIN);
    const slid = sliding;
    dragFrom = savedWidth;
    resizing = true;
    sliding = false;
    sidePane?.resize(stand(100 - pageShare, sideMin ?? 0));
    if (slid && motionOk.current) {
      glide();
    }
  }
  /** The surface's share as its pane was last laid out, in percent. */
  let laidShare = $state(untrack(() => sideSize));
  pageAway = untrack(() => laidShare >= WHOLE);
  /**
   * The share the surface closes from, while it slides shut in front of the
   * reader; null otherwise. The pane is laid out at it until the slide takes
   * it to nothing (`layoutSize`): paneforge lays the group out again the
   * moment its `defaultSize` changes, so closing, which made that 0, had shut
   * the pane before the slide began (the owner's pin 48, 2026-12-17: "it
   * snaps shut instead of animating").
   */
  let shutting = $state<number | null>(null);
  let stoodOpen = untrack(() => open && fits);
  $effect.pre(() => {
    const stands = open && fits;
    if (stands) {
      shutting = null;
    } else if (stoodOpen && untrack(() => visible) && motionOk.current) {
      shutting = untrack(() => laidShare) || null;
    }
    stoodOpen = stands;
  });
  /** The share paneforge lays the surface out at. */
  const layoutSize = $derived(shutting ?? sideSize);
  /**
   * The surface open with no room: the handle taken to the far edge, by the
   * keyboard's End or the pointer alike, collapses its pane to nothing (the
   * APG window splitter's End "may completely collapse the secondary pane").
   * Its card is not drawn then, nor reached by the keyboard: held at its
   * narrowest it stood past the screen's edge (1440..1760 at 1440). Opening
   * and closing slide as they did; a share coming back draws it again.
   */
  const squeezed = $derived(open && laidShare === 0 && !moving);
  /** The surface is drawn: open as the split is made, it is from the first paint. */
  let mounted = $state(untrack(() => open && sideSize > 0));
  /** A surface opening out of a departed row: it clips open from it. */
  let fromRow = $state(false);

  /**
   * The edge between the panes on its way to where a turn laid it out, from
   * where it was drawn: the surface's width at each, in px; null at rest.
   * The panes stand at their sizes from its first frame. What moves is one
   * panel over the strip between the two, the divider on its edge, by a
   * transform alone: the surface's ground leaving the page as the surface
   * narrows, the page's leaving the surface as it widens. Slid by the panes' own share
   * instead, every frame of a tab's switch laid out the split and drew the
   * page again on the main thread.
   */
  let shutter = $state.raw<{ from: number; to: number } | null>(null);
  let shutterBox = $state<HTMLElement>();
  /** The surface's width as it is drawn this moment, in px: its edge's, mid-travel too. */
  function drawnWidth(): number {
    const end = root?.getBoundingClientRect().right ?? 0;
    if (shutter && shutterBox) {
      const { left, right } = shutterBox.getBoundingClientRect();
      return end - (shutter.to > shutter.from ? right : left + DIVIDER);
    }
    return sideBox?.getBoundingClientRect().width ?? 0;
  }
  const travels = (node: HTMLElement) => {
    const now = shutter;
    if (!now) {
      return;
    }
    const run = animate(
      node,
      [{ translate: "0" }, { translate: `${now.from - now.to}px` }],
      {
        duration: dur("--duration-slow"),
        easing: ease("--ease-drawer"),
        fill: "both",
      }
    );
    run.finished.then(
      () => {
        if (shutter === now) {
          shutter = null;
        }
      },
      () => undefined
    );
    return () => run.cancel();
  };
  /** Takes the state kept under `name`: its width, and whether it has the whole split. */
  function takeKept(name: string, kept: KeptSplit | null): void {
    savedWidth = widthOf(kept);
    expandAsked = kept?.expanded === true;
    if (name !== standsAt) {
      standsAt = name;
      keptTurn += 1;
    }
  }
  /**
   * The panes turn to `name`'s sizes in front of the reader. Beside the page
   * at both, they are laid out there at once and the edge travels
   * (`shutter`); to or from the whole split it is an expansion, which slides
   * as Expand does.
   */
  function turn(name: string, kept: KeptSplit | null): void {
    const whole = expandAsked;
    const from = drawnWidth();
    takeKept(name, kept);
    if (whole || expandAsked) {
      return;
    }
    turning = true;
    const to = widthAt(sideSize);
    shutter =
      motionOk.current && Math.abs(to - from) >= 1 ? { from, to } : null;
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
        return afterPaint(() => turn(name, kept));
      }
      takeKept(name, kept);
    });
  });
  /** The split stands where it will: measured, and its pane has said it splits. */
  const settled = $derived(measured && !drawerFirst);
  /** Whether the split had its measured size the last time it was sized: a size taken first from the measure is taken at once. */
  let sizedBefore = false;
  $effect(() => {
    const opening = open && fits;
    // Expanding or going back is a change of size in front of the reader: it
    // slides as opening does.
    const full = expanded;
    // Another name's width is a size asked for.
    // biome-ignore lint/complexity/noVoid: read for its change alone
    void keptTurn;
    const turned = turning;
    turning = false;
    const pane = sidePane;
    // The split's first size with its width known (the first paint's, or a
    // pane shown after it stood unmeasured) stands where the split already
    // stood: what it was before is no place in front of the reader.
    const sized = settled;
    const fromUnsized = !sizedBefore;
    sizedBefore = sized;
    // The handle reaching the edge or leaving it is the hand's own size, the
    // pointer's or a key's: nothing slides under it, nor puts it back.
    if (!pane || untrack(() => resizing) || keyed) {
      return;
    }
    // Shut and drawn shut (the page's load, a conversation with nothing
    // beside it): nothing moves, so nothing slides. Played anyway, the
    // collapse that changed nothing read every animation under the split
    // in the frame after the page hydrated.
    // Read for this run alone: heard, its own collapse ended the slide it began.
    if (!opening && untrack(() => pane.isCollapsed())) {
      sliding = false;
      shutting = null;
      return;
    }
    if (opening) {
      fromRow =
        untrack(() => !mounted) && landKey !== undefined && departing(landKey);
      mounted = true;
    }
    // The slide has the panes from here, and the edge with them.
    untrack(endGlide);
    if (!turned) {
      shutter = null;
    }
    const snapped = snapNext || turned;
    snapNext = false;
    const seen =
      untrack(() => visible && !fromRow) &&
      motionOk.current &&
      !snapped &&
      !fromUnsized;
    sliding = seen;
    if (seen) {
      // `sideSize` is the surface's share it slides to: 0 shut, 100 expanded.
      untrack(() => holdPanes(sideSize));
    } else {
      letPanesGo();
    }
    let settle = 0;
    let gone = false;
    // The size is this page's own, held to the floor (`sideSize`): paneforge
    // refuses a resize under a pane's `minSize` outright rather than
    // clamping it, so the size asked for is one it takes.
    // A collapse taken at once is a resize to nothing: paneforge's
    // `collapse()` marks the pane collapsing (`data-pane-state`), which the
    // stylesheet glides on whatever asked for it (app.css, a split's panes
    // gliding while one collapses), so a phone's split, closed the frame its
    // pane said it takes the sheet, slid shut over the conversation.
    const size = () => {
      if (opening) {
        pane.resize(full ? 100 : untrack(() => sideSize));
      } else if (seen) {
        pane.collapse();
      } else {
        pane.resize(0);
      }
    };
    // A size taken at once is taken in this flush, so the frame it paints
    // in stands at it: put off to the next frame, the surface stood a frame
    // at its last size (a phone's split, shown for the frame between its
    // pane saying it takes the sheet and the collapse). A slide starts from
    // the size laid out now, in the next frame.
    // What paneforge reads as it sizes is none of what this runs for: heard,
    // the size taken ran it again, and slid to where it had just been put.
    if (!seen) {
      shutting = null;
      untrack(size);
    }
    const frame = requestAnimationFrame(() => {
      if (seen) {
        size();
      }
      settle = requestAnimationFrame(() => {
        fromRow = false;
        // The slide ends when the panes land, on their own clock: a timer
        // beside it took the transition away from under a run held still.
        if (seen) {
          const runs = (root?.getAnimations({ subtree: true }) ?? []).filter(
            (run) =>
              run instanceof CSSTransition &&
              run.transitionProperty === "flex-grow"
          );
          Promise.allSettled(runs.map((run) => run.finished)).then(() => {
            if (!(gone || gliding)) {
              sliding = false;
              letPanesGo();
              shutting = null;
            }
          });
        }
      });
    });
    const timer = opening
      ? undefined
      : setTimeout(
          () => {
            mounted = false;
          },
          motionOk.current ? dur("--duration-slow") : 1
        );
    return () => {
      gone = true;
      // A slide cut short (a drag taking the handle) lets the page go; a
      // glide under way holds it for itself. Read off its runs: a teardown
      // reads a state as it was before the change it runs for.
      if (glides.length === 0) {
        letPanesGo();
      }
      cancelAnimationFrame(frame);
      cancelAnimationFrame(settle);
      clearTimeout(timer);
    };
  });

  // At rest the page keeps the width it rests at. After the sizing above,
  // whose teardown lets the panes go as they stood before the change.
  $effect(() => {
    const rest = pageRest;
    if (!untrack(() => moving)) {
      pageHold = rest;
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

<!-- Opening or closing in front of the reader grows one side into the
     other: the split's size change is the information. Opening decelerates
     into place on the drawer curve; closing is a morph on --ease-in-out.
     The page's words keep one width from the slide's start
     (`pageHold`), so the slide lays out only the panes' boxes. Any other
     size — a drag, a turn to another name's, a pane sized off screen — is
     taken at once. -->
<div
  data-slot="side-split"
  data-split-expanded={expanded || undefined}
  data-split-open={open || undefined}
  data-split-opening={(sliding && open) || undefined}
  data-split-resizing={resizing || undefined}
  data-split-sliding={moving || undefined}
  class="group/split relative flex min-h-0 min-w-0 flex-1"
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
      data-opening={(sliding && open) || undefined}
      data-sliding={sliding || undefined}
      style={`--page: ${pageAnchor ?? "none"}`}
      collapsedSize={0}
      collapsible
      defaultSize={100 - layoutSize}
      drawer={drawerFirst ? "whole" : undefined}
      inert={expanded}
      look="split"
      minSize={MAIN_MIN}
      bind:ref={mainBox}
    >
      <!-- While the split slides, the page keeps one width (`pageHold`), laid
           out once as the slide starts, and its pane, which clips, moves its
           box over it: a long conversation is never laid out again frame by
           frame. -->
      <div
        class="flex min-h-0 min-w-0 flex-1 data-page-held:flex-none data-page-held:w-page-held"
        data-page-held={pageHold > 0 || undefined}
        style:--page-hold={pageHold > 0 ? `${pageHold}px` : undefined}
      >
        {@render main()}
      </div>
    </Resizable.Pane>
    <!-- Expanded, the handle stays on the far edge: it is how the page is
         dragged back out. Expanded, the handle stands on the page area's
         edge, where the sidebar's own grip (Shell.svelte `.grip`, 6px over
         the edge) takes the pointer: its hit area stands just inside the
         surface instead, past the grip, so the page can be dragged back
         out. While it glides there it is still the line between the two,
         and can be caught on it. -->
    <Resizable.Handle
      class="z-2"
      data-expanded={(expanded && !gliding) || undefined}
      data-side-divider={open || !open || undefined}
      data-hidden={!(open || moving || shutting !== null) || undefined}
      data-leaving={!open || undefined}
      drawerAway={drawerFirst}
      {flush}
      look="split"
      onDraggingChange={(dragging) => {
        // A handle caught mid-motion has begun its drag (`catchHandle`).
        if (dragging && !resizing) {
          dragFrom = savedWidth;
        }
        shutter = null;
        resizing = dragging;
        if (!dragging && expandAsked) {
          // A drag that ends at the edge was never a width: going back
          // gives the one it started from.
          keepWidth(dragFrom);
        }
      }}
    />
    <!-- Before it is measured, the surface's floor is its own width
         (`floored`; the floor `minSize` holds as a share once the split's
         width is known). The surface is a layout root (`rooted`, its
         `contain`): every change inside it laid the whole page out, the
         conversation and the sidebar with it. -->
    <Resizable.Pane
      data-opening={(sliding && open) || undefined}
      data-side-pane
      data-sliding={sliding || undefined}
      collapsedSize={0}
      collapsible
      defaultSize={layoutSize}
      drawer={drawerFirst ? "away" : undefined}
      floored={!measured && layoutSize > 0}
      look="split"
      maxSize={100}
      rooted
      minSize={Math.min(SIDE_MAX, sideMin ?? (layoutSize || MAIN_MIN))}
      onResize={(size) => {
        laidShare = size;
        pageAway = size >= WHOLE;
        // Collapsed by the reader's hand (End, or the handle to the near edge)
        // is a size like any other; collapsed by the split (it closes, or
        // opens from nothing) is none of theirs.
        const byHand = resizing || keyed;
        if (collapseAgain && size > 0) {
          collapseAgain = false;
          queueMicrotask(() => sidePane?.collapse());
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
      bind:ref={sideBox}
      bind:this={sidePane}
    >
      {#if mounted}
        <!-- Expanded, the card meets the split's edges (SideSurface), so the
             page is drawn at the full width; its inset goes on the slide's
             clock. An inset on every side as deep as the card's drop (edge-float,
             `groups`), so the pane, which paneforge clips to its box, never
             cuts the shadow: the card reads as floating. The handle's drag
             is moved by that inset onto the card's leading edge (the owner,
             2026-11-12: "the resize bar should be on the edge of the
             card"). Flush, it is the card's own ground: a tab narrower
             than the pane, for the frame before the pane turns to it, stands
             on it. -->
        <div
          data-split-shown={open || undefined}
          hidden={squeezed}
          data-split-flush={flush || undefined}
          data-held={surfaceHold > 0 || undefined}
          style:--surface-hold={surfaceHold > 0
            ? `${surfaceHold}px`
            : undefined}
          class="h-full w-full min-w-xs contain-strict data-held:w-surface-held p-inset data-split-flush:p-0 data-split-flush:ground-above opacity-0 transform-(--surface-off) transition-[opacity] duration-(--duration-slow) ease-out group-data-split-expanded/split:p-0 motion-safe:transition-[opacity,transform] motion-safe:duration-(--duration-slow) data-split-shown:opacity-100 data-split-shown:transform-(--surface-on) data-split-shown:ease-out motion-safe:in-data-split-sliding:data-split-shown:transition-split-surface"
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
      {/if}
    </Resizable.Pane>
  </Resizable.PaneGroup>
  {#if shutter}
    <!-- Over the composer too, which stands on the page (DockBox, `z-1`). -->
    {#key shutter}
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-y-0 z-3 shutter-strip contain-strict"
        data-slot="split-shutter"
        style:--strip-at={`${Math.min(shutter.from, shutter.to)}px`}
        style:--strip-width={`${Math.abs(shutter.from - shutter.to) + DIVIDER}px`}
      >
        <div
          bind:this={shutterBox}
          class="size-full border-ui border-s ground-above data-widens:border-s-0 data-widens:border-e data-widens:ground-here"
          data-widens={shutter.to > shutter.from || undefined}
          {@attach travels}
        ></div>
      </div>
    {/key}
  {/if}
  {@render after?.()}
</div>
