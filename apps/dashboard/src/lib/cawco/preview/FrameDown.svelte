<!--
  Every frame's down state: what a frame that shows a preview origin draws
  over its page when the proxy's own page says a hop didn't answer
  (frame-down.ts, `cawco:down`), the preview pane's, a decision page's, a
  canvas's and a transcript's Preview alike. The kit's empty state on the
  well's ground: the hop's figure, its title and line (core `downState`, the
  names the frame knows put in), its way back, Try again unless the frame
  has another (`primary`, or why it can't start and the way by hand), and
  the machine's own words under Show details.
  The frame places it: over its page, or in its page's place.
-->
<script lang="ts">
  import type { PreviewDown } from "@cawco/core/preview/protocol";
  import { type DownNames, downState } from "@cawco/core/words/preview-down";
  import {
    type EmptyAct,
    EmptyState,
    type FigureScene,
  } from "#lib/components/ui/empty/index.js";
  import { appear } from "#lib/platform/motion/curves.svelte.js";
  import { cn } from "#lib/utils.js";
  import FaultDetails from "../fault/FaultDetails.svelte";
  import ShowDetails from "../fault/ShowDetails.svelte";

  let {
    down,
    why,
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
    down: PreviewDown;
    why: string | null;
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

  const said = $derived(downState(down, why, names));
  /** Each hop's figure: the preview's window, dark, with the hop that failed drawn beside it. */
  const SCENE: Record<PreviewDown, FigureScene> = {
    server: "preview-server",
    workspace: "preview-server",
    machine: "preview-machine",
    reach: "preview-machine",
    hub: "preview-hub",
    closed: "preview-gone",
    gone: "preview-gone",
    error: "page-failed",
    crashed: "page-failed",
  };
  /** A hop that is away is offline; the rest failed. */
  const kind = $derived(
    down === "machine" || down === "reach" || down === "hub"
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
  data-down={down}
  class={cn("min-w-0 overflow-auto fold-room-0 overscroll-contain", className)}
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
      {retrying}
      {retryingLabel}
      scene={SCENE[down]}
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
      scene={SCENE[down]}
      {secondary}
      title={said.title}
    />
  {/if}
</div>
