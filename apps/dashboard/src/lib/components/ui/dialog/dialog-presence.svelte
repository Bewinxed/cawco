<script lang="ts">
  /**
   * What a dialog draws (its scrim and its card), in the page only while
   * the dialog is open or closing (root-presence). It renders where the
   * dialog opens, in the top layer (ui/top-layer), so the dialog climbs the
   * ladder from the surface it opened in.
   */
  import type { Snippet } from "svelte";
  import { presence } from "../root-presence.svelte.js";

  let { children }: { children: Snippet } = $props();

  const root = presence();
</script>

{#if root.present}
  {@render children()}
{/if}
