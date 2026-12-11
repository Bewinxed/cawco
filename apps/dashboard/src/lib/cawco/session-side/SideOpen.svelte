<script lang="ts">
  /**
   * One thing of the session's opened in the pane, filling it: the preview
   * docked (the page live, where it floated over the conversation before,
   * owner 2026-12-10: "the preview pane here is still floating which is
   * wrong, it should be in that panel"), or one changed file's diff, the
   * house's own (DiffView), as tall as the pane.
   */
  import type { Snippet } from "svelte";
  import DiffView from "#lib/components/features/DiffView.svelte";
  import type { SessionSideData, SideOpened } from "./side-data";

  let {
    data,
    opened,
    page,
  }: {
    data: SessionSideData;
    opened: NonNullable<SideOpened>;
    page?: Snippet;
  } = $props();

  const file = $derived(
    opened.kind === "diff"
      ? data.changes.find((one) => one.path === opened.path)
      : undefined
  );
</script>

{#if opened.kind === "preview"}
  <div class="flex min-h-0 flex-auto flex-col overflow-clip" data-slot="page">
    {@render page?.()}
  </div>
{:else if file}
  <div class="min-h-0 flex-auto overflow-y-auto px-space-3 pb-space-2">
    <DiffView
      cap="100%"
      filePath={file.path}
      named={false}
      newContent={file.after}
      oldContent={file.before}
    />
  </div>
{/if}
