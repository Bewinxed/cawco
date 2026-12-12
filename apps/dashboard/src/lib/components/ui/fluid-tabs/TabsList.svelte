<script lang="ts" module>
  import { SEGMENTED_TRACK } from "#lib/components/ui/segmented/index.js";
  import { tv } from "#lib/utils.js";

  /**
   * The track's recipe (DESIGN.md, Fluid tabs). Its size
   * ladder is custom properties every tab reads (TabItem): the pad and the
   * item add up to the control height, 36px by default and 28px compact, so
   * the control lines up with the buttons, selects and inputs beside it; a
   * finger takes one step up the ladder, its shape unchanged. The overlays
   * and items share one corner: on the segmented track the one
   * tailwind-super-corners leaves inside its `rounded-pill p-space-1`
   * (`sc-concentric`); flat, with no track drawn round them, `rounded-sm`.
   *
   * - `flat`: no well and no shelf. The items stand on the bar's own
   *   ground as words in the muted ink, the chosen one in the strong ink on
   *   a soft filled pill (the segment, flat: the interface grey, no lift),
   *   which glides to the next one chosen; a resting pointer lights the
   *   kit's hover ghost.
   * - `fill`: the track spans its row and its segments share it evenly (a
   *   sheet's or a pane's lists under its bar, HIG Segmented controls),
   *   each label giving way inside its own ellipsis.
   * - `scrollable`: hugs its items and gives way, never grows, when its row
   *   is narrower than they are; the edges fade the tabs past them
   *   (`kit-edge-fade`), and a chosen tab is brought clear of each fade.
   */
  const tabsListVariants = tv({
    base: "relative inline-flex flex-none select-none items-center gap-space-1 p-tabs-pad [--gap:var(--spacing-space-1)] [--px:var(--spacing-tabs-list-px)] [--text:var(--text-base)] coarse:[--item:var(--spacing-space-8)]",
    variants: {
      size: {
        default: "",
        compact:
          "[--px:var(--spacing-space-3)] coarse:[--item:var(--spacing-row-compact)]",
      },
      variant: {
        /* The kit's one segmented recipe (ui/segmented): its recessed
           track, pad, segment height and concentric corners (in a bar's
           glass the switch is BarSegments); the chosen segment lifted
           (theme.css `lift`). */
        segmented: SEGMENTED_TRACK,
        flat: "rounded-none bg-transparent [--flare:0px] [--item:var(--spacing-control-sm)] [--overlap:0px] [--pad:0px] [--radius:var(--radius-sm)]",
      },
      fill: {
        true: "flex w-full min-w-0 [&>[data-slot=ff-tab]]:min-w-0 [&>[data-slot=ff-tab]]:flex-1 [&_[data-slot=hit]]:justify-center",
      },
      scrollable: {
        true: "kit-edge-fade no-scrollbar min-w-0 max-w-full flex-[0_1_auto] overflow-x-auto overflow-y-hidden scroll-ps-fade-len scroll-pe-fade-len [&>[data-slot=ff-tab]]:shrink-0 data-landing:snap-x data-landing:snap-mandatory [&[data-landing]_[data-tab-item-selected]]:snap-end",
      },
    },
    compoundVariants: [
      // Compact, the segmented groove holds 24px segments a row's pad in: 28px in all.
      {
        variant: "segmented",
        size: "compact",
        class: "[--item:var(--spacing-space-6)] [--pad:var(--spacing-space-1)]",
      },
    ],
  });
</script>

