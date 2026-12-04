<script lang="ts" module>
  import {
    type FrameObserver,
    frameObserver,
  } from "#lib/platform/frame-observer.js";
  import type { FoldMeasure } from "./fold-memory";

  /** A folder tab's measure and what it draws from it, by its box. */
  interface Folded {
    measure: () => FoldMeasure;
    take: (measure: FoldMeasure) => void;
  }
  const folded = new Map<Element, Folded>();
  /**
   * One size observer for every folder tab. Every tab it reports is read,
   * then every one drawn: read and drawn a tab at a time, each tab's new
   * shape laid the page out again for the next tab's read.
   */
  let foldSizes: FrameObserver | undefined;
  /** Every tab of `targets` read; answers the drawing of them all. */
  const measureAll = (targets: Iterable<Element>): (() => void) => {
    const read: [Folded, FoldMeasure][] = [];
    for (const target of targets) {
      const tab = folded.get(target);
      if (tab) {
        read.push([tab, tab.measure()]);
      }
    }
    return () => {
      for (const [tab, measure] of read) {
        tab.take(measure);
      }
    };
  };
  /** Tabs whose first report has been drawn: a resize after it is read in `read`. */
  /**
   * Whether something follows the box's hit, as the box's `data-trailed`,
   * read as its children come and go: the end padding keys on it. Asked as
   * `:not(:has([data-slot=hit]:last-child))` in the box's own class, Blink
   * tested that `:has()` for every element it restyled under a tab, 5,285
   * attempts over four tab switches (work item 01a3cc2e).
   */
  const trailed = (box: HTMLElement): (() => void) => {
    const read = () =>
      box.toggleAttribute(
        "data-trailed",
        box.lastElementChild?.getAttribute("data-slot") !== "hit"
      );
    read();
    const watch = new MutationObserver(read);
    watch.observe(box, { childList: true });
    return () => watch.disconnect();
  };

  const drawnOnce = new WeakSet<Element>();
  /** The drawings a delivery's reads answered, made in the next frame. */
  const resized: (() => void)[] = [];
  /**
   * The folder tabs' one observer, made by the first tab to watch. A first
   * report's drawing is answered to the shared delivery, which runs it once
   * every site there has read (frameObserver). A resize after it is read
   * there too, on the layout the frame has just done, and drawn in the next
   * frame: read in the next frame's callbacks instead, every frame of a rail
   * drag laid the page out for it. Made here, not in `watchFold`: its
   * callbacks, made there, shared the scope that held the first tab's
   * element, and the page's one observer kept that tab for good.
   */
  const foldObserver = (): FrameObserver =>
    frameObserver(
      () => {
        for (const draw of resized.splice(0)) {
          draw();
        }
      },
      {
        read: (entries) => {
          const again = entries
            .map((entry) => entry.target)
            .filter((target) => drawnOnce.has(target));
          if (again.length > 0) {
            resized.push(measureAll(again));
          }
        },
        first: (entries) => {
          const targets = entries.map((entry) => entry.target);
          for (const target of targets) {
            drawnOnce.add(target);
          }
          return measureAll(targets);
        },
      }
    );
  const watchFold = (el: Element, tab: Folded): (() => void) => {
    folded.set(el, tab);
    foldSizes ??= foldObserver();
    foldSizes.observe(el);
    return () => {
      folded.delete(el);
      foldSizes?.unobserve(el);
    };
  };
</script>

