<script lang="ts">
  /** One field of a call in what its row opens: its name over its value, a long one scrolled in place. */
  import type { Snippet } from "svelte";

  let {
    name,
    text,
    more = 0,
    children,
  }: {
    name: string;
    text: string;
    /** How many of its characters are not shown. */
    more?: number;
    /** Its value, where it is drawn as something other than printed text. */
    children?: Snippet;
  } = $props();
</script>

<div data-slot="tool-group-field" class="flex flex-col gap-inside min-w-0">
  <span class="type-label text-tx-2">{name}</span>
  {#if children}
    {@render children()}
  {:else}
    <pre
      class="max-h-75 overflow-auto type-code liga-none text-tx whitespace-pre-wrap break-word">{text}</pre>
  {/if}
  {#if more}
    <span data-slot="more" class="type-meta text-tx-2"
      >… {more.toLocaleString()} more chars</span
    >
  {/if}
</div>