<script lang="ts">
  /**
   * The segmented control's track. Two overlays travel under the items —
   * the active segment and the focus ring — positioned from measurements,
   * which is what lets one element slide between tabs rather than each tab
   * drawing its own. The hover layer is the kit's ghost (components/ui/
   * highlight), the same one every list in the app has, placed from the
   * same measurements, so it follows the tabs when they move under a
   * pointer that stays still.
   *
   * `scrollable` lets a track that overflows scroll sideways: the chosen
   * item is kept in view and a wheel over the track, which has no vertical
   * travel to spend it on, moves it along.
   */
  import { type Snippet, untrack } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import HighlightRoot from "#lib/components/ui/highlight/highlight-root.svelte";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { glide } from "#lib/platform/motion/sideways.js";
  import { cn } from "#lib/utils.js";
  import { provideList, TabsListState, useTabs } from "./context.svelte";
  import { TabRects } from "./rects.svelte";

  let {
    class: className,
    scrollable = false,
    fill = false,
    children,
    ...rest
  }: HTMLAttributes<HTMLDivElement> & {
    scrollable?: boolean;
    /** The track spans its row, its segments sharing it evenly. */
    fill?: boolean;
    children: Snippet;
  } = $props();

  const tabs = useTabs();
  // The track's tokens are read with its boxes, in the size observer's
  // delivery (rects `onResize`): on the layout just done, they cost no
  // style or layout of their own. Read in the next frame's callbacks, after
  // that frame's writes, each resize of the strip (a turn's Working tab
  // arriving) laid the page out for them there.
  const rects = new TabRects(
    (order) => tabs.setOrder(order),
    (track) => {
      const read = readTokens(track);
      const at = track.scrollLeft;
      return () => {
        tokens = read;
        scrolledAt = at;
      };
    }
  );
  const list = new TabsListState(rects);
  provideList(list);

  const selectedIndex = $derived(
    tabs.value === undefined ? -1 : tabs.order.indexOf(tabs.value)
  );
  $effect.pre(() => {
    list.optimisticIndex = selectedIndex >= 0 ? selectedIndex : null;
  });

  /** The track's tokens the edge fades are drawn with. */
  interface Measures {
    /** How long each edge's fade runs (`--fade-len`), in px. */
    fade: number;
    /** A chosen tab's feet past its box (`--flare`), which the fades stand clear of. */
    flare: number;
    /** The track's inline scroll padding: how far clear of each edge's fade a tab is brought. */
    room: { start: number; end: number };
  }
  /**
   * The tokens, as last read off the track: each time the track is measured
   * at a new size (a breakpoint can change them), so a choice reads them in
   * the task that makes it without styling the page there.
   */
  let tokens: Measures | null = null;
  const readTokens = (track: HTMLElement): Measures => {
    const style = getComputedStyle(track);
    const px = (name: string) =>
      Number.parseFloat(style.getPropertyValue(name)) || 0;
    return {
      fade: px("--fade-len"),
      flare: px("--flare"),
      room: {
        start: Number.parseFloat(style.scrollPaddingInlineStart) || 0,
        end: Number.parseFloat(style.scrollPaddingInlineEnd) || 0,
      },
    };
  };
  /**
   * Where the track is scrolled, as last read or written: read with its
   * tokens in the size observer's delivery (the first one included, so a
   * strip the server's snap scrolled starts where it stands), on each scroll
   * the track hears, and set with each write. Read in a frame's callbacks
   * instead, after hydration's writes, it laid the whole page out for it
   * (42ms at 1x on a session page's first frame).
   */
  let scrolledAt = 0;
  /** The tokens as last read (read now only before the track's first frame). */
  function measures(track: HTMLElement): Measures {
    tokens ??= readTokens(track);
    return tokens;
  }

  const selectedRect = $derived(rects.at(list.optimisticIndex));
  const focusRect = $derived(rects.at(list.focusedIndex));

  const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
  /**
   * The segment part-way to another item, when a gesture is driving it: the
   * chosen box and the target's, mixed by the fraction. Undefined at rest,
   * or while the target has no box yet.
   */
  const travelRect = $derived.by(() => {
    const { travel } = tabs;
    const from = selectedRect;
    const to = travel && rects.at(tabs.order.indexOf(travel.toward));
    if (!(from && to)) {
      return;
    }
    const f = Math.min(1, Math.max(0, travel.fraction));
    return {
      left: lerp(from.left, to.left, f),
      top: lerp(from.top, to.top, f),
      width: lerp(from.width, to.width, f),
      height: lerp(from.height, to.height, f),
    };
  });
  const segmentRect = $derived(travelRect ?? selectedRect);

  let node = $state<HTMLElement | undefined>();

  function onfocusin(event: FocusEvent): void {
    const { target } = event;
    if (!(target instanceof Element)) {
      return;
    }
    const trigger = target.closest<HTMLElement>("[data-tab-index]");
    if (!trigger) {
      return;
    }
    list.focusedIndex = target.matches(":focus-visible")
      ? Number(trigger.dataset.tabIndex)
      : null;
  }
  function onfocusout(event: FocusEvent): void {
    if (
      event.relatedTarget instanceof Node &&
      node?.contains(event.relatedTarget)
    ) {
      return;
    }
    list.focusedIndex = null;
  }

  /** Arrow keys move AND choose — Base UI's `activateOnFocus`. */
  function onkeydown(event: KeyboardEvent): void {
    const keys: Record<string, number | "start" | "end"> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      Home: "start",
      End: "end",
    };
    const step = keys[event.key];
    if (step === undefined || !node) {
      return;
    }
    // The tabs in the order (`rects.items`), which a leaving tab has left.
    const items = rects.items.flatMap(
      (item) =>
        item.querySelector<HTMLElement>(':scope > [data-slot="hit"]') ?? []
    );
    if (items.length === 0) {
      return;
    }
    const active = document.activeElement;
    const at = active instanceof HTMLElement ? items.indexOf(active) : -1;
    let to = 0;
    if (step === "end") {
      to = items.length - 1;
    } else if (step !== "start") {
      to = (at + step + items.length) % items.length;
    }
    event.preventDefault();
    items[to].focus();
    items[to].click();
  }

  // Keep the chosen item in view. The rect, not the element: it is re-read
  // as items resize, so the scroll lands on where the item ends up. The
  // scroll is written inside the delivery of the frame about to be drawn
  // (frameObserver `readInFrame`), on the layout that frame has just done,
  // so it paints already scrolled and the write lays nothing out: never in
  // the task that moved the choice (reading it there laid the page out
  // mid-task, and a swipe's release paid 30ms for it), and no longer in the
  // frame's callbacks, where the write laid out and styled the page ahead of
  // the frame's own pass, under the finger's writes, in every frame of a
  // drag (WebKit: about 1.2ms of style and three layouts a frame).
  //
  // Mid-gesture the track stands between where it rests for the chosen
  // item and where it rests for the one the gesture is heading to, by the
  // fraction travelled, both read from where the track stood as the
  // gesture began: it moves with the finger and is already at the new
  // item's resting place when the gesture lands, so landing moves nothing.
  // A release that hands the choice over mid-gesture swaps the two ends
  // and the fraction with it, and the track does not move for it either.
  //
  // The delivery places the track by whatever was last asked of it, however
  // many changes asked in between. A frame cancelled and asked for again on
  // every change never came while a gesture's settle ran: the settle moves
  // its fraction in a frame callback queued ahead of this one, and the
  // change cancelled this one in the very frame it was due, every frame, so
  // the track stood still until the settle landed and then jumped.
  let rideFrom: number | null = null;
  /** Where the track stands now, as its write: run inside the delivery. */
  let place: (() => () => void) | null = null;
  const placer = frameObserver(null, { inside: () => place?.() });
  const placeSoon = () => {
    if (!placer.readInFrame()) {
      placer.readNext();
    }
  };
  $effect(() => () => placer.disconnect());
  $effect(() => {
    const rect = selectedRect;
    const { travel } = tabs;
    const toward = travel && rects.at(tabs.order.indexOf(travel.toward));
    const { width } = rects.viewport;
    const track = node;
    // A track whose tabs all fit has nowhere to scroll, and nothing to
    // place: read there anyway, its scroll and its tokens laid the page out
    // in the frame's callbacks on every frame the track resized (a rail
    // drag on nightly 7148: 3ms a frame).
    if (!(scrollable && track && rect && width > 0 && overflows)) {
      place = null;
      rideFrom = null;
      return;
    }
    place = () => {
      // An instant write, not a smooth one: a smooth scroll is an animation
      // the browser abandons when the track's content changes under it, and
      // the tabs' own motion is the motion here.
      const at = scrolledAt;
      // How far clear of each edge's fade a tab is brought: the track's
      // own scroll padding, as a focus move or scrollIntoView reads it.
      const { flare, room } = measures(track);
      let to: number;
      if (travel && toward) {
        rideFrom ??= at;
        to = lerp(
          inView(rideFrom, rect, width, room),
          inView(rideFrom, toward, width, room),
          Math.min(1, Math.max(0, travel.fraction))
        );
      } else {
        // The tab chosen, and the tab a switch leaves.
        rideFrom = null;
        to = inView(
          at,
          rect,
          width,
          room,
          outgoing === null ? undefined : rects.at(outgoing),
          flare
        );
      }
      return () => {
        if (Math.abs(to - at) > 0.5) {
          stopGlide();
          scrolledAt = to;
          track.scrollLeft = to;
        }
        capFades();
      };
    };
    placeSoon();
  });

  /**
   * Where the track stands to show the chosen item: whole and clear of each
   * edge's fade (`room`, the track's inline scroll padding), scrolled from `at`
   * only as far as it takes and not at all when it is already in view, so
   * choosing a tab never moves the strip under the others. The owner:
   * "switching between them kinda shifts things around in a way that
   * doesn't make sense" — the track had stood only where no tab's box
   * straddled its leading edge, so every choice right-aligned the chosen
   * tab. A tab cut at either edge
   * dissolves into that edge's fade (`.kit-edge-fade`).
   */
  function inView(
    at: number,
    chosen: { left: number; width: number },
    width: number,
    room: { end: number; start: number },
    keep?: { left: number; width: number },
    feet = 0
  ): number {
    const fit = (r: { end: number; start: number }) => {
      const least = chosen.left + chosen.width + r.end - width;
      const most = chosen.left - r.start;
      return Math.max(
        0,
        least > most ? most : Math.min(most, Math.max(least, at))
      );
    };
    const roomy = fit(room);
    /* While a switch runs, the tab it leaves is still drawn chosen: it
       stays whole too, its feet with it (`feet`, the track's flare), the
       edges' fades standing aside for both (`capFades`), when the two fit
       the track together. Where they do not, the tab being chosen is the
       one shown whole, feet and all. */
    const shod = (r: { left: number; width: number }) => ({
      left: r.left - feet,
      width: r.width + 2 * feet,
    });
    const whole = (s: number, r: { left: number; width: number }) =>
      r.left >= s - 0.5 && r.left + r.width <= s + width + 0.5;
    if (!keep || whole(roomy, shod(keep))) {
      return roomy;
    }
    const a = shod(chosen);
    const b = shod(keep);
    const least = Math.max(a.left + a.width, b.left + b.width);
    const most = Math.min(a.left, b.left);
    if (least - width > most) {
      return fit({ start: feet, end: feet });
    }
    return Math.max(0, Math.min(most, Math.max(least - width, at)));
  }

  /**
   * The tab a switch is leaving, until the switch lands: it is still drawn
   * chosen, so the strip keeps it whole and its edges do not fade it.
   */
  let outgoing: number | null = null;
  let lastChosen: number | null = null;
  $effect.pre(() => {
    const now = list.optimisticIndex;
    untrack(() => {
      if (lastChosen !== null && now !== null && now !== lastChosen) {
        outgoing = lastChosen;
      }
      lastChosen = now;
    });
  });
  /* A switch lands in the frame after it: the tab it left is no longer
     drawn chosen, so the edges' fades stop standing aside for it. Not
     under a gesture, whose landing is the gesture's release. */
  $effect(() => {
    const { travel } = tabs;
    if (list.optimisticIndex === null || travel) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      outgoing = null;
      capFades();
    });
    return () => cancelAnimationFrame(frame);
  });
  /**
   * A scrolling track's edge fades never lie over a tab drawn chosen (the
   * chosen tab, and the one a switch is leaving) while it stands clear of
   * that edge: the edge's fade is cut short at the nearest of them, at the
   * tip of its foot (`--flare` past its box, where a card hangs from it),
   * `--fade-cap-start`, `--fade-cap-end`, read by the fade's mask. One the
   * track has been scrolled past, cut by the edge, caps nothing there: that
   * edge's fade is drawn whole, the cue that the strip goes on that way
   * (a phone that swiped its views on showed none, its chosen tab half cut
   * at the edge with nothing to say the strip scrolls). Kept as the track
   * scrolls.
   */
  function capFades() {
    const track = node;
    // Nothing to cap before the track's first measure (its tokens, its
    // scroll and its tabs' boxes, all read in that delivery): asked before
    // it, the tokens were read in a frame's callbacks and laid the whole
    // page out for them (44ms of a session page's first frame at 1x).
    if (!(scrollable && track && tokens)) {
      return;
    }
    const at = scrolledAt;
    const { width } = rects.viewport;
    const feet = tokens.flare;
    let start = Number.POSITIVE_INFINITY;
    let end = Number.POSITIVE_INFINITY;
    for (const i of [list.optimisticIndex, outgoing]) {
      const r = i === null ? undefined : rects.at(i);
      if (r) {
        const before = r.left - feet - at;
        const after = at + width - (r.left + r.width + feet);
        if (before >= -0.5) {
          start = Math.min(start, before);
        }
        if (after >= -0.5) {
          end = Math.min(end, after);
        }
      }
    }
    const write = (name: string, value: number) => {
      if (Number.isFinite(value)) {
        track.style.setProperty(name, `${Math.max(0, value)}px`);
      } else {
        track.style.removeProperty(name);
      }
    };
    write("--fade-cap-start", start);
    write("--fade-cap-end", end);
    driveFades(track, tokens.fade, at, overrun());
  }

  /** How far the track scrolls: its scrollable width past its viewport, as last measured. */
  const overrun = () => Math.max(0, rects.extent - rects.viewport.width);

  /**
   * The edge fades' lengths (`--fade-start`, `--fade-end`), written from
   * where the track stands rather than run on its scroll timeline
   * (edge-fade.css `data-fade-driven`): each grows with the scroll over the
   * fade's length from its edge, as the timeline's ranges have it. In
   * WebKit, a scroll-driven animation that has not finished re-resolved the
   * page's style, container queries and three layouts with it, in every
   * frame for as long as it stood, at rest too: the phone's strip alone kept
   * the page at about 1ms of style and three layouts a frame (about 40% of
   * a core in the iOS 27.2 Simulator with nothing moving).
   */
  function driveFades(
    track: HTMLElement,
    fade: number,
    at: number,
    span: number
  ) {
    const from = Math.abs(at);
    const lengths = {
      "--fade-start": Math.min(fade, Math.max(0, from)),
      "--fade-end": Math.min(fade, Math.max(0, span - from)),
    };
    for (const [name, value] of Object.entries(lengths)) {
      const px = `${value}px`;
      if (track.style.getPropertyValue(name) !== px) {
        track.style.setProperty(name, px);
      }
    }
  }
  // A track that stops overflowing has no fade; one whose content grows or
  // shrinks moves its end fade, though it did not scroll.
  $effect(() => {
    const track = node;
    const span = overrun();
    if (!(scrollable && track)) {
      return;
    }
    untrack(() => {
      if (tokens) {
        driveFades(track, tokens.fade, scrolledAt, span);
      }
    });
  });

  /**
   * A vertical wheel over the track moves it sideways on the house glide
   * (motion/sideways `glide`): it lands without overshoot, and a track at
   * its end in the wheel's direction leaves the wheel to the page. A
   * sideways trackpad swipe is the browser's own scroll and is left alone.
   */
  /**
   * Until the track is first measured (the server's page, and hydration up
   * to the first delivery), a scrolling track snaps to its chosen tab's end
   * (`data-landing`, the only snap area): the browser lays the strip out
   * scrolled as far as the chosen tab needs to stand whole, clear of the
   * end's fade, which is where `inView` puts it, so the strip stands there
   * from the first paint. A scroll offset cannot be served; a phone's strip
   * of two tabs drew its chosen one cut off and scrolled 120pt at
   * takeover. The first delivery reads where it stands (`scrolledAt`), and
   * the snap is let go of, with that place written back as it goes (below).
   */
  const landing = $derived(rects.viewport.width === 0);
  /**
   * WebKit loses a scroller's place when its snap is let go of: the layout
   * that drops `data-landing` scrolled a phone's strip from its chosen tab
   * back to its start (67 → 0 in iOS 27.0's Simulator, read in that
   * layout), and `place` brought it back a frame later, the chosen tab cut
   * off at takeover in every launch ("Safari loses the scroll position
   * when changing scroll-snap-type or scroll-snap-align", Stack Overflow
   * 65653679). Where it stood, read in the first delivery (`scrolledAt`),
   * is written back in the flush that lets the snap go, before that frame
   * paints. A strip that stood at its start has nothing to bring back:
   * written there, the write laid the page out in the flush that let the
   * snap go, to put the strip where it already stood.
   */
  $effect(() => {
    const track = node;
    if (landing || !(scrollable && track)) {
      return;
    }
    untrack(() => {
      if (scrolledAt !== 0) {
        track.scrollLeft = scrolledAt;
      }
    });
  });
  /** Whether a tab stands past the track's viewport: there is somewhere to scroll. */
  const overflows = $derived(
    [...rects.rects.values()].some(
      (rect) => rect.left + rect.width > rects.viewport.width + 0.5
    )
  );
  let stopGlide = () => {
    /* replaced once the track is mounted */
  };

  function sideways(el: HTMLElement) {
    const moves = glide(el);
    stopGlide = moves.stop;
    // Not passive: a vertical wheel is the track's own, turned sideways, and
    // must not also scroll whatever holds the track. Held only while the
    // track overflows (its tabs' measured boxes and its viewport say when),
    // so a track with nothing to scroll never holds a wheel for the main
    // thread to answer before the page scrolls.
    // The fades' caps follow the track as it scrolls, once a frame.
    let capFrame = 0;
    const onscroll = () => {
      scrolledAt = el.scrollLeft;
      capFrame ||= requestAnimationFrame(() => {
        capFrame = 0;
        capFades();
      });
    };
    el.addEventListener("scroll", onscroll, { passive: true });
    const stopListening = $effect.root(() => {
      $effect(() => {
        if (!overflows) {
          moves.stop();
          return;
        }
        el.addEventListener("wheel", moves.wheel, { passive: false });
        return () => el.removeEventListener("wheel", moves.wheel);
      });
    });
    return {
      destroy() {
        moves.stop();
        stopListening();
        cancelAnimationFrame(capFrame);
        el.removeEventListener("scroll", onscroll);
      },
    };
  }
