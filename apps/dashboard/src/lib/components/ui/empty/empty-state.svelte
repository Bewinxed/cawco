<script lang="ts" module>
  import type { Component } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
  import type { VariantProps } from "tailwind-variants/lite";
  import type { PrimaryClaim } from "#lib/components/ui/button/index.js";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { tv } from "#lib/utils.js";

  /**
   * Its three looks, by the room it fills (DESIGN.md, Empty states):
   *
   * `scene`, the block that fills a panel alone: the HIG empty state
   * (Apple's ContentUnavailableView): its own figure (ui/empty scenes.ts),
   * then the title, one line saying why and what to do next, and its
   * primary action with a secondary only where it helps. It places itself,
   * so no caller does (the owner's pick, One measure, on the Empty state
   * placement graph, 2026-12-03): it stands at its room's top-start, one
   * reading measure wide, its figure centred over that measure and the
   * words and the actions on its start edge, 8px apart (his pins: "the
   * subtitle needs to be left aligned with the title"; "I didn't say
   * center the whole block!"; board pin 48, "some illustrations are on the
   * left and some are centered"). The measure is fixed, never its words'
   * width, so every figure stands at the same place in every room.
   * `centred`, the one exception he asked for: a state standing in a list's
   * place, a harness the machine lacks in New Session's model list (his
   * pin 15 on the New Session chips graph, 2026-12-13: "put everything
   * centered"), its figure, words and ways on the room's centre both ways.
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
   * edge (24px, 16px under the desk line).
   */
  const emptyStateVariants = tv({
    base: "py-groups text-start",
    variants: {
      look: {
        // At its room's top-start whatever the room's own alignment; the
        // measure is its inner column (`empty-measure`), so a pad stands
        // outside it.
        scene: "me-auto w-full min-w-0 self-start justify-self-start",
        lead: "lead-grid lead-hang",
        inline:
          "mark-line flex flex-row flex-wrap items-center gap-x-items gap-y-inside py-0",
      },
      pad: {
        pane: "px-inset",
        transcript: "px-inset",
      },
      // The room's centre both ways: the block itself (`my-auto` in a flex
      // or grid room; an overflowing room keeps its top), its measure, and
      // every line in it.
      centred: {
        true: "mx-auto my-auto self-center justify-self-center text-center",
      },
      fits: { true: "h-full min-h-0" },
    },
  });

  /**
   * Its actions' box: the primary first, a secondary after it, in a row
   * that wraps; `fill`, one action as wide as the block (a column of
   * starters, a composer).
   */
  const emptyActionVariants = tv({
    base: "flex flex-wrap items-center gap-items",
    variants: {
      look: {
        scene: "mt-items",
        lead: "mt-groups",
        inline: "flex-none",
      },
      actionWidth: {
        fill: "flex-col items-stretch self-stretch justify-self-stretch",
      },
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

  /** The look of a press the kit can't draw itself (`more`): its surface's claim while it is the first way, at the block's action size. */
  export interface EmptyActLook {
    /** The surface's claim on the primary while it is the empty's first way (`<Button primary={look.primary}>`); none: the neutral. */
    primary: PrimaryClaim | undefined;
    size: "sm" | undefined;
  }

  type EmptyStateLooks = Pick<
    VariantProps<typeof emptyStateVariants>,
    "pad" | "centred"
  > &
    Pick<VariantProps<typeof emptyActionVariants>, "actionWidth">;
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
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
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
        figure?: never;
        inline?: false;
      }
    | {
        /**
         * The panel's empty about one thing with a mark of its own, drawn in
         * the figure's place (a harness the machine lacks: its mark).
         */
        figure: Snippet;
        scene?: never;
        caw?: never;
        icon?: never;
        inline?: false;
      }
    | {
        /** A section's or a strip's empty: its glyph. */
        icon: Component;
        scene?: never;
        caw?: never;
        figure?: never;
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
        /** Asks again: the primary, or this page's update in its place where asking can't help (ui/try-again). */
        retry: () => void;
        /** Whether `retry` asks the hub for data again, as most do; false for one that loads a frame or opens a link again. */
        reads?: boolean;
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
      /**
       * It fills a room of a set height (a capped list): the words and the
       * ways stand whole, and the figure is drawn in what they leave.
       */
      fits?: boolean;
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
    figure,
    title,
    line,
    primary,
    secondary,
    cant,
    byHand,
    actionSize,
    fits = false,
    more,
    kind = "empty",
    clear,
    cleared = "search",
    retry,
    reads = true,
    retrying = false,
    retryingLabel = commonWords.tryingAgain,
    inline = false,
    pad,
    centred,
    actionWidth,
    class: className,
    ...restProps
  }: Props & { cleared?: "search" | "filter"; reads?: boolean } = $props();

  /** Its look by its picture and its room: a figure's, a strip's, or a section's. */
  function lookOf(): "scene" | "inline" | "lead" {
    if (scene || figure) {
      return "scene";
    }
    return inline ? "inline" : "lead";
  }
  const look = $derived(lookOf());

  /**
   * The role of its first way: the primary where it fills a panel, the
   * surface's one prominent act while it stands; the neutral in a section,
   * a strip or a capped list (`fits`), one part of a surface whose own
   * prominent act stands elsewhere (DESIGN.md, Empty states).
   */
  const claim = claimPrimary();
  const firstClaim = $derived(look === "scene" && !fits ? claim : undefined);
  /** The way drawn first: the kind's own, else the caller's (its by-hand way while it can't start). */
  const first = $derived(
    clear ?? retry ?? (cant === undefined ? primary : byHand)
  );
  /** The claim the first way holds, while there is one to draw. */
  const firstWay = $derived(first ? firstClaim : undefined);
  /** The look `more`'s press takes: the first way's role while no way is drawn before it. */
  const moreLook = $derived<EmptyActLook>({
    primary: first || secondary ? undefined : firstClaim,
    size: actionSize,
  });
</script>

{#snippet why()}
  {#if typeof line === "string"}
    {line}
  {:else if line}
    {@render line()}
  {/if}
{/snippet}

{#snippet act(one: EmptyAct, held: PrimaryClaim | undefined)}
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
    primary={one.destructive ? undefined : held}
    variant={one.destructive ? "destructive" : "neutral"}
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
        primary={firstWay}
      />
    {:else if retry}
      <TryAgain
        icon={IconRefresh}
        {reads}
        said={typeof line === "string" ? line : null}
        onclick={retry}
        pending={retrying}
        pendingLabel={retryingLabel}
        size={actionSize}
        primary={firstWay}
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
        {@render act(byHand, firstWay)}
      {/if}
    {:else if primary}
      {@render act(primary, firstWay)}
    {/if}
    {#if secondary}
      {@render act(secondary, undefined)}
    {/if}
    {@render more?.(moreLook)}
  </div>
{/snippet}

{#if scene || figure}
  <!-- A scene that shows on its own fades in on the base clock; one a
       skeleton hands over keeps the hand-over's own fade. -->
  <div
    class={cn(
      emptyStateVariants({ look: "scene", pad, centred, fits }),
      "motion-safe:not-in-data-[slot=skeleton-of]:animate-fade-in",
      className
    )}
    data-kind={kind}
    data-scene={scene}
    data-slot="empty"
    {...restProps}
  >
    <!-- One reading measure: the figure centred over it, the words and the
         ways on its start edge. -->
    <div
      class="grid w-full max-w-ch-60 justify-items-start gap-items data-centred:mx-auto data-centred:justify-items-center data-fits:flex data-fits:h-full data-fits:flex-col data-fits:items-start"
      data-centred={centred || undefined}
      data-fits={fits || undefined}
      data-slot="empty-measure"
    >
      <!-- The figure, Caw beside it on its ground line where he has a part;
           never wider than the measure. -->
      <div
        class="mb-items flex max-w-full items-end gap-items justify-self-center data-fits:min-h-0 data-fits:self-center"
        data-fits={fits || undefined}
        data-slot="empty-figure"
      >
        <div class="min-w-0 data-fits:h-full" data-fits={fits || undefined}>
          {#if scene}<EmptyFigure
              {fits}
              svg={figureOf(scene)}
            />{:else}{@render figure?.()}{/if}
        </div>
        {#if caw}
          <div class="flex-none">{@render caw()}</div>
        {/if}
      </div>
      <!-- The title in the title role, the why in muted body; a name with no
           break in it (a view's, a filter's) breaks rather than pushing the
           block past its measure. -->
      <p
        class="type-title text-tx text-balance wrap-anywhere"
        data-slot="empty-title"
      >
        {title}
      </p>
      {#if line}
        <p
          class="type-body text-tx-2 text-pretty wrap-anywhere [&_code]:type-label"
          data-slot="empty-line"
        >
          {@render why()}
        </p>
      {/if}
      {@render ways()}
    </div>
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
      class="size-icon-16 flex-none text-tx-2"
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
        class="size-icon-20 text-tx-2"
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
          class="mt-items max-w-ch-60 type-body text-tx-2 text-pretty wrap-anywhere [&_code]:type-label"
          data-slot="empty-line"
        >
          {@render why()}
        </p>
      {/if}
      {@render ways()}
    </div>
  </div>
{/if}
