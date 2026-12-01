<script lang="ts">
  /**
   * The Controls face's foot while Tune holds it: the widths a change
   * covers, every change not yet kept on any element (it stays in sight
   * whichever element is chosen), Reset all, and one Keep that keeps them
   * all. Under it, what the last keep or ask did.
   */
  import type { TuneCovers } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { Button } from "#lib/components/ui/button/index.js";
  import {
    IconMonitorLinear,
    IconReset,
    IconWarningTriangle,
  } from "#lib/icons.js";
  import type { TuneStatus } from "./tune-session.svelte";

  let {
    covers,
    pending,
    writable,
    keeping,
    status,
    onresetall,
    onkeep,
  }: {
    covers: TuneCovers | null;
    /** Changes not yet kept, on every element. */
    pending: number;
    /** How many of them their scopes can write. */
    writable: number;
    keeping: boolean;
    status: TuneStatus | null;
    onresetall: () => void;
    onkeep: () => void;
  } = $props();

  const fault = $derived(
    status !== null && status.kind !== "kept" && status.kind !== "asked"
  );
</script>

<footer
  class="flex min-w-0 flex-wrap items-center justify-between gap-x-space-3 gap-y-space-2 border-t border-border-hairline pt-space-3"
  data-slot="tune-foot"
>
  <div class="flex min-w-0 flex-col">
    {#if pending > 0}
      <p class="m-0 type-label text-ink-strong num">
        {tuneFaceWords.changes(pending)}
      </p>
    {/if}
    {#if covers}
      <p
        class="mark-line m-0 flex min-w-0 items-center gap-space-1 type-meta text-ink-muted"
      >
        <IconMonitorLinear class="size-icon-sm flex-none" data-box />
        <span class="num">{tuneFaceWords.covers(covers.from, covers.to)}</span>
      </p>
    {/if}
  </div>
  <div class="flex flex-none items-center gap-space-2">
    {#if pending > 0}
      <Button
        icon={IconReset}
        label={tuneFaceWords.resetAll}
        onclick={onresetall}
        size="sm"
        variant="ghost"
      />
    {/if}
    <Button
      disabled={writable === 0}
      label={writable > 1
        ? tuneFaceWords.keepCount(writable)
        : tuneFaceWords.keep}
      onclick={onkeep}
      pending={keeping}
      pendingLabel={tuneFaceWords.keeping}
      size="sm"
    />
  </div>
  {#if status}
    <p
      class={[
        "mark-line m-0 flex min-w-0 basis-full items-start gap-space-1 type-meta text-pretty",
        fault ? "text-status-attn-ink" : "text-ink-muted",
      ]}
      role="status"
    >
      {#if fault}
        <IconWarningTriangle class="size-icon-sm flex-none" data-box />
      {/if}
      <span class="min-w-0 wrap-anywhere">{status.words}</span>
    </p>
  {/if}
</footer>
