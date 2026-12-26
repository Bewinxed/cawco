<script lang="ts">
  /**
   * What a part that is one list or one strip shows where it stood when it
   * stops on a render error (FaultBoundary): one row on the house
   * row grid (DESIGN.md, The Row Grid Rule): Caw's still in the lead column, the
   * words, and at the trailing edge the action that leads, an outline, with
   * Show details stepped back beside it in a quiet ghost. The rest of its
   * surface keeps working, and its view's coral stays that view's (DESIGN.md,
   * The Coral Is Where You Act Rule).
   *
   * `strip`: it stands in a pane's tab row, at the row's height: a smaller
   * Caw, its actions beside its words rather than a strip's width away, and
   * Show details opens over the pane so the pane never moves. On the shelf the
   * muted ink holds 4.40:1, so its ghost keeps the strong ink.
   */
  import { regionFaultWords } from "@cawco/core/words/region-fault";
  import { untrack } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import type { FaultCaw } from "./caw";
  import FaultDetails from "./FaultDetails.svelte";
  import ShowDetails from "./ShowDetails.svelte";

  let {
    what,
    again = false,
    details,
    open = false,
    strip = false,
    caw,
    onretry,
    onreload,
  }: {
    /** The part, as a sentence names it: "this comment", "these tabs". */
    what: string;
    again?: boolean;
    /** The error word for word, under Show details. */
    details: string;
    /** Show details starts open. */
    open?: boolean;
    strip?: boolean;
    /** Caw as the bundle draws him (fault/caw.ts): his head beside the words. */
    caw: FaultCaw;
    onretry: () => void;
    onreload: () => void;
  } = $props();

  // `open` only says how it starts.
  let shown = $state(untrack(() => open));
  const detailsId = $props.id();
</script>

<div
  data-slot="line-fault"
  data-strip={strip || undefined}
  role="alert"
  class="relative min-w-0 motion-safe:animate-fade-in"
>
  <div
    class="flex min-w-0 items-center gap-items py-items data-strip:py-0"
    data-strip={strip || undefined}
  >
    <span class="flex-none">
      {@render caw({ again, size: strip ? 24 : 28, head: true })}
    </span>
    <div
      data-strip={strip || undefined}
      class="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-items gap-y-inside data-strip:justify-start"
    >
      <p
        data-strip={strip || undefined}
        class="m-0 min-w-0 flex-auto text-pretty text-tx type-label data-strip:flex-initial"
      >
        {again
          ? regionFaultWords.stillCantShow(what)
          : regionFaultWords.couldntShow(what)}
      </p>
      <span
        data-strip={strip || undefined}
        class="ms-auto flex flex-none items-center gap-inside data-strip:ms-0"
      >
        <ShowDetails controls={detailsId} quiet={!strip} size="xs" bind:shown />
        {#if again}
          <Button
            data-lead
            label={regionFaultWords.reloadPage}
            onclick={onreload}
            size="xs"
            variant="neutral"
          />
        {:else}
          <TryAgain
            said={details}
            data-lead
            onclick={onretry}
            size="xs"
            variant="neutral"
          />
        {/if}
      </span>
    </div>
  </div>
  {#if shown}
    <div
      data-strip={strip || undefined}
      class="pb-items data-strip:absolute data-strip:start-0 data-strip:top-full data-strip:z-1 data-strip:w-full data-strip:max-w-measure data-strip:pt-inside"
    >
      <FaultDetails {details} floating={strip} id={detailsId} />
    </div>
  {/if}
</div>
