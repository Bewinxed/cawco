<script lang="ts">
  /**
   * What the app stands in (Shell): the one lightbox a thumbnail opens into
   * (a transcript's picture, a pin's picture).
   */
  import type { Snippet } from "svelte";
  import Lightbox from "./lightbox/Lightbox.svelte";

  let { children }: { children: Snippet } = $props();
</script>

{@render children()}
<Lightbox />
