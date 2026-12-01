<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
  import { tv } from "#lib/utils.js";

  /**
   * Its three looks, by the room it fills (DESIGN.md, Empty states):
   *
   * `scene`, the block that fills a panel alone: the HIG empty state
   * (Apple's ContentUnavailableView): its own figure (ui/empty scenes.ts),
   * centred over the words (DESIGN.md: "A picture is centred over what is
   * drawn under it"), then the title, one line saying why and what to do
   * next, and its primary action with a secondary only where it helps; the
   * words and the actions on one start edge, 8px apart (the owner's pins:
   * "the subtitle needs to be left aligned with the title"; "I didn't say
   * center the whole block!"). The block takes its words' width, or its
   * column's where its action fills it, and its surface places it.
   *
   * `icon`, an empty inside one section of a larger page or form (a
   * page's skills group, a form's machines): the glyph in the lead column
   * and its title, why and action on the text keyline beside it
   * (design.css `lead-grid`), the glyph hanging from the title's cap top.
   *
   * `inline`, what is missing in a strip's or a list's room: the glyph,
   * then the title alone on one line, the action beside it while there is
   * room and under it when there is not.
   *
   * `pad`, its callers' looks: standing in a pane, a pane's own side pads;
   * standing where a transcript's first row would, the transcript's start
   * edge (--spacing-space-6, --spacing-space-4 under the desk line).
   */
  const emptyStateVariants = tv({
    base: "py-space-6 text-start",
    variants: {
      look: {
        scene: "grid max-w-full justify-items-start gap-space-2",
        lead: "lead-grid lead-hang",
        inline:
          "mark-line flex flex-row flex-wrap items-center gap-x-space-2 gap-y-space-1 py-0",
      },
      pad: {
        pane: "px-space-6",
        transcript: "px-space-6 max-desk:px-space-4",
      },
      actionWidth: { fill: "" },
    },
    compoundVariants: [
      { look: "scene", actionWidth: "fill", class: "w-full" },
      { look: "scene", actionWidth: undefined, class: "w-fit" },
    ],
  });

  /**
   * Its actions' box: the primary first, a secondary after it, in a row
   * that wraps; `fill`, one action as wide as the block (a column of
   * starters, a composer).
   */
  const emptyActionVariants = tv({
    base: "flex flex-wrap items-center gap-space-2",
    variants: {
      look: {
        scene: "mt-space-2",
        lead: "mt-space-4",
        inline: "flex-none",
      },
      actionWidth: { fill: "flex-col items-stretch self-stretch" },
    },
  });

  type EmptyStateLooks = Pick<
    VariantProps<typeof emptyStateVariants>,
    "pad" | "actionWidth"
  >;
</script>

<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  /**
   * The one empty state: what is missing, why, and the way on. It is a
   * claim that there is nothing to show, so it renders only once the data
   * is known to be empty, never while it is still being read.
   *
   * Its kind sets the way on, so no empty stands without it (the HIG's
   * kinds; DESIGN.md, The Empty Starts Work Rule):
   * - `empty` (no content, no selection, a first run): its `action`, the
   *   work that would fill it, or where that can't start, why and the way
   *   by hand (cawco/EmptyAsk);
   * - `no-results`: a search or a filter that found nothing: Clear search
   *   (or Clear filter) first, then any `action`;
   * - `offline`: what it needs isn't reachable: Try again first, then
   *   where to fix it (`action`);
   * - `failed`: a real failure, said as one, never as an empty: Try again
   *   where a retry can help, and its recovery (`action`);
   * - `waiting`: what fills it is under way (an install it waits on):
   *   nothing to press until it lands.
   *
   * Its picture: a panel's `scene` (its own figure, and the product's own
   * Caw beside it, `caw`, where he has a part); a section's or a strip's
   * Solar duotone `icon`.
   */
  import type { Component, Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconRefresh } from "#lib/icons.js";
  import { cn } from "#lib/utils.js";
  import EmptyFigure from "./empty-figure.svelte";
  import { type FigureScene, figureOf } from "./scenes.js";

  type Picture =
    | {
        /** The panel's empty: its own figure. */
        scene: FigureScene;
        /** The product's own Caw, standing beside the figure on its ground line. */
        caw?: Snippet;
        icon?: never;
        inline?: false;
      }
    | {
        /** A section's or a strip's empty: its glyph. */
        icon: Component;
        scene?: never;
        caw?: never;
        inline?: boolean;
      };

  type Way =
    | {
        kind?: "empty";
        /** The work that would fill it (The Empty Starts Work Rule). */
        action: Snippet;
        clear?: never;
        retry?: never;
      }
    | {
        kind: "no-results";
        /** Empties the search or lifts the filter. */
        clear: () => void;
        /** Whether `clear` empties a search or lifts a filter. */
        cleared?: "search" | "filter";
        action?: Snippet;
        retry?: never;
      }
    | {
        kind: "offline" | "failed";
        /** Asks again. */
        retry: () => void;
        /** Where to fix it, or the way back. */
        action?: Snippet;
        clear?: never;
      }
    | {
        kind: "failed";
        retry?: never;
        /** The way back, where asking again can't help. */
        action: Snippet;
        clear?: never;
      }
    | {
        kind: "waiting";
        /** Something under way fills it, or makes it readable: nothing to press until it lands. */
        action?: Snippet;
        clear?: never;
        retry?: never;
      };

  /* A strip's one line says what is missing and nothing more: a title and
     its why never share a line (the owner's pin 30, 2026-12-01: "this
     pattern is banned, a title and a description in the same line? it
     doesn't say anything"); an empty with a why takes the block. */
  type Words =
    | { inline: boolean; line?: never }
    | {
        inline?: false;
        /** Why there is nothing, and what to do next; absent where the title and the action say it all. */
        line?: string | Snippet;
      };

  type Props = Omit<HTMLAttributes<HTMLDivElement>, "title"> &
    EmptyStateLooks &
    Picture &
    Way &
    Words & {
      /** What is missing. */
      title: string;
      /** `retry` is asking. */
      retrying?: boolean;
    };

  let {
    icon: Mark,
    scene,
    caw,
    title,
    line,
    action,
    kind = "empty",
    clear,
    cleared = "search",
    retry,
    retrying = false,
    inline = false,
    pad,
    actionWidth,
    class: className,
    ...restProps
  }: Props & { cleared?: "search" | "filter" } = $props();

  /** Its look by its picture and its room: a figure's, a strip's, or a section's. */
  function lookOf(): "scene" | "inline" | "lead" {
    if (scene) {
      return "scene";
    }
    return inline ? "inline" : "lead";
  }
  const look = $derived(lookOf());
