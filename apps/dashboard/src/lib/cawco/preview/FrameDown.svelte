<!--
  Every frame's down state: what a frame that shows a preview origin draws
  over its page when the proxy's own page says a hop didn't answer
  (frame-down.ts, `cawco:down`), the preview pane's, a decision page's, a
  canvas's and a transcript's Preview alike. The kit's empty state on the
  well's ground: the hop's figure, its title and line (core `downState`, the
  names the frame knows put in), its way back, Try again unless the frame
  has another (`primary`, or why it can't start and the way by hand), and
  the machine's own words under Show details.
  The frame places it: over its page, whose own words for the same hop its
  ground covers, or in its page's place.
-->
<script lang="ts">
  import { type DownNames, downState } from "@cawco/core/words/preview-down";
  import { downScene } from "@cawco/preview/down-scene";
  import { type EmptyAct, EmptyState } from "#lib/components/ui/empty/index.js";
  import { appear } from "#lib/platform/arrives.js";
  import { cn } from "#lib/utils.js";
  import FaultDetails from "../fault/FaultDetails.svelte";
  import ShowDetails from "../fault/ShowDetails.svelte";
  import type { Down } from "./frame-down";

  let {
    hop: named,
    names,
    onretry,
    retrying = false,
    retryingLabel,
    primary,
    secondary,
    cant,
    byHand,
    actionSize,
    class: className,
    style,
  }: {
    /**
     * The hop that didn't answer, with the machine's words for it. Whole, so
     * its frame naming none any more, as this leaves, is one value read.
     */
    hop: Down;
    /** What the frame knows of where the page is served, for the words. */
    names?: DownNames;
    /** Try again: the frame loads its page afresh. */
    onretry?: () => void;
    retrying?: boolean;
    /** What Try again says while it asks. */
    retryingLabel?: string;
    /** The frame's own way back in place of Try again (the pane's: a closed preview's session, a gone version's ask). */
    primary?: EmptyAct;
    /** A second way, beside Try again or the frame's own (the preview's session). */
    secondary?: EmptyAct;
    /** Why `primary` can't start. */
    cant?: string;
    /** The way by hand while `primary` can't start. */
    byHand?: EmptyAct;
    /** Its actions at the small size. */
    actionSize?: "sm";
    /** Where the frame places it. */
    class?: string;
    style?: string;
  } = $props();

  /** The hop as its frame last named it. */
  let last: Down | undefined;
  /**
   * The hop it draws: as it is, and, once the page is on its way again, as it
   * was: its frame names none from then on, and this still stands, leaving.
   */
  const hop = $derived.by(() => {
    if (named?.down || !last) {
      last = named;
    }
    return last;
  });
  const said = $derived(downState(hop.down, hop.why, names));
  /** A hop that is away is offline; the rest failed. */
  const kind = $derived(
    hop.down === "machine" || hop.down === "reach" || hop.down === "hub"
      ? "offline"
      : "failed"
  );
  let shown = $state(false);
  const detailsId = $props.id();
</script>

{#snippet details()}
  {#if said.details}
    <ShowDetails controls={detailsId} bind:shown />
  {/if}
  {#if said.details && shown}
    <div class="w-full min-w-0">
      <FaultDetails details={said.details} id={detailsId} />
    </div>
  {/if}
{/snippet}

<div
  data-slot="down"
  data-down={hop.down}
  class={cn("min-w-0 overflow-auto ground-here fold-room-0", className)}
  role="alert"
  {style}
  transition:appear|global
>
  {#if onretry && !primary && cant === undefined}
    <EmptyState
      pad="pane"
      {actionSize}
      {kind}
      line={said.line}
      more={details}
      retry={onretry}
      reads={false}
      {retrying}
      {retryingLabel}
      scene={downScene(hop.down)}
      {secondary}
      title={said.title}
    />
  {:else}
    <EmptyState
      pad="pane"
      {actionSize}
      {byHand}
      {cant}
      kind="failed"
      line={said.line}
      more={details}
      {primary}
      scene={downScene(hop.down)}
      {secondary}
      title={said.title}
    />
  {/if}
</div>
