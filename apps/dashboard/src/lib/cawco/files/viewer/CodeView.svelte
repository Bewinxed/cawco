<script lang="ts">
  /**
   * A text file's lines, numbered and highlighted by its language, on the
   * house code theme (diff-theme.svelte.ts `houseFile`), long lines wrapped
   * so it never scrolls sideways. Only the lines near the view are drawn. A
   * file past what is read of one (core file-text.ts `TEXT_MOST`) says how
   * much of it this is, over its last line.
   */
  import { fileViewerWords } from "@cawco/core/words/file-viewer";
  import { untrack } from "svelte";
  import {
    fileName,
    isPlainWords,
    languageOf,
  } from "#lib/components/features/diff-language.js";
  import { houseFile } from "#lib/components/features/diff-theme.svelte.js";
  import ZoomedText from "./ZoomedText.svelte";

  let {
    path,
    text,
    cut,
  }: {
    path: string;
    text: string;
    /** The file holds more than `text`. */
    cut: boolean;
  } = $props();

  let headRoom = $state<HTMLElement>();
  const lines = $derived(text.split("\n").length);

  const draw = (box: HTMLElement) => {
    const view = houseFile(
      box,
      { bottom: 0, top: untrack(() => headRoom?.offsetHeight ?? 0) },
      isPlainWords(path)
    );
    view.setup(box);
    view.setItems([
      {
        id: path,
        type: "file",
        file: { name: fileName(path), contents: text, lang: languageOf(path) },
      },
    ]);
    return () => view.cleanUp();
  };
</script>

<div class="relative flex min-h-0 flex-1 flex-col">
  <div
    aria-hidden="true"
    class="pointer-events-none invisible absolute inset-x-0 top-0 h-side-room"
    bind:this={headRoom}
  ></div>
  {#key text}
    <ZoomedText>
      <section
        aria-label={fileName(path)}
        class="min-h-0 flex-1 overflow-y-auto fold-room-0 focus-inset head-fade-scroller code-here"
        data-slot="code-view"
        {@attach draw}
      ></section>
    </ZoomedText>
  {/key}
  {#if cut}
    <p
      class="m-0 flex-none border-t border-ui px-inset py-items type-meta text-tx-2"
      data-slot="text-cut"
    >
      {fileViewerWords.textCut(lines)}
    </p>
  {/if}
</div>
