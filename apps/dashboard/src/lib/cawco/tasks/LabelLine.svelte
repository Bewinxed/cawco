<script lang="ts">
  import { projectWords } from "@cawco/core/words/project";
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";
  /**
   * A task's labels on one line of its card or row: as many whole labels as
   * the line has room for, at most `most`, then "+N", which opens every one
   * of them, each whole. Its site draws the line: it marks the element whose
   * room it is `data-fit-line`, puts `measure` on it and `line` in it. The
   * popover stands beside what the site draws, never inside it, so a card
   * that is dragged and pressed holds none of it.
   */
  import { Badge } from "#lib/components/ui/badge/index.js";
  import {
    type FitLine,
    fitItems,
    fitLine,
  } from "#lib/components/ui/fit-line/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";

  let {
    labels,
    most,
    children,
  }: {
    labels: string[];
    most?: number;
    children: Snippet<[line: Snippet, measure: Attachment<HTMLElement>]>;
  } = $props();

  let read = $state<FitLine>();
  const fit = $derived(fitItems(labels, (label) => label, read, { most }));
  let open = $state(false);
  const measure = fitLine((line) => {
    read = line;
  });
</script>

{#snippet line()}
  {#each fit.shown as label (label)}
    <Badge variant="secondary"
      ><span data-label-words dir="auto">{label}</span></Badge
    >
  {/each}
  {#if fit.hidden.length > 0}
    <!-- Above the link stretched over its card or row. -->
    <Popover.Trigger
      aria-label={projectWords.allLabels(labels.length)}
      class="relative z-1"
      data-num
      look="tag"
    >
      <span data-label-words>+{fit.hidden.length}</span>
    </Popover.Trigger>
  {/if}
  <!-- Every label and the widest "+N" at their own widths, unseen and out of
       the line's flow: what the line is fitted from. -->
  <span
    aria-hidden="true"
    class="invisible absolute size-0 overflow-clip fold-flat"
    inert
  >
    <span class="flex w-max" {@attach measure}>
      {#each labels as label (label)}
        <Badge data-fit={label} variant="secondary"
          ><span dir="auto">{label}</span></Badge
        >
      {/each}
      <Badge data-fit-more figures="tabular" variant="secondary"
        ><span>+{labels.length}</span></Badge
      >
    </span>
  </span>
{/snippet}

<Popover.Root
  bind:open={
    () => open && fit.hidden.length > 0,
    (next) => {
      open = next;
    }
  }
>
  {@render children(line, measure)}
  <Popover.Content align="start" aria-label={projectWords.labels}>
    <!-- Its words wrap and are picked up, whatever the card or cell round it
         says of its own. -->
    <ul class="m-0 flex list-none flex-wrap gap-inside p-0 select-text">
      {#each labels as label (label)}
        <li class="flex min-w-0 max-w-full">
          <Badge class="max-w-full" size="cell-tall" variant="secondary"
            ><span class="min-w-0 leading-icon-20 wrap-anywhere" dir="auto"
              >{label}</span
            ></Badge
          >
        </li>
      {/each}
    </ul>
  </Popover.Content>
</Popover.Root>
