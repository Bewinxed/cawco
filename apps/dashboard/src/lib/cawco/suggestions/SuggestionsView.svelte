<script lang="ts">
  /**
   * The suggestions as a look draws them, from the suggestions it is given:
   * the piece Suggestions' skeleton is captured from (`find-suggestions-*`,
   * its rows marked `data-bones-row`).
   */
  import { GLYPHS } from "#lib/cawco/suggestion-glyphs.js";
  import {
    chipsVariants,
    chipVariants,
  } from "#lib/components/ui/chip/index.js";
  import {
    above,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";
  import { cn } from "#lib/utils.js";
  import type {
    Suggestion,
    SuggestionLook,
    SuggestionPlacement,
  } from "./suggestion.js";

  let {
    suggestions,
    onpick,
    label,
    look,
    placement,
  }: {
    suggestions: readonly Suggestion[];
    onpick: (suggestion: Suggestion) => void;
    label: string;
    look: SuggestionLook;
    placement: SuggestionPlacement;
  } = $props();

  /** An empty panel's items are words alone: its empty state's mark is its one glyph. */
  const glyphed = $derived(placement !== "panel");
  /** Each suggestion as a look draws it: its key, and its glyph where items carry one. */
  const items = $derived(
    suggestions.map((suggestion, i) => ({
      key: `${i}:${suggestion.text}`,
      suggestion,
      Glyph: glyphed && suggestion.glyph ? GLYPHS[suggestion.glyph] : null,
    }))
  );

  /** Its step on the surface ladder (ui/elevated). */
  const panelLevel = above("panel");
</script>

{#if look === "list"}
  <ul
    aria-label={label}
    class={[
      "m-0 list-none p-0",
      glyphed ? "rows-grid gap-x-space-1" : "flex flex-col",
    ]}
    style:--row-cols={glyphed
      ? "var(--spacing-row-compact) minmax(0, 1fr)"
      : undefined}
  >
    {#each items as { key, suggestion, Glyph } (key)}
      <li
        class={["not-last:border-b not-last:border-ui", glyphed && "row-cells"]}
        data-bones-row
      >
        <button
          data-slot="suggestion"
          class={[
            "group/item mark-line press-tint focus-inset w-full min-h-control-lg content-center items-start rounded-sm py-space-3 text-start type-body text-tx select-none transition-[background-color] duration-(--duration-fast) ease-out hover:bg-ui",
            glyphed ? "row-cells pe-space-3" : "grid grid-cols-1 px-space-3",
          ]}
          onclick={() => onpick(suggestion)}
          type="button"
        >
          {#if glyphed}
            <span class="mark-cell"
              >{#if Glyph}<Glyph
                  aria-hidden="true"
                  data-suggestion-glyph
                  class="size-icon-md text-tx-2 transition-[color] duration-(--duration-fast) ease-out group-hover/item:text-tx"
                />{/if}</span
            >
          {/if}
          <span
            data-slot="suggestion-text"
            class="min-w-0 text-pretty wrap-anywhere">{suggestion.text}</span
          >
        </button>
      </li>
    {/each}
  </ul>
{:else if look === "rows"}
  <ul aria-label={label} class="m-0 flex list-none flex-col gap-space-2 p-0">
    {#each items as { key, suggestion, Glyph } (key)}
      <li data-bones-row>
        <button
          data-level={panelLevel}
          class={elevatedVariants({
            look: "panel",
            press: true,
            class: cn([
              "mark-line w-full min-h-14 content-center items-start text-start text-tx",
              glyphed ? "rows-grid gap-x-space-3" : "grid grid-cols-1",
            ]),
          })}
          data-slot="suggestion"
          onclick={() => onpick(suggestion)}
          type="button"
          style="--row-cols: {glyphed
            ? 'var(--spacing-icon-md) minmax(0, 1fr)'
            : undefined}"
        >
          {#if glyphed}
            <span class="mark-cell type-label"
              >{#if Glyph}<Glyph
                  aria-hidden="true"
                  data-suggestion-glyph
                  class="size-icon-md text-tx"
                />{/if}</span
            >
          {/if}
          <span class="flex min-w-0 flex-col gap-space-1" data-box>
            <span
              data-slot="suggestion-text"
              class="type-label text-pretty wrap-anywhere"
              >{suggestion.text}</span
            >
            {#if suggestion.reason}
              <span
                data-slot="suggestion-reason"
                class="type-meta text-pretty wrap-anywhere text-tx-2 group-data-[placement=composer]/suggestions:hidden"
                >{suggestion.reason}</span
              >
            {/if}
          </span>
        </button>
      </li>
    {/each}
  </ul>
{:else}
  <!-- The chips: a wrapping cloud, or (`row`) one line scrolling sideways
         under the house edge fade, each chip at most four fifths of the row
         so the next one peeks. -->
  <ul
    aria-label={label}
    data-row={look === "row" || undefined}
    class={chipsVariants({
      class:
        look === "row"
          ? "kit-edge-fade m-0 list-none flex-nowrap items-start overflow-x-auto overscroll-x-contain p-0 no-scrollbar"
          : "m-0 list-none p-0",
    })}
  >
    {#each items as { key, suggestion, Glyph } (key)}
      <li
        class={["flex", look === "row" ? "max-w-4/5 flex-none" : "max-w-full"]}
        data-bones-row
      >
        <!-- The suggestion row's edge on the recess (DESIGN.md, Borders: border-row-outline holds 3:1 there), where the kit's quiet control edge does not. -->
        <button
          data-slot="suggestion"
          class={chipVariants({
            class:
              "inline-grid min-w-control-lg grid-cols-[auto_minmax(0,auto)] content-center items-start border-tx-2 select-none motion-safe:transition-[border-color,background-color,transform] motion-safe:enabled:active:[transform:scale(var(--press-scale))] motion-safe:enabled:data-pressed:[transform:scale(var(--press-scale))]",
          })}
          onclick={() => onpick(suggestion)}
          type="button"
        >
          {#if Glyph}
            <span class="mark-cell"
              ><Glyph
                aria-hidden="true"
                data-suggestion-glyph
                class="size-icon-md text-tx-2"
              /></span
            >
          {/if}
          <span
            data-slot="suggestion-text"
            class="min-w-0 text-pretty wrap-anywhere">{suggestion.text}</span
          >
        </button>
      </li>
    {/each}
  </ul>
{/if}
