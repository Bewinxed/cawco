<script lang="ts">
  /**
   * The foot of a decision page's sheet on a phone (PreviewPane, the sheet a
   * reply opens and a row of the Decisions view alike): it stands only while
   * the page has an act to do (words.ts `pageAct`). The page is read on
   * arrival and whenever the hub says its pages or tasks moved. A project's
   * page that is no decision page has none. On a desk the Decisions tab's
   * own page holds the act, and nothing stands here.
   */
  import type { DecisionPageRead } from "@cawco/core/decisions";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { tickersStore } from "#lib/cawco/stores/tickers.svelte.js";
  import { SHEET_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { reveal } from "#lib/platform/arrives.js";
  import { newestRead } from "#lib/platform/newest-read.js";
  import DecisionAct from "./DecisionAct.svelte";
  import { readDecision } from "./decisions-api";
  import { pageAct } from "./words";

  let { projectId, name }: { projectId: string; name: string } = $props();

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

{#if phone.current && read && pageAct(name, read)}
  <div
    class="flex flex-none flex-col gap-items px-inset py-items fold-room-safe-inset"
    data-safe-bottom
    data-slot="decision-foot"
    in:reveal
  >
    {#if refusal}
      <p class="type-meta m-0 text-danger" data-slot="feedback" role="alert">
        {refusal}
      </p>
    {/if}
    <div class="flex justify-end">
      <DecisionAct
        artifactId={read.artifactId}
        {name}
        onacted={load}
        {projectId}
        bind:refusal
        shown={read}
      />
    </div>
  </div>
{/if}
