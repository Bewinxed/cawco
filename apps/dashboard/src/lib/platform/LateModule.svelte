<script lang="ts" generics="Module">
  /**
   * A part whose code loads where it is first drawn, waited on in its own
   * place alone. An `await` in a template holds every later change of the
   * page until it settles, unless the boundary round it is pending (Svelte
   * reactivity/batch.js `is_blocked_by`): awaited bare, a pane's module still
   * on the network kept each conversation clicked meanwhile off the screen,
   * the tab strip and the rail with it. The server waits for the part and
   * draws it in its HTML, which the page keeps as it hydrates.
   */
  import type { Snippet } from "svelte";
  import { browser } from "$app/env";

  let {
    load,
    children,
  }: {
    /** The module, the same promise for every ask (an `import()`). */
    load: () => Promise<Module>;
    children: Snippet<[Module]>;
  } = $props();
</script>

{#snippet coming()}{/snippet}

<svelte:boundary pending={browser ? coming : undefined}>
  {const module = $derived(await load())}
  {@render children(module)}
</svelte:boundary>
