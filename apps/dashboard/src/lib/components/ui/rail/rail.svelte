<script lang="ts" module>
  import { tv } from "#lib/utils.js";

  /**
   * Its looks: `well`, a switch across a well a step down (Files' list and
   * cards views), its items small squares; `harness`, the new-session
   * dialog's harness rail down the model picker's leading edge, parted from
   * the models by a hairline, its items the control's own square.
   */
  const railVariants = tv({
    slots: {
      /* Its own stacking context (the highlight isolates it), raised over
         its neighbours: its tip hangs past its edge onto what stands beside
         it (a list), which would otherwise paint over it. */
      root: "group/rail relative z-1",
      item: "press-tint relative grid select-none place-items-center sc-concentric-sm border-none border-current bg-transparent p-0 text-tx-2 hitbox pointer-coarse:hitbox:touch-area disabled:cursor-not-allowed disabled:opacity-50 aria-checked:text-tx",
    },
    variants: {
      look: {
        well: {
          root: "recess flex min-w-0 flex-none gap-inside rounded-sm p-inside",
          item: "size-6",
        },
        harness: {
          root: "grid content-box-start gap-rail-gap hit-gap-x-rail-gap hit-gap-y-rail-gap sc-l-concentric-sm border-e border-e-ui p-items",
          item: "ns-in size-control-md",
        },
      },
    },
  });

  export interface RailItem {
    disabled?: boolean;
    id: string;
    /** Its name: the radio's accessible name and the travelling label. */
    label: string;
  }
</script>

