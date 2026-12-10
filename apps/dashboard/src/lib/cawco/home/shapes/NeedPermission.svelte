<script lang="ts">
  /**
   * A permission on Home, under its card's headline (what the call will
   * do, in the session's own words): the command itself, whole, in the
   * kit's code well across the card, its lines wrapping where they run
   * past it, so what he approves is what he reads; then Deny and Approve
   * at opposite ends (ui/act-row ActRow). Who asks, what happens to what, and the
   * command, all open (DESIGN.md, Permissions).
   */
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconClose, IconTick } from "#lib/icons.js";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";

  let {
    need,
    onsettled,
  }: {
    need: Extract<ShapeNeed, { kind: "permission" }>;
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  const command = $derived(need.request.presentation.command?.trim());
</script>

{#if command}
  <pre
    class={wellVariants({
      look: "code",
      class: "whitespace-pre-wrap wrap-anywhere",
    })}
    data-slot="command"><code>{command}</code></pre>
{/if}
<ActRow>
  {#snippet back()}
    <Button
      aria-label="Deny: {need.want}"
      icon={IconClose}
      label="Deny"
      onclick={() => onsettled("deny")}
      size="sm"
      variant="neutral"
    />
  {/snippet}
  {#snippet on()}
    <Button
      aria-label="Approve: {need.want}"
      icon={IconTick}
      label="Approve"
      onclick={() => onsettled("approve")}
      size="sm"
      variant="neutral"
    />
  {/snippet}
</ActRow>
