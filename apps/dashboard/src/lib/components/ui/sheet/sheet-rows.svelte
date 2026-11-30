<script lang="ts" module>
  import type { Component } from "svelte";

  /** One row a sheet's frame lists: its words and its glyph. */
  export interface SheetRow {
    icon: Component;
    label: string;
  }
</script>

<script lang="ts">
  /**
   * The rows a sheet's or a drawer's frame (their states files') lists, in
   * the sheet's scroller: the kit's Buttons, each led by its glyph, hung so
   * the glyph stands on the sheet title's text edge (design.css
   * `mark-hang`).
   */
  import type { ClassValue } from "svelte/elements";
  import { Button } from "#lib/components/ui/button/index.js";

  let { rows, class: className }: { rows: SheetRow[]; class?: ClassValue } =
    $props();
</script>

<div
  class={["flex min-h-0 flex-col gap-space-1 overflow-y-auto p-4", className]}
>
  {#each rows as row (row.label)}
    <Button align="row" class="mark-hang" variant="ghost"
      ><row.icon />{row.label}</Button
    >
  {/each}
</div>
