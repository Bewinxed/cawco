<script lang="ts" module>
  /** What an option's words say beside its name. */
  export interface OptionSaid {
    builds?: string;
    cost?: string;
    line?: string;
    recommended?: boolean;
  }

  /** The ids of an option's words that describe it (its `aria-describedby`), by the `id` its OptionWords takes. */
  export const optionDescribedBy = (
    id: string,
    said: OptionSaid
  ): string | undefined =>
    [
      said.line || said.cost || said.builds ? `${id}-said` : "",
      said.recommended ? `${id}-tag` : "",
    ]
      .filter(Boolean)
      .join(" ") || undefined;
</script>

<script lang="ts">
  /**
   * An option's words, inside an OptionGroupItem, as the decision page's
   * option says them (decisions/host/Option.svelte, the decision card's
   * fields, core decisions.ts `DecisionOption`): its name; the writer's
   * Recommended badge; then its line (why it is on the list), its cost
   * (what it costs) and its builds (what picking it leads to), each the
   * writer's own sentence with no label before it, the line a step of ink
   * under the name and the cost and builds in the meta role under that.
   *
   * The badge follows the name on its line, so the words keep the row's
   * whole width. It lays itself out by its group's layout
   * (`useOptionGroup`): in a `list` row it is the words column's one item;
   * under a picture in a `tiles` group (OptionShown) the name and the badge
   * are the tile's first row and the rest its second, so every option's
   * name and line start on one line across the row. Its parts are named by `id` for the
   * option's `aria-describedby`.
   */
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { useOptionGroup } from "./state.svelte.js";

  let {
    id,
    label,
    line,
    cost,
    builds,
    recommended = false,
  }: {
    /** Its parts' ids start with it: `<id>-label`, `<id>-said`. */
    id: string;
    label: string;
    /** Why it is on the list. */
    line?: string;
    /** What picking it costs; none where it costs nothing. */
    cost?: string;
    /** What picking it leads to. */
    builds?: string;
    /** The writer recommends it. */
    recommended?: boolean;
  } = $props();

  const group = useOptionGroup();
  const tiled = $derived(group.layout === "tiles");
</script>

{#snippet said()}
  {#if line || cost || builds}
    <span class="flex min-w-0 flex-col gap-inside" id="{id}-said">
      {#if line}
        <span class="type-body text-pretty wrap-anywhere text-tx-2" dir="auto"
          >{line}</span
        >
      {/if}
      {#if cost}
        <span class="type-meta text-pretty wrap-anywhere text-tx-2" dir="auto"
          >{cost}</span
        >
      {/if}
      {#if builds}
        <span class="type-meta text-pretty wrap-anywhere text-tx-2" dir="auto"
          >{builds}</span
        >
      {/if}
    </span>
  {/if}
{/snippet}

{#snippet name()}
  <span
    class="flex min-w-0 flex-wrap items-baseline gap-x-items gap-y-inside"
    data-slot="option-name"
    dir="auto"
  >
    <span class="min-w-0 type-label text-pretty wrap-anywhere" id="{id}-label"
      >{label}</span
    >
    {#if recommended}
      <Badge id="{id}-tag" variant="brand"
        ><span>{decisionsWords.recommended}</span></Badge
      >
    {/if}
  </span>
{/snippet}

{#if tiled}
  {@render name()}
  {@render said()}
{:else}
  <span class="flex min-w-0 flex-col gap-inside">
    {@render name()}
    {@render said()}
  </span>
{/if}
