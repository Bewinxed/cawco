<script lang="ts">
  /**
   * A page and the surface beside it, in one resizable split (paneforge):
   * the page's own content on one side, and on the other what it opened —
   * a conversation's plan or preview (SideSplit), a project's task (the
   * project page). The page stays live beside it (DESIGN.md, The Open Page
   * Rule): nothing in it is put away while the surface is open.
   *
   * The surface's width is the page's own, kept across visits under
   * `keys.width`. It can take the whole split, in place: the handle dragged
   * past the page's narrowest collapses the page to nothing, and the head's
   * Expand (expand.ts) moves the handle there. Both are one state,
   * expanded, kept under `keys.expanded`. Back (`backLabel`), Esc once the
   * surface's own Esc has nothing left to close (`onescape`), or the handle
   * dragged back out gives the split back: at the last width beside it, or
   * from the page's narrowest under the pointer. Closing the surface ends
   * the expansion.
   *
   * A page that is a column of its own beside the surface (`mainCap`, a
   * project's Home beside its file) stands at that width, in px, and the
   * surface takes the rest of the split, its kept width set aside.
   *
   * Motion: opening or closing in front of the reader grows one side into
   * the other (`sliding`); a surface opening out of a row the page departed
   * (`landKey`, motion/share) clips open from it; a split sized off screen
   * takes its size at once.
   */
  import type { Snippet } from "svelte";
  import { untrack } from "svelte";
  import type { TransitionConfig } from "svelte/transition";
  import * as Resizable from "#lib/components/ui/resizable/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import {
    dur,
    easeOut,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import {
    waiting as departing,
    land,
  } from "#lib/platform/motion/share.svelte.js";
  import { store, stored, unstore } from "#lib/platform/storage.js";
  import { track } from "#lib/platform/track.js";
  import { setSideExpand } from "./expand";
  import { SIDE_FLOOR_PX } from "./floor";

  let {
    open,
    keys,
    backLabel,
    visible = true,
    active = true,
    defaultWidth = 45,
    mainCap,
    landKey,
    onescape,
    share = $bindable(0),
    root = $bindable(),
    main,
    side,
    after,
  }: {
    /** The surface is open beside the page: on a desk, with something to show. */
    open: boolean;
    /** Where the surface's width and its expansion are kept for this page. */
    keys: { expanded: string; width: string };
    /** What Expand's way back says: "Back to conversation", "Back to board". */
    backLabel: string;
    /** The page is on screen: a split sized off screen takes its size at once. */
    visible?: boolean;
    /** The page is its group's active tab: Esc is heard only there. */
    active?: boolean;
    /** The surface's share when none is kept, in percent. */
    defaultWidth?: number;
    /** The page's width beside the surface, in px, when the page is a column of its own: the surface takes the rest. */
    mainCap?: number;
    /** A share key (motion/share) the surface lands from when it was departed. */
    landKey?: string;
    /** The surface's own Esc, before the split's: it marks the key used when it took it. */
    onescape?: (event: KeyboardEvent) => void;
    /** The surface's share of the width, in percent: 0 while closed. */
    share?: number;
    root?: HTMLDivElement;
    /** The page's side. */
    main: Snippet;
    /** The surface. */
    side: Snippet;
    /** What stands in the split beside its panes: a phone's sheets. */
    after?: Snippet;
  } = $props();

  let sidePane = $state<ReturnType<typeof Resizable.Pane>>();
  /** The page's own width for the surface, in percent: read untracked. */
  let savedWidth = untrack(() => defaultWidth);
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
      setTimeout(() => {
        keyed = false;
        collapseAgain = false;
      });
    }
  }
  /**
   * The page's narrowest share beside the surface. Dragged past it, the page
   * collapses to nothing: the surface is expanded.
   */
  const MAIN_MIN = 30;
  /** The surface's widest share beside the page. */
  // @limit measured: the whole split less the page's narrowest share, MAIN_MIN: 70 percent of the split
  const SIDE_MAX = 100 - MAIN_MIN;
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
  /** The page's column (`mainCap`) as a share of the panes' room; null without one, or until measured. */
  const capShare = $derived(
    mainCap !== undefined && laidWidth > DIVIDER
      ? (mainCap / (laidWidth - DIVIDER)) * 100
      : null
  );
  /** The page's narrowest share: its column where it is one narrower than MAIN_MIN. */
  const mainMin = $derived(
    capShare === null ? MAIN_MIN : Math.min(MAIN_MIN, capShare)
  );
  /** The surface's widest share beside the page: the whole split less the page's narrowest. */
  const sideMax = $derived(capShare === null ? SIDE_MAX : 100 - mainMin);
  /** The surface's floor (SIDE_FLOOR_PX), as a share of the panes' room; null until measured. */
  const sideMin = $derived(
    laidWidth > DIVIDER ? (SIDE_FLOOR_PX / (laidWidth - DIVIDER)) * 100 : null
  );
  /** The split can hold the surface at its floor. */
  const fits = $derived(sideMin !== null && sideMin <= sideMax);

  /**
   * The surface has the whole split, by Expand or by the handle dragged to
   * the far edge: one state, kept per page beside its width. Read as the
   * split is made, so its first layout is the kept one.
   */
  let expandAsked = $state(
    stored(
      "local",
      untrack(() => keys.expanded)
    ) === "1"
  );
  /** The surface has the whole split: asked, and open on a desk. */
  const expanded = $derived(expandAsked && open && fits);
  /** The last width beside the page, kept for the next visit and for going back. */
  function keepWidth(size: number): void {
    savedWidth = size;
    store("local", keys.width, String(size));
  }
  function setExpanded(next: boolean): void {
    expandAsked = next;
    if (next) {
      store("local", keys.expanded, "1");
    } else {
      unstore("local", keys.expanded);
    }
  }
  setSideExpand({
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
  });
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
    if (!(open && fits && sideMin !== null)) {
      return 0;
    }
    if (expanded) {
      return 100;
    }
    if (capShare !== null) {
      return Math.max(100 - capShare, sideMin);
    }
    return Math.min(
      sideMax,
      Math.max(
        untrack(() => savedWidth),
        sideMin
      )
    );
  });
  /** The split is sliding: the reader is watching it open or close. */
  let sliding = $state(false);
  /**
   * While it slides, the page's width as the slide will land it, in px: its
   * content is laid out at that width once, as the slide starts, and only
   * the panes' boxes move under it (app.css `[data-page-held]`). Laid out at
   * the page pane's width on every frame instead, a long conversation's
   * lines rewrapped through the whole slide (SplitSlide.stories.ts at 4x: a
   * frame dropped each way, layout in every frame). 0: held at nothing.
   */
  let pageHold = $state(0);
  /** The surface's share as its pane was last laid out, in percent. */
  let laidShare = $state(untrack(() => share));
  /**
   * The surface open with no room: the handle taken to the far edge, by the
   * keyboard's End or the pointer alike, collapses its pane to nothing (the
   * APG window splitter's End "may completely collapse the secondary pane").
   * Its card is not drawn then, nor reached by the keyboard: held at its
   * narrowest it stood past the screen's edge (1440..1760 at 1440). Opening
   * and closing slide as they did; a share coming back draws it again.
   */
  const squeezed = $derived(open && laidShare === 0 && !sliding);
  let mounted = $state(false);
  /** A surface opening out of a departed row: it clips open from it. */
  let fromRow = $state(false);

  $effect(() => {
    const kept = Number(stored("local", keys.width));
    savedWidth = kept > 0 ? Math.min(SIDE_MAX, kept) : defaultWidth;
    expandAsked = stored("local", keys.expanded) === "1";
  });
  $effect(() => {
    const opening = open && fits;
    // Expanding or going back is a change of size in front of the reader: it
    // slides as opening does.
    const full = expanded;
    const pane = sidePane;
    // The handle reaching the edge or leaving it is the hand's own size, the
    // pointer's or a key's: nothing slides under it, nor puts it back.
    if (!pane || untrack(() => resizing) || keyed) {
      return;
    }
    if (opening) {
      fromRow =
        untrack(() => !mounted) && landKey !== undefined && departing(landKey);
      mounted = true;
    }
    const snapped = snapNext;
    snapNext = false;
    const seen =
      untrack(() => visible && !fromRow) && motionOk.current && !snapped;
    sliding = seen;
    // The surface's share it slides to, and the page's width beside it then.
    // Expanded, the page is nothing and out of sight: nothing is held.
    let target = 0;
    if (opening) {
      target = full ? 100 : untrack(() => sideSize);
    }
    const landing = untrack(
      () => ((laidWidth - DIVIDER) * (100 - target)) / 100
    );
    pageHold = seen && landing > 0 && target < 100 ? landing : 0;
    let settle = 0;
    let gone = false;
    // The size is this page's own, held to the floor (`sideSize`): paneforge
    // refuses a resize under a pane's `minSize` outright rather than
    // clamping it, so the size asked for is one it takes.
    const frame = requestAnimationFrame(() => {
      if (opening) {
        pane.resize(full ? 100 : untrack(() => sideSize));
      } else {
        pane.collapse();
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
            if (!gone) {
              sliding = false;
              pageHold = 0;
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
          motionOk.current ? dur("--duration-panel") : 1
        );
    return () => {
      gone = true;
      // A slide cut short (a drag taking the handle) lets the page go.
      pageHold = 0;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(settle);
      clearTimeout(timer);
    };
  });

  /**
   * The page's column coming, going or changing its share (another view, a
   * window resized) while the surface stands beside it: the panes take their
   * sizes at once, as any size off the reader's hand does. Opening and
   * closing keep their slide (above): the column is no part of either.
   */
  $effect(() => {
    track(capShare);
    untrack(() => {
      if (sidePane && open && fits && !expanded && !resizing && laidShare > 0) {
        sidePane.resize(sideSize);
      }
    });
  });

  /**
   * The surface mounting already open slides --pop-rise in from the edge it opens
   * against and fades up (--duration-panel, --ease-out), the same move its class
   * transition makes when it opens later. Reduced motion keeps the fade.
   */
  function surfaceIn(_node: Element): TransitionConfig {
    if (!open || fromRow) {
      return { duration: 0 };
    }
    const still = !motionOk.current;
    return {
      duration: dur("--duration-panel"),
      easing: easeOut,
      css: (t, u) =>
        still
          ? `opacity: ${t}`
          : `opacity: ${t}; transform: translateX(calc(var(--pop-rise) * ${u}));`,
    };
  }
</script>

<svelte:window onkeydown={escapeExpanded} />

<!-- Opening or closing in front of the reader grows one side into the
     other: the split's size change is the information. Opening decelerates
     into place on the drawer curve; closing is a morph on --ease-in-out.
     The page's words take their landing width as the slide starts
     (`pageHold`), so the slide lays out only the panes' boxes. Any other
     size — a drag, a pane sized off screen — is taken at once. -->
<div
  data-slot="side-split"
  data-split-expanded={expanded || undefined}
  data-split-open={open || undefined}
  data-split-opening={(sliding && open) || undefined}
  data-split-resizing={resizing || undefined}
  data-split-sliding={sliding || undefined}
  class="group/split flex min-h-0 min-w-0 flex-1"
  onkeydowncapture={handleKey}
  role="presentation"
  bind:this={root}
  {@attach measureSplit}
>
  <Resizable.PaneGroup direction="horizontal">
    <!-- Dragged past its narrowest, the page collapses to nothing
         (expanded); dragged back out of the edge it stands at its
         narrowest, then follows the pointer. Collapsed, it is put away:
         nothing in it takes a press or the keyboard. -->
    <Resizable.Pane
      data-main-pane
      data-opening={(sliding && open) || undefined}
      data-page-held={pageHold > 0 || undefined}
      data-sliding={sliding || undefined}
      style={pageHold > 0 ? `--page-hold: ${pageHold}px` : undefined}
      collapsedSize={0}
      collapsible
      defaultSize={100 - sideSize}
      inert={expanded}
      look="split"
      minSize={mainMin}
    >
      {@render main()}
    </Resizable.Pane>
    <!-- Expanded, the handle stays on the far edge: it is how the page is
         dragged back out. Expanded, the handle stands on the page area's
         edge, where the sidebar's own grip (Shell.svelte `.grip`, 6px over
         the edge) takes the pointer: its hit area stands just inside the
         surface instead, past the grip, so the page can be dragged back
         out. -->
    <Resizable.Handle
      data-expanded={expanded || undefined}
      data-side-divider={open || !open || undefined}
      data-hidden={!open || undefined}
      class="z-2"
      look="split"
      onDraggingChange={(dragging) => {
        resizing = dragging;
        if (dragging) {
          dragFrom = savedWidth;
        } else if (expandAsked) {
          // A drag that ends at the edge was never a width: going back
          // gives the one it started from.
          keepWidth(dragFrom);
        }
      }}
    />
    <Resizable.Pane
      data-opening={(sliding && open) || undefined}
      data-side-pane
      data-sliding={sliding || undefined}
      collapsedSize={0}
      collapsible
      defaultSize={sideSize}
      look="split"
      maxSize={100}
      minSize={Math.min(sideMax, sideMin ?? mainMin)}
      onResize={(size) => {
        share = size;
        laidShare = size;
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
        // The reader's width is kept; the floor holding it up in a narrow
        // split is not, so a wider one opens at the width they chose. Beside
        // a page's column the width is the column's, never kept.
        if (capShare === null && (resizing || size > (sideMin ?? 0) + 0.01)) {
          keepWidth(size);
        }
      }}
      bind:this={sidePane}
    >
      {#if mounted}
        <!-- Expanded, the card meets the split's edges (SideSurface), so the
             page is drawn at the full width; its inset goes on the slide's
             clock. An inset on every side as deep as the card's drop (shadow-md,
             space-4), so the pane, which paneforge clips to its box, never
             cuts the shadow: the card reads as floating. The handle's drag
             is moved by that inset onto the card's leading edge (the owner,
             2026-11-12: "the resize bar should be on the edge of the
             card"). -->
        <div
          data-split-shown={open || undefined}
          hidden={squeezed}
          class="w-full min-w-c-side-surface-min p-space-4 opacity-0 transform-(--surface-off) transition-[opacity] duration-(--duration-panel) ease-out group-data-split-expanded/split:p-0 motion-safe:transition-[opacity,transform] motion-safe:duration-(--duration-panel) data-split-shown:opacity-100 data-split-shown:transform-(--surface-on) data-split-shown:ease-out motion-safe:in-data-split-sliding:data-split-shown:transition-split-surface"
          style:--surface-off="translateX(var(--spacing-space-7))"
          style:--surface-on="translateX(0)"
          in:surfaceIn
          {@attach landKey
            ? land(() => landKey, {
                mode: "clip",
                ms: dur("--duration-panel"),
              })
            : undefined}
        >
          {@render side()}
        </div>
      {/if}
    </Resizable.Pane>
  </Resizable.PaneGroup>
  {@render after?.()}
</div>
