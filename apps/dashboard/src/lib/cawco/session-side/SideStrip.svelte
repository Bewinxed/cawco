<script lang="ts">
  /**
   * The session's pane put away on a desk (the owner's pick, 2026-12-10:
   * "A thin strip of glyphs with counts"): a column the width of one glyph
   * and its figure, each kind the session has standing as its glyph over
   * how many it holds, so a new file, a finished step or a delegate's
   * report still shows while the pane is away. A press opens the pane on
   * that kind.
   */
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import KindGlyph from "./KindGlyph.svelte";
  import {
    figureOf,
    kindsHeld,
    type SessionSideData,
    type SideKind,
  } from "./side-data";
  import { SIDE_NAME } from "./side-glyphs";

  let {
    data,
    onopen,
  }: {
    data: SessionSideData;
    onopen: (kind: SideKind) => void;
  } = $props();
</script>

<nav
  aria-label={words.label}
  class="flex flex-col gap-space-1 px-space-1 py-space-2"
>
  {#each kindsHeld(data) as kind (kind)}
    {@const figure = figureOf(data, kind)}
    <button
      aria-label={figure ? `${SIDE_NAME[kind]}, ${figure}` : SIDE_NAME[kind]}
      class="flex w-full flex-col items-center gap-space-1 rounded-sm py-space-2 control control-quiet focus-inset"
      onclick={() => onopen(kind)}
      title={SIDE_NAME[kind]}
      type="button"
    >
      <KindGlyph {data} {kind} size="20" />
      {#if figure}
        <span class="type-meta num text-tx-2">{figure}</span>
      {/if}
    </button>
  {/each}
</nav>
