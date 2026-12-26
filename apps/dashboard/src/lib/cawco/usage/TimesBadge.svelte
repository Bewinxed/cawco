<script lang="ts">
  /**
   * A limit's own mark while an offer lets it take more than usual: "2x",
   * beside the limit's name, as Claude's own usage page has it. The offer in
   * its provider's words, its end among them, is its tip; the same words
   * stand once over the accounts (Notices.svelte).
   */
  import type { LimitNotice } from "@cawco/core/usage/types";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import type { ShownNotice } from "./offers";

  let {
    bare = false,
    group,
    notices,
  }: {
    /** Its figure alone, where a line has no room for a badge's height. */
    bare?: boolean;
    /** The limit it stands beside. */
    group: LimitNotice["group"] | "monthly";
    notices: ShownNotice[];
  } = $props();

  const notice = $derived(
    notices.find((one) => one.group === group && one.times !== null)
  );
</script>

{#if notice}
  <Tip label={notice.parts[0]?.text ?? ""} side="top" tap>
    {#snippet children(props)}
      {#if bare}
        <span {...props} class="font-medium text-accent">{notice.times}</span>
      {:else}
        <Badge {...props} variant="brand">{notice.times}</Badge>
      {/if}
    {/snippet}
  </Tip>
{/if}
