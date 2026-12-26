<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  /**
   * Footer (§1.9): Start, and why Start is held when it is,
   * beside it at the row's start (PRODUCT.md: a control that can't act is
   * disabled with the reason stated). The form closes from its head's
   * Close; Cancel stands here only while work it can stop runs (a
   * continue's job, a press being sent). How the session starts, beyond
   * where it runs and its model (its lifetime, a start without its
   * instructions), stands on Start's line before it (`settings`).
   */
  import type { Snippet } from "svelte";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import FormFoot from "./FormFoot.svelte";

  const primary = claimPrimary();

  let {
    oncancel,
    onstart,
    startLabel,
    busyLabel = spawnWords.form.starting,
    disabled,
    busy,
    cancellable = false,
    failed,
    held = "",
    settings,
  }: {
    oncancel: () => void;
    onstart: () => void;
    startLabel: string;
    /** What the start button says while its work runs. */
    busyLabel?: string;
    disabled: boolean;
    busy: boolean;
    /** The running work can be cancelled: Cancel stands while it runs. */
    cancellable?: boolean;
    /** The start that just ended failed (the dialog says why): no check. */
    failed: boolean;
    /** Why Start can't go, in words the form says nowhere else; "" when it can. */
    held?: string;
    /** The start's own settings, on Start's line at its start. */
    settings?: Snippet;
  } = $props();
</script>

<FormFoot says={held} saysId="session-start-held" {settings}>
  {#if busy && cancellable}
    <Button onclick={oncancel} variant="neutral">
      {spawnWords.form.cancel}
    </Button>
  {/if}
  <!-- Pending, it takes no press and says so (the kit Button's own
         `pending`, `aria-busy` and idle guard). -->
  <Button
    {primary}
    aria-describedby={held ? "session-start-held" : undefined}
    class="min-w-24"
    data-share="session:new"
    data-share-ttl="8000"
    {disabled}
    {failed}
    id="session-start"
    label={startLabel}
    onclick={onstart}
    pending={busy}
    pendingLabel={busyLabel}
  />
</FormFoot>
