<script lang="ts">
  /**
   * One conversation's pane as a root of its own: what the server draws in
   * its group's slot (PaneLeaf, ServedRoot) and what `PaneHost` hydrates on
   * those nodes, or mounts for a pane opened later (pane-root.ts).
   */
  import type { ComponentProps } from "svelte";
  import RegionBoundary from "../RegionBoundary.svelte";
  import SessionPane from "../SessionPane.svelte";
  import { paneDrawn } from "./dock.svelte";

  const props: ComponentProps<typeof SessionPane> = $props();
</script>

<RegionBoundary face="page" part="conversation">
  <SessionPane {...props} />
  {#snippet chrome(fault)}
    <!-- A pane that failed has drawn its fault: its slot's bones go (PaneLeaf). -->
    <div class="contents" {@attach () => paneDrawn(props.viewId)}>
      {@render fault()}
    </div>
  {/snippet}
</RegionBoundary>
