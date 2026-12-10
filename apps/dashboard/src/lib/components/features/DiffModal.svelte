<script lang="ts">
  /**
   * A diff at full size, in the kit dialog: the file, what changed, and the
   * layout (unified or split) as a segmented control. It only shows, so it
   * holds nothing (DESIGN.md, The Open Page Rule): no scrim, the page live
   * under it, as tall as the diff up to the dialog's cap. Each layout is drawn
   * into its own layer, so switching cross-fades the new one in over the
   * old over --duration-fast instead of redrawing in place.
   */
  import type { FileDiffMetadata } from "@pierre/diffs";
  import { BarGlass } from "#lib/components/ui/bar-glass/index.js";
  import { CopyButton } from "#lib/components/ui/copy-button/index.js";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { crossIn, crossOut } from "#lib/platform/motion/curves.svelte.js";
  import DiffLayoutSwitch from "./DiffLayoutSwitch.svelte";
  import { fileName, languageOf } from "./diff-language";
  import { diffLayout } from "./diff-layout.svelte";
  import { diffLibrary } from "./diff-library";

  interface Props {
    fileDiff?: FileDiffMetadata;
    filePath: string;
    newContent: string;
    oldContent: string;
    onClose: () => void;
  }

  let { filePath, oldContent, newContent, onClose, fileDiff }: Props = $props();
  const { houseDiff, parseDiffFromFile } = await diffLibrary();
  // The parent unmounts us on `onClose`, so the close runs through the
  // dialog first and only hands back once its exit has finished.
  let open = $state(true);

  /** Draws the diff into a layer in `style`, and clears it when the layer goes. */
  const drawn = (style: "unified" | "split") => (layer: HTMLElement) => {
    const lang = languageOf(filePath);
    const name = fileName(filePath);
    const diff = houseDiff(layer, {
      disableFileHeader: true,
      diffStyle: style,
      expandUnchanged: !fileDiff?.isPartial,
      hunkSeparators: "line-info",
    });
    diff.render({
      ...(fileDiff
        ? { fileDiff }
        : {
            oldFile: { name, contents: oldContent, lang },
            newFile: { name, contents: newContent, lang },
          }),
      containerWrapper: layer,
    });
    return () => diff.cleanUp();
  };

  const stats = $derived.by(() => {
    const name = fileName(filePath);
    const parsed =
      fileDiff ??
      parseDiffFromFile(
        { name, contents: oldContent },
        { name, contents: newContent }
      );
    let additions = 0;
    let deletions = 0;
    for (const hunk of parsed.hunks) {
      additions += hunk.additionLines;
      deletions += hunk.deletionLines;
    }
    return { additions, deletions };
  });
</script>

<Dialog.Root onOpenChangeComplete={(isOpen) => !isOpen && onClose()} bind:open>
  <Dialog.Content
    aria-label={`Diff: ${filePath}`}
    body="document"
    bodyPad="flush"
    class="w-vw-95"
    modal={false}
    width="document"
  >
    <header
      data-slot="head"
      class="flex flex-wrap items-center justify-between gap-x-space-3 gap-y-space-2 py-space-3 ps-space-4 pe-dialog-close-room border-b border-b-ui"
    >
      <div class="flex min-w-0 items-center gap-space-3">
        <div class="flex min-w-0 items-center gap-space-2">
          <!-- Cut from the start, as every path is: the leaf tells two
               files apart (DESIGN.md, The Truncate Inside Rule). -->
          <Dialog.Title look="path"><bdi>{filePath}</bdi></Dialog.Title>
          <CopyButton
            fit="square-24"
            size="icon-sm"
            text={filePath}
            variant="ghost"
          />
        </div>
        <div
          data-slot="num"
          class="num flex items-center gap-space-2 type-meta"
        >
          <span class="text-label-green">+{stats.additions}</span>
          <span class="text-label-red">-{stats.deletions}</span>
        </div>
      </div>
      <BarGlass form="group">
        <DiffLayoutSwitch />
      </BarGlass>
    </header>

    <div
      class={wellVariants({
        look: "code",
        flush: true,
        class: "relative flex-auto min-h-0 overflow-auto",
      })}
    >
      {#key diffLayout.style}
        <div
          data-slot="layer"
          class="min-h-full"
          style:--diffs-font-size="var(--text-base)"
          style:--diffs-line-height="var(--leading-base)"
          style:--diffs-bg-separator-override="var(--ground-down)"
          in:crossIn
          out:crossOut
          {@attach drawn(diffLayout.style)}
        ></div>
      {/key}
    </div>
  </Dialog.Content>
</Dialog.Root>
