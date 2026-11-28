<script lang="ts">
  /**
   * The root of the one file view standing alone on a preview's origin
   * (file.ts mounts it): the view, named, under the tree's one tooltip
   * provider.
   */
  import type { ComponentProps } from "svelte";
  import { TooltipProvider } from "#lib/components/ui/tooltip/index.js";
  import FileView from "./FileView.svelte";

  const props: ComponentProps<typeof FileView> = $props();
</script>

<TooltipProvider>
  <FileView {...props} />
</TooltipProvider>
