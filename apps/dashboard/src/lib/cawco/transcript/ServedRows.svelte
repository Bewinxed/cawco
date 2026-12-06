<script lang="ts">
  /**
   * The server's first screen of a transcript's rows, as a root of its own
   * (Transcript `servedRows`, ServedRoot): drawn by the server and never
   * built in the browser, which builds its live list under them and draws
   * it in their place once it stands where they do (ListLanding
   * `standsAsServed`).
   *
   * Each row in a box of its own, as virtua's item holds the list's, named
   * by its key, newest first: the rows stand in a reversed column (Transcript's
   * first screen), so each row the page's HTML brings stands above those
   * already drawn, and none moves as the rest arrive. A row the view does not reach is skipped
   * (`content-visibility: auto`) at its last drawn size, else an estimate:
   * the rows stand in a reversed column held to its foot, so a skipped
   * row's estimate moves nothing in view.
   */
  import type { Snippet } from "svelte";
  import type { Row } from "./rows";

  const {
    rows,
    row,
    newestFirst = true,
  }: {
    rows: Row[];
    row: Snippet<[Row]>;
    /** Newest first, for the reversed column a tail's first screen stands in; top to bottom for a reader's place. */
    newestFirst?: boolean;
  } = $props();
</script>

{#each newestFirst ? rows.toReversed() : rows as one (one.key)}
  <div
    class="content-visibility-auto intrinsic-auto-24"
    data-served-row={one.key}
  >
    {@render row(one)}
  </div>
{/each}