</script>

{#snippet why()}
  {#if typeof line === "string"}
    {line}
  {:else if line}
    {@render line()}
  {/if}
{/snippet}

{#snippet ways()}
  <div
    class={emptyActionVariants({ look, actionWidth })}
    data-box
    data-slot="empty-ways"
  >
    {#if clear}
      <Button
        label={cleared === "filter"
          ? commonWords.clearFilter
          : commonWords.clearSearch}
        onclick={clear}
        variant="outline"
      />
    {/if}
    {#if retry}
      <Button
        icon={IconRefresh}
        label={commonWords.tryAgain}
        onclick={retry}
        pending={retrying}
        pendingLabel={commonWords.tryingAgain}
        variant="outline"
      />
    {/if}
    {@render action?.()}
  </div>
{/snippet}

{#if scene}
  <div
    class={cn(
      emptyStateVariants({ look: "scene", pad, actionWidth }),
      className
    )}
    data-kind={kind}
    data-scene={scene}
    data-slot="empty"
    {...restProps}
  >
    <!-- The figure, centred over the words, Caw beside it on its ground
         line where he has a part; never wider than the block. -->
    <div
      class="mb-space-2 flex max-w-full items-end gap-space-3 justify-self-center"
      data-slot="empty-figure"
    >
      <div class="min-w-0"><EmptyFigure svg={figureOf(scene)} /></div>
      {#if caw}
        <div class="flex-none">{@render caw()}</div>
      {/if}
    </div>
    <!-- The title in the title role, the why in muted body, each at the
         short reading measure; a name with no break in it (a view's, a
         filter's) breaks rather than pushing the block past its column. -->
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
    {@render ways()}
  </div>
{:else if inline}
  <!-- mark-line: the strip's one line is a mark line through emptyStateVariants' `inline` look -->
  <div
    class={cn(emptyStateVariants({ look: "inline", pad }), className)}
    data-kind={kind}
    data-slot="empty"
    {...restProps}
  >
    <!-- 16px and flush in a strip's room. -->
    <Mark
      aria-hidden="true"
      class="size-icon-md flex-none text-tx-2"
      data-slot="empty-mark"
    />
    <!-- One line: what is missing. -->
    <p
      class="mark-text min-w-0 max-w-ch-60 flex-[1_1_auto] type-meta font-medium text-tx text-pretty wrap-anywhere"
      data-slot="empty-title"
    >
      {title}
    </p>
    {@render ways()}
  </div>
{:else}
  <!-- On the lead grid: the glyph in the lead column, hanging from the
       title's cap top; the title, the why and the ways on the text keyline,
       stacked as blocks so the words keep their cap trim; the ways in a box
       of their own (`flow-root`) that the trim leaves whole. -->
  <div
    class={cn(emptyStateVariants({ look: "lead", pad }), className)}
    data-kind={kind}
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
      {@render ways()}
    </div>
  </div>
{/if}
