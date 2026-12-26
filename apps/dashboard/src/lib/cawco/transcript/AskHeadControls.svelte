<script lang="ts">
  /**
   * What ends an ask's title row, the same on every kind of ask: where it
   * stands among those of its conversation's list, those being worked on
   * too, with the way to the ones on either side (ask-run.svelte.ts),
   * previous, "2 of 5", next, while there are others; and its minimize, which folds them all to one bar. A
   * question of several parts counts them beside its own words, never here
   * (Prompt).
   *
   * Under a finger, Next and Minimize stand a group apart, so a finger that
   * walks never folds the run.
   */
  import { askWords } from "@cawco/core/words/asks";
  import { Button } from "#lib/components/ui/button/index.js";
  import {
    IconChevronDown,
    IconChevronLeft,
    IconChevronRight,
  } from "#lib/icons.js";
  import type { AskRun } from "./ask-run.svelte";

  let {
    id,
    onminimize,
    run,
  }: {
    /** The ask the card draws, by its id. */
    id: string;
    /** Folds the ask, and those waiting with it, answering nothing; none where only its answer ends it. */
    onminimize?: () => void;
    /** None where the card stands alone (a board, a thread). */
    run?: Pick<AskRun, "bring" | "ids">;
  } = $props();

  const ids = $derived(run?.ids ?? []);
  const at = $derived(ids.indexOf(id));

  /** To the ask at `place`; at an end there is none, and the control keeps the focus. */
  const walk = (place: number) => {
    const to = ids[place];
    if (to !== undefined) {
      run?.bring(to);
    }
  };
</script>

<!-- One ghost control, its box overhanging the title's line: the row keeps its own height. -->
{#snippet control(
  icon: typeof IconChevronLeft,
  label: string,
  onclick: () => void,
  walks?: "next" | "previous",
  ended = false
)}
  <Button
    aria-disabled={ended || undefined}
    aria-label={label}
    class="hitbox pointer-coarse:hitbox:touch-area -my-inside flex-none"
    data-walks={walks}
    {icon}
    {onclick}
    size="icon-xs"
    title={label}
    tone="muted"
    variant="ghost"
  />
{/snippet}

{#if onminimize || (ids.length > 1 && at >= 0)}
  <span
    class="ms-auto flex flex-none items-center gap-inside coarse:gap-groups"
    data-box
    data-slot="ask-controls"
  >
    {#if ids.length > 1 && at >= 0}
      <!-- biome-ignore lint/a11y/useSemanticElements: it stands in the card's heading, which holds no fieldset -->
      <span
        aria-label={askWords.place(at + 1, ids.length)}
        class="flex items-center can-hover:gap-inside"
        data-slot="ask-place"
        role="group"
      >
        {@render control(
          IconChevronLeft,
          askWords.previous,
          () => walk(at - 1),
          "previous",
          at === 0
        )}
        <span
          aria-hidden="true"
          class="mark-text type-meta num whitespace-nowrap text-tx-2"
          data-slot="ask-at">{askWords.place(at + 1, ids.length)}</span
        >
        {@render control(
          IconChevronRight,
          askWords.next,
          () => walk(at + 1),
          "next",
          at === ids.length - 1
        )}
      </span>
    {/if}
    {#if onminimize}
      {@render control(IconChevronDown, askWords.minimize, onminimize)}
    {/if}
  </span>
{/if}
