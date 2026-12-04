<script lang="ts">
  /**
   * A diff's layout, unified or split, as the kit's segmented control in
   * the diff's head: the inline diff's and the full view's alike, the one
   * choice every diff reads (diff-layout.svelte.ts).
   */
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
  import { IconAlignLeft, IconColumns } from "#lib/icons.js";
  import { diffLayout } from "./diff-layout.svelte";

  let { class: className }: { class?: string } = $props();

  $effect(() => diffLayout.load());
</script>

<ToggleGroup.Root
  aria-label="Diff layout"
  class={className}
  onValueChange={(next) => {
    if (next === "unified" || next === "split") {
      diffLayout.style = next;
    }
  }}
  type="single"
  value={diffLayout.style}
>
  <ToggleGroup.Item value="unified"
    ><IconAlignLeft /><span>Unified</span></ToggleGroup.Item
  >
  <ToggleGroup.Item value="split"
    ><IconColumns /><span>Split</span></ToggleGroup.Item
  >
</ToggleGroup.Root>
