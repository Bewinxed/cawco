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
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";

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

<!-- One row on a desk: the start's settings, then why Start is held, then
     Start, all on Start's midline. Under a phone's width the settings keep
     the first line and the reason with Start take the next. Its foot is its
     surface's own inset, never one of its own beside it. -->
<div
  class="flex flex-none flex-wrap items-center gap-space-2 pt-space-3 desk:pt-space-1 hit-gap-x-space-2 coarse:gap-y-space-4"
  data-ns-footer
  data-vaul-no-drag
>
  {@render settings?.()}
  <div
    data-slot="start-line"
    class="flex min-w-0 flex-1 items-center justify-end gap-space-2 max-phone:basis-full"
  >
    <!-- Stands whether or not it says anything, so the row never shifts as
         a reason comes and goes; the words change through MorphText (The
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
  </div>
</div>
