<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  import { waitingWords } from "@cawco/core/words/waiting";
  /**
   * What the session waits on the person for (WaitingList), opened from its
   * chip on the composer's tray row (WaitingChip). It grows out of the
   * composer's pill as a card on its stack (composer-stack.svelte.ts
   * `StackLayer`), the plan's family (PlanPane), in front of what waits on
   * the conversation, which waits in the pill meanwhile; the tray row with
   * its chip rides on its top. The stack's card is its ground; it draws none
   * of its own. Nothing it does moves the transcript (the composer's surface
   * brief, The Composer Layer Rule). It holds nothing (DESIGN.md, The Open
   * Page Rule): a row's press opens what asks it beside the conversation and
   * the list stays, and it goes by its Close, Esc (the stack's) or its chip.
   * Shut, it is kept built in the pill, so opening it builds nothing.
   *
   * One column under its title that scrolls, as tall as what it holds up
   * to all the room the stack has over the pill, or as tall as the person
   * sized it by its top edge (StackCard), never under its title and first
   * row.
   */
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { IconClose } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import RowFault from "../RowFault.svelte";
  import {
    scrollerFloor,
    stackHold,
  } from "../transcript/composer-stack.svelte";
  import type { WaitingRow } from "./rows";
  import WaitingList from "./WaitingList.svelte";

  let {
    rows,
    failure = null,
    again,
    faultOf,
    onopen,
    onclose,
    shown = true,
  }: {
    rows: WaitingRow[];
    /** Why the last read of the list failed; it keeps the rows it had. */
    failure?: string | null;
    /** Reads the list again. */
    again?: () => void;
    /** Why a row's last open did not go. */
    faultOf?: (row: WaitingRow) => string | null;
    onopen: (row: WaitingRow) => void;
    onclose: () => void;
    /** Its parts are up: the card stands whole in front. */
    shown?: boolean;
  } = $props();

  const titleId = $props.id();
  let section = $state<HTMLElement>();
  let scroller = $state<HTMLElement>();

  /** Shuts it, and the focus goes back to its chip on the tray row. */
  function shut(): void {
    const chip = section
      ?.closest('[data-slot="dock"]')
      ?.querySelector<HTMLElement>('[data-slot="waiting-chip"]');
    onclose();
    chip?.focus();
  }

  /** Its card on the composer's stack: the height the person gave it, and its least, told back. */
  const hold = stackHold();
  // Its least: its title and its first row, measured as it or the list changes.
  $effect(() => {
    const [held, node, parts] = [hold, section, scroller];
    if (!(held && node && parts)) {
      return;
    }
    const measure = () => {
      const first = parts.querySelector<HTMLElement>("[data-waiting-row]");
      const keep = first
        ? first.getBoundingClientRect().bottom -
          parts.getBoundingClientRect().top +
          parts.scrollTop
        : parts.scrollHeight;
      held.floor = scrollerFloor(node, parts, keep);
    };
    measure();
    const sizes = frameObserver(measure);
    sizes.observe(node);
    sizes.observe(parts);
    return () => sizes.disconnect();
  });
</script>

<!-- Its parts come up as the stack's card rises (`shown`) and fade as it
     folds, as every card's on the stack do. -->
<section
  data-slot="waiting"
  aria-labelledby={titleId}
  class={[
    "flex stack-held-stack-room flex-col overflow-clip fold-flat transition-fade-slide",
    !shown && "opacity-0 motion-safe:translate-y-2",
  ]}
  style:--stack-h={hold?.height}
  bind:this={section}
>
  <!-- Close stands one step in from the card's top and trailing edges
       alike, the title on its centre line. -->
  <header class="flex flex-none items-center gap-items p-items ps-inset">
    <h2 class="m-0 min-w-0 flex-auto truncate type-label text-tx" id={titleId}>
      {waitingWords.title}
    </h2>
    <BarGlass form="group">
      <BarItem icon={IconClose} label={commonWords.close} onclick={shut} />
    </BarGlass>
  </header>
  <div
    bind:this={scroller}
    class="kit-edge-fade-block min-h-0 flex-auto overflow-y-auto overscroll-contain touch-pan-y fold-room-items"
  >
    <WaitingList {faultOf} {onopen} {rows} />
    {#if failure}
      <RowFault {again} reason={waitingWords.readFailed(failure)} />
    {/if}
  </div>
</section>
