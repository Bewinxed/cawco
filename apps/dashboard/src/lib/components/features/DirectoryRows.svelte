<script lang="ts">
  /** A folder's subdirectories as the picker lists them: one row each, or the line saying there are none. */
  import type { FsEntry } from "@cawco/core/protocol";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconFolder } from "#lib/icons.js";

  let {
    dirs,
    onpick,
  }: {
    dirs: FsEntry[];
    /** A folder was pressed, by its name. */
    onpick: (name: string) => void;
  } = $props();
</script>

<div>
  {#each dirs as dir (dir.name)}
    <Button
      class="w-full"
      align="row"
      data-bones-row
      face="path"
      onclick={() => onpick(dir.name)}
      size="sm"
      variant="ghost"
    >
      <IconFolder class="shrink-0 opacity-70" />
      <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
        >{dir.name}</span
      >
    </Button>
  {:else}
    <span
      data-slot="block"
      class="block px-space-2 py-space-1 type-meta text-tx-2"
      >No subdirectories.</span
    >
  {/each}
</div>
