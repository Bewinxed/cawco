<script lang="ts">
  /**
   * Sticky inspector footer while Tune holds pending edits or status:
   * compact change count and covered width band on the left, quiet Reset all
   * and primary Keep action on the right. Absent when clean.
   */
  import type { TuneCovers } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { slide } from "svelte/transition";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconMonitor, IconReset, IconWarningTriangle } from "#lib/icons.js";
  import { dur, easeOut } from "#lib/platform/motion/curves.svelte.js";
  import type { TuneStatus } from "./tune-session.svelte";

  const primary = claimPrimary();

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

  const waiting = $derived(pending > 0 || keeping);
  const fault = $derived(
    status !== null && status.kind !== "kept" && status.kind !== "asked"
  );
</script>

{#if waiting || status}
  <footer
    class="flex min-w-0 flex-wrap items-center justify-between gap-x-space-2 gap-y-space-2 border-t border-ui pt-space-3"
    data-slot="tune-foot"
    transition:slide={{ duration: dur("--duration-slow"), easing: easeOut }}
  >
    {#if waiting}
      <div class="flex min-w-0 flex-col">
        <p class="m-0 type-label font-medium text-tx num">
          {tuneFaceWords.changes(pending)}
        </p>
        {#if covers}
          <p
            class="mark-line m-0 flex min-w-0 items-center gap-space-1 type-meta text-tx-3"
          >
            <IconMonitor class="size-icon-16 flex-none" data-box />
            <span class="truncate num"
              >{tuneFaceWords.covers(covers.from, covers.to)}</span
            >
          </p>
        {/if}
      </div>
      <div class="flex flex-none items-center gap-space-1">
        <Tip label={tuneFaceWords.resetAll}>
          {#snippet children(tip)}
            <Button
              {...tip}
              aria-label={tuneFaceWords.resetAll}
              icon={IconReset}
              onclick={onresetall}
              size="icon-sm"
              variant="ghost"
            />
          {/snippet}
        </Tip>
        <Button
          disabled={writable === 0}
          label={writable > 1
            ? tuneFaceWords.keepCount(writable)
            : tuneFaceWords.keep}
          onclick={onkeep}
          pending={keeping}
          pendingLabel={tuneFaceWords.keeping}
          size="sm"
          seat={primary}
        />
      </div>
    {/if}
    {#if status}
      <p
        class={[
          "mark-line m-0 flex min-w-0 basis-full items-start gap-space-1 type-meta text-pretty",
          fault ? "text-caution" : "text-tx-2",
        ]}
        role="status"
      >
        {#if fault}
          <IconWarningTriangle class="size-icon-16 flex-none" data-box />
        {/if}
        <span class="min-w-0 wrap-anywhere">{status.words}</span>
      </p>
    {/if}
  </footer>
{/if}
