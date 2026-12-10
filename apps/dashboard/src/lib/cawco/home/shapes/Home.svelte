<script lang="ts">
  /**
   * Home, one screen at every width (tsk-652, the owner's pick of
   * 2026-12-06): on a desk the Board (HomeBoard), every category side by
   * side with what needs him leading; past the app's narrow line (a phone,
   * a window under 900px, a tablet held upright: `NARROW_QUERY`, the line
   * the Shell lays itself out by) the Tabs (HomeTabs), one category at a
   * time under a segmented control, what needs him first. Both draw every
   * thing waiting as its own kind's card (NeedCard), decided where it
   * stands.
   */
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  import type { Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { NARROW_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import HomeBoard from "./HomeBoard.svelte";
  import HomeTabs from "./HomeTabs.svelte";
  import type { ShapeFleet, ShapeVerdict } from "./home-shape";

  let {
    fleet,
    drawing,
    onanswer,
    onstart,
  }: {
    fleet: ShapeFleet;
    /** A preview's direction, drawn live (the graph's stage page, DirectionStage). */
    drawing: Snippet<[ParkedPick, ParkedDirection]>;
    /** A thing waiting was decided where it stands on Home. */
    onanswer: (key: string, verdict: ShapeVerdict) => void;
    /** Start session, on a phone's foot. */
    onstart: () => void;
  } = $props();

  const narrow = new MediaQuery(NARROW_QUERY);
</script>

{#if narrow.current}
  <HomeTabs {drawing} {fleet} {onanswer} {onstart} />
{:else}
  <HomeBoard {drawing} {fleet} {onanswer} />
{/if}
