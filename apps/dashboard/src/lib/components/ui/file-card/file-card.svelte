<script lang="ts">
  /**
   * A file as a card, Files' artifacts and attachments alike (the owner's
   * pins, 2026-12-13: "the preview cards look different from attachements",
   * "1/3 of the card is just your fields", "terrible use of space"). The
   * preview is the card: one raised object (theme.css `surface-flow`, a step
   * up off the surface it stands in) at 4:3, the picture, the text's first
   * lines or the kind's glyph filling it to its edge, and its caption (the
   * kind's glyph, the name, its age) laid over the preview's foot on a fade
   * into the card's own ground, as Claude's file tiles carry their name on
   * the preview. The card is one control and it alone answers the pointer:
   * the press and the hover tint it at its own corner, and the one on show
   * wears the selection ring round it. What is not the name stays off it,
   * said in its tooltip and to a reader (`title`, `label`); a state that
   * calls for the person is a mark on its corner (`needs`), never a
   * sentence (motivated-ui). One more line over the name only where it is
   * the point (`below`: the words a search matched).
   *
   * `as`: a button that opens it, a link that downloads it, or a plain card
   * where neither can be done; `corner` stands over its top-end corner,
   * outside that control (a secondary action of the card's own).
   */
  import type { Component, Snippet } from "svelte";
  import { cn } from "#lib/utils.js";

  let {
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
    nameHead,
    class: className,
    onclick,
    role,
    ...rest
  }: {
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
    /** Where the name gives way: its end (none), or its middle, `nameHead` the part that gives way and the rest kept. */
    nameHead?: string;
    class?: string;
    onclick?: (event: MouseEvent & { currentTarget: HTMLElement }) => void;
    [key: `data-${string}`]: unknown;
    role?: "option";
    tabindex?: number;
    onfocus?: () => void;
  } = $props();

  /**
   * The card's control: the raised tile itself, its preview clipped to its
   * corner. Under the pointer and the press it tints at that corner
   * (`before`, over the preview), and it holds still (DESIGN.md, Motion);
   * the one on show wears the selection ring.
   */
  const surface = $derived(
    cn(
      "group/card surface-flow relative isolate block aspect-4/3 w-full min-w-0 overflow-clip rounded-lg text-start text-tx no-underline select-none focus-inset",
      "before:pointer-events-none before:absolute before:inset-0 before:z-2 before:rounded-inherit before:bg-transparent",
      as !== "span" &&
        "motion-safe:before:transition-[background-color] before:duration-(--duration-fast) before:ease-out hover:before:bg-over-tile active:before:bg-over-tile-press aria-selected:outline-2 aria-selected:-outline-offset-2 aria-selected:outline-accent",
      as === "span" && "cursor-default",
      className
    )
  );
  const tail = $derived(
    nameHead === undefined ? null : name.slice(nameHead.length)
  );
</script>

{#snippet face()}
  <!-- The preview, to the card's edge. -->
  <span
    class="absolute inset-0 grid place-items-center"
    data-slot="file-card-preview"
  >
    {@render preview()}
  </span>
  <!-- The caption over the preview's foot, on a fade into the card's own
       ground so its words read over a picture as over a page. -->
  <span
    class="absolute inset-x-0 bottom-0 z-1 grid gap-space-1 bg-linear-to-t from-ground-here from-55% to-transparent px-space-2 pt-space-6 pb-space-2"
    data-slot="file-card-caption"
  >
    {#if below}
      <span class="type-meta line-clamp-2 wrap-anywhere text-tx-2"
        >{@render below()}</span
      >
    {/if}
    <span
      class="mark-line flex min-w-0 items-center gap-space-2"
      data-slot="file-card-name"
    >
      <Glyph aria-hidden="true" class="size-icon-16 flex-none text-tx-2" />
      {#if tail === null}
        <span class="type-meta min-w-0 flex-auto truncate font-medium"
          >{name}</span
        >
      {:else}
        <span
          class="type-meta flex min-w-0 flex-auto whitespace-nowrap font-medium"
          >{#if nameHead}<span class="min-w-0 truncate">{nameHead}</span
            >{/if}<span class="flex-none">{tail}</span></span
        >
      {/if}
      {#if age}<span class="num type-meta flex-none text-tx-2">{age}</span>{/if}
    </span>
  </span>
{/snippet}

<div class="group/row relative min-w-0" data-slot="file-card">
  {#if as === "a"}
    <a aria-label={label} class={surface} {download} {href} {title} {...rest}>
      {@render face()}
    </a>
  {:else if as === "button" && role === "option"}
    <button
      aria-label={label}
      aria-selected={selected}
      class={surface}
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
      {onclick}
      {title}
      type="button"
      {...rest}
    >
      {@render face()}
    </button>
  {:else}
    <span class={surface} {title} {...rest}>
      {@render face()}
    </span>
  {/if}
  {#if corner}
    <div class="absolute end-space-2 top-space-2 z-3">{@render corner()}</div>
  {/if}
  {#if needs}
    <!-- On the card's top-end corner, inside its own room so no scroll
         clips it, cut from what it stands on, and its echo over it on the
         list's beat. -->
    <span
      aria-hidden="true"
      class="pointer-events-none absolute top-space-2 end-space-2 z-5 size-2 rounded-pill bg-needs ring-dot-cut ring-ground-here"
      data-slot="needs-dot"
    ></span>
    <span
      aria-hidden="true"
      class="pointer-events-none absolute top-space-2 end-space-2 z-5 size-2 rounded-pill bg-needs opacity-0"
      data-echo
      data-ping
      data-slot="needs-dot"
    ></span>
  {/if}
</div>
