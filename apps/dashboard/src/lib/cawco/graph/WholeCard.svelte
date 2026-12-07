<script lang="ts">
  /**
   * A state's card in the whole set, on the map (StateNode, `c-graph-node-w`
   * wide) and in the map as a list under 640px (WholeList, the column's
   * width, as DESIGN.md's Map mode draws a list's cards): one card on the
   * raised surface with the control edge. Its name (one press keeps it, or,
   * while comparing, compares with it), its marks, each its status glyph
   * then its word, the whole sentence in the house tooltip, and its note,
   * two lines at most; then what its holder puts under it (the map's
   * handles, the list's moves). The state on the stage is the chosen card:
   * the coral edge, as a chosen chip (DESIGN.md, Map mode: "The chosen
   * card … takes the coral edge (`brand-solid`, as a chosen chip)"); the
   * one it is compared with, the change ring's edge.
   */
  import type { Snippet } from "svelte";
  import { elevatedVariants, rise } from "#lib/components/ui/elevated/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconError, IconWarningTriangle } from "#lib/icons.js";
  import type { StateCard } from "./state-card";

  let {
    card,
    wide = false,
    children,
  }: {
    card: StateCard;
    /** The column's width (a list's card), not the map's node width. */
    wide?: boolean;
    /** What stands under the card's words: the map's handles, the list's moves. */
    children?: Snippet;
  } = $props();
  const uid = $props.id();
  /** A card in the page's flow, one step above the map or list it stands in; what opens in it rises from there. */
  const level = rise("panel");
</script>

<div
  class={elevatedVariants({
    look: "inset",
    class: [
      "flex min-w-0 flex-col gap-space-1 px-space-3 py-space-2 transition-control",
      wide ? "w-auto" : "w-52",
      card.kept ? "edge-ink-accent" : "can-hover:has-[button:hover]:bg-ui",
      card.against && "outline-solid outline-2 outline-green",
    ],
  })}
  data-kept={card.kept ? "" : undefined}
  data-level={level}
  data-slot="whole-state"
  style:--xy-handle-background-color="transparent"
  style:--xy-handle-border-color="transparent"
>
  <div class="mark-line flex min-w-0 items-center gap-space-2">
    <!-- The name's button reaches over the whole card (its ::before), so a
         press anywhere on it keeps the state, and a pin on it is named by
         the name. -->
    <button
      type="button"
      aria-current={card.kept ? "true" : undefined}
      aria-describedby={card.marks.length > 0 ? `${uid}-marks` : undefined}
      class={[
        "min-w-0 flex-1 text-start type-label wrap-anywhere outline-none before:absolute before:inset-0 focus-visible:before:outline-2 focus-visible:before:outline-solid focus-visible:before:outline-accent focus-visible:before:-outline-offset-2",
        "text-tx before:rounded-sm",
      ]}
      onclick={() => card.onpress(card.id)}
    >
      {card.name}
    </button>
  </div>
  {#if card.marks.length > 0}
    <!-- Each mark a status: its glyph in its tone's ink, then its word
           (DESIGN.md, The Glyph, Word, Hue Rule), on a line of their own
           under the name so the name keeps the card's width; their whole
           sentence in the house tooltip and the name's description. -->
    <Tip label={card.marks.map((mark) => mark.said).join(". ")} side="top">
      {#snippet children(tip)}
        <span
          {...tip}
          id={`${uid}-marks`}
          class="relative z-1 flex min-w-0 flex-wrap items-center gap-x-space-2 gap-y-space-1 self-start"
        >
          <span class="sr-only"
            >{card.marks.map((mark) => mark.said).join(". ")}</span
          >
          {#each card.marks as mark (mark.said)}
            <span
              aria-hidden="true"
              class="mark-line flex items-center gap-space-1 type-meta text-tx-2"
              data-box
            >
              {#if mark.tone === "fail"}
                <IconError
                  class="size-icon-16 flex-none text-danger"
                  data-box
                />
              {:else}
                <IconWarningTriangle
                  class="size-icon-16 flex-none text-caution"
                  data-box
                />
              {/if}
              <span>{mark.word}</span>
            </span>
          {/each}
        </span>
      {/snippet}
    </Tip>
  {/if}
  {#if card.note}
    <span
      class={[
        "line-clamp-2 min-w-0 type-meta text-pretty wrap-anywhere text-tx-2",
      ]}>{card.note}</span
    >
  {/if}
  {@render children?.()}
</div>
