<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  import { waitWords } from "@cawco/core/words/waits";
  /**
   * A diff inline, in a box up to 400px tall, with a button that opens it
   * full size. The library that draws it loads with the page's first diff
   * (diff-library.ts), and draws nothing until its highlighter has too, so
   * the body stands its skeleton over the diff's own lines, unseen
   * (DiffRuler), at the height the rows will take from the first frame, and
   * hands its place to them once they have drawn. A diff that fails to draw
   * says why in the box, with a retry.
   */
  import type { FileDiffMetadata } from "@pierre/diffs";
  import { parseDiffFromFile } from "@pierre/diffs/parse-file";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import pickersDiffBones from "#lib/components/ui/skeleton/bones/pickers-diff.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconAlert, IconMaximize } from "#lib/icons.js";
  import { crossIn, crossOut } from "#lib/platform/arrives.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import LateModule from "#lib/platform/LateModule.svelte";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import DiffLayoutSwitch from "./DiffLayoutSwitch.svelte";
  import DiffModal from "./DiffModal.svelte";
  import DiffRuler from "./DiffRuler.svelte";
  import { fileName, languageOf } from "./diff-language";
  import { type DiffStyle, diffLayout } from "./diff-layout.svelte";
  import { type DiffLibrary, diffLibrary } from "./diff-library";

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
  let showModal = $state(false);
  /** The rows are in the box. */
  let drawn = $state(false);
  let failure = $state<string | null>(null);
  /** Bumped by Retry: the box is drawn again from scratch. */
  let attempt = $state(0);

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

  /** The change as the library reads it: what its room is kept from, and what is drawn. */
  const parsed = $derived(
    fileDiff ?? parseDiffFromFile(files.oldFile, files.newFile)
  );
  /** Lines enough to fill the box: all of them where nothing cuts it, else far more than its cap holds. */
  const most = $derived(cap === "none" ? Number.POSITIVE_INFINITY : 100);

  /**
   * Draws the diff into the box in the person's layout (unified until they
   * choose split in its head); `drawn` once it has a height.
   */
  const draw =
    ({ houseDiff, isHighlighterLoaded }: DiffLibrary, style: DiffStyle) =>
    (box: HTMLElement) => {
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
          parsed.hunks.length === 0 ||
          (rows instanceof HTMLElement && rows.offsetHeight > 0)
        ) {
          drawn = true;
          sizes.disconnect();
        }
      });
      try {
        diff.render({
          containerWrapper: box,
          fileDiff: parsed,
        });
        // With the highlighter loaded (every diff after the page's first) the
        // library draws as it is asked: there is nothing to stand in for.
        if (isHighlighterLoaded()) {
          drawn = true;
        } else {
          sizes.observe(box.firstElementChild ?? box);
        }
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

  <!-- The rows lay out unseen under the skeleton, which stands at the height
       they will take (DiffRuler) and hands its place to them once they have
       drawn. -->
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
      <div class="row-start-1 col-start-1 grid min-w-0">
        {#if !drawn}
          <!-- In a box as the rows': the same cap, the same room at its foot. -->
          <div
            class="row-start-1 col-start-1 min-w-0 kit-edge-fade-block overflow-clip"
            style:max-block-size={cap}
          >
            <DiffRuler diff={parsed} {most} layout={diffLayout.style} />
          </div>
        {/if}
        <SkeletonOf
          class="row-start-1 col-start-1 min-w-0"
          label={waitWords.diff}
          bones={pickersDiffBones}
          fill
          loading={!drawn}
          mounted
          place="pickers:diff"
        >
          <LateModule load={diffLibrary}>
            {#snippet children(library)}
              {#key `${attempt}:${diffLayout.style}`}
                <div
                  class="kit-edge-fade-block min-w-0 overflow-auto"
                  style:max-block-size={cap}
                  {@attach draw(library, diffLayout.style)}
                ></div>
              {/key}
            {/snippet}
          </LateModule>
        </SkeletonOf>
      </div>
    {/if}
  </div>
</div>

{#if showModal}
  <DiffModal
    fileDiff={parsed}
    {filePath}
    onClose={() => {
      showModal = false;
    }}
  />
{/if}
