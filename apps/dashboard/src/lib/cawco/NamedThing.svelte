<script lang="ts">
  /**
   * One thing CawCo knows, named by its `cawco:` link outside markdown: its
   * kind's chip (references.ts `referenceOf`), or `label` while the hub is
   * asked and where it names nothing.
   */
  import { referenceOf } from "./references";

  let { href, label }: { href: string; label: string } = $props();

  const drawn = $derived(referenceOf(href));
</script>

{#if drawn.draw === "element"}
  <drawn.element at={drawn.at} id={drawn.id} kind={drawn.kind} {label} />
{:else}
  <span class="text-tx">{label}</span>
{/if}