</script>

<!-- The tabs (TabItem) and a host's boxes round them are the track's
     children. A track that scrolls keeps every tab at its own width and
     scrolls past the edge (its fades say there is more), never squeezing a
     tab toward an ellipsis to fit: a tab's own cap is what ends a long
     title. The track's own layers are not tabs: the highlight's ghost and
     pills (absolutely placed, components/ui/highlight). In a flat strip
     the ghost stands down and the tab under the pointer lights itself in
     place (TabItem, `data-ghosted`). -->
<div
  data-slot="ff-tabs-list"
  class={cn(
    tabsListVariants({
      size: tabs.size,
      variant: tabs.variant,
      scrollable,
      fill,
    }),
    tabs.strip?.list,
    scrollable && tabs.strip?.scrolled,
    className
  )}
  data-landing={landing ? "" : undefined}
  data-overflows={overflows ? "" : undefined}
  data-fade-driven={scrollable || undefined}
  data-scrollable={scrollable || undefined}
  {onfocusin}
  {onfocusout}
  {onkeydown}
  role="tablist"
  bind:this={node}
  use:rects.container
  use:sideways
  {@attach highlight({
    rows: '[data-slot="ff-tab"]',
    axis: "x",
    // Flat tabs draw their own hover off the row the ghost marks, in place: only the chosen tab's pill travels.
    ghost: tabs.variant === "segmented" ? true : "unseen",
    covered: '[data-slot="ff-tab"][data-tab-item-selected]',
    laidOut: () => rects.rects,
  })}
  {...rest}
