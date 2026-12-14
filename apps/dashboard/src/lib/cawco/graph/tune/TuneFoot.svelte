<script lang="ts">
  /**
   * Sticky inspector footer while Tune holds pending edits or status:
   * compact change count and covered width band on the left, quiet Reset all
   * and primary Keep action on the right. Absent when clean.
   */
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { slide } from "svelte/transition";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconMonitor, IconReset, IconWarningTriangle } from "#lib/icons.js";
  import { dur, easeOut } from "#lib/platform/motion/curves.svelte.js";
  import type { TuneStatus, TuneWidths } from "./tune-session.svelte";

  const primary = claimPrimary();

  let {
    widths,
    pending,
    writable,
    keeping,
    status,
    onresetall,
    onkeep,
    asking = null,
  }: {
    /** The widths the change covers, and a wider class that wins inside them. */
    widths: TuneWidths | null;
    /** Changes not yet kept, on every element. */
    pending: number;
    /** How many of them their scopes can write. */
    writable: number;
    keeping: boolean;
    status: TuneStatus | null;
    onresetall: () => void;
    onkeep: () => void;
    /** Changes waiting for the agent under a press of their own, beside Keep (tune-offers.ts, the `own` look); none where Keep hands them over too. */
    asking?: { count: number; onsend: () => void } | null;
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
        {#if widths}
          <p
            class="mark-line m-0 flex min-w-0 items-center gap-space-1 type-meta text-tx-3"
          >
            <IconMonitor class="size-icon-16 flex-none" data-box />
            <span class="truncate num"
              >{tuneFaceWords.covers(
                widths.covers.from,
                widths.covers.to
              )}</span
            >
          </p>
          {#if widths.beaten}
            <p
              class="mark-line m-0 flex min-w-0 items-start gap-space-1 type-meta text-tx-3 text-pretty"
            >
              <IconWarningTriangle class="size-icon-16 flex-none" data-box />
              <span class="min-w-0 num"
                >{tuneFaceWords.beaten(
                  widths.beaten.by,
                  widths.beaten.from
                )}</span
              >
            </p>
          {/if}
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
        {#if asking && asking.count > 0}
          <Button
            label={tuneFaceWords.agent.send(asking.count)}
            onclick={asking.onsend}
            size="sm"
            variant="neutral"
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
          {primary}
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
