<script lang="ts" module>
  import { numberOf } from "#lib/platform/motion/curves.svelte.js";

  /** The room across that a second card may stand in: `bounds`' box, else the viewport's. */
  const roomOf = (
    bounds: HTMLElement | undefined
  ): { left: number; right: number } =>
    bounds?.getBoundingClientRect() ?? {
      left: 0,
      right: document.documentElement.clientWidth,
    };

  /**
   * Where a second card `want` px wide stands beside a card at `box`
   * inside `room`, `--spacing-space-2` clear of its edges (the kit's
   * collision rule, anchored.svelte.ts): on the card's leading side where
   * that holds it whole, else its trailing side where that does, else the
   * side with more room, capped to it (`most`, px).
   */
  function besideOf(
    box: { left: number; right: number },
    room: { left: number; right: number },
    want: number,
    rtl: boolean
  ): { side: "start" | "end"; at: "left" | "right"; most: number | null } {
    const gutter = numberOf("--spacing-space-2");
    const left = Math.max(0, Math.floor(box.left - room.left - gutter));
    const right = Math.max(0, Math.floor(room.right - box.right - gutter));
    const [start, end] = rtl ? [right, left] : [left, right];
    let side: "start" | "end" = start >= end ? "start" : "end";
    if (start >= want) {
      side = "start";
    } else if (end >= want) {
      side = "end";
    }
    const space = side === "start" ? start : end;
    return {
      side,
      at: (side === "start") === rtl ? "right" : "left",
      most: space >= want ? null : space,
    };
  }
</script>

<script lang="ts">
  /**
   * A card opened from an item of a bar's glass (BarGlass), hung from that
   * glass as one shape with it: BarMenu's pattern for a popover's card (a
   * view's settings, a panel), the way Caw's card hangs from the top bar's
   * glass (GlassCard). It comes down out of the glass's foot and goes back
   * up into it, and while it stands drawn out the glass draws its join.
   *
   * It stands inside a `Popover.Root` whose trigger is an item of the
   * glass, in that Content's place, wherever the glass is: the glass is
   * the one it is drawn in (its context), so an item handed to another
   * component's glass hangs its card from that glass.
   *
   * From a glass standing at the foot of its surface (a drawing's tools
   * floating over its foot) it `rises`, as BarMenu does: it stands on the
   * glass's top, comes up out of it and goes back down into it.
   *
   * `bare`: what it holds sizes it and draws to its edges (a panel with its
   * own bar and scroll, the artifact panel's comments), no pad and no
   * height of the kit's, clipped to the card's corners.
   *
   * `beside`: a second card joined to its leading edge, its top on the
   * card's top (the open thread beside the comments that list it: the
   * owner's pin 51 on the Working area, "show the thread on the left as a
   * 2nd popover, connected"). The two meet square, and the card's clip
   * (HangCard's: nothing above the glass's foot, its shadow's room each
   * other side) opens on the side it stands to hold it.
   *
   * It stands whole inside `bounds` (the surface the card hangs in; the
   * viewport where none is given), `--spacing-space-2` clear of its edges,
   * by the kit's collision rule for a float (anchored.svelte.ts): on its
   * own side, the leading one, where that holds it whole; else on the
   * other side where that does; else on the side with more room, as wide
   * as that room and no wider, what it holds wrapping to it. Read once the
   * card has its place and again as the card or `bounds` changes size,
   * never on a frame of its own: standing past the leading edge of a panel
   * the card hung near, it covered the sidebar beside the panel (x 181 to
   * 501, the panel from 262, at a 1280px window).
   *
   * It stands at the glass's level and is drawn solid there, as every card
   * hung from a glass is (HangCard's level), and the glass draws its join
   * at that level while it hangs: bar and card are one colour. The thread
   * beside it stands inside the card and takes its level.
   */
  import { type ComponentProps, type Snippet, untrack } from "svelte";
  import { HangCard } from "#lib/components/ui/hang-card/index.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { popOut } from "#lib/platform/motion/pop.svelte.js";
  import { cn } from "#lib/utils.js";
  import { hungFromGlass } from "./hung.svelte";

  let {
    label,
    bare = false,
    rises = false,
    beside,
    besideLabel,
    bounds,
    class: className,
    children,
    ...rest
  }: Omit<
    ComponentProps<typeof HangCard>,
    | "align"
    | "anchor"
    | "beside"
    | "customAnchor"
    | "side"
    | "sideOffset"
    | "joined"
  > & {
    /** What it holds, read out. */
    label: string;
    /** What it holds draws to its edges and sizes it. */
    bare?: boolean;
    /** It rises out of the glass's top: the glass stands at the foot of its surface. */
    rises?: boolean;
    /** A second card joined on its leading edge; none while nothing stands there. */
    beside?: Snippet | null;
    /** The second card, read out. */
    besideLabel?: string;
    /** What the second card stands inside (the surface the card hangs in); the viewport where none. */
    bounds?: HTMLElement;
  } = $props();

  // The glass draws its join while this card stands drawn out of it.
  const { glass, card } = hungFromGlass(() => rises);

  /** The card's own box (HangCard's surface). */
  let cardNode = $state<HTMLElement | null>(null);
  /**
   * Where the second card stands: on the card's leading side (`start`) or
   * its trailing one (`end`), the screen's side that is (`at`), and how wide
   * it may be there, px; none while it holds whole at its own width.
   */
  let besideAt = $state<{
    side: "start" | "end";
    at: "left" | "right";
    most: number | null;
  }>({ side: "start", at: "left", most: null });

  /**
   * Where the second card stands (`besideAt`), read off the card's box,
   * `bounds`' (or the viewport's) and the width the second card asks: its
   * own box's while nothing caps it, kept while a cap holds it narrower.
   */
  const placeBeside = (node: HTMLElement) => {
    let want = 0;
    const read = () => {
      const box = cardNode?.getBoundingClientRect();
      if (!box) {
        return;
      }
      if (besideAt.most === null) {
        want = node.offsetWidth;
      }
      const rtl = getComputedStyle(node).direction === "rtl";
      const next = besideOf(box, roomOf(bounds), want, rtl);
      if (
        besideAt.side !== next.side ||
        besideAt.at !== next.at ||
        besideAt.most !== next.most
      ) {
        besideAt = next;
      }
    };
    // Read untracked: the attachment would re-run on what it writes. It
    // runs again when the card's box or `bounds` is another element.
    untrack(read);
    const watch = frameObserver(read);
    for (const one of [cardNode, bounds]) {
      if (one) {
        watch.observe(one);
      }
    }
    return () => watch.disconnect();
  };
