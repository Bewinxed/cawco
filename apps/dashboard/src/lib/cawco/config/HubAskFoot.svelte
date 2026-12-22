<script lang="ts">
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";

  /**
   * A write popover's foot: why the hub refused the ask, when it did, over
   * the submit, which runs while the ask is under way (`pending`) and is
   * disabled, saying why as its title, while the hub cannot take a write
   * (`down`) or the form is not ready.
   */

  const primary = claimPrimary();

  let {
    failed,
    down,
    ready,
    pending,
    label,
    pendingLabel,
  }: {
    failed: string | null;
    down: string | null;
    ready: boolean;
    pending: boolean;
    label: string;
    pendingLabel: string;
  } = $props();
</script>

{#if failed}
  <Unfold
    ><p
      data-slot="refused"
      class="type-meta wrap-anywhere text-danger"
      role="alert"
    >
      {failed}
    </p></Unfold
  >
{/if}
<Button
  {primary}
  class="self-end"
  disabled={down !== null || !ready}
  failed={failed !== null}
  {label}
  {pending}
  {pendingLabel}
  title={down ?? undefined}
  type="submit"
/>
