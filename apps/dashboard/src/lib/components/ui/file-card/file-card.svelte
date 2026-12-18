<script lang="ts">
  /**
   * A file, Files' artifacts and attachments alike, as a card or as a row
   * (`view`): one element in both, its parts named for the turn from one to
   * the other (motion/turn `data-turn`): its surface, its mark, which is the
   * card's picture and the row's glyph, its words, and what waits on the
   * person, each carried from where it stood to where it lands (the owner's
   * pins 43 and 46, 2026-12-17: "animation when switching from grid to list
   * is broken", "don't cheat").
   *
   * A card is its preview: one raised object (theme.css `surface-flow`, a
   * step up off the surface it stands in) in the frame the hub draws a page's
   * picture in (core `PICTURE_VIEW`, `--aspect-page`). What it shows stands
   * at the card's width in its own ratio: a page fills the frame, a taller
   * picture shows its first screen, and a wider one stands whole in the room
   * over the caption, never cropped at its sides (pin 43: "they're also the
   * wrong aspect ratio, same for attachements"). Its caption (the kind's
   * glyph, the name, its age) lies over the preview's foot on a fade into
   * the card's own ground.
   *
   * A row is the glyph in its lead column, the name over its facts, its age
   * at its end, on the list's own ground, so one sliding over another to its
   * place covers it as a card does.
   *
   * Either is one control and it alone answers the pointer: the press and the
   * hover tint it at its own corner, and the one on show wears the accent on
   * its own edge (a card) or filled (a row). Everything it holds stands under its
   * own outline (`-z-*`), so the selection and the focus ring run whole round
   * it: over it, the caption's fade hid their foot. What is not the name
   * stays off a card, said in its tooltip and to a reader (`title`,
   * `label`); a state that calls for the person is a mark (`needs`), never a
   * sentence (motivated-ui). One more line over a card's name only where it
   * is the point (`below`: the words a search matched); under it, who made
   * a file the list holds for another (`by`, their chip), leading a row's
   * second line.
   *
   * `as`: a button that opens it, a link that downloads it, or a plain card
   * where neither can be done; `corner` stands over a card's top-end corner
   * or at a row's end, outside that control (a secondary action of its own).
   */
  import type { Component, Snippet } from "svelte";
  import { cn } from "#lib/utils.js";

  let {
    view = "card",
    as = "button",
    href,
    download,
    glyph: Glyph,
    name,
    age,
    label,
    title,
    needs = false,
    selected,
    preview,
    corner,
    below,
    by,
    facts = [],
    nameHead,
    onclick,
    role,
    ...rest
  }: {
    /** A card, its preview filling it, or a row. */
    view?: "card" | "row";
    /** The control the card is. */
    as?: "button" | "a" | "span";
    href?: string;
    download?: string;
    /** Its kind's glyph. */
    glyph: Component;
    name: string;
    /** When it came, in short ("18m"); none when no time is known. */
    age?: string | null;
    /** What a reader hears for the card, the facts the card leaves off with it. */
    label?: string;
    /** Its tooltip: the name and the facts the card leaves off. */
    title?: string;
    /** It waits on the person: a mark on its corner. */
    needs?: boolean;
    /** Chosen in a listbox (`aria-selected`); none outside one. */
    selected?: boolean;
    /** What the preview draws: a picture, a text's first lines, or the kind's glyph. */
    preview: Snippet;
    /** A control over the preview's top-end corner. */
    corner?: Snippet;
    /** One line under the name, only where it is the point. */
    below?: Snippet;
    /** Who made it, where that is not the list's own: their chip, drawn as a span (the card is the control). */
    by?: Snippet;
    /** A row's second line, under the name: what a card leaves to its tooltip. */
    facts?: string[];
    /** Where the name gives way: its end (none), or its middle, `nameHead` the part that gives way and the rest kept. */
    nameHead?: string;
    onclick?: (event: MouseEvent & { currentTarget: HTMLElement }) => void;
    [key: `data-${string}`]: unknown;
    role?: "option";
    tabindex?: number;
    onfocus?: () => void;
  } = $props();

  /**
   * The control: under the pointer and the press it tints at its own corner
   * (`before`, over what it shows), and it holds still (DESIGN.md, Motion).
   */
  const surface = $derived(
    cn(
      "group/card relative isolate w-full min-w-0 text-start text-tx no-underline select-none focus-inset",
      "before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:rounded-inherit before:bg-transparent",
      view === "card"
        ? "surface-flow block aspect-page overflow-clip fold-flat rounded-lg aria-selected:outline-2 aria-selected:outline-accent"
        : "flex min-h-control-lg items-center gap-inside rounded-sm px-items ground-here aria-selected:bg-ui",
      view === "row" && corner && "coarse:pe-row-corner",
      as === "span"
        ? "cursor-default"
        : "motion-safe:before:transition-[background-color] before:duration-(--duration-fast) before:ease-out hover:before:bg-over-tile active:before:bg-over-tile-press"
    )
  );
  const tail = $derived(
    nameHead === undefined ? null : name.slice(nameHead.length)
  );
</script>

