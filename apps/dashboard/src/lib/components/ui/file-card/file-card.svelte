<script lang="ts">
  /**
   * A file as a card (Files' artifacts and attachments alike, the owner's
   * pin, 2026-12-13: "the preview cards look different from attachements"):
   * a raised panel on the surface it stands in (ui/elevated `panel`, one
   * step up, tinting under the pointer and the press and holding still), its
   * preview the card's top, edge to edge at 16:10, and under it one line:
   * the kind's glyph, the name, and its age in the quiet ink at the line's
   * end. The preview is the card: what is not the name stays off it, said
   * in the card's tooltip and to a reader (`title`, `label`); a state that
   * calls for the person stands as a mark on the card's corner (`needs`),
   * never a sentence (motivated-ui). One more line under the name only
   * where it is the point (`below`: the words a search matched).
   *
   * The card is one control (`as`: a button that opens it, a link that
   * downloads it, or a plain card where neither can be done); `corner`
   * stands over the preview's top-end corner, outside that control (a
   * secondary action of the card's own).
   */
  import type { Component, Snippet } from "svelte";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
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

  const surface = $derived(
    cn(
      elevatedVariants({ look: "panel", flush: true, press: as !== "span" }),
      "grid w-full min-w-0 grid-cols-1 text-start text-tx no-underline focus-inset aria-selected:bg-ui",
      as === "span" && "cursor-default",
      className
    )
  );
  const tail = $derived(
    nameHead === undefined ? null : name.slice(nameHead.length)
  );
</script>

{#snippet face()}
  <span
    class={wellVariants({
      flush: true,
      class:
        "relative grid aspect-16/10 place-items-center overflow-clip rounded-none",
    })}
    data-slot="file-card-preview"
  >
    {@render preview()}
  </span>
  <span
    class="mark-line flex min-h-control-md min-w-0 items-center gap-space-2 px-space-3"
    data-slot="file-card-name"
  >
    <Glyph aria-hidden="true" class="size-icon-16 flex-none text-tx-2" />
    {#if tail === null}
      <span class="type-label min-w-0 flex-auto truncate">{name}</span>
    {:else}
      <span class="type-label flex min-w-0 flex-auto whitespace-nowrap"
        >{#if nameHead}<span class="min-w-0 truncate">{nameHead}</span
          >{/if}<span class="flex-none">{tail}</span></span
      >
    {/if}
    {#if age}<span class="num type-meta flex-none text-tx-2">{age}</span>{/if}
  </span>
  {#if below}
    <span
      class="type-meta line-clamp-2 px-space-3 pb-space-2 wrap-anywhere text-tx-2"
      >{@render below()}</span
    >
  {/if}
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
    <div class="absolute end-space-2 top-space-2">{@render corner()}</div>
  {/if}
  {#if needs}
    <!-- On the card's top-end corner, cut from what it stands on, and its
         echo over it on the list's beat. -->
    <span
      aria-hidden="true"
      class="pointer-events-none absolute -top-0.75 -end-0.75 z-5 size-1.5 rounded-pill bg-needs ring-dot-cut ring-ground-here"
      data-slot="needs-dot"
    ></span>
    <span
      aria-hidden="true"
      class="pointer-events-none absolute -top-0.75 -end-0.75 z-5 size-1.5 rounded-pill bg-needs opacity-0"
      data-echo
      data-ping
      data-slot="needs-dot"
    ></span>
  {/if}
</div>
