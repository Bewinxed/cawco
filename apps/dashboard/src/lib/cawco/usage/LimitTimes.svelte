<script lang="ts">
  /**
   * How much more than usual a limit takes while an offer runs, "2x", after
   * the limit's name and in its type. The offer in its provider's words, its
   * end among them, is its tip; the same words stand once over the accounts
   * (Notices.svelte).
   */
  import type { LimitNotice } from "@cawco/core/usage/types";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import type { ShownNotice } from "./offers";

  let {
    group,
    notices,
  }: {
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
      <span {...props}>{notice.times}</span>
    {/snippet}
  </Tip>
{/if}
