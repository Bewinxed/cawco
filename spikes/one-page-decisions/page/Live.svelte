<!--
  One story, live: its decorators and its component, inside a boundary of
  its own (one that throws stands as its own line, and the page goes on),
  with bits-ui's portals aimed at `portal` (BitsConfig `defaultPortalTo`, the
  library's published default for every Portal under it), so a menu or a
  sheet it opens stands in its own option.
-->
<script lang="ts">
  import { BitsConfig } from "bits-ui";
  import type { Layer } from "./story";

  let {
    layers,
    portal,
    onfault,
  }: {
    layers: Layer[];
    /** Where its portals go: a selector of an element in its option; none mounts them where the library would. */
    portal?: string;
    onfault?: (error: unknown) => void;
  } = $props();
</script>

{#snippet chain(at: number)}
  {@const layer = layers[at]}
  {#if at === layers.length - 1}
    <layer.Component {...layer.props} />
  {:else}
    <layer.Component {...layer.props}>{@render chain(at + 1)}</layer.Component>
  {/if}
{/snippet}

<svelte:boundary onerror={(error) => onfault?.(error)}>
  {#if portal}
    <BitsConfig defaultPortalTo={portal}>{@render chain(0)}</BitsConfig>
  {:else}
    {@render chain(0)}
  {/if}
  {#snippet failed(fault)}
    <p data-live-failed>{String(fault)}</p>
  {/snippet}
</svelte:boundary>
