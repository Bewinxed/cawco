<script lang="ts">
  import type { ProjectSuggestion } from "@cawco/core/project-suggestions";
  import { conversationWords } from "@cawco/core/words/project-conversation";
  import { GLYPHS } from "#lib/cawco/suggestion-glyphs.js";
  import {
    above,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";

  /**
   * A project's suggestions as cards (The Empty Starts Work Rule): each a
   * sentence the person would say to Caw; in `rows`, with the glyph for
   * its kind of work. They are the project's suggestions.md (core
   * project-suggestions.ts), in its order. A press hands the sentence to
   * Caw (`onpick`); nothing is sent. The empty board's and the empty
   * Decisions tab's (Ask Caw, `lead.askCaw`) and the panel's hero (into its
   * composer) all take them so.
   *
   * Cards on the kit's card recipe (12px radius, raised surface, the tile
   * shadow, no border), every card the tallest card's height with its words
   * centred, tinting under a press as wide controls do (The Press Rule). One
   * column in a narrow container; wider, as many columns of at least
   * --suggestion-w as fit (3 + 1, then 4 across at --suggestions-w), and
   * never a column more than there are cards (`auto-fit`): fewer cards
   * than fit share the row between them, so the cards always span the
   * column and Caw, centred over it, stands over their middle.
   *
   * `rows`: in Caw's panel, the same tiles as suggestion rows, one under the
   * other, each as wide as its words and no wider (the owner's pin 22), its
   * reason under its words when a review wrote one: a smaller caption in the
   * muted ink, so the words lead and the reason says why (pin 10).
   */
  let {
    suggestions,
    onpick,
    rows = false,
  }: {
    suggestions: ProjectSuggestion[];
    onpick: (text: string) => void;
    rows?: boolean;
  } = $props();

  /** Its step on the surface ladder (ui/elevated). */
  const panelLevel = above("panel");
</script>

<div
  data-slot="suggestion-cards"
  class="group/suggestions @container w-full"
  data-rows={rows || undefined}
>
  <!-- One column in a narrow container; wider, as many columns as fit.
       Suggestion rows (`rows`): one under the other, each as wide as its
       words (never past the column), at a row's height rather than a
       card's. -->
  <ul
    data-slot="cards"
    aria-label={conversationWords.suggestionsLabel}
    class="m-0 grid list-none auto-rows-(--cards-rows) grid-cols-1 gap-space-2 p-0 @sm:grid-cols-(--cards-cols) group-data-rows/suggestions:flex group-data-rows/suggestions:flex-col group-data-rows/suggestions:items-start"
    style:--cards-cols={"repeat(auto-fit, minmax(min(100%, calc(var(--spacing) * 44)), 1fr))"}
    style:--cards-rows="1fr"
  >
    {#each suggestions as suggestion (suggestion.text)}
      <li class="group-data-rows/suggestions:max-w-full">
        <button
          data-level={panelLevel}
          class={elevatedVariants({
            look: "panel",
            press: true,
            class:
              "mark-line type-label flex size-full min-h-14 items-box-start gap-space-2 text-start text-pretty text-tx group-data-rows/suggestions:h-auto group-data-rows/suggestions:min-h-control-md group-data-rows/suggestions:w-auto group-data-rows/suggestions:max-w-full group-data-rows/suggestions:rounded-sm group-data-rows/suggestions:edge-ink-tx-2 group-data-rows/suggestions:px-space-3 group-data-rows/suggestions:py-space-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent focus-visible:outline-offset-2",
          })}
          data-slot="suggestion"
          onclick={() => onpick(suggestion.text)}
          type="button"
        >
          <!-- Cards stand under Caw, the block's one glyph (DESIGN.md,
               Empty), so a card is words alone; a row in his panel keeps
               the glyph for its kind of work. -->
          {#if rows}
            {@const Glyph = GLYPHS[suggestion.glyph]}
            <span class="mark-cell"
              ><Glyph
                data-suggestion-glyph
                aria-hidden="true"
                class="size-icon-md flex-none text-tx"
              /></span
            >
          {/if}
          <span class="flex min-w-0 flex-col gap-space-1" data-box>
            <span data-slot="suggestion-text" class="wrap-anywhere"
              >{suggestion.text}</span
            >
            {#if rows && suggestion.reason}
              <span
                data-slot="suggestion-reason"
                class="type-meta text-pretty wrap-anywhere text-tx-2"
                >{suggestion.reason}</span
              >
            {/if}
          </span>
        </button>
      </li>
    {/each}
  </ul>
</div>
