<!-- What stands in a shadow root of the house's (house-root.svelte.ts), under the mount's one tooltip provider. -->
<script lang="ts">
  import type { Component } from "svelte";
  import { TooltipProvider } from "#lib/components/ui/tooltip/index.js";

  let { content: Content }: { content: Component } = $props();
</script>

<TooltipProvider><Content /></TooltipProvider>
