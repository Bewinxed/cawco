<script lang="ts">
  /**
   * The kit's EmptyState with a picture (`art`), as one direction draws it:
   * the three empties the fleet meets first (no machines, no tasks in
   * review, no sessions running), each filling a panel of its own, then the
   * one line a strip has room for, unchanged, with its glyph. Its states
   * files are one per way of drawing the pictures, so the owner picks one.
   */
  import type { Component } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconTaskList } from "#lib/icons.js";
  import FlatMachines from "./art/flat/machines.svelte";
  import FlatReview from "./art/flat/review.svelte";
  import FlatSessions from "./art/flat/sessions.svelte";
  import IsometricMachines from "./art/isometric/machines.svelte";
  import IsometricReview from "./art/isometric/review.svelte";
  import IsometricSessions from "./art/isometric/sessions.svelte";
  import EmptyState from "./empty-state.svelte";

  type Pictures = "flat" | "isometric";

  let {
    pictures,
  }: {
    /** How the pictures are drawn: front on in flat tones, or isometric. */
    pictures: Pictures;
  } = $props();

  const ART: Record<
    Pictures,
    { machines: Component; review: Component; sessions: Component }
  > = {
    flat: {
      machines: FlatMachines,
      review: FlatReview,
      sessions: FlatSessions,
    },
    isometric: {
      machines: IsometricMachines,
      review: IsometricReview,
      sessions: IsometricSessions,
    },
  };

  const panels = $derived([
    {
      art: ART[pictures].machines,
      title: "No machines have joined yet",
      line: "Install the daemon on a machine and it joins this hub over your tailnet.",
      act: "Add a machine",
    },
    {
      art: ART[pictures].review,
      title: "No tasks in review",
      line: "Tasks land here once their checks pass.",
      act: undefined,
    },
    {
      art: ART[pictures].sessions,
      title: "No sessions running",
      line: "Your sessions will land here.",
      act: "New session",
    },
  ]);
</script>

<div class="flex w-full min-w-0 flex-col gap-space-4">
  <div class="grid grid-cols-fit-80 gap-space-4">
    {#each panels as panel (panel.title)}
      <div class="grid min-h-80 place-items-center rounded-lg edge-flat">
        <EmptyState
          art={panel.art}
          line={panel.line}
          pad="pane"
          title={panel.title}
        >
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
