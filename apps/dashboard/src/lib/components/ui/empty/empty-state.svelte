<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
  import { tv } from "#lib/utils.js";

  /**
   * The block: its glyph in the lead column and its title, why and one
   * action on the text keyline beside it (design.css `lead-grid`), the
   * glyph hanging from the title's cap top, as a row's lead and a dialog's
   * tile stand (the owner's pin on the empty state: "the icon is in a row,
   * then the header is in another row, then the button is in another row";
   * `lead`). A drawn mark (Caw on an empty board) stands over the words
   * instead, all on one start edge, 7px apart, with 21px of block padding;
   * never centred line by line. `inline`: what is missing in a strip's room,
   * the mark, then the title alone on one line, the action beside it while
   * there is room and under it when there is not. `pad`, its callers' looks: standing in a pane, a pane's
   * own side pads; standing where a transcript's first row would, the
   * transcript's start edge (--spacing-space-6, --spacing-space-4 under the desk line).
   */
  const emptyStateVariants = tv({
    base: "py-space-6 text-start",
    variants: {
      lead: {
        true: "lead-grid lead-hang",
        false: "flex flex-col items-start gap-space-2",
      },
      inline: {
        true: "mark-line flex-row flex-wrap items-center gap-x-space-2 gap-y-space-1 py-0",
      },
      /* DESIGN.md, The Alignment Rule. `block`: a short block alone in open
         room (a mark, a title, a line, one button), centred as one block:
         the mark, title and why centre on the block's own vertical axis,
         and so does the action (emptyActionVariants' centre): its box
         centres what it holds, so a lone button stands under the line as
         one block, while a child as wide as the box stays full width.
         `mark`: the mark alone centres over what is drawn under it; the
         title, the why and the action start on one left edge. The action
         spans the block (emptyActionVariants), so the mark stands over its
         middle; where it draws nothing (its box empty), the block shrinks
         to its words and is centred in the room it had, so the mark stands
         over their middle, never over an empty column, and the block keeps
         its surface's centre. */
      centre: {
        block:
          "[&>:not([data-box])]:self-center [&>:not([data-box])]:text-center",
        mark: "[&>:first-child]:self-center has-[>[data-box]:empty]:mx-auto has-[>[data-box]:empty]:w-fit has-[>[data-box]:empty]:max-w-full",
      },
      pad: {
        pane: "px-space-6",
        transcript: "px-space-6 max-desk:px-space-4",
      },
    },
  });

  /**
   * Its action's looks: `fill`, an action as wide as the block (a column of
   * starters). `centre` `block`: the box stands on the block's axis and
   * centres what it holds, `fill` or not; a full-width child still fills
   * it. `centre` `mark`: the box keeps the block's start edge and spans
   * it, so the mark centred over the block stands over what it draws.
   */
  const emptyActionVariants = tv({
    base: "mt-space-2",
    variants: {
      inline: { true: "mt-0 flex-none" },
      centre: {
        block: "flex flex-col items-center self-center",
        mark: "self-stretch",
      },
      actionWidth: { fill: "self-stretch" },
    },
  });

  type EmptyStateLooks = VariantProps<typeof emptyStateVariants> &
    VariantProps<typeof emptyActionVariants>;
</script>

