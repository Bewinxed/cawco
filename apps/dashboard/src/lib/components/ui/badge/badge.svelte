<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  export const badgeVariants = tv({
    base: "group/badge mark-box mark-h-icon-20 [--mark-size:var(--spacing-icon-16)] inline-flex h-icon-20 w-fit shrink-0 items-center justify-center overflow-hidden whitespace-nowrap rounded-xs type-meta font-medium leading-none transition-colors [&_svg]:pointer-events-none",
    variants: {
      variant: {
        /* Every badge but a ghost, a link, a corner count and a meta tag
           stands one step above the surface it is in (`lift`, set by the
           component): that level's clean ground and the edge rule's one step
           (theme.css `edge-flow`). A status badge keeps that clean ground
           and wears its own ink and a subtle tinted ring (`lift-tint`). */
        default: "text-tx",
        /* Kept for its callers: every lifted badge now takes the ground a
           step above whatever it stands on, a recess included. */
        raised: "text-tx",
        secondary: "lift-ink ink-tx-2",
        outline: "text-tx",
        ghost: "bg-transparent text-tx-2",
        destructive: "lift-tint ink-danger",
        live: "lift-tint ink-live",
        /* Needs you: its ink over its tint, its Status dot before its word
           (the dot drawn before its children) unless a glyph leads it.
           Every status badge is its ink on a tint of that ink (owner,
           2026-11-24: "colored badges with matching text color"). */
        attn: "lift-tint ink-needs",
        done: "lift-tint ink-success",
        fail: "lift-tint ink-danger",
        /* A release note's section (Caw's panel's surface brief, Update notice: "New in
           `note-new-*` with stars, Improved in `note-improved-*` with a
           rising graph, Fixed in `note-fixed-*` with a bug; each ink holds
           4.5:1 on its fill in both themes"). */
        "note-new": "lift-tint ink-success",
        "note-improved": "lift-tint ink-live",
        "note-fixed": "lift-tint ink-caution",
        link: "bg-transparent text-accent underline-offset-4 hover:underline",
        /* What is set in its control's own hue (a filter's active count,
           a recommended option's tag): the brand ink over its tint. Its
           ink alone: a count's shape is its size's (`tally`), so a tag of
           words in this ink keeps the room every badge's words have. */
        brand: "lift-tint ink-accent",
        /* A count of what waits on the person (a settings section's
           faults): the attention pair, filled, for a figure with no word to
           carry the Status dot. */
        "attn-count": "lift-tint ink-needs",
      },
      /* The looks its callers draw over a variant, each as they drew it. */
      /**
       * A cell's chip: at least 24px tall, wider pads; or with room above and
       * below for its words, which wrap and grow it line by line from the
       * start (an update's long status). A tab's count (the work tabs' surface brief, Work tab
       * count): its numeral in the meta role and tabular figures, and a press
       * on it is a press on its tab. In a head that is short of room (the
       * head's inherited `--tight`, a length above 0 while its words are
       * squeezed) the count's pads step down the ladder from `space-2` to
       * `space-1`, giving that room back to the words.
       */
      size: {
        cell: "min-h-6 mark-h-6",
        "cell-tall":
          "h-auto min-h-6 mark-py-space-1 items-start whitespace-normal text-start",
        count: "pointer-events-none px-badge-count-px tabular-nums",
        /** A count standing in its row (a filter's, a section's faults): at least square, its figures in tabular widths, centred, with the room round them every badge's words have (`mark-box`). */
        tally: "min-w-icon-20 tabular-nums",
        /**
         * A control's count, the usual notification badge on its glyph's
         * top trailing corner (HIG, Tab bars: "a badge — a red oval
         * containing white text and either a number or an exclamation point
         * — on a tab"; SwiftUI `badge(_:)`: "Badges appear in list rows, tab
         * bars, toolbar items, and menus"): a pill in ink-solid (the house
         * keeps red for status), its figures in the label role at medium
         * weight and tabular widths, as tall as the medium icon and at least
         * as wide. It takes no room in its control: it stands out of flow,
         * a one-figure badge centred on the top edge of the box it stands in
         * (moved by `--count-foot`) over the glyph's trailing edge (the
         * glyph `--count-glyph` wide, centred in that box), so it covers only
         * the glyph's top trailing corner. Its leading edge stays there and
         * a wider count grows away from the glyph, toward the trailing side,
         * as a tab bar's badge does, never back across the glyph. A bar item
         * lifts it by half its glass's inset (`--count-foot`), so a wide
         * count clears a thin glyph's top stroke and its neighbour's. Its box
         * is the nearest positioned one round it. Dressed by
         * what it counts (`data-look`): `attn`, what waits on the person, in
         * the needs-you pair; `held`, what the person holds to send, hollow,
         * as a held row's pill is.
         */
        corner:
          "pointer-events-none absolute top-badge-corner-top start-badge-corner-start h-icon-16 min-w-icon-16 rounded-pill bg-tx px-space-1 type-label text-ground-here tabular-nums data-[look=attn]:ground-below data-[look=attn]:text-caution data-[look=held]:edge-flat data-[look=held]:edge-ink-tx-2 data-[look=held]:ground-here data-[look=held]:text-tx",
      },
      /** Its figures in tabular widths (DESIGN.md, The Tabular Figure Rule). */
      figures: { tabular: "tabular-nums" },
      /** Its ink, alone or with its ring tinted in the same ink (an outline badge). */
      tone: {
        success: "text-success",
        muted: "text-tx-2",
        subtle: "text-tx-2",
        "needs-edge": "lift-tint ink-needs",
        "warning-edge": "lift-tint ink-caution",
        "muted-edge": "text-tx-2",
      },
      /** Its glyph and words a hairline apart. */
      gap: { tight: "gap-space-1" },
      /**
       * A row's meta tag: the recess with no edge, at body weight, muted ink held;
       * its words in the meta role and the room round them every badge's are (`mark-box`).
       * `split`: a two-slot badge whose inner slots own their padding and hairline divider.
       * `subgrid`: a badge spanning shared subgrid columns across sibling rows so parts align.
       */
      kind: {
        meta: "ground-below font-normal text-tx-2",
        split: "gap-0 px-0 py-0",
        subgrid: "grid! w-full grid-cols-subgrid items-center",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  });

  export type BadgeVariant = VariantProps<typeof badgeVariants>["variant"];
  export type BadgeSize = VariantProps<typeof badgeVariants>["size"];
  /** The looks a caller draws over its variant. */
  type BadgeLooks = Omit<VariantProps<typeof badgeVariants>, "variant">;
</script>

<script lang="ts">
  import type { Component } from "svelte";
  import type { HTMLAnchorAttributes, SVGAttributes } from "svelte/elements";
  import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    href,
    as = "span",
    class: className,
    variant = "default",
    size,
    tone,
    gap,
    kind,
    figures,
    icon: Icon,
    status,
    children,
    ...restProps
  }: WithElementRef<HTMLAnchorAttributes> &
    BadgeLooks & {
      variant?: BadgeVariant;
      /** Its element: a span, or the heading it is when it names a section
          (a release note's section, Caw's panel's surface brief, Update notice). A link is an
          `a` whatever this says. */
      as?: "span" | "h3";
      /**
       * A glyph before its words, built as a Button's is: the small icon,
       * a tighter pad on its side than the words' (the glyph's square
       * stands as far from the edge as from the top), the words centred on
       * their capitals. It takes the badge's ink.
       */
      icon?: Component<SVGAttributes<SVGSVGElement>>;
      /**
       * A state's live glyph before its words (LiveDot, the kit's 5×5),
       * in the badge's ink: a state said as a badge that holds its mark
       * and its word (the owner's thought on the live state, tried beside
       * the glyph alone).
       */
      status?: GlyphStatus;
    } = $props();

  /**
   * One step above the surface it stands in (theme.css `lift`, in CSS
   * alone): a badge on the page stands at level 1, in a panel at 2, in a
   * dialog at 3.
   */
  const lifted = $derived(
    variant !== "ghost" &&
      variant !== "link" &&
      size !== "corner" &&
      kind !== "meta"
  );
</script>

<svelte:element
  this={href ? "a" : as}
  class={cn(
    badgeVariants({ variant, size, tone, gap, kind, figures }),
    lifted && "lift",
    className
  )}
  data-slot="badge"
  {href}
  bind:this={ref}
  {...restProps}
>
  {#if Icon || status || variant === "attn"}
    <!-- Its mark in the mark box's cell (design.css `mark-icon`), whatever
         the mark: the cell gives the badge its words' baseline. -->
    <span
      aria-hidden="true"
      class="mark-icon"
      data-dm={(!Icon && status !== undefined) || undefined}
      data-slot="badge-mark"
    >
      {#if Icon}
        <Icon class="size-full" />
      {:else if status}
        <LiveDot class="size-full text-current" {status} />
      {:else}
        <span class="size-1.5 rounded-pill bg-caution" data-slot="badge-dot"
        ></span>
      {/if}
    </span>
  {/if}<!-- no space between: a count's words are its children's alone -->{@render children?.()}
</svelte:element>
