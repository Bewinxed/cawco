<script lang="ts">
  /**
   * Sticky inspector footer while Tune holds pending edits or status:
   * compact change count and covered width band on the left, quiet Reset all
   * and primary Keep action on the right. Absent when clean.
   */
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconMonitor, IconReset, IconWarningTriangle } from "#lib/icons.js";
  import Coded from "../../Coded.svelte";
  import type { TuneStatus, TuneWidths } from "./tune-session.svelte";

  const primary = claimPrimary();

  let {
    widths,
    pending,
    writable,
    keeping,
    status,
    lost,
    onresetall,
    onkeep,
  }: {
    /** The widths the change covers, and a wider class that wins inside them. */
    widths: TuneWidths | null;
    /** Changes not yet kept, on every element. */
    pending: number;
    /** How many of them their scopes can write. */
    writable: number;
    keeping: boolean;
    status: TuneStatus | null;
    /** What a keep before the last press lost, found since. */
    lost: TuneStatus | null;
    onresetall: () => void;
    onkeep: () => void;
  } = $props();

  /** The statuses that say a change isn't on the page, or can't be told. */
  const FAULTS: ReadonlySet<TuneStatus["kind"]> = new Set([
    "failed",
    "missed",
    "unseen",
  ]);
  const waiting = $derived(pending > 0 || keeping);
  const said = $derived([lost, status].filter((one) => one !== null));
</script>

{#if waiting || said.length > 0}
  <Unfold
    ><footer
      class="@container/foot flex min-w-0 flex-wrap items-center justify-between gap-x-items gap-y-items border-t border-ui pt-items pb-inside"
      data-slot="tune-foot"
    >
      {#if waiting}
        <div class="flex min-w-0 flex-col">
          <p class="m-0 type-label font-medium text-tx num">
            {tuneFaceWords.changes(pending)}
          </p>
          {#if widths}
            <p
              class="mark-line m-0 flex min-w-0 items-center mark-inside type-meta text-tx-3"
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
                class="mark-line m-0 flex min-w-0 items-start mark-inside type-meta text-tx-3 text-pretty"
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
        <div class="flex flex-none items-center gap-inside">
          <!-- Its glyph and its words, as the Controls face draws it; on a face too narrow for them the glyph alone, named by its tooltip. -->
          <Tip label={tuneFaceWords.resetAll}>
            {#snippet children(tip)}
              <Button
                {...tip}
                aria-label={tuneFaceWords.resetAll}
                onclick={onresetall}
                size="sm"
                variant="ghost"
              >
                <IconReset />
                <span class="hidden @min-[18rem]/foot:block"
                  >{tuneFaceWords.resetAll}</span
                >
              </Button>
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
            {primary}
          />
        </div>
      {/if}
      {#each said as one (one)}
        {const fault = $derived(FAULTS.has(one.kind))}
        <p
          class={[
            "mark-line m-0 flex min-w-0 basis-full items-start mark-inside type-meta text-pretty",
            fault ? "text-caution" : "text-tx-2",
          ]}
          role="status"
        >
          {#if fault}
            <IconWarningTriangle class="size-icon-16 flex-none" data-box />
          {/if}
          <span class="min-w-0 wrap-anywhere"><Coded text={one.words} /></span>
        </p>
      {/each}
    </footer></Unfold
  >
{/if}
