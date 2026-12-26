<script lang="ts">
  /**
   * What a provider says of its limits (an offer that changes what use
   * counts for), once over the accounts it stands on, in the provider's own
   * words: the limit it is about, then its statements, an address in one a
   * link.
   */
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { Link } from "#lib/components/ui/link/index.js";
  import type { ShownNotice } from "./offers";

  let { notices }: { notices: ShownNotice[] } = $props();
</script>

{#each notices as { limit, parts } (limit + parts[0]?.text)}
  <Facts as="p" data-notice figures="tabular">
    <span class="font-medium text-tx first-letter:uppercase">{limit}</span>
    {#each parts as { href, text }, i (text)}
      <span class={i === 0 ? "text-tx" : undefined}
        >{#if href}
          <Link {href} rel="noreferrer" target="_blank">{text}</Link>
        {:else}
          {text}
        {/if}</span
      >
    {/each}
  </Facts>
{/each}
