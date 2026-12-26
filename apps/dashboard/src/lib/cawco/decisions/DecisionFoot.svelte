<script lang="ts">
  /**
   * The foot of a decision page's sheet on a phone (PreviewPane, the sheet a
   * reply opens and a row of the Decisions view alike): it stands only while
   * the page has an act to do (words.ts `pageAct`). Over a page with a foot of
   * its own it stands in that foot, where the page's Send was: the page says
   * "Sent" at the row's start and keeps the Send's room at its end. While
   * something changed waits for that Send, the Send is the one act and stands
   * there itself. Under a page with none, it is a row. The page is read on
   * arrival and whenever the hub says its pages or tasks moved. A project's
   * page that is no decision page has none. On a desk the Decisions tab's
   * own page holds the act, and nothing stands here.
   */
  import type { DecisionPageRead } from "@cawco/core/decisions";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { tickersStore } from "#lib/cawco/stores/tickers.svelte.js";
  import { PANE_FRAME_LEVEL } from "#lib/components/ui/ladder-root/pane-level.js";
  import { SHEET_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { reveal } from "#lib/platform/arrives.js";
  import { newestRead } from "#lib/platform/newest-read.js";
  import PaneLine from "../preview/PaneLine.svelte";
  import DecisionAct from "./DecisionAct.svelte";
  import { readDecision } from "./decisions-api";
  import { pageAct } from "./words";

  let {
    projectId,
    name,
    pageFoot,
    unsent,
  }: {
    projectId: string;
    name: string;
    /** How tall the page's own foot is, px: 0 for a page with none. */
    pageFoot: number;
    /** The page holds picks or notes its last Send didn't carry. */
    unsent: boolean;
  } = $props();

  const phone = new MediaQuery(SHEET_QUERY);
  let read = $state<DecisionPageRead | null>(null);
  let refusal = $state<string | null>(null);
  const reads = newestRead();

  async function load() {
    const newest = reads.next();
    const next = await readDecision(projectId, name).catch(() => null);
    if (newest()) {
      read = next;
    }
  }

  $effect(() => {
    tickersStore.decisionsChangedOf(projectId);
    tickersStore.tasksChangedOf(projectId);
    if (phone.current) {
      untrack(load);
    }
  });
</script>

{#if phone.current && read && !unsent && pageAct(name, read)}
  <div
    class={[
      "flex flex-col items-end gap-items",
      pageFoot > 0
        ? // Where the page's own Send stands, whose room it keeps: one row, "Sent" and the next act.
          "pointer-events-none *:pointer-events-auto absolute inset-x-inset bottom-inset z-1 mb-safe-bottom"
        : // On the page's own ground (the document root's step down, which the pane's frame has as its ground by day and as its step down by night): on the sheet's it read as a bar of its own.
          [
            "flex-none px-inset py-items fold-room-safe-inset ground-here scheme-dark:ground-below",
            PANE_FRAME_LEVEL,
          ],
    ]}
    data-safe-bottom
    data-slot="decision-foot"
    in:reveal
  >
    {#if refusal}
      <div class="w-full"><PaneLine said={{ message: refusal }} /></div>
    {/if}
    <DecisionAct
      artifactId={read.artifactId}
      {name}
      onacted={load}
      {projectId}
      bind:refusal
      shown={read}
    />
  </div>
{/if}
