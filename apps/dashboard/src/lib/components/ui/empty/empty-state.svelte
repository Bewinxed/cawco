<script lang="ts" module>
  import type { Component } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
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

  /** One of an empty state's ways on, as data: the kit draws it in its role. */
  export interface EmptyAct {
    /** It removes or deletes: the destructive look in whichever place it stands. */
    destructive?: boolean;
    disabled?: boolean;
    /** What it opens in place stands open. */
    expanded?: boolean;
    /** It opens a dialog or a menu. */
    haspopup?: "dialog" | "menu";
    /** Where it goes, for a way that is a page. */
    href?: string;
    /** Its glyph before its words. */
    icon?: Component<SVGAttributes<SVGSVGElement>>;
    /** Its words. */
    label: string;
    /** The press, with the button it came from (a popover hangs from it). */
    onclick?: (anchor: HTMLElement) => void;
    /** The work it started is running. */
    pending?: boolean;
    /** What it says while pending. */
    pendingLabel?: string;
    /** Why it is disabled. */
    title?: string;
  }

  /** The look of a press the kit can't draw itself (`more`): its role's variant, at the block's action size. */
  export interface EmptyActLook {
    size: "sm" | undefined;
    variant: "primary" | "neutral";
  }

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
   * - `empty` (no content, no selection, a first run): its `primary`, the
   *   work that would fill it, or where that can't start, why (`cant`) and
   *   the way by hand (`byHand`);
   * - `no-results`: a search or a filter that found nothing: Clear search
   *   (or Clear filter) first, then any `secondary`;
   * - `offline`: what it needs isn't reachable: Try again first, then
   *   where to fix it (`secondary`);
   * - `failed`: a real failure, said as one, never as an empty: Try again
   *   where a retry can help, and its recovery (`secondary`), or its way
   *   back (`primary`);
   * - `waiting`: what fills it is under way (an install it waits on):
   *   nothing to press until it lands.
   *
   * Its picture: a panel's `scene` (its own figure, and the product's own
   * Caw beside it, `caw`, where he has a part); a section's or a strip's
   * Solar duotone `icon`.
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { Button, claimSeat } from "#lib/components/ui/button/index.js";
  import { IconRefresh } from "#lib/icons.js";
  import { cn } from "#lib/utils.js";
  import EmptyFigure from "./empty-figure.svelte";
  import { emptyPlacement } from "./placement.js";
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

  /*
   * Its ways on are data, drawn by the kit in their roles (DESIGN.md,
   * Empty states: "one primary action and a secondary only where it
   * helps"): the first way is the primary button, any second the neutral
   * one. Its kind's own way (Clear search, Try again) is the first, so a
   * caller's action beside it is the second.
   */
  type Way =
    | {
        kind?: "empty";
        /** The work that would fill it (The Empty Starts Work Rule). */
        primary?: EmptyAct;
        /** A second way, where it helps. */
        secondary?: EmptyAct;
        clear?: never;
        retry?: never;
      }
    | {
        kind: "no-results";
        /** Empties the search or lifts the filter: the primary. */
        clear: () => void;
        /** Whether `clear` empties a search or lifts a filter. */
        cleared?: "search" | "filter";
        secondary?: EmptyAct;
        primary?: never;
        retry?: never;
      }
    | {
        kind: "offline" | "failed";
        /** Asks again: the primary. */
        retry: () => void;
        /** Where to fix it, or the way back. */
        secondary?: EmptyAct;
        primary?: never;
        clear?: never;
      }
    | {
        kind: "failed";
        retry?: never;
        /** The way back, where asking again can't help. */
        primary?: EmptyAct;
        secondary?: EmptyAct;
        clear?: never;
      }
    | {
        kind: "waiting";
        /** Something under way fills it, or makes it readable: nothing to press until it lands. */
        primary?: never;
        secondary?: never;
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
      /** What Try again says while it asks, where the work names itself ("Reloading…"). */
      retryingLabel?: string;
      /**
       * Why `primary` can't start, in a sentence (The Empty Starts Work
       * Rule's second sentence): said in its place, over `byHand`.
       */
      cant?: string;
      /** The way by hand while `primary` can't start: then the primary. */
      byHand?: EmptyAct;
      /** Its actions at the small size, in a small room of its own (a pane's down state). */
      actionSize?: "sm";
      /**
       * What stands with its ways that the kit can't draw from data: starter
       * cards, a form that unfolds, a popover's trigger, the harness's fix,
       * a fault's own words under Show details. It is handed the look its
       * press takes: the primary while no way above is drawn, else the
       * neutral.
       */
      more?: Snippet<[EmptyActLook]>;
    };

  let {
    icon: Mark,
    scene,
    caw,
    title,
    line,
    primary,
    secondary,
    cant,
    byHand,
    actionSize,
    more,
    kind = "empty",
    clear,
    cleared = "search",
    retry,
    retrying = false,
    retryingLabel = commonWords.tryingAgain,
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

  /**
   * The role of its first way: the primary where it fills a panel, the
   * surface's one prominent act while it stands; the neutral in a section
   * or a strip, one part of a surface whose own prominent act stands
   * elsewhere (DESIGN.md, Empty states).
   */
  const firstRole = $derived<"primary" | "neutral">(
    look === "scene" ? "primary" : "neutral"
  );
  /** A panel's empty holds its surface's primary while it stands (ui/button primary-seat). */
  claimSeat(() => look === "scene");
  /** The way drawn first: the kind's own, else the caller's (its by-hand way while it can't start). */
  const first = $derived(
    clear ?? retry ?? (cant === undefined ? primary : byHand)
  );
  /** The look `more`'s press takes: the first way's role while no way is drawn before it. */
  const moreLook = $derived<EmptyActLook>({
    variant: first || secondary ? "neutral" : firstRole,
    size: actionSize,
  });

  /**
   * Where it stands in its room and where its figure stands over its words,
   * by the direction it is drawn in (placement.ts). Every direction stands
   * the block at its room's top-start whatever its room's own alignment
   * (`me-auto self-start justify-self-start`), so no caller places it.
   */
  const placement = emptyPlacement();
  const placed = $derived(placement());
  const ROOM = "me-auto self-start justify-self-start";
  const sceneRoot = $derived(
    {
      today: emptyStateVariants({ look: "scene", pad, actionWidth }),
      edge: cn(
        "grid w-full max-w-ch-60 justify-items-start gap-space-2 py-space-6",
        ROOM
      ),
      measure: cn(
        "grid w-full max-w-ch-60 justify-items-start gap-space-2 py-space-6",
        ROOM
      ),
      beside: cn(
        "grid w-full items-start justify-items-start gap-space-2 py-space-6",
        "@min-[38rem]/empty:grid-cols-[auto_minmax(0,1fr)] @min-[38rem]/empty:gap-x-space-6",
        ROOM
      ),
    }[placed]
  );
  const figureAt = $derived(
    {
      today: "justify-self-center",
      edge: "justify-self-start",
      measure: "justify-self-center",
      beside: "justify-self-start @min-[38rem]/empty:mb-0",
    }[placed]
  );
</script>

{#snippet why()}
  {#if typeof line === "string"}
    {line}
  {:else if line}
    {@render line()}
  {/if}
{/snippet}

{#snippet act(one: EmptyAct, variant: "primary" | "neutral")}
  <Button
    aria-expanded={one.expanded}
    aria-haspopup={one.haspopup}
    disabled={one.disabled}
    href={one.href}
    icon={one.icon}
    label={one.label}
    onclick={one.onclick &&
      ((event: MouseEvent & { currentTarget: HTMLElement }) =>
        one.onclick?.(event.currentTarget))}
    pending={one.pending}
    pendingLabel={one.pendingLabel}
    size={actionSize}
    title={one.title}
    variant={one.destructive ? "destructive" : variant}
  />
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
        size={actionSize}
        variant={firstRole}
      />
    {:else if retry}
      <Button
        icon={IconRefresh}
        label={commonWords.tryAgain}
        onclick={retry}
        pending={retrying}
        pendingLabel={retryingLabel}
        size={actionSize}
        variant={firstRole}
      />
    {:else if cant !== undefined}
      <!-- Why the work can't start, in its own meta line over the way by hand. -->
      <p
        class="w-full max-w-ch-60 type-meta text-tx-2 text-pretty"
        data-empty-cant
      >
        {cant}
      </p>
      {#if byHand}
        {@render act(byHand, firstRole)}
      {/if}
    {:else if primary}
      {@render act(primary, firstRole)}
    {/if}
    {#if secondary}
      {@render act(secondary, "neutral")}
    {/if}
    {@render more?.(moreLook)}
  </div>
{/snippet}

{#snippet sceneBlock()}
  <div
    class={cn(
      sceneRoot,
      "motion-safe:not-in-data-[slot=skeleton-of]:animate-fade-in",
      className
    )}
    data-kind={kind}
    data-placement={placed}
    data-scene={scene}
    data-slot="empty"
    {...restProps}
  >
    <!-- The figure, Caw beside it on its ground line where he has a part;
         never wider than the block. -->
    <div
      class={cn(
        "mb-space-2 flex max-w-full items-end gap-space-3",
        figureAt
      )}
      data-slot="empty-figure"
    >
      {#if scene}
        <div class="min-w-0"><EmptyFigure svg={figureOf(scene)} /></div>
      {/if}
      {#if caw}
        <div class="flex-none">{@render caw()}</div>
      {/if}
    </div>
    <!-- The words and the ways on one start edge: the title in the title
         role, the why in muted body, each at the short reading measure; a
         name with no break in it breaks rather than pushing the block past
         its column. -->
    <div
      class={cn(
        "grid w-full max-w-ch-60 min-w-0 gap-space-2",
        actionWidth === "fill" ? "justify-items-stretch" : "justify-items-start"
      )}
      data-slot="empty-words"
    >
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
  </div>
{/snippet}

{#if scene && placed === "beside"}
  <!-- Its room's width decides whether the words stand beside the figure. -->
  <div class="@container/empty w-full min-w-0">{@render sceneBlock()}</div>
{:else if scene}
  {@render sceneBlock()}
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