<script lang="ts">
  /**
   * The one empty state: a Solar duotone mark, a title in the title role,
   * one plain line saying why, and its one next action. It is a claim
   * that there is nothing to show, so it renders only once the data is known
   * to be empty — never while it is still being read. `mark` stands in
   * for the glyph where something drawn is the mark (Caw on an empty board).
   * `art`: a figure of what is missing in place of the glyph (the kit's
   * EmptyFigure), for the block that fills a panel alone (never in a strip,
   * a menu or a popover), at the size its drawing names and never wider
   * than the block, 12px over the title. The drawing starts on the words'
   * start edge, and the title, the why and the action keep that one left
   * edge at every width (the owner's pin on the pictures: "the subtitle
   * needs to be left aligned with the title").
   * Mark, title, line and action share one start edge
   * (`emptyStateVariants`); a surface places the block, never centres its
   * lines. `centre` (DESIGN.md, The Alignment Rule): `block` centring a
   * short block alone in open room as one block, `mark` centring the mark
   * alone over what is drawn under it, the rest on one left edge.
   * `inline`: what is missing, alone, in a strip's room (the usage strip),
   * on one line with its action beside it; an empty with a why takes the
   * block, since a title and its why never share a line.
   */
  import type { Component, Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";

  let {
    icon: Mark,
    mark,
    art,
    title,
    line,
    action,
    inline = false,
    centre,
    pad,
    actionWidth,
    class: className,
    ...restProps
  }: Omit<HTMLAttributes<HTMLDivElement>, "title"> &
    EmptyStateLooks &
    /* The mark is the recipe's (DESIGN.md, Empty: "a 20px Solar duotone
       mark"), so no empty state stands without one: the glyph, or what is
       drawn in its place. */
    (
      | { icon: Component; mark?: never; art?: never }
      | { icon?: never; mark: Snippet; art?: never }
      | { icon?: never; mark?: never; art: Snippet; inline?: false }
    ) &
    /* A strip's one line says what is missing and nothing more: a title and
       its why never share a line (the owner's pin 30, 2026-12-01: "this
       pattern is banned, a title and a description in the same line? it
       doesn't say anything"); an empty with a why takes the block. */
    (
      | { inline: true; line?: never }
      | {
          inline?: false;
          /** Why there is nothing; absent where the title and the action say it all. */
          line?: string | Snippet;
        }
    ) & {
      title: string;
      /**
       * Its one action, never absent (DESIGN.md, The Empty Starts Work
       * Rule): the work that would fill it, or where that can't start, why
       * and the way by hand (cawco/EmptyAsk).
       */
      action: Snippet;
    } = $props();
</script>

{#snippet why()}
  {#if typeof line === "string"}
    {line}
  {:else if line}
    {@render line()}
  {/if}
{/snippet}

{#if Mark && !inline}
  <!-- On the lead grid: the glyph in the lead column, hanging from the
       title's cap top; the title, the why and the action on the text
       keyline, stacked as blocks so the words keep their cap trim; the
       action in a box of its own (`flow-root`) that the trim leaves whole.
       Centred (`block`), the whole group stands on the room's axis, its
       lines still on one start edge. -->
  <div
    class={cn(
      emptyStateVariants({ lead: true, pad }),
      centre && "mx-auto w-fit max-w-full",
      className
    )}
    data-slot="empty"
    {...restProps}
  >
    <!-- In the title's face, so the axis reads the title's cap. -->
    <span class="lead-mark type-title">
      <Mark
        aria-hidden="true"
        class="size-icon-lg text-tx-2"
        data-slot="empty-mark"
      />
    </span>
    <div class="lead-words min-w-0">
      <p
        class="max-w-ch-60 type-title text-tx text-balance wrap-anywhere"
        data-slot="empty-title"
      >
        {title}
      </p>
      {#if line}
        <p
          class="mt-space-2 max-w-ch-60 type-body text-tx-2 text-pretty wrap-anywhere [&_code]:type-label"
          data-slot="empty-line"
        >
          {@render why()}
        </p>
      {/if}
      <div
        class={cn(emptyActionVariants({ actionWidth }), "flow-root mt-space-4")}
        data-box
      >
        {@render action()}
      </div>
    </div>
  </div>
{:else}
  <!-- mark-line: a drawn mark stacks over the title; `inline` is a mark line through emptyStateVariants -->
  <div
    class={cn(
      emptyStateVariants({ lead: false, inline, centre, pad }),
      className
    )}
    data-slot="empty"
    {...restProps}
  >
    {#if mark}
      {@render mark()}
    {:else if art}
      <div class="mb-space-1 max-w-full">{@render art()}</div>
    {:else if Mark}
      <!-- The 20px mark in muted ink, a step over the title; 16px and
         flush in a strip's room. -->
      <Mark
        aria-hidden="true"
        class={inline
          ? "size-icon-md flex-none text-tx-2"
          : "mb-space-1 size-icon-lg text-tx-2"}
        data-slot="empty-mark"
      />
    {/if}
    {#if inline}
      <!-- One line: what is missing. -->
      <p
        class="mark-text min-w-0 max-w-ch-60 flex-[1_1_auto] type-meta font-medium text-tx text-pretty wrap-anywhere"
        data-slot="empty-title"
      >
        {title}
      </p>
    {:else}
      <!-- The title in the title role, the why in muted body, each at the
         short reading measure (DESIGN.md, Empty: "up to 60ch"); a name with
         no break in it (a view's, a filter's) breaks rather than pushing
         the block past its column. -->
      <p
        class="max-w-ch-60 type-title text-tx text-balance wrap-anywhere"
        data-slot="empty-title"
      >
        {title}
      </p>
      {#if line}
        <p
          class="max-w-ch-60 type-body text-tx-2 text-pretty wrap-anywhere [&_code]:type-label"
          data-slot="empty-line"
        >
          {@render why()}
        </p>
      {/if}
    {/if}
    <div class={emptyActionVariants({ inline, centre, actionWidth })} data-box>
      {@render action()}
    </div>
  </div>
{/if}
