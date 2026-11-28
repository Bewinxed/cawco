<script lang="ts">
  import { SPOT_ATTR } from "@cawco/core/file-spot-marks";
  /**
   * A file of code or plain text, drawn by @pierre/diffs's `File` in the
   * colours CawCo draws code in everywhere (diff-theme.svelte.ts
   * `houseFile`: the house theme on its Highlights backend, the app's
   * scheme, long lines wrapped), its lines numbered. A file of many lines
   * draws the lines in view and near it (`VirtualizedFile`, the box its
   * scroller). Each line is a spot a pin stands on, by its number (core
   * file-spot.ts `#L12`; the overlay reads a line out of the code's own
   * rows, preview overlay/file-spot.ts).
   */
  import { Virtualizer } from "@pierre/diffs";
  import { houseFile } from "#lib/components/features/diff-theme.svelte.js";

  let {
    name,
    text,
    language,
  }: {
    name: string;
    text: string;
    /** What it is written in (core file-kinds.ts); none lets the library guess. */
    language?: string;
  } = $props();

  // @limit measured: a few thousand rows lay out in a frame or two on a phone; past that only the rows in view are drawn
  const EVERY_LINE_MOST = 5000;

  const lineCount = $derived(text.split("\n").length);

  const draw = (box: HTMLElement) => {
    const scroller = box.closest<HTMLElement>("[data-file-scroll]") ?? box;
    const virtualizer =
      lineCount > EVERY_LINE_MOST ? new Virtualizer() : undefined;
    virtualizer?.setup(scroller, box);
    const file = houseFile({ disableFileHeader: true }, virtualizer);
    file.render({
      file: { name, contents: text, lang: language },
      containerWrapper: box,
    });
    return () => {
      file.cleanUp();
      virtualizer?.cleanUp();
    };
  };
</script>

{#key text}
  <div
    class="min-w-0 overflow-clip rounded-md border border-border-well bg-surface-well"
    data-code-file
    {...{ [SPOT_ATTR]: "code" }}
    {@attach draw}
  ></div>
{/key}