<script generics="Item extends RailItem" lang="ts">
  import type { Snippet } from "svelte";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { frameObserver, frameSize } from "#lib/platform/frame-observer.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  /**
   * A designed radio group: a thumb that slides under the chosen item, and
   * one label that travels to whichever item is under the pointer or the
   * keyboard and re-sizes to its name, rather than a tooltip per item
   * popping in and out. Arrow keys move the choice among the enabled items.
   * It lies along either axis: down the new-session dialog's harness rail,
   * across the home's Working/Finished switch.
   *
   * The kit's highlight is its hover: one ghost gliding from item to item,
   * under the thumb on the chosen one, so it shows on the others alone.
   *
   * The thumb and the label are placed from the items' own boxes, so items
   * of any size work; both glide over --duration-base on --ease-in-out (with
   * less motion they move at once and only the label's fade runs).
   */
  import { arrowStep } from "#lib/platform/roving.js";
  import { cn } from "#lib/utils.js";

  let {
    items,
    value,
    onpick,
    axis,
    label,
    class: className = "",
    look,
    stagger,
    item,
    tipExtra,
    labelled = false,
  }: {
    items: Item[];
    value: string;
    onpick: (id: string) => void;
    axis: "x" | "y";
    /** The group's accessible name. */
    label: string;
    /** Its place where it stands: margins, a grid or flex item's share. */
    class?: string;
    /** Its look (`railVariants`). */
    look: "well" | "harness";
    /** Each item comes in a place later than the one before (`--delay`, read by `ns-in`). */
    stagger?: boolean;
    /** What an item draws: its mark, and whatever else it carries. */
    item: Snippet<[Item, number]>;
    /** Said after the name in the travelling label ("not installed"). */
    tipExtra?: Snippet<[Item]>;
    /** The items show their names already: no travelling label to repeat them. */
    labelled?: boolean;
  } = $props();

  const looks = $derived(railVariants({ look }));

  interface Box {
    h: number;
    w: number;
    x: number;
    y: number;
  }

  let root = $state<HTMLDivElement>();
  let boxes = $state<Box[]>([]);
  /** The rail's own width: an across rail's label never stands past its trailing edge. */
  let railWidth = $state(0);
  /** The thumb glides only once it has been placed: never in from 0,0. */
  let placed = $state(false);

  /** The rail's width and its items' boxes, read only. */
  function read(): { width: number; boxes: Box[] } | null {
    if (!root) {
      return null;
    }
    return {
      width: root.clientWidth,
      boxes: [...root.querySelectorAll<HTMLElement>("[data-rail-item]")].map(
        (node) => ({
          x: node.offsetLeft,
          y: node.offsetTop,
          w: node.offsetWidth,
          h: node.offsetHeight,
        })
      ),
    };
  }
  function write(measured: { width: number; boxes: Box[] } | null) {
    if (measured) {
      ({ width: railWidth, boxes } = measured);
    }
  }

  $effect(() => {
    // Measured when the items change and whenever any of them resizes (a
    // count growing a digit widens its tab), never as they mount: read in
    // the effect that mounted them, the read laid out the sheet still being
    // built (New Session's harness rail, a forced style and layout of the
    // whole form, 13.6ms of its open at 4x CPU in Chromium). Their first
    // sizes are read inside the first delivery after they mount, on the
    // layout that frame has done, and written before it paints
    // (frameObserver `first`); a later change is read in its delivery and
    // written in the next frame. The thumb glides from the frame after it
    // is placed: never in from 0,0.
    if (!root || items.length === 0) {
      return;
    }
    let measured: { width: number; boxes: Box[] } | null = null;
    let frame = 0;
    const sizes = frameObserver(() => write(measured), {
      first: () => {
        const first = read();
        return () => {
          write(first);
          frame = requestAnimationFrame(() => {
            placed = true;
          });
        };
      },
      read: () => {
        measured = read();
      },
    });
    for (const node of root.querySelectorAll("[data-rail-item]")) {
      sizes.observe(node);
    }
    return () => {
      sizes.disconnect();
      cancelAnimationFrame(frame);
    };
  });

  const chosen = $derived(items.findIndex((entry) => entry.id === value));
  const thumbBox = $derived(boxes[chosen]);

  /** The item under the pointer or keyboard focus; `shownTip` keeps the last
      one so the label fades out where it was instead of jumping. */
  let tip = $state(-1);
  let shownTip = $state(0);
  /** The label's width, which the tip glides to: read as it mounts, and a change in the next frame (frameSize). */
  let tipWidth = $state(0);
  const measureTip = frameSize(
    (node: HTMLElement) => node.offsetWidth,
    (width) => {
      tipWidth = width;
    }
  );
  $effect(() => {
    if (tip >= 0) {
      shownTip = tip;
    }
  });
  /**
   * Where the label stands: under its item, held inside the rail's trailing
   * edge, so a rail at the end of a head (Files' Thumbnails | List) keeps
   * its label over the panel it heads rather than past its edge.
   */
  const tipBox = $derived.by(() => {
    const box = boxes[shownTip];
    return box && axis === "x"
      ? { ...box, x: Math.min(box.x, railWidth - tipWidth) }
      : box;
  });

  /**
   * Which item the pointer is over, gaps counting toward the one before. A
   * finger rests on nothing, so it names none: heard as mouse moves, every
   * tap on a touch screen sent one (and never the leave), and the tip
   * opened over the list beside the rail and stayed.
   */
  function railMove(event: PointerEvent) {
    if (!root || event.pointerType === "touch") {
      return;
    }
    const box = root.getBoundingClientRect();
    const at =
      axis === "y"
        ? event.clientY - box.top - root.clientTop
        : event.clientX - box.left - root.clientLeft;
    let hit = -1;
    boxes.forEach((entry, index) => {
      if ((axis === "y" ? entry.y : entry.x) <= at) {
        hit = index;
      }
    });
    const last = boxes.at(-1);
    if (
      hit === boxes.length - 1 &&
      last &&
      at > (axis === "y" ? last.y + last.h : last.x + last.w)
    ) {
      hit = -1;
    }
    tip = hit;
  }

  function tabKey(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    const enabled = items.filter((entry) => !entry.disabled);
    const to = arrowStep(
      event,
      enabled.findIndex((entry) => entry.id === value),
      enabled.length
    );
    const next = to === null ? undefined : enabled[to];
    if (next) {
      onpick(next.id);
      event.currentTarget
        .querySelector<HTMLButtonElement>(
          `[data-rail-item="${CSS.escape(next.id)}"]`
        )
        ?.focus();
    }
  }

  const translate = (box: Box | undefined, along: "x" | "y" | "both") => {
    if (!box) {
      return "none";
    }
    const x = along === "y" ? 0 : box.x;
    const y = along === "x" ? 0 : box.y;
    return `translate(${x}px, ${y}px)`;
  };
</script>

<div
  data-slot="rail"
  aria-label={label}
  class={cn("isolate", looks.root(), className)}
  data-axis={axis}
  onfocusout={() => {
    tip = -1;
  }}
  onkeydown={tabKey}
  onpointerleave={() => {
    tip = -1;
  }}
  onpointermove={railMove}
  role="radiogroup"
  tabindex="-1"
  bind:this={root}
  {@attach highlight({ rows: "[data-rail-item]:enabled" })}
>
  <span
    data-slot="thumb"
    aria-hidden="true"
    class="pointer-events-none absolute top-0 left-0 sc-concentric-sm surface-flow motion-safe:data-placed:transition-[transform,width,height] motion-safe:data-placed:duration-(--duration-base) motion-safe:data-placed:ease-in-out"
    data-placed={placed || undefined}
    style:height={thumbBox ? `${thumbBox.h}px` : undefined}
    style:opacity={thumbBox ? 1 : 0}
    style:transform={translate(thumbBox, "both")}
    style:width={thumbBox ? `${thumbBox.w}px` : undefined}
  ></span>
  {#each items as entry, i (entry.id)}
    <!-- biome-ignore lint/a11y/useSemanticElements: a designed radio group; a native radio cannot carry the mark, thumb and travelling label -->
    <button
      aria-checked={entry.id === value}
      aria-label={entry.label}
      class={looks.item()}
      data-rail-item={entry.id}
      disabled={entry.disabled}
      onclick={() => onpick(entry.id)}
      onfocus={(event) => {
        if (event.currentTarget.matches(":focus-visible")) {
          tip = i;
        }
      }}
      role="radio"
      style:--delay={stagger ? staggered(i) : undefined}
      tabindex={entry.id === value ? 0 : -1}
      type="button"
    >
      {@render item(entry, i)}
    </button>
  {/each}
  {#if !labelled}
    <!-- One label for the whole rail: beside a vertical rail, under a
         horizontal one. -->
    <span
      data-slot="tip"
      aria-hidden="true"
      class="pointer-events-none absolute top-0 left-0 z-5 flex items-center overflow-hidden fold-flat rounded-sm tip transition-[opacity] duration-(--duration-fast) ease-out motion-safe:transition-rail-tip group-axis-x/rail:top-full group-axis-x/rail:mt-items group-axis-y/rail:left-full group-axis-y/rail:ml-items"
      style:height={tipBox ? `${tipBox.h}px` : undefined}
      style:opacity={tip >= 0 ? 1 : 0}
      style:transform={translate(tipBox, axis)}
      style:width="{tipWidth}px"
    >
      {#key shownTip}
        <span
          data-slot="tip-text"
          class="inline-flex items-center gap-items px-inset type-meta leading-none whitespace-nowrap motion-safe:animate-rail-label-in"
          {@attach measureTip}
          >{items[shownTip]?.label}
          {#if tipExtra && items[shownTip]}
            {@render tipExtra(items[shownTip])}
          {/if}</span
        >
      {/key}
    </span>
  {/if}
</div>
