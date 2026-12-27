<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * A bar item's recipe, every state on its own box so hover, pressed,
   * selected and focus share one contour: the bar's item tall
   * (`--spacing-glass-item`), at least as wide, its corners the glass's by where it
   * stands (`glass-at`, BarGlass: the ends' 18 less the 4px pad, 5px
   * toward a neighbour), and where no glass holds it the corner every
   * control has (`rounded-sm`, the Button's `--mark-r`; the owner's pin 44,
   * 2026-12-17: "why are the highlights fucking circle?").
   *
   * On the bar itself, in no glass, its states are the ladder's (his next
   * note: "a raised container when hovered and bordered same-level container
   * when clicked, so that the popover is 1 level above"): nothing at rest; a
   * step up under the pointer (`lift`); under the press, and while what it
   * opens stands, the bar's own ground inside the ring (`edge-flat`), so the
   * card it opens is the one thing above the bar.
   *
   * In a glass it is bare until the
   * pointer rests on it (the hover only where a fine pointer can rest),
   * pressed in the kit's press tint, selected in the selected wash, open
   * (what it opens stands beside the page) in the hover's surface, deeper
   * under the pointer, so each state still shows on it; on offer but
   * unavailable (`aria-disabled`) it fades to half, as the kit's chip does. Its
   * symbol (`data-slot="bar-symbol"`) is the bar's symbol size in the muted
   * ink, centred. A count takes no room in it: it is the kit Badge's
   * corner form (ui/badge, `corner`) on the symbol's top trailing corner,
   * its leading edge fixed there so a wide count grows toward the trailing
   * side, never back across the symbol, its centre half the glass's inset
   * above the item's top edge (between the item's edge and the glass's):
   * high enough that a wide count clears a thin symbol's top stroke and its
   * neighbour's, so a counted item is its neighbours' size and shape. Where
   * the glass says less room above it (`--bar-room`: the top bar's, 4px
   * under the window's top) the lift stops at that edge, the badge whole.
   * A control another library renders as its own element (a player's
   * buttons, MediaPlayer) takes this recipe on that element.
   */
  export const barItemVariants = tv({
    base: "group/bar-item relative inline-flex h-glass-item min-w-glass-item flex-none select-none items-center justify-center rounded-sm glass-item:glass-at border-0 bg-transparent text-tx in-data-glass-coated:text-(--ink-tx) transition-control hitbox pointer-coarse:hitbox:touch-area glass-item:press-tint glass-item:hover:not-data-lit:not-shows-layer:bg-ui glass-item:shows-layer:not-data-lit:unhovered:bg-ui glass-item:shows-layer:not-data-lit:hover:bg-ui-2 glass-item:shows-layer:[--press-fill:var(--color-ui-3)] not-glass-item:hover:not-active:not-shows-layer:lift not-glass-item:active:edge-flat not-glass-item:shows-layer:edge-flat data-lit:bg-ui data-lit:text-accent in-data-glass-coated:data-lit:text-(--ink-accent) aria-disabled:opacity-50 [--mark-size:var(--spacing-icon-20)] [&>[data-slot=bar-symbol]]:size-icon-20 [&>[data-slot=bar-symbol]]:flex-none",
    variants: {
      /** What it holds: a symbol, a title's words and chevron (a bar's title as a control), an action's words, or Caw's head. */
      form: {
        symbol: "",
        /* A mark box at the item's height (design.css `mark-box`): its
           words with even room round them, its symbol and chevron each
           taking the cap height's width; it gives up width before its
           neighbours, its words cut at their end, where its glass stands
           short of room (a design graph's folded tools at 390: the
           stepper's name, so the row holds to one line). */
        title: "mark-box mark-h-glass-item min-w-0 max-w-full shrink",
        /* A word action (Cancel, a count said in words): its words at the
           label's size, an even inset either side, cut at their end. */
        words: "mark-box mark-h-glass-item min-w-0 max-w-full type-label num",
        /* His head in one cell, a circle a symbol's box wide whatever the
           strips' boxes (the beat's reach past it); he stands at the bar's
           end, so he gives a count of more figures than one their width,
           which the window's edge cut off; on the phone's glass his
           ring over his own box, as the sidebar toggle's is, and a finger's
           44px area from the glass's leading edge across the bar's margin to
           the screen's edge, as the toggle's starts at the other. */
        head: "type-label me-count-more grid w-glass-item place-items-center p-0 tabular-nums tap-highlight-none @max-desk/shell:focus-inset @max-desk/shell:coarse:after:start-0 @max-desk/shell:coarse:after:end-auto @max-desk/shell:coarse:after:top-caw-hit-top @max-desk/shell:coarse:after:bottom-auto @max-desk/shell:coarse:after:size-control-lg",
      },
      /** A title's lines: one, the bar item's height, or two (`two`, the title over its description), its box growing with them and its corners a card's, never a tall capsule. */
      lines: {
        one: "",
        two: "h-auto min-h-glass-item py-inside not-glass-item:rounded-lg",
      },
      /** Its symbol's ink, said of what it stands for: over a page or a file (`data-glass-coated`), that ink lifted to the level its glass stands at (tokens.css `--ink-*`), as a phone's sheet stands higher than a desk's pane and its glass is paler by night. */
      tone: {
        muted:
          "[&>[data-slot=bar-symbol]]:text-tx-2 in-data-glass-coated:[&>[data-slot=bar-symbol]]:text-(--ink-tx-2)",
        attn: "[&>[data-slot=bar-symbol]]:text-caution in-data-glass-coated:[&>[data-slot=bar-symbol]]:text-(--ink-caution)",
        fail: "[&>[data-slot=bar-symbol]]:text-danger in-data-glass-coated:[&>[data-slot=bar-symbol]]:text-(--ink-danger)",
      },
      /** Its size: the bar's (`regular`), or on a phone's top bar the least the kit allows (`compact`: the extra-small control's box round the symbol's 20px, the bar keeping its touch area, `hitbox`), so the tabs beside it keep their room. */
      size: {
        regular: "",
        compact:
          "@max-desk/shell:h-control-xs @max-desk/shell:min-w-control-xs",
      },
      /** Drawn only from the phone breakpoint up (`wide`), only on the desk's glass, gone from the phone's (`desk`: the shell container's desk line), or by its own head's width (`@container/head`): from the phone line up (`head`), or while the head is not at its narrowest (`head-xs`). */
      layout: {
        all: "",
        wide: "max-phone:hidden",
        desk: "@max-desk/shell:hidden",
        head: "@max-phone/head:hidden",
        "head-xs": "@max-xs/head:hidden",
      },
    },
    compoundVariants: [
      // Selected, its symbol takes the selected ink with its wash.
      {
        tone: "muted",
        class:
          "data-lit:[&>[data-slot=bar-symbol]]:text-accent in-data-glass-coated:data-lit:[&>[data-slot=bar-symbol]]:text-(--ink-accent)",
      },
      // Caw's head, compact, is the compact box's square.
      {
        form: "head",
        size: "compact",
        class: "@max-desk/shell:w-control-xs",
      },
    ],
    defaultVariants: {
      form: "symbol",
      tone: "muted",
      layout: "all",
      lines: "one",
      size: "regular",
    },
  });

  type BarItemLooks = VariantProps<typeof barItemVariants>;

  /** A title that opens nothing (`heading`): the title form's box as plain text, with none of a control's states (HIG, Toolbars: the view title), its words 8px in, which leading a head stands them on the pane's inset. */
  const HEADING =
    "relative m-0 [--box-px:var(--spacing-items)] mark-box mark-h-glass-item inline-flex min-h-glass-item min-w-0 max-w-full shrink items-center text-tx in-data-glass-coated:text-(--ink-tx)";
</script>

<script lang="ts">
  /**
   * One item of a bar's glass group (BarGlass), and the only one: a bare
   * symbol with no border or fill of its own until hovered, pressed or
   * selected, named for the screen reader and in its tooltip (DESIGN.md,
   * The Title Bars Follow Liquid Glass Rule). It draws its own states, so
   * no caller writes a fill: `pressed` (a toggle that is on, the selected
   * wash), `marked` (the same wash for a control that holds changed values
   * without being a toggle, or the chosen segment of a switch in glass,
   * BarSegments), `expanded` (what it opens stands), `count`
   * (its number, shown above 0), `tone` (its symbol's ink). It stands in a
   * BarGlass, or bare in a head beside one (a project's place). A link
   * with `href`, else a button; `props` are a primitive's trigger props (a
   * menu's, a popover's, a sheet's Close), merged in. Its symbol is `icon`,
   * or what `children` draws in its place (a machine's mark, Caw's head, a
   * title's words). A title nothing is behind (`heading`) is the view's
   * heading, its whole words in the same tooltip, which a tap opens too: a
   * press on it means nothing else, and a finger has no other way to them.
   */
  import { placeIconCut } from "@cawco/icons/cut";
  import { mergeProps } from "bits-ui";
  import type { Component, Snippet } from "svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { glideHere } from "#lib/components/ui/tooltip/glide.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";

  let {
    label,
    icon: Icon,
    children,
    href,
    onclick,
    keys,
    tip,
    tipOff = false,
    tipPresses,
    pressed,
    marked = false,
    open = false,
    expanded,
    count,
    countLook,
    form,
    heading = false,
    tone,
    layout,
    lines,
    size,
    props = {},
    ref = $bindable(null),
    ...rest
  }: BarItemLooks & {
    /** Its name, for the screen reader and in its tooltip. */
    label: string;
    /** Its symbol. */
    icon?: Component<Record<string, unknown>>;
    /** What it draws in its symbol's place. */
    children?: Snippet;
    /** It is the view's title and opens nothing: a heading, never a button with nothing to press. */
    heading?: boolean;
    /** Where it goes, as a link. */
    href?: string;
    onclick?: (event: MouseEvent & { currentTarget: HTMLElement }) => void;
    /** Its shortcut, as the tooltip draws it. */
    keys?: string;
    /** Its tooltip's words where they say more than its name; `false`: no tooltip (a title, which says itself). */
    tip?: string | false;
    /** Its tooltip stands down (what it opened stands under it and says it all). */
    tipOff?: boolean;
    /** Presses on the framed page under it, which close a title's tooltip (Tip `presses`). */
    tipPresses?: number;
    /** A toggle: on (`aria-pressed`), drawn in the selected wash. */
    pressed?: boolean;
    /** It holds changed values, or is its switch's chosen segment (BarSegments): the selected wash, without being a toggle. */
    marked?: boolean;
    /** What it opens stands beside the page, a rail or an inspector it shows and hides: the hover's surface at rest and the pressed one under the pointer, a neutral on that never takes the selected wash (the coral it would add beside the view's one action), the panel it opened being what says so. */
    open?: boolean;
    /** What it opens stands (`aria-expanded`). */
    expanded?: boolean;
    /** Its number, beside its symbol above 0 (DESIGN.md, The Earned Count Rule). */
    count?: number | null;
    /** How its count is dressed: comments waiting on the person (`attn`), or held to send together (`held`); the plain badge otherwise. */
    countLook?: "attn" | "held";
    /** A primitive's trigger props, merged in. */
    props?: Record<string, unknown>;
    ref?: HTMLElement | null;
    [attribute: `data-${string}`]: unknown;
    [aria: `aria-${string}`]: unknown;
    onpointerdown?: (
      event: PointerEvent & { currentTarget: HTMLElement }
    ) => void;
    onkeydown?: (event: KeyboardEvent & { currentTarget: HTMLElement }) => void;
    onpointerenter?: (
      event: PointerEvent & { currentTarget: HTMLElement }
    ) => void;
    onpointerleave?: (
      event: PointerEvent & { currentTarget: HTMLElement }
    ) => void;
    onblur?: (event: FocusEvent & { currentTarget: HTMLElement }) => void;
  } = $props();
  /** Its glass's one tooltip, which its tip joins (glide.ts); none outside a glass. */
  const glide = glideHere();

  /*
   * A small piece: its symbol, and every icon its children draw, Solar's
   * linear cut (@cawco/icons/cut; the owner's pick on the artifact panel's
   * decision page, Solar Linear: "Solar's thin line cut in every bar"). A
   * caller hands it the product icon by its name.
   */
  placeIconCut(() => "linear");

  /**
   * Its count's lift: half the glass's inset above the item's top edge,
   * stopping at the edge that clips the glass where that stands nearer
   * (`--bar-room`, the room above the glass, set by a glass that knows it:
   * the top bar's, 4px under the window's top), so the badge is drawn whole.
   * With no room said, the lift is the corner form's.
   */

  const counted = $derived(count !== undefined && count !== null && count > 0);
  const lit = $derived(Boolean(pressed) || marked);
  /** Its own states, said only where it has them: a trigger's own `aria-expanded` (in `props`) stands where it says none. */
  const own = $derived(
    Object.fromEntries(
      Object.entries({
        "aria-pressed": pressed,
        "aria-expanded": expanded,
        "data-lit": lit || undefined,
        "data-open": open || undefined,
        "data-counted": counted || undefined,
        "data-tone": tone && tone !== "muted" ? tone : undefined,
      }).filter(([, value]) => value !== undefined)
    )
  );
  const look = $derived(
    heading ? HEADING : barItemVariants({ form, tone, layout, lines, size })
  );
  /**
   * What describes it: the caller's words and its open tooltip both. The
   * tooltip stands on the control that names it here (anchored.svelte.ts),
   * so a caller's description in its place left it on no control at all.
   */
  const describedBy = (tipProps: Record<string, unknown>) =>
    [
      tipProps["aria-describedby"],
      props["aria-describedby"],
      rest["aria-describedby"],
    ]
      .filter(Boolean)
      .join(" ") || undefined;
  const tag = $derived.by(() => {
    if (heading) {
      return "h2";
    }
    return href ? "a" : "button";
  });
</script>

{#snippet body()}
  {#if children && form === "words"}
    <!-- The words cut at their own box, never the item's: a count's badge
         stands out past the item's corner. -->
    <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
      >{@render children()}</span
    >
  {:else if children}
    {@render children()}
  {:else if Icon}
    <Icon data-slot="bar-symbol" aria-hidden="true" />
  {/if}
  {#if counted}
    <Badge data-look={countLook} data-slot="num" size="corner"
      ><span>{count}</span></Badge
    >
  {/if}
{/snippet}

{#snippet item(tipProps: Record<string, unknown>)}
  <svelte:element
    this={tag}
    data-bar-item={heading ? undefined : ""}
    data-box
    {...mergeProps(
      // A heading is no Tab stop for its tooltip.
      heading ? { ...tipProps, tabindex: undefined } : tipProps,
      props,
      rest,
      own,
      { onclick }
    )}
    aria-describedby={describedBy(tipProps)}
    aria-label={heading ? undefined : label}
    class={[look, !heading && "bar-count-foot"]}
    {href}
    style:--count-glyph="var(--spacing-icon-20)"
    style:--count-more={counted ? String(count).length - 1 : undefined}
    type={tag === "button" ? "button" : undefined}
    bind:this={ref}
  >
    {@render body()}
  </svelte:element>
{/snippet}

{#if tip === false}
  {@render item({})}
{:else}
  <Tip
    disabled={tipOff}
    {glide}
    {keys}
    label={tip ?? label}
    presses={tipPresses}
    tap={heading}
  >
    {#snippet children(tipProps)}
      {@render item(tipProps)}
    {/snippet}
  </Tip>
{/if}
