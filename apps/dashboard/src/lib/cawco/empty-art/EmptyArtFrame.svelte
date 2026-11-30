<script lang="ts">
  /**
   * The kit's EmptyState with a picture (`art`), as one direction draws it,
   * each picture its scene's bitmap (scenes.ts) on the kit's dot tile or
   * dot slab with Caw's still beside it:
   * the three empties the fleet meets first (no machines, no tasks in
   * review, no sessions running), each filling a panel of its own, then the
   * one line a strip has room for, unchanged, with its glyph. Its states
   * files are one per way of drawing the pictures, so the owner picks one.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import DotTile from "#lib/components/ui/empty/art/flat/dot-tile.svelte";
  import DotSlab from "#lib/components/ui/empty/art/isometric/dot-slab.svelte";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { IconTaskList } from "#lib/icons.js";
  import CawFace from "../home/CawFace.svelte";
  import { type ArtScene, SCENES } from "./scenes";

  type Pictures = "flat" | "isometric";

  let {
    pictures,
  }: {
    /** How the pictures are drawn: flat on a lifted tile, or isometric on a slab. */
    pictures: Pictures;
  } = $props();

  const panels: {
    scene: ArtScene;
    title: string;
    line: string;
    act: string | undefined;
  }[] = [
    {
      scene: "machines",
      title: "No machines have joined yet",
      line: "Install the daemon on a machine and it joins this hub over your tailnet.",
      act: "Add a machine",
    },
    {
      scene: "review",
      title: "No tasks in review",
      line: "Tasks land here once their checks pass.",
      act: undefined,
    },
    {
      scene: "sessions",
      title: "No sessions running",
      line: "Your sessions will land here.",
      act: "New session",
    },
  ];
</script>

<div class="flex w-full min-w-0 flex-col gap-space-4">
  <div class="grid grid-cols-fit-80 gap-space-4">
    {#each panels as panel (panel.title)}
      <div class="grid min-h-80 items-center rounded-lg edge-flat">
        <EmptyState line={panel.line} pad="pane" title={panel.title}>
          {#snippet art()}
            {#snippet caw(side: number)}
              <CawFace size={side} status={SCENES[panel.scene].caw} />
            {/snippet}
            {#if pictures === "flat"}
              <DotTile beside={caw} rows={SCENES[panel.scene].rows} />
            {:else}
              <DotSlab beside={caw} rows={SCENES[panel.scene].rows} />
            {/if}
          {/snippet}
          {#snippet action()}
            {#if panel.act}
              <Button label={panel.act} variant="outline" />
            {/if}
          {/snippet}
        </EmptyState>
      </div>
    {/each}
  </div>
  <div class="rounded-lg px-space-4 py-space-3 edge-flat">
    <EmptyState
      icon={IconTaskList}
      inline
      line="Tasks land here once their checks pass."
      title="No tasks in review"
    >
      {#snippet action()}{/snippet}
    </EmptyState>
  </div>
</div>