</script>

<HangCard
  {...rest}
  align={glass.flare === "start" ? "end" : "start"}
  anchor={glass.node}
  aria-label={label}
  class={cn(
    bare && "w-max max-w-none max-h-none overflow-visible p-0",
    beside && (besideAt.side === "start" ? "rounded-s-none" : "rounded-e-none"),
    beside &&
      besideAt.at === "left" &&
      "[clip-path:inset(0_calc(-1*--spacing(30))_calc(-1*--spacing(30))_-100vw_round_0_0_var(--radius-lg)_0)]",
    beside &&
      besideAt.at === "right" &&
      "[clip-path:inset(0_-100vw_calc(-1*--spacing(30))_calc(-1*--spacing(30))_round_0_0_0_var(--radius-lg))]",
    className
  )}
  customAnchor={glass.node}
  {rises}
  side={rises ? "top" : "bottom"}
  sideOffset={0}
  bind:joined={card.joined}
  bind:ref={cardNode}
>
  {#if bare}
    <div
      class="flex min-h-0 flex-col overflow-hidden rounded-inherit"
      data-slot="bar-card-body"
    >
      {@render children?.()}
    </div>
  {:else}
    {@render children?.()}
  {/if}
  {#if beside}
    <div
      aria-label={besideLabel}
      class={cn(
        floatingSurface({ motion: "pop" }),
        "absolute top-0 flex max-h-full max-w-(--beside-most) min-h-0 flex-col overflow-hidden p-0",
        besideAt.side === "start"
          ? "end-full rounded-e-none"
          : "start-full rounded-s-none"
      )}
      data-side={besideAt.at}
      data-slot="bar-card-beside"
      data-state="open"
      role="dialog"
      style:--beside-most={besideAt.most === null
        ? undefined
        : `${besideAt.most}px`}
      {@attach placeBeside}
      out:popOut={{ side: besideAt.at }}
    >
      {@render beside()}
    </div>
  {/if}
</HangCard>
