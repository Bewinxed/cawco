<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  /**
   * Footer (§1.9): Start, and why Start is held when it is,
   * beside it at the row's start (PRODUCT.md: a control that can't act is
   * disabled with the reason stated). The form closes from its head's
   * Close; Cancel stands here only while work it can stop runs (a
   * continue's job, a press being sent). Lifetime lives in the composer's
   * chips.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";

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
  } = $props();
</script>

<div
  class="flex flex-none items-center justify-end gap-space-2 px-space-1 pt-space-3 pb-space-1"
  data-ns-footer
>
  <!-- Stands whether or not it says anything, so the row never shifts as a
       reason comes and goes; the words change through MorphText (The
       Steady Swap Rule). -->
  <p
    id="session-start-held"
    data-slot="start-held"
    aria-live="polite"
    class="type-meta m-0 min-w-0 flex-1 text-pretty text-tx-2"
  >
    <MorphText text={held} wrap />
  </p>
  {#if busy && cancellable}
    <Button onclick={oncancel} variant="neutral">
      {spawnWords.form.cancel}
    </Button>
  {/if}
  <!-- Pending, it takes no press and says so (the kit Button's own
       `pending`, `aria-busy` and idle guard). -->
  <Button
    variant="primary"
    aria-describedby={held ? "session-start-held" : undefined}
    class="min-w-(--min-w)"
    style="--min-w: calc(var(--spacing) * 24)"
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
</div>
