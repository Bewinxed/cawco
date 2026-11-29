<script lang="ts">
  /**
   * A text file's lines, numbered and highlighted by its language, on the
   * house code theme (diff-theme.svelte.ts `houseFile`, @pierre/diffs),
   * long lines wrapped so it never scrolls sideways. Until the highlighter
   * has drawn it stands a skeleton; one that fails to draw shows the words
   * as they are.
   */
  import { isHighlighterLoaded } from "@pierre/diffs";
  import {
    fileName,
    languageOf,
  } from "#lib/components/features/diff-language.js";
  import { houseFile } from "#lib/components/features/diff-theme.svelte.js";
  import { Skeleton } from "#lib/components/ui/skeleton/index.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { reveal } from "#lib/platform/motion/curves.svelte.js";

  let { path, text }: { path: string; text: string } = $props();

  let drawn = $state(isHighlighterLoaded());
  let plain = $state(false);

  const draw = (box: HTMLElement) => {
    const file = houseFile({ disableFileHeader: true });
    const sizes = frameObserver(() => {
      if (box.offsetHeight > 0) {
        drawn = true;
        sizes.disconnect();
      }
    });
    try {
      file.render({
        file: {
          name: fileName(path),
          contents: text,
          lang: languageOf(path),
        },
        containerWrapper: box,
      });
      sizes.observe(box);
    } catch {
      plain = true;
    }
    return () => {
      sizes.disconnect();
      file.cleanUp();
    };
  };
</script>

<div
  class="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-(--side-room) scroll-timeline-transcript-head"
  data-slot="code-view"
>
  {#if plain}
    <pre
      class="m-0 p-space-4 font-mono liga-none text-sm wrap-anywhere whitespace-pre-wrap text-tx"
      in:reveal>{text}</pre>
  {:else}
    {#if !drawn}
      <div class="flex flex-col gap-space-2 p-space-4">
        <Skeleton class="w-2/3" line="body" />
        <Skeleton class="w-1/2" line="body" />
      </div>
    {/if}
    <div class={[!drawn && "invisible"]} {@attach draw}></div>
  {/if}
</div>
