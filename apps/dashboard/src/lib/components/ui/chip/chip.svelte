<script lang="ts" module>
  /**
   * The parts every chip lays out in one order (the owner's pick on the
   * reusable chip, 2026-12-05: "Lead and trail"): the lead before the name,
   * for the icon of the kind of thing it is (a pull request, a commit), in
   * a box of the look's mark size; the name, the thing's title in words and
   * the one part that truncates; the trail after it, for how the thing
   * stands, a mark and never words (a status glyph, a progress bar, its
   * words for a screen reader), or a count, a size or an end control the
   * chip carries (an attachment's remove), never cut. Any of them may be
   * left out, the lead where a heading over the chip already names the kind
   * (the owner's rule, 2026-12-16: "icon | title | status", "the STATUS slot
   * is ICON ONLY"). Written once here, for this
   * component and for a chip a field builds in script (MentionField's atoms,
   * `chipParts`), so every chip lines up the same way.
   */
  export const chipParts = {
    /**
     * The lead's box: the look's mark size (ui/chip `--chip-lead`), its mark
     * centred in it; a mark wider than it (a pin's numbered pill) widens it.
     */
    lead: "grid h-chip-lead min-w-chip-lead flex-none place-items-center",
    /** The name takes whatever width the chip is given past its content, so a chip stretched by its list keeps its lead at the start and its trail at the end. */
    name: "min-w-0 flex-1 overflow-clip text-ellipsis whitespace-nowrap",
    /** A name's end kept whole as it truncates (a file's extension). */
    keep: "flex-none whitespace-nowrap",
    trail: "flex flex-none items-center gap-inside",
    /**
     * An end control the chip carries (an attachment's remove, a setting's
     * clear): the control surface's quiet look (theme.css `control`,
     * `control-quiet`), its glyph in the muted ink turning to the text's
     * under the pointer, its press the control's layer. Its box and its
     * tap area are its caller's, sized to where it stands.
     */
    remove:
      "control control-quiet select-none rounded-xs text-tx-2 hover:text-tx",
  } as const;

  /**
   * An inline chip's sections (design.css `chip-lead`, `chip-trail`): its
   * lead and trail raised a step and square round a mark, its name capped
   * and on the words' baseline. The name stands on the label's line
   * (`leading-base`) at any size its words are set in, the line its lead's
   * square is cut to: on a smaller line (a chip in the meta size, a Library
   * tile's maker) its words stood at the chip's top, the baseline the flex
   * row aligns to being the one item's, over room left under them. A field's
   * atom (MentionField) takes them as this part does.
   */
  export const chipSections = {
    lead: "chip-lead",
    name: "max-w-ch-32 self-baseline leading-base",
    trail: "chip-trail",
  } as const;
</script>

<script lang="ts">
  /**
   * The kit's chip as a part (ui/chip): its look (`variant`, the recipe's
   * `inline` in a line of words, `tray` on the composer's tray row), its
   * lead, its name and its trail ({@link chipParts}), on the element its
   * caller asks for (`as`: a link, a button, or a span holding controls of
   * its own). With `onpress` on a span, the lead and the name are one
   * button inside it and the trail stands beside that button, so the trail
   * may carry a control (an attachment's remove) and the chip keeps one
   * fill, one edge and one press.
   *
   * In a line of words it runs the way its own name does, so the line round
   * it takes its direction from the words beside it and never from the name.
   *
   * Its layout is the part's, never its caller's: a `tray` chip's lead and
   * trail stand a step in from its ends, a glyph's box each, its parts a
   * step apart (an attachment's: its thumb or glyph, its name, its size and
   * its remove); a lead wider than a mark (`leadShape: "pill"`, a pin's
   * numbered pill) stands a step in rather than the mark's square room; an
   * atom of a field (`atom`) selects whole and keeps the arrow; an `unseen`
   * chip keeps its place, drawn nowhere (the canvas's, while the canvas
   * stands open over it).
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";
  import { chipVariants } from "./variants.js";

  let {
    ref = $bindable(),
    as = "span",
    variant,
    name,
    keep,
    lead,
    trail,
    onpress,
    pressLabel,
    leadShape = "mark",
    atom = false,
    unseen = false,
    class: className,
    ...rest
  }: HTMLAttributes<HTMLElement> & {
    ref?: HTMLElement;
    /** The element it is: a span unless it is itself the link or the button. */
    as?: "span" | "a" | "button";
    variant: "inline" | "tray";
    /** Its own text, the one part that truncates. */
    name: string;
    /** The end of the name kept whole as the rest truncates (a file's extension), taken off `name`'s end. */
    keep?: string;
    /** The icon of the kind of thing it is, in the lead's box. */
    lead?: Snippet;
    /** How it stands as a mark, its count or its end control, after the name. */
    trail?: Snippet;
    /** A span's press on its lead and name (`as` "span"): they become its one button. */
    onpress?: () => void;
    /** That button's accessible name, when its words are not the chip's name. */
    pressLabel?: string;
    /** A lead wider than a mark (a pin's numbered pill): a step of room before it. */
    leadShape?: "mark" | "pill";
    /** An atom of a field: it selects whole, and the pointer keeps its arrow. */
    atom?: boolean;
    /** It keeps its place, drawn nowhere. */
    unseen?: boolean;
    href?: string;
    type?: "button" | "submit";
    disabled?: boolean;
  } = $props();

  const head = $derived(
    keep && name.endsWith(keep) ? name.slice(0, -keep.length) : name
  );
  const tail = $derived(keep && name.endsWith(keep) ? keep : "");
  const inline = $derived(variant === "inline");

  /** Each look's layout of its parts, the part's own. */
  const LAYOUT = {
    inline: "",
    tray: "max-w-full gap-items ps-inside pe-inside mark-line hit-gap-x-items",
  } as const;
</script>

{#snippet face()}
  {#if lead}
    <span
      data-slot="lead"
      aria-hidden="true"
      class={[chipParts.lead, inline && chipSections.lead]}
      data-box
    >
      {@render lead()}
    </span>
  {/if}
  {#if tail}
    <!-- The name's head truncates and its end stays whole beside it. -->
    <span
      data-slot="label"
      class={["flex min-w-0 flex-1", inline && chipSections.name]}
      >{#if head}<span class={chipParts.name}>{head}</span>{/if}<span
        class={chipParts.keep}>{tail}</span
      ></span
    >
  {:else}
    <span
      data-slot="label"
      class={[chipParts.name, inline && chipSections.name]}>{name}</span
    >
  {/if}
{/snippet}

<svelte:element
  this={as}
  bind:this={ref}
  class={chipVariants({
    variant,
    class: cn(
      LAYOUT[variant],
      lead && leadShape === "pill" && "ps-inside",
      atom && "cursor-default select-all",
      unseen && "invisible",
      className
    ),
  })}
  data-chip={variant}
  dir={inline ? "auto" : undefined}
  {...rest}
>
  {#if onpress && as === "span"}
    <button
      aria-label={pressLabel}
      class="press-tint focus-inset hitbox pointer-coarse:hitbox:touch-area pointer-fine:hitbox:pointer-area inline-flex h-full min-w-0 flex-1 items-center gap-[inherit] rounded-xs border-none bg-transparent p-0 text-start text-inherit select-none"
      data-slot="body"
      onclick={onpress}
      type="button"
    >
      {@render face()}
    </button>
  {:else}
    {@render face()}
  {/if}
  {#if trail}
    <span
      data-slot="trail"
      class={[chipParts.trail, inline && chipSections.trail]}
      >{@render trail()}</span
    >
  {/if}
</svelte:element>