<script lang="ts">
  /**
   * One segment. The item draws nothing of its own state — the track's
   * overlays do — it only places its content over them and changes weight
   * when chosen. The label is stacked over an invisible copy set at the
   * strong weight, so choosing it changes nothing but the weight: the box
   * the indicator was aimed at is the box it lands on.
   *
   * A folder tab draws its own shape: one SVG path (fold-path.ts), its sheet
   * and its rim.
   *
   * `href` makes the item a link — the row keeps a real address for
   * middle-click and copy — with a plain click still choosing in place.
   */
  import type { Component, Snippet } from "svelte";
  import { untrack } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import {
    type FoldPose,
    foldPath,
    restPose,
    taperStops,
  } from "#lib/platform/motion/fold-path.js";
  import { HALF } from "#lib/platform/motion/hang-shape.js";
  import { cn } from "#lib/utils.js";
  import { restRank, useList, useTabs } from "./context.svelte";
  import { rememberFoldBox } from "./fold-memory";

  /** How long a box holds still before its measure is kept, ms (a resize settling). */
  const KEEP_AFTER = 400;

  let {
    value,
    label,
    icon: Icon,
    href,
    class: className,
    lead,
    after,
    trail,
    over,
    onclick,
    flush,
    hung = false,
    glyphOnly = false,
    ...rest
  }: Omit<HTMLAttributes<HTMLElement>, "onclick"> & {
    value: string;
    label: string;
    /** An optional leading icon. */
    icon?: Component<{ class?: string }>;
    href?: string;
    /** Custom leading content, in the icon's place. */
    lead?: Snippet;
    /** Inline trailing content inside the tab button (e.g. a count). */
    after?: Snippet;
    /** Content after the label: a close control, a count. */
    trail?: Snippet;
    /**
     * A control over the box's end that takes no room of its own (a close),
     * shown while a desk's pointer rests on the tab or the focus is in it,
     * the title fading out under it.
     */
    over?: Snippet;
    onclick?: (event: MouseEvent) => void;
    /**
     * A folder tab's side that stands square at its foot, with no flare: a
     * card hanging from it there runs straight on down its side (PaneTabs).
     */
    flush?: "start" | "end";
    /**
     * A hang (a card, a menu) stands drawn out of it as one silhouette with
     * it (motion/hang-shape): it draws no rim, and its sheet stops at the
     * one outline's centre (PaneTabs).
     */
    hung?: boolean;
    /**
     * The segment draws its glyph alone: the name stays its accessible
     * name, never drawn (a host's title says it under the pointer).
     */
    glyphOnly?: boolean;
  } = $props();

  const tabs = useTabs();
  const list = useList();
  const uid = $props.id();

  let node = $state<HTMLElement | undefined>();
  /**
   * The value the item registers under, held apart from the prop: a host
   * hands it from a row it rebuilds whenever anything about the tab changes
   * (PaneTabs' `tabs`: a pulse, a status, a title), and an effect reading
   * the prop itself ran again on every rebuild, with the same value. Every
   * tab then left the order and joined it again, each one sorting the whole
   * track twice: 70,000 `compareDocumentPosition` a second on a 29-tab
   * strip at rest. Derived, it changes only when the value does.
   */
  const registeredAs = $derived(value);
  // The root learns the order from the items themselves, in the order they
  // stand in the track — kept as tabs arrive, leave and are moved.
  $effect(() => {
    if (node) {
      return list.rects.register(node, registeredAs);
    }
  });
  /** Where this item stands now, not where it stood when it mounted. */
  const index = $derived(node ? list.rects.items.indexOf(node) : -1);

  const selected = $derived(tabs.value === value);
  /**
   * The strip's one tab stop (`tabindex` 0, the rest -1), on the chosen tab
   * a frame after the choice. Chrome reads a focused element's focusability
   * again as its `tabindex` changes, a style pass over all the choice has
   * changed so far: the pressed tab is focused as it is chosen, so moving
   * the stop with the choice forced that pass into the switch's task (3.2 to
   * 4.7ms a switch, two-pane-perf). Moved once that frame has painted, it
   * reads a page with little left to restyle. Focus moves along the strip by
   * script (`focus()` takes a -1 stop too), and a Tab into the strip in the
   * frame between lands on the tab chosen before.
   */
  let stop = $state(untrack(() => tabs.value === value));
  $effect(() => {
    const now = selected;
    let task: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      task = setTimeout(() => {
        stop = now;
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(task);
    };
  });
  /**
   * Where a folder tab stands in the stack at rest, from the order and the
   * value alone (`restRank`): what the first render draws, the server's
   * included, until the track ranks the tabs itself (TabsList `--z`), which
   * it does in the flush the tab mounts in. Read once, as it mounts: kept up
   * to date, it was written again on every tab at every choice, never read.
   */
  const restAt = untrack(() => {
    const at = tabs.order.indexOf(value);
    return at < 0
      ? undefined
      : restRank(
          tabs.order.length,
          tabs.value === undefined ? -1 : tabs.order.indexOf(tabs.value),
          at
        );
  });
  /**
   * How chosen the tab is, 0 to 1: a folder tab's sheet, its rim's
   * strength and its title's strong ink all follow it. At rest it is 1 on
   * the chosen tab and 0 on the rest; a choice carries it over the choice's
   * own length and curve (`--pick`, a typed number, so it is one value
   * interpolated, not several). Under a gesture (the root's `travel`) the
   * chosen tab gives up the fraction the gesture has travelled and the tab
   * it is heading to takes as much, so the choice crosses between the two
   * with the finger and lands with the pane on the same frame; the track's
   * `data-ride` holds its transition off while it does.
   */
  const pick = $derived.by(() => {
    const { travel } = tabs;
    const at = selected ? 1 : 0;
    if (!travel || travel.toward === tabs.value) {
      return at;
    }
    const f = Math.min(1, Math.max(0, travel.fraction));
    return at + ((value === travel.toward ? 1 : 0) - at) * f;
  });

  /* ── A folder tab's shape ─────────────────────────────────────────
     Measured from the tab's own box whenever it resizes, the tokens the
     outline is drawn to read where it stands (the phone's row rounds them
     up), and each measure kept (fold-memory.ts) so the server's next render
     draws the same shape before anything runs. A tab with neither a
     measure nor a kept one draws no shape until it is measured: never a
     guess stretched to its box. */
  const folder = $derived(tabs.variant === "folder");
  let measured = $state<FoldMeasure | null>(null);
  /** The measure waiting to be kept, a beat after the box stops changing. */
  let keep: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const el = node;
    if (!(el && folder)) {
      return;
    }
    const measure = (): FoldMeasure => {
      const style = getComputedStyle(el);
      const px = (name: string) =>
        Number.parseFloat(style.getPropertyValue(name)) || 0;
      return {
        box: {
          width: el.offsetWidth,
          height: el.offsetHeight,
          flare: px("--flare"),
          radius: px("--radius"),
          slopeStart: px("--slope-start"),
          slopeEnd: px("--slope-end"),
        },
        ink: {
          stroke: px("--rim-w") || 1,
          taper: px("--tab-rim-taper"),
          ease: 6,
        },
      };
    };
    const take = (now: FoldMeasure) => {
      measured = now;
      clearTimeout(keep);
      keep = setTimeout(() => rememberFoldBox(value, now), KEEP_AFTER);
    };
    // Measured as the frame it mounts in has laid it out, inside its size
    // observer's first report (frameObserver `first`): the shape is in that
    // frame's paint, and is an overlay inside the tab, so drawing it resizes
    // nothing an observer watches. Measured here as it mounted, in the
    // effect, it laid the page out between the writes of the flush that
    // mounted it (a turn's Working tab arriving in the rail: 29ms of layout
    // at 4x for its two tabs). A change after that, in the next frame.
    const unwatch = watchFold(el, { measure, take });
    return () => {
      unwatch();
      clearTimeout(keep);
    };
  });
  const shape = $derived(measured ?? tabs.boxes[value] ?? null);
  /**
   * Which of its sides a tab above it covers, as the track reads them where
   * they are drawn (TabsList `fold`); until it has, the neighbour above it
   * at rest, from the order and the value alone. A side the host stands
   * flush (`flush`) is square too.
   */
  const fold = $derived.by((): readonly [boolean, boolean] => {
    const ranked = node ? list.folds.get(node) : undefined;
    let start = ranked?.[0];
    let end = ranked?.[1];
    if (ranked === undefined) {
      const at = tabs.order.indexOf(value);
      const chosen =
        tabs.value === undefined ? -1 : tabs.order.indexOf(tabs.value);
      const n = tabs.order.length;
      const rank = (i: number) => restRank(n, chosen, i);
      start = at > 0 && rank(at - 1) > rank(at);
      end = at >= 0 && at < n - 1 && rank(at + 1) > rank(at);
    }
    return [
      Boolean(start) || flush === "start",
      Boolean(end) || flush === "end",
    ];
  });
  /**
   * How it stands: the pose a come-forward has it in (TabsList, `list.poses`)
   * while one moves the stack, else at rest on its folds. A side the host
   * stands flush is square in either.
   */
  const pose = $derived.by((): FoldPose => {
    const moving = node ? list.poses.get(node) : undefined;
    if (!moving) {
      return restPose(fold);
    }
    return {
      ...moving,
      spread: [
        flush === "start" ? 0 : moving.spread[0],
        flush === "end" ? 0 : moving.spread[1],
      ],
    };
  });
  /**
   * Its outline; while a hang stands drawn out of it (`hung`), in by half
   * the hang's stroke all round (motion/hang-shape `HALF`): the sheet stops
   * where the one outline over tab and hang is centred, so no edge of the
   * sheet's lies under that stroke's edge, and the tab draws no rim of its
   * own (the outline is the rim).
   */
  const outline = $derived(
    shape ? foldPath(shape.box, pose, hung ? { inset: HALF } : {}) : ""
  );
  const stops = $derived(
    shape
      ? taperStops(shape.box, shape.ink.stroke, shape.ink.taper, shape.ink.ease)
      : []
  );
  // The list's props land on the hit, not the box; `class` is the box's.

  function choose(event: MouseEvent): void {
    onclick?.(event);
    if (event.defaultPrevented || event.button !== 0) {
      return;
    }
    if (
      href &&
      (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    ) {
      return;
    }
    event.preventDefault();
    // The indicator moves on the click, ahead of the value arriving.
    list.optimisticIndex = index;
    tabs.select(value);
  }
</script>

<!-- The measured box: the hit and whatever trails it. The overlays are aimed
     at this, so a trailing control sits inside the segment. The tab box
     makes no stacking context of its own: its contents rise above the
     overlays (the sheet is z-index 2, a segmented list's hover ghost 1),
     while anything the box paints behind them stays under both. A folder
     tab, or the box a host wraps round it, is one stack of its own
     instead, at its rank (TabsList). Only a tab with something after its
     hit carries end padding; a folder tab's trailing pad is the full pad:
     an edge under a neighbour by the overlap still leaves the close control
     clear of it. Chosen, or under the list's hover ghost (the kit highlight
     marks the row it stands under), its ink is strong; a tap leaves no
     ghost behind to ink. A folder tab's chosen name is its strong ink layer
     (the label's `data-text` span): the muted one under it stays as it
     was. Under a swipe a folder tab takes no transition: the list
     (TabsList) carries `data-ride` inside the folder root, and the variant
     says them in that order, so it holds whether or not a tool lowers the
     nesting (folder-ride spec), and outranks the folder's own transition
     by its two attributes. Every other child of the box (the trailing
     control a host renders) rises over the overlays at the hit's level;
     the fold stands behind and the hit is not positioned. A control over
     the box's end (`over`) stands before the hit, so the hit stays last
     and keeps its end padding. The box is
     `group/ff-tab`, the group its sheet reads its ghost and press from. -->
<span
  data-tab-item-selected={selected || undefined}
  data-slot="ff-tab"
  data-ff-tab
  class={cn(
    "group/ff-tab relative flex h-(--item) min-w-0 flex-initial items-center rounded-(--shape) text-tx-2",
    "[&>:where(:not([data-slot=fold],[data-slot=hit],[data-slot=over]))]:relative [&>:where(:not([data-slot=fold],[data-slot=hit]))]:z-3",
    "data-trailed:pe-(--end-pad)",
    "in-variant-folder:data-trailed:pe-(--fold-end-pad)",
    "data-tab-item-selected:text-tx hover-hover:data-ghosted:not-data-tab-item-selected:text-tx",
    "in-variant-flat:hover-hover:data-ghosted:not-data-tab-item-selected:bg-ui",
    "in-variant-folder:data-tab-item-selected:text-tx-2",
    "motion-safe:transition-[color,background-color] motion-safe:duration-(--duration-fast) motion-safe:ease-out",
    "in-variant-folder:motion-safe:[transition:color_calc(var(--duration-fast)/2)_var(--ease-out),--pick_var(--choose-dur)_var(--choose-ease)]",
    "[[data-variant=folder]_[data-ride]_&]:transition-off",
    "hit-pressed:bg-ui-2 in-variant-folder:hit-pressed:bg-transparent light:hit-pressed:text-tx hit-pressed:[--sheet-press:var(--color-ui-2)]",
    // A glyph alone is narrower than a finger: under one it takes the touch
    // floor across, its glyph centred (The 44 Touch Rule), since its
    // neighbours' edges bound its hit area.
    glyphOnly && "coarse:min-w-control-lg coarse:[&>[data-hit]]:justify-center",
    className
  )}
  data-flush={flush}
  data-tab-index={index}
  data-tab-last={(index >= 0 && index === list.rects.items.length - 1) ||
    undefined}
  bind:this={node}
  {@attach trailed}
  style:--pick={pick}
  style:--z-rest={restAt}
  style:--end-pad="calc(var(--px) - var(--spacing-space-2))"
  style:--fold-end-pad="var(--px-end, var(--px))"
>
  {#if folder && shape}
    <!-- The tab's shape: one path, its sheet filled and its rim stroked
         inside its edge (clipped to it), the stroke's ink tapering up from
         each foot's tip (the gradient), drawn to the tab's measured box.
         The rim's glow stops at the shelf's line, and draws as far as
         `--spacing-space-6` past the tab's top and sides. -->
    <svg
      data-slot="fold"
      aria-hidden="true"
      class="pick-inherit pointer-events-none absolute inset-y-0 start-(--fold-start) z-1 h-full w-(--fold-w) overflow-visible clip-path-(--fold-clip)"
      style:--fold-start="calc(-1 * var(--flare))"
      style:--fold-w="calc(100% + 2 * var(--flare))"
      style:--fold-clip={"inset(calc(-1 * var(--spacing-space-6)) calc(-1 * var(--spacing-space-6)) 0)"}
      preserveAspectRatio="none"
      viewBox="0 0 {shape.box.width + 2 * shape.box.flare} {shape.box.height}"
    >
      <!-- The outline is written on each path that draws it, never cloned
           from one in the defs: a `<use>` rebuilds its copy whenever the
           path it names changes, and a come-forward changes every tab's
           outline on every frame of a switch (three clones a tab, 2-4ms of
           style a frame on a strip of 29). -->
      <defs>
        <clipPath id="{uid}-inside">
          <path d={outline} />
        </clipPath>
        <linearGradient
          gradientUnits="userSpaceOnUse"
          id="{uid}-taper"
          x1="0"
          x2="0"
          y1={shape.box.height}
          y2="0"
        >
          {#each stops as stop (stop.offset)}
            <stop
              class="stop-rim-ink"
              offset={stop.offset}
              stop-opacity={stop.ink}
            />
          {/each}
        </linearGradient>
      </defs>
      <!-- The sheet: a host's rim and fill (PaneTabs: `--sheet`, `--tab-fill`)
           at the strength the tab is chosen at now. Under the pointer an
           unchosen tab lights its own shape in the hover tint (the track's
           ghost cannot glide between overlapping tabs); pressed, the press
           fill, which the tab hands its sheet from its own `hit-pressed`
           (`--sheet-press`): asked of the tab from the sheet
           (`group-hit-pressed`), the `:has()` stood outside the rule's
           subject (apps/dashboard/scripts/has-subject-check.ts). The sheet and the hit are named by their own attributes
           (`data-ff-sheet`, `data-hit`): Chrome keys an attribute selector's
           invalidation to the attribute's name alone, so a `data-slot` there
           restyled every `data-slot` in the tab under each state change. -->
      <path
        d={outline}
        data-ff-sheet
        class="pick-inherit paint-tab-sheet hover-hover:group-data-ghosted/ff-tab:not-group-data-tab-item-selected/ff-tab:paint-tab-hover"
      />
      {#if !hung}
        <!-- The rim (PaneTabs: `--rim-ink`, its strength unchosen
             `--rim-rest` and chosen `--rim-full`), none where the host draws
             none. The stroke is twice the rim's width, clipped to the shape:
             the half inside it, at its own width even where a kept shape is
             stretched to a box that has since moved, until it is measured
             again. -->
        <g
          data-slot="rim"
          class="pick-inherit rim-strength rim-glow contrast-more:filter-none reduced-transparency:filter-none"
        >
          <path
            d={outline}
            data-slot="stroke"
            class="fill-none rim-stroke-w vector-non-scaling"
            clip-path="url(#{uid}-inside)"
            stroke="url(#{uid}-taper)"
          />
        </g>
      {/if}
    </svg>
  {/if}
  <!-- The whole segment chooses, not only the label: the hit's area spans
       the box, end padding included. Not positioned, so the box is the
       containing block of the area below; as a flex item its z-index still
       lifts it over the sheet. A host may set a tab's two ends apart
       (PaneTabs' phone row). Last in the box: the hit's own end padding.
       When a trailing control follows, the box's end padding keeps it off
       the segment's edge. Its area (`before:`) sits under the hit's
       content, and a trailing control, later in the box, stands over it and
       takes its own presses. The chosen folder sheet's flared foot is the
       tab's too: the area takes the sheet's outline, square-shouldered, so
       the foot reaches past the box on each side. -->
  {#if over}
    <!-- Over the box's end, at the hit's level, taking no room: shown on a
         desk while the pointer rests on the tab or the focus is in it, as
         the hit's end fades out under it (`fade-under-end`). A finger's
         tab has none: it reaches the same act from the tab's options. -->
    <span
      data-slot="over"
      class="pointer-events-none absolute inset-y-0 end-0 flex items-center pe-space-1 opacity-0 group-hover/ff-tab:pointer-events-auto group-hover/ff-tab:opacity-100 group-focus-within/ff-tab:pointer-events-auto group-focus-within/ff-tab:opacity-100 max-desk:hidden coarse:hidden motion-safe:transition-[opacity] motion-safe:duration-(--duration-fast) motion-safe:ease-out"
    >
      {@render over()}
    </span>
  {/if}
  <svelte:element
    this={href ? "a" : "button"}
    data-slot="hit"
    data-hit
    aria-selected={selected}
    class={[
      "hitbox pointer-coarse:hitbox:touch-area pick-inherit static z-3 flex min-w-0 flex-auto items-center gap-(--hit-gap) self-stretch rounded-inherit border-none border-current background-transparent py-0 ps-(--hit-ps) text-(length:--text) leading-none whitespace-nowrap text-inherit no-underline outline-off last:pe-(--px-end,var(--px)) before:absolute before:inset-0 before:-z-1 in-variant-folder:aria-selected:before:-inset-x-(--flare) in-variant-folder:aria-selected:before:clip-tab-foot",
      over &&
        "desk:fine:group-hover/ff-tab:fade-under-end desk:fine:group-focus-within/ff-tab:fade-under-end",
    ]}
    style:--hit-gap="calc(var(--gap) + var(--spacing-space-1))"
    style:--hit-ps="var(--px-start, var(--px))"
    draggable={href ? "false" : undefined}
    {href}
    onclick={choose}
    role="tab"
    tabindex={stop ? 0 : -1}
    type={href ? undefined : "button"}
    {...rest}
  >
    {#if lead}
      {@render lead()}
    {:else if Icon}
      <Icon class="size-(--icon) flex-none" />
    {/if}
    <!-- The name, and over it the same name in the strong ink: a folder tab
         fades the strong one in as it is chosen and the muted one out
         (`pick-out`; transitions.dev, text swap soft), so its ink travels
         with the choice. -->
    <!-- A tab's name is in the label role whatever its state; the colour and
         the sheet say which one is chosen. Each layer is clipped for the
         ellipsis, so the line box is left whole — a trimmed one would lose
         its descenders to the clip. -->
    <span
      data-slot="tab-item-label"
      class={cn("pick-inherit grid min-w-0", glyphOnly && "sr-only")}
    >
      <span
        data-slot="text"
        class="pick-inherit col-start-1 row-start-1 min-w-0 truncate leading-(--item) font-medium in-variant-folder:pick-out"
        >{label}</span
      >
      <!-- Its words drawn, not written (`::before`): as a second copy of
           the name in the link's text, the tab's visible text was the name
           twice, which its accessible name does not hold (axe,
           label-content-name-mismatch). The strong ink layer is a folder
           tab's: a segmented one changes colour under its sliding thumb. It
           is as strong as the tab is chosen, on the choice's clock
           (`--pick`). -->
      <span
        data-slot="text"
        aria-hidden="true"
        class="pick-inherit col-start-1 row-start-1 hidden min-w-0 truncate leading-(--item) font-medium in-variant-folder:block in-variant-folder:text-tx in-variant-folder:opacity-(--pick) before:content-[attr(data-text)]"
        data-text={label}
      ></span>
    </span>
    {#if after}
      {@render after()}
    {/if}
  </svelte:element>
  {#if trail}
    {@render trail()}
  {/if}
</span>