{#snippet naming()}
  {#if tail === null}
    <span class="min-w-0 flex-auto truncate">{name}</span>
  {:else}
    <span class="flex min-w-0 flex-auto whitespace-nowrap"
      >{#if nameHead}<span class="min-w-0 truncate">{nameHead}</span>{/if}<span
        class="flex-none">{tail}</span
      ></span
    >
  {/if}
{/snippet}

{#snippet when()}
  {#if age}
    <!-- At a row's end its action takes the age's place under a resting
         pointer and the focus; under a finger both stand. -->
    <span
      class={[
        "num type-meta flex-none text-tx-2",
        view === "row" &&
          corner &&
          "motion-safe:transition-[opacity] motion-safe:duration-(--duration-fast) motion-safe:ease-out can-hover:group-hover/row:opacity-0 can-hover:group-focus-within/row:opacity-0",
      ]}>{age}</span
    >
  {/if}
{/snippet}

<!-- The needs-you mark and its echo over it on the list's beat, cut from
     what it stands on; `at`, its place. -->
{#snippet mark(at: string)}
  <span
    aria-hidden="true"
    class={[
      "pointer-events-none absolute z-1 size-2 rounded-pill bg-needs ring-dot-cut ring-ground-here",
      at,
    ]}
    data-slot="needs-dot"
    data-turn="needs"
  ></span>
  <span
    aria-hidden="true"
    class={[
      "pointer-events-none absolute z-1 size-2 rounded-pill bg-needs opacity-0",
      at,
    ]}
    data-echo
    data-ping
    data-slot="needs-dot"
  ></span>
{/snippet}

{#snippet face()}
  {#if view === "card"}
    <span class="contents">
      <!-- The preview: a column as tall as the card, its foot the caption's
           room, so a picture shorter than it stands in the middle of what
           is left and a taller one starts at the top and runs on under the
           caption. -->
      <span
        class="absolute inset-0 -z-3 flex flex-col overflow-clip fold-flat rounded-inherit pb-sections"
        data-slot="file-card-preview"
        data-turn="mark"
      >
        {@render preview()}
      </span>
      <!-- The caption over the preview's foot, on a fade into the card's own
           ground so its words read over a picture as over a page. -->
      <span
        class="absolute inset-x-0 bottom-0 -z-2 grid gap-inside bg-linear-to-t from-ground-here from-55% to-transparent px-inset pt-groups pb-inset"
        data-slot="file-card-caption"
        data-turn="words"
      >
        {#if below}
          <span class="type-meta line-clamp-2 wrap-anywhere text-tx-2"
            >{@render below()}</span
          >
        {/if}
        <span
          class="mark-line type-meta flex min-w-0 items-center gap-inside font-medium [&>svg]:mark-room"
          data-slot="file-card-name"
        >
          <Glyph aria-hidden="true" class="size-icon-16 flex-none text-tx-2" />
          {@render naming()}
          {@render when()}
        </span>
        {#if by}
          <span class="type-meta flex min-w-0" data-slot="file-card-by"
            >{@render by()}</span
          >
        {/if}
      </span>
      {#if needs}{@render mark("top-inset end-inset")}{/if}
    </span>
  {:else}
    <span class="contents">
      <span
        class="relative grid size-icon-24 flex-none place-items-center text-tx-2"
        data-box
      >
        <span class="grid place-items-center" data-turn="mark"
          ><Glyph aria-hidden="true" class="size-icon-16" /></span
        >
        {#if needs}{@render mark("top-0 end-0")}{/if}
      </span>
      <span
        class="flex min-w-0 flex-auto items-center gap-items"
        data-turn="words"
      >
        <span class="flex min-w-0 flex-auto flex-col">
          <span class="type-label flex min-w-0" data-slot="file-card-name"
            >{@render naming()}</span
          >
          {#if by || facts.length > 0}
            <span
              class="type-meta flex min-w-0 items-baseline gap-items whitespace-nowrap text-tx-2"
              >{#if by}<span class="flex min-w-0" data-slot="file-card-by"
                  >{@render by()}</span
                >{/if}{#each facts as fact (fact)}<span class="min-w-0 truncate"
                  >{fact}</span
                >{/each}</span
            >
          {/if}
          {#if below}
            <span class="type-meta truncate text-tx-2">{@render below()}</span>
          {/if}
        </span>
        {@render when()}
      </span>
    </span>
  {/if}
{/snippet}

<!-- A row reaches its own inset past the list's edges, so its glyph stands
     on the line a card's edge does. -->
<div
  class="group/row relative min-w-0 data-[view=row]:-mx-items"
  data-flip
  data-slot="file-card"
  data-turn-item
  data-view={view}
>
  {#if as === "a"}
    <a
      data-turn="surface"
      aria-label={label}
      class={surface}
      {download}
      {href}
      {title}
      {...rest}
    >
      {@render face()}
    </a>
  {:else if as === "button" && role === "option"}
    <button
      aria-label={label}
      aria-selected={selected}
      class={surface}
      data-turn="surface"
      {onclick}
      role="option"
      {title}
      type="button"
      {...rest}
    >
      {@render face()}
    </button>
  {:else if as === "button"}
    <button
      aria-label={label}
      class={surface}
      data-turn="surface"
      {onclick}
      {title}
      type="button"
      {...rest}
    >
      {@render face()}
    </button>
  {:else}
    <span class={surface} data-turn="surface" {title} {...rest}>
      {@render face()}
    </span>
  {/if}
  {#if corner}
    <div
      class={[
        view === "card"
          ? "absolute end-inset top-inset"
          : "absolute end-items inset-y-0 flex items-center",
      ]}
      data-turn="corner"
    >
      {@render corner()}
    </div>
  {/if}
</div>
