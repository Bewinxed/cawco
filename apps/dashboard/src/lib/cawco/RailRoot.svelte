<script lang="ts">
  /**
   * The desk's rail as a root of its own (OwnRoot): the panel and the
   * sidebar in it, hydrated in a task after the page's, so its rows are no
   * longer part of the page's hydration (about 40 ms of it at 1x CPU).
   */
  import type { ComponentProps } from "svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import RegionBoundary from "./RegionBoundary.svelte";
  import Sidebar from "./Sidebar.svelte";

  const props: ComponentProps<typeof Sidebar> = $props();
</script>

<RegionBoundary face="line" part="sidebar">
  <!-- The rail floats: a panel a step above the page, the kit's large
       corner, held in from the screen's edges by the bar's inset. -->
  <Elevated as="div" class="min-w-0 flex-1" flush look="panel">
    <Sidebar {...props} />
  </Elevated>
</RegionBoundary>