>
  <HighlightRoot />
  <!-- The segment and the ring are placed by `transform`, not `left`/`top`:
       moving between tabs is then a compositor-only translate. Only the
       width change lays out, and it lays out one empty absolutely-positioned
       box. The active segment: lifted (theme.css `lift`), at the moderate tier — critically
       damped, lands without overshoot. -->
  {#if selectedRect}
    {@const at = segmentRect ?? selectedRect}
    <div
      data-slot="segment"
      data-first={list.optimisticIndex === 0 || undefined}
      data-last={(list.optimisticIndex !== null &&
        list.optimisticIndex === rects.items.length - 1) ||
        undefined}
      aria-hidden="true"
      class="pointer-events-none absolute start-0 top-0 z-1 sc-concentric in-variant-flat:rounded-sm lift in-variant-flat:bg-ui in-variant-flat:shadow-none hover-hover:beside-ghost:opacity-85 data-travelling:transition-off motion-safe:transition-segment motion-safe:data-travelling:transition-off"
      style:transform="translate({at.left}px,{at.top}px)"
      style:width="{at.width}px"
      style:height="{at.height}px"
      data-travelling={travelRect !== undefined || undefined}
    ></div>
  {/if}
  <!-- The focus ring, gliding from tab to tab: the app's one ring, drawn
       on the tab's own box (a tab sits flush in the strip). Above every tab
       and every outline a host draws on them. -->
  {#if focusRect}
    <div
      data-slot="ring"
      data-first={list.focusedIndex === 0 || undefined}
      data-last={list.focusedIndex === rects.items.length - 1 || undefined}
      aria-hidden="true"
      class="pointer-events-none absolute start-0 top-0 z-4 sc-concentric in-variant-flat:rounded-sm border-2 border-accent motion-safe:transition-[transform,width,height] motion-safe:duration-(--duration-fast) motion-safe:ease-out"
      style:transform="translate({focusRect.left}px,{focusRect.top}px)"
      style:width="{focusRect.width}px"
      style:height="{focusRect.height}px"
    ></div>
  {/if}
  {@render children()}
</div>
