<script lang="ts">
  /**
   * The first line of an option that shows its answer or stands as a tile
   * (a reply's Pick, a design's directions): its name, and the writer's
   * Recommended badge at the line's end where they recommend it. The name's
   * line and the badge are one step tall, so standing from the top they
   * share the first line; in a tile too narrow for both the name keeps the
   * line, wrapping whole words, and the badge stands under it.
   */
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { Badge } from "#lib/components/ui/badge/index.js";

  let {
    name,
    recommended = false,
  }: {
    name: string;
    /** The writer recommends it: a flag of the option's, never words in its name. */
    recommended?: boolean | undefined;
  } = $props();
</script>

<span
  class="flex w-full min-w-0 flex-wrap items-start justify-between gap-x-items gap-y-inside justify-self-stretch"
  data-slot="option-name"
>
  <span class="min-w-0 text-pretty wrap-anywhere type-label">{name}</span>
  {#if recommended}
    <Badge variant="brand"><span>{decisionsWords.recommended}</span></Badge>
  {/if}
</span>
