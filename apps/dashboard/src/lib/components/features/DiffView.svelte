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
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import pickersDiffBones from "#lib/components/ui/skeleton/bones/pickers-diff.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconAlert, IconMaximize } from "#lib/icons.js";
  import { crossIn, crossOut } from "#lib/platform/arrives.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import DiffLayoutSwitch from "./DiffLayoutSwitch.svelte";
  import DiffModal from "./DiffModal.svelte";
  import { fileName, languageOf } from "./diff-language";
  import { type DiffStyle, diffLayout } from "./diff-layout.svelte";
  import { diffLibrary } from "./diff-library";

  const primary = claimPrimary();

  interface Props {
    /** Its layout's switch and Expand; false for a line or two, which the box shows whole and the glass would cover. */
    acts?: boolean;
    /** How tall the rows stand before they scroll, as a CSS length; the transcript's cap when not given. */
    cap?: string;
    fileDiff?: FileDiffMetadata;
    filePath: string;
    /**
     * Its head names its path; false where the words over it already name
     * the file (an ask's lede), its switch and expand standing alone.
     */
    named?: boolean;
    newContent: string;
    oldContent: string;
  }

  let {
    acts = true,
    filePath,
    oldContent,
    newContent,
    fileDiff,
    cap = "calc(var(--spacing) * 100)",
    named = true,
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

  /** The library's row height, the bar over the lines it leaves out and the gap round it, the padding round its rows; the scroller's foot; the box's height before it scrolls. */
  const ROW = 20;
  const BAR = 32;
  const GAP = 8;
  const FOOT = 9;
  const CAP = 400;

  /**
   * Both sides as drawn. Where both end their last line alike with no
   * newline (an excerpt cut before the file's end, or a file that never had
   * one), each gains one: the library marks "No newline at end of file" on
   * both sides otherwise, a mark about nothing this change does. Where one
   * side gains or loses it, the mark stands.
   */
  const sides = $derived(
    oldContent !== "" &&
      newContent !== "" &&
      !oldContent.endsWith("\n") &&
      !newContent.endsWith("\n")
      ? { old: `${oldContent}\n`, new: `${newContent}\n` }
      : { old: oldContent, new: newContent }
  );

  const files = $derived.by(() => {
    const lang = languageOf(filePath);
    const name = fileName(filePath);
    return {
      oldFile: { name, contents: sides.old, lang },
      newFile: { name, contents: sides.new, lang },
    };
  });

  /** The height the drawn rows will take, in the layout they draw in: none where the two sides are the same. */
  const expected = $derived.by(() => {
    const { additionLines, hunks, isPartial } =
      fileDiff ?? parseDiffFromFile(files.oldFile, files.newFile);
    if (hunks.length === 0) {
      return 0;
    }
    const split = diffLayout.style === "split";
    const rows = hunks.reduce(
      (sum, hunk) =>
        sum + (split ? hunk.splitLineCount : hunk.unifiedLineCount),
      0
    );
    // A bar stands over the lines left out before a hunk, a gap off it on
    // each side that has rows, and one after the last hunk of a whole file.
    const bars = hunks.reduce(
      (sum, { collapsedBefore }, at) =>
        sum + (collapsedBefore > 0 ? BAR + (at === 0 ? GAP : 2 * GAP) : 0),
      0
    );
    const last = hunks.at(-1);
    const after =
      last &&
      !isPartial &&
      last.additionStart + last.additionCount - 1 < additionLines.length
        ? GAP + BAR
        : 0;
    return Math.min(CAP, 2 * GAP + rows * ROW + bars + after + FOOT);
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
    // expected height. The rows' own element tells it: the box has its
    // foot's padding before it has a row, and let go of that early it shuts
    // to the padding and the rows then land at once.
    const sizes = frameObserver(() => {
      const rows = box.firstElementChild;
      if (
        expected === 0 ||
        (rows instanceof HTMLElement && rows.offsetHeight > 0)
      ) {
        drawn = true;
        sizes.disconnect();
      }
    });
    try {
      diff.render({
        ...(fileDiff ? { fileDiff } : files),
        containerWrapper: box,
      });
      sizes.observe(box.firstElementChild ?? box);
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

<div
  class={wellVariants({
    look: "code",
    flush: true,
    // Never shorter than its acts' glass with its inset round it: a change of
    // one line cut the glass at the well's foot.
    class: [
      "group/diff relative overflow-hidden fold-flat",
      acts && "min-h-bar-band",
    ],
  })}
>
  <!-- Its acts, the layout's switch and Expand, in one capsule of glass
       floating at the diff's top trailing corner over its lines, as a
       block's acts float (The Title Bars Follow Liquid Glass Rule): no row
       of their own pushes the change down. On a desk they show while the
       pointer or the keyboard is on the diff, always under a finger; a
       phone draws no layout switch (DiffLayoutSwitch). Its path, where it
       is named, heads the well on its own line, in the code role, short of
       the glass. -->
  {#if named}
    <div
      data-slot="path"
      class="px-inset py-items pe-diff-acts-room type-code break-all text-tx-2"
    >
      {filePath}
    </div>
  {/if}
  {#if acts}
    <div
      data-slot="acts"
      class="absolute end-items top-items z-1 can-hover:opacity-0 can-hover:transition-opacity can-hover:duration-(--duration-fast) can-hover:group-hover/diff:opacity-100 can-hover:focus-within:opacity-100"
    >
      <BarGlass form="group">
        <DiffLayoutSwitch />
        <BarItem
          icon={IconMaximize}
          label="Expand diff"
          onclick={() => {
            showModal = true;
          }}
          props={{ disabled: !drawn || failure !== null }}
        />
      </BarGlass>
    </div>
  {/if}

  <!-- The rows lay out unseen under the skeleton, at the height they will
       take, and it hands its place to them once they have drawn. -->
  <div data-slot="body" class="relative grid" {@attach morph()}>
    {#if failure}
      <div
        class="mark-line row-start-1 col-start-1 min-w-0 flex items-center justify-center gap-items p-inset type-label text-danger"
        role="alert"
        in:crossIn
        out:crossOut
      >
        <IconAlert class="size-icon-20 shrink-0" />
        <span>The diff did not draw: {failure}</span>
        <Button data-box onclick={retry} size="sm" {primary}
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
    newContent={sides.new}
    oldContent={sides.old}
    onClose={() => {
      showModal = false;
    }}
  />
{/if}
