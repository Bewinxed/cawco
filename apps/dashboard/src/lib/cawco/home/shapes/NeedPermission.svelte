<script lang="ts">
  /**
   * A permission on Home: what the call will do, in the session's own
   * words, then the command itself in the kit's code well on one line, cut
   * with an ellipsis, as the composer's card stands it until opened (its
   * whole text the well's tooltip), then Deny and Approve at
   * opposite ends (NeedActs). Who asks, what happens to what, and the
   * command, all open (DESIGN.md, Permissions).
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconClose, IconTick } from "#lib/icons.js";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";
  import NeedActs from "./NeedActs.svelte";

  let {
    need,
    onsettled,
  }: {
    need: Extract<ShapeNeed, { kind: "permission" }>;
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  const command = $derived(need.request.presentation.command?.trim());
</script>

<p class="m-0 line-clamp-2 type-body text-tx text-pretty">{need.want}</p>
{#if command}
  <div
    class={wellVariants({ look: "code", class: "py-space-2" })}
    data-slot="command"
    title={command}
  >
    <code class="block truncate type-code text-tx-2"
      >{command.split("\n")[0]}</code
    >
  </div>
{/if}
<NeedActs>
  {#snippet back()}
    <Button
      aria-label="Deny {need.title}"
      icon={IconClose}
      label="Deny"
      onclick={() => onsettled("deny")}
      size="sm"
      variant="neutral"
    />
  {/snippet}
  {#snippet on()}
    <Button
      aria-label="Approve {need.title}"
      icon={IconTick}
      label="Approve"
      onclick={() => onsettled("approve")}
      size="sm"
      variant="neutral"
    />
  {/snippet}
</NeedActs>
