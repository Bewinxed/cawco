<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  import { waitWords } from "@cawco/core/words/waits";
  /**
   * A diff inline, in a box up to 400px tall, with a button that opens it
   * full size. The library draws nothing until its highlighter has loaded
   * (the first diff of a page waits for it), so the body stands its
   * skeleton at the height the rows will take (the hunks' rows at the
   * library's 20px line, under the cap), the rows drawn unseen under it,
   * and hands its place to them once they have drawn; any difference in
   * height tweens. A diff that fails to draw says why in the box, with a
   * retry.
   */
  import type { FileDiffMetadata } from "@pierre/diffs";
  import { Button } from "#lib/components/ui/button/index.js";
  import pickersDiffBones from "#lib/components/ui/skeleton/bones/pickers-diff.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconAlert, IconMaximize } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { crossIn, crossOut } from "#lib/platform/motion/curves.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import DiffLayoutSwitch from "./DiffLayoutSwitch.svelte";
  import DiffModal from "./DiffModal.svelte";
  import { fileName, languageOf } from "./diff-language";
  import { type DiffStyle, diffLayout } from "./diff-layout.svelte";
  import { diffLibrary } from "./diff-library";

  interface Props {
    /** How tall the rows stand before they scroll, as a CSS length; the transcript's cap when not given. */
    cap?: string;
    fileDiff?: FileDiffMetadata;
    filePath: string;
    newContent: string;
    oldContent: string;
  }

  let {
    filePath,
    oldContent,
    newContent,
    fileDiff,
    cap = "calc(var(--spacing) * 100)",
  }: Props = $props();
  const { houseDiff, isHighlighterLoaded, parseDiffFromFile } =
    await diffLibrary();
  let showModal = $state(false);
  /**
   * The rows are in the box. With the highlighter loaded (every diff after
   * the page's first) the library draws as it is asked, so there is nothing
   * to stand in for.
   */
  let drawn = $state(isHighlighterLoaded());
  let failure = $state<string | null>(null);
  /** Bumped by Retry: the box is drawn again from scratch. */
  let attempt = $state(0);

  /** The library's row height, the collapsed-context bar between hunks, the box's cap. */
  const ROW = 20;
  const BAR = 32;
  // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
  const CAP = 400;

  const files = $derived.by(() => {
    const lang = languageOf(filePath);
    const name = fileName(filePath);
    return {
      oldFile: { name, contents: oldContent, lang },
      newFile: { name, contents: newContent, lang },
    };
  });

  /** The height the drawn rows will take, in the layout they draw in. */
  const expected = $derived.by(() => {
    const { hunks } =
      fileDiff ?? parseDiffFromFile(files.oldFile, files.newFile);
    const split = diffLayout.style === "split";
    const rows = hunks.reduce(
      (sum, hunk) =>
        sum + (split ? hunk.splitLineCount : hunk.unifiedLineCount),
      0
    );
    return Math.min(CAP, rows * ROW + hunks.length * BAR);
  });

  /**
   * Draws the diff into the box in the person's layout (unified until they
   * choose split in its head); `drawn` once it has a height.
   */
  const draw = (_attempt: number, style: DiffStyle) => (box: HTMLElement) => {
    const diff = houseDiff(box, {
      diffStyle: style,
      disableFileHeader: true,
    });
    // In the next frame (frameObserver): drawn, the box stops holding its
    // expected height.
    const sizes = frameObserver(() => {
      if (box.offsetHeight > 0) {
        drawn = true;
        sizes.disconnect();
      }
    });
    try {
      diff.render({
        ...(fileDiff ? { fileDiff } : files),
        containerWrapper: box,
      });
      sizes.observe(box);
    } catch (caught) {
      failure = failureWords(caught);
    }
    return () => {
      sizes.disconnect();
      diff.cleanUp();
    };
  };

  function retry() {
    failure = null;
    drawn = false;
    attempt += 1;
  }
</script>

<div class="flex min-w-0 flex-col gap-space-2" data-slot="diff">
  <!-- The diff's head, on the surface the diff stands on, as the full
       view's stands on its dialog (DiffModal): its path in the code role,
       then the layout's switch, the kit's segmented control sunk one step
       below that surface as everywhere, and the expand button at its end.
       Only the rows are cut into the well under it, so the switch is never
       a recess drawn on a recess of the same step. A head too narrow for
       the path beside them (a phone's card) puts them on a line of their
       own under it, the path kept whole on its line. -->
  <div
    class="flex flex-wrap items-center justify-end gap-x-space-2 gap-y-space-1 type-code text-tx-2"
  >
    <span class="min-w-0 flex-1 basis-40 break-all">{filePath}</span>
    <DiffLayoutSwitch class="shrink-0" />
    <Button
      class="shrink-0"
      disabled={!drawn || failure !== null}
      fit="square-24"
      onclick={() => {
        showModal = true;
      }}
      size="icon-sm"
      title="Expand diff (full view)"
      variant="ghost"
    >
      <IconMaximize class="size-icon-md" />
    </Button>
  </div>

  <!-- The rows lay out unseen under the skeleton, at the height they will
       take, and it hands its place to them once they have drawn. -->
  <div
    class={wellVariants({
      look: "code",
      flush: true,
      class: "relative grid overflow-hidden",
    })}
    data-slot="body"
    {@attach morph()}
  >
    {#if failure}
      <div
        class="mark-line row-start-1 col-start-1 min-w-0 flex items-center justify-center gap-space-2 p-space-8 type-label text-danger"
        role="alert"
        in:crossIn
        out:crossOut
      >
        <IconAlert class="size-icon-lg shrink-0" />
        <span>The diff did not draw: {failure}</span>
        <Button data-box onclick={retry} size="sm" variant="primary"
          >{commonWords.tryAgain}</Button
        >
      </div>
    {:else}
      <div
        class="row-start-1 col-start-1 min-w-0"
        style:height={drawn ? undefined : `${expected}px`}
      >
        <SkeletonOf
          label={waitWords.diff}
          bones={pickersDiffBones}
          fill
          loading={!drawn}
          mounted
          place="pickers:diff"
        >
          {#key `${attempt}:${diffLayout.style}`}
            <div
              class="kit-edge-fade-block min-w-0 overflow-auto"
              style:max-block-size={cap}
              {@attach draw(attempt, diffLayout.style)}
            ></div>
          {/key}
        </SkeletonOf>
      </div>
    {/if}
  </div>
</div>

{#if showModal}
  <DiffModal
    {fileDiff}
    {filePath}
    {newContent}
    {oldContent}
    onClose={() => {
      showModal = false;
    }}
  />
{/if}
