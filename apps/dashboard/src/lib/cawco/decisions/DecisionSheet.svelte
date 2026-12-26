<script lang="ts">
  /**
   * A decision page on a phone: the sheet a reply's link opens it in
   * (SideSheet holding the artifact's pane), over the project (the owner's
   * pick, decision page `decision-pages-on-phone`, card `phone-open`). The
   * list stays under it as it was; closing it, or Back, returns there. The
   * address names the page (`page=`), so a link, a reload and a push open it
   * the same way.
   */
  import type { DecisionPageSummary } from "@cawco/core/decisions";
  import { sideWords } from "@cawco/core/words/side";
  import SideSheet from "#lib/cawco/side/SideSheet.svelte";
  import { moveInto } from "#lib/platform/move-node.js";
  import DecisionSheetPane from "./DecisionSheetPane.svelte";

  let {
    projectId,
    page,
    card,
    pages,
    onclose,
    onopenpage,
  }: {
    projectId: string;
    /** The page the address names; null: the sheet closes. */
    page: string | null;
    /** The card it opens scrolled to. */
    card: string | null;
    /** The project's pages; null while they are first read. */
    pages: DecisionPageSummary[] | null;
    onclose: () => void;
    /** Another of the project's pages, pressed from this one. */
    onopenpage: (name: string) => void;
  } = $props();

  /** The page the sheet holds: kept while it slides down. */
  let held = $state<string | null>(null);
  $effect.pre(() => {
    if (page !== null) {
      held = page;
    }
  });
  let pane = $state<ReturnType<typeof DecisionSheetPane>>();

  /** The screen, which the sheet is measured against: a conversation's pane stands where no composer does here. */
  let screen = $state<HTMLDivElement>();
  /** On the page itself, out from under the view's swap, whose transform would hold a fixed box. */
  function onPage(node: HTMLElement): () => void {
    moveInto(document.body, node);
    return () => node.remove();
  }
</script>

<div hidden>
  <div
    aria-hidden="true"
    class="pointer-events-none invisible fixed inset-0"
    bind:this={screen}
    {@attach onPage}
  ></div>
</div>
{#if held !== null && screen}
  <SideSheet
    away={false}
    content={screen}
    instanceId="decisions:{projectId}"
    onclosed={() => {
      held = null;
    }}
    onkeyescape={(event) => {
      pane?.parentEscape(event);
      if (!(event.defaultPrevented || pane?.holdsEscape())) {
        onclose();
      }
    }}
    open={page !== null}
    whole
  >
    <section
      aria-label={sideWords.preview}
      class="flex min-h-0 flex-1 flex-col"
      data-slot="decision-sheet"
    >
      {#key held}
        <DecisionSheetPane
          bind:this={pane}
          {card}
          name={held}
          {onclose}
          {onopenpage}
          {pages}
          {projectId}
        />
      {/key}
    </section>
  </SideSheet>
{/if}
