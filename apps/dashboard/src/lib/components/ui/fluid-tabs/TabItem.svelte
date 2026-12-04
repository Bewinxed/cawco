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
   * One segment. The item draws nothing of its own state — the track's
   * overlays do — it only places its content over them and changes weight
   * when chosen.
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
    labelOver,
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
    /**
     * What stands in the label's place over it, in its box, given the
     * label to keep laid out (a conversation's connection said in its
     * title: PaneSaidOver).
     */
    labelOver?: Snippet<[Snippet]>;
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

<!-- The measured box: the hit and whatever trails it. The overlays are aimed
     at this, so a trailing control sits inside the segment. The tab box
     makes no stacking context of its own: its contents rise above the
     overlays (a segmented list's hover ghost is z-index 1, the segment 1),
     while anything the box paints behind them stays under both. Only a tab
     with something after its hit carries end padding. Chosen, or under the
     list's hover ghost (the kit highlight marks the row it stands under),
     its ink is strong; a tap leaves no ghost behind to ink. Every other
     child of the box (the trailing control a host renders) rises over the
     overlays at the hit's level; the hit is not positioned. A control over
     the box's end (`over`) stands before the hit, so the hit stays last
     and keeps its end padding. -->
<span
  data-tab-item-selected={selected || undefined}
  data-slot="ff-tab"
  data-ff-tab
  class={cn(
    "group/ff-tab relative flex h-(--item) min-w-0 flex-initial items-center rounded-(--shape) text-tx-2",
    "[&>:where(:not([data-slot=hit],[data-slot=over]))]:relative [&>:where(:not([data-slot=hit]))]:z-3",
    "data-trailed:pe-(--end-pad)",
    "data-tab-item-selected:text-tx hover-hover:data-ghosted:not-data-tab-item-selected:text-tx",
    "in-variant-flat:hover-hover:data-ghosted:not-data-tab-item-selected:bg-ui",
    "motion-safe:transition-[color,background-color] motion-safe:duration-(--duration-fast) motion-safe:ease-out",
    "hit-pressed:bg-ui-2 light:hit-pressed:text-tx",
    // A glyph alone is narrower than a finger: under one it takes the touch
    // floor across, its glyph centred (The 44 Touch Rule), since its
    // neighbours' edges bound its hit area.
    glyphOnly && "coarse:min-w-control-lg coarse:[&>[data-hit]]:justify-center",
    className
  )}
  data-tab-index={index}
  data-tab-last={(index >= 0 && index === list.rects.items.length - 1) ||
    undefined}
  data-trailed={trail ? "" : undefined}
  bind:this={node}
  {@attach trailed}
  style:--end-pad="calc(var(--px) - var(--spacing-space-2))"
>
  <!-- The whole segment chooses, not only the label: the hit's area spans
       the box, end padding included. Not positioned, so the box is the
       containing block of the area below; as a flex item its z-index still
       lifts it over the overlays. A host may set a tab's two ends apart
       (PaneTabs' phone row). Last in the box: the hit's own end padding.
       When a trailing control follows, the box's end padding keeps it off
       the segment's edge. Its area (`before:`) sits under the hit's
       content, and a trailing control, later in the box, stands over it and
       takes its own presses. -->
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
      "hitbox pointer-coarse:hitbox:touch-area static z-3 flex min-w-0 flex-auto items-center gap-(--hit-gap) self-stretch rounded-inherit border-none border-current background-transparent py-0 ps-(--hit-ps) text-(length:--text) leading-none whitespace-nowrap text-inherit no-underline outline-off last:pe-(--px-end,var(--px)) before:absolute before:inset-0 before:-z-1",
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
    {#snippet name()}
      <span
        data-slot="tab-item-label"
        class={cn("grid min-w-0", glyphOnly && "sr-only")}
      >
        <span
          data-slot="text"
          class="col-start-1 row-start-1 min-w-0 truncate leading-(--item) font-medium"
          >{label}</span
        >
      </span>
    {/snippet}
    {#if lead}
      {@render lead()}
    {:else if Icon}
      <Icon class="size-(--icon) flex-none" />
    {/if}
    <!-- A tab's name is in the label role whatever its state; the colour and
         the pill say which one is chosen. Clipped for the ellipsis, so the
         line box is left whole — a trimmed one would lose its descenders to
         the clip. A host may stand something in the name's place over it
         (`labelOver`), given the name to keep laid out. -->
    {#if labelOver}
      {@render labelOver(name)}
    {:else}
      {@render name()}
    {/if}
    {#if after}
      {@render after()}
    {/if}
  </svelte:element>
  {#if trail}
    {@render trail()}
  {/if}
</span>
