<script lang="ts" module>
  /**
   * Whether something follows the box's hit, as the box's `data-trailed`,
   * read as its children come and go: the end padding keys on it. The
   * server draws it from the tab's `trail`, so the padding stands from the
   * first paint; set only as the box mounted, every tab with a close
   * button widened by its end padding as the page hydrated. Asked as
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
</script>

<script lang="ts">
  /**
   * One segment. The item paints its own state, chosen or under the
   * pointer; only the focus ring is the track's.
   *
   * `href` makes the item a link — the row keeps a real address for
   * middle-click and copy — with a plain click still choosing in place.
   */
  import type { Component, Snippet } from "svelte";
  import { untrack } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";
  import { useList, useTabs } from "./context.svelte";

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
     * The segment draws its glyph alone: the name stays its accessible
     * name, never drawn (a host's title says it under the pointer).
     */
    glyphOnly?: boolean;
  } = $props();

  const tabs = useTabs();
  const list = useList();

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
  /** Drawn chosen from the press, before a host that answers later hands the value back (`optimisticIndex`). */
  const lit = $derived(
    index === -1 || list.optimisticIndex === null
      ? selected
      : list.optimisticIndex === index
  );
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

<!-- The measured box: the hit and whatever trails it, so a trailing control
     sits inside the segment and the focus ring round both. The box paints
     the tab's fill: chosen, the segment lifted off the groove (flat, the
     interface grey); under a resting pointer, the hover's grey. Only a tab
     with something after its hit carries end padding. The hit's area spans the
     box, so every other child (the trailing control a host renders, a control
     over the box's end) stands a level above it and takes its own presses,
     wherever it is in the markup; the hit is not positioned. A control over
     the box's end (`over`) comes before the hit, so the hit stays last
     and keeps its end padding. -->
<span
  data-tab-item-selected={lit || undefined}
  data-slot="ff-tab"
  data-ff-tab
  class={cn(
    "group/ff-tab relative flex h-tab-item-item min-w-0 flex-initial items-center sc-concentric in-variant-flat:rounded-none text-tx-2",
    "[&>:where(:not([data-slot=hit],[data-slot=over]))]:relative [&>:where(:not([data-slot=hit]))]:z-3",
    "data-trailed:pe-inside",
    "data-tab-item-selected:text-tx hover:text-tx",
    "not-in-variant-flat:data-tab-item-selected:lift not-in-variant-flat:hover:not-data-tab-item-selected:bg-ui-2",
    // A flat tab's fill is a layer of its own (`before`): its top edge
    // dissolves (the owner's pin 40, 2026-12-17: "a slight progressive fade
    // to the very top of the tab"), and a mask on the box itself would fade
    // its words.
    "in-variant-flat:before:absolute in-variant-flat:before:inset-0 in-variant-flat:before:z-0 in-variant-flat:before:mask-top-dissolve-2",
    "in-variant-flat:data-tab-item-selected:before:bg-ui in-variant-flat:hover:not-data-tab-item-selected:before:bg-ui",
    "motion-safe:transition-[color,background-color] motion-safe:duration-(--duration-fast) motion-safe:ease-out motion-safe:before:transition-[background-color] motion-safe:before:duration-(--duration-fast) motion-safe:before:ease-out",
    "not-in-variant-flat:not-data-tab-item-selected:hit-pressed:bg-ui-3 in-variant-flat:hit-pressed:before:bg-ui-2 light:hit-pressed:text-tx",
    // A glyph alone is narrower than a finger: under one it takes the touch
    // floor across, its glyph centred (The 44 Touch Rule), since its
    // neighbours' edges bound its hit area.
    glyphOnly && "coarse:min-w-control-lg coarse:[&>[data-hit]]:justify-center",
    lit && tabs.strip?.chosen,
    className
  )}
  data-tab-index={index}
  data-trailed={trail ? "" : undefined}
  bind:this={node}
  {@attach trailed}
>
  <!-- The whole segment chooses, not only the label: the hit's area spans
       the box, end padding included. Not positioned, so the box is the
       containing block of the area below; as a flex item its z-index still
       lifts it over the overlays. A host may set a tab's two ends apart
       (PaneTabs' phone row). Last in the box: the hit's own end padding.
       When a trailing control follows, the box's end padding keeps it off
       the segment's edge. Its area (`before:`) sits under the hit's
       content. -->
  {#if over}
    <!-- Over the box's end, taking no room: shown on a
         desk while the pointer rests on the tab or the focus is in it, as
         the hit's end fades out under it (`fade-under-end`). A finger's
         tab has none: it reaches the same act from the tab's options. -->
    <span
      data-slot="over"
      class="pointer-events-none absolute inset-y-0 end-0 flex items-center pe-inside opacity-0 group-hover/ff-tab:pointer-events-auto group-hover/ff-tab:opacity-100 group-focus-within/ff-tab:pointer-events-auto group-focus-within/ff-tab:opacity-100 max-desk:hidden coarse:hidden motion-safe:transition-[opacity] motion-safe:duration-(--duration-fast) motion-safe:ease-out"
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
      "hitbox pointer-coarse:hitbox:touch-area static z-2 flex min-w-0 flex-auto items-center gap-tab-hit-gap self-stretch rounded-inherit border-none border-current background-transparent py-0 ps-tab-hit-ps text-(length:--text) leading-none whitespace-nowrap text-inherit no-underline outline-off last:pe-tab-px-end before:absolute before:inset-0 before:-z-1",
      over &&
        "desk:fine:group-hover/ff-tab:fade-under-end desk:fine:group-focus-within/ff-tab:fade-under-end",
    ]}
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
      <Icon class="size-icon-16 flex-none" />
    {/if}
    <!-- A tab's name is in the label role whatever its state; the colour and
         the fill say which one is chosen. Clipped for the ellipsis, so the
         line box is left whole — a trimmed one would lose its descenders to
         the clip. -->
    <span
      data-slot="tab-item-label"
      class={cn("grid min-w-0", glyphOnly && "sr-only")}
    >
      <span
        data-slot="text"
        class="col-start-1 row-start-1 min-w-0 truncate leading-tab-item font-medium"
        >{label}</span
      >
    </span>
    {#if after}
      {@render after()}
    {/if}
  </svelte:element>
  {#if trail}
    {@render trail()}
  {/if}
</span>
