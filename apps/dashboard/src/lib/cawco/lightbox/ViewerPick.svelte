<!--
  The house viewer's Pick this (lightbox/photoswipe.ts): the kit Button in
  the primary role, a Svelte tree of its own in PhotoSwipe's description
  bar, its tooltip provider at its root as every tree's is. A press answers
  the question the slide in view is an option of, as a press on the option
  does; the viewer then closes.
-->
<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { TooltipProvider } from "#lib/components/ui/tooltip/index.js";

  const primary = claimPrimary();

  let { onpick }: { onpick: () => void } = $props();
</script>

<TooltipProvider>
  <Button
    label={commonWords.pickThis}
    onclick={onpick}
    size="sm"
    seat={primary}
  />
</TooltipProvider>
