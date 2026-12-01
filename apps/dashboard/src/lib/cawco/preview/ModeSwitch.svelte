<script lang="ts">
  /**
   * The preview's mode as the head's segmented control: Interact, Comment,
   * Draw (V, C, D; Esc back to Interact), and Tune (T) where the page can be
   * tuned (a design graph's stage, a served preview), the kit's BarSegments, its glass
   * the switch's one container and each segment a bar item (DESIGN.md, The
   * Glass Contour Rule; HIG, Segmented controls: symbols alone, equal
   * segments). Where the head has no room for its three segments it is
   * ModeButton instead.
   */
  import { type PreviewMode, previewMode } from "@cawco/core/comments/model";
  import { previewWords } from "@cawco/core/words/preview";
  import { BarSegments } from "#lib/components/ui/bar-glass/index.js";
  import {
    IconCommentLinear,
    IconInteractLinear,
    IconPenLinear,
    IconTuneLinear,
  } from "#lib/icons.js";

  let {
    mode,
    tunes = false,
    onchange,
    ontune,
  }: {
    /** The mode it stands on: a preview's, or Tune. */
    mode: PreviewMode | "tune";
    /** The fourth tool, Tune (tsk-618): a click chooses an element and opens its values. */
    tunes?: boolean;
    /** A preview's mode chosen. */
    onchange: (next: PreviewMode) => void;
    /** Tune chosen. */
    ontune?: () => void;
  } = $props();

  const SEGMENTS = [
    {
      value: "interact",
      label: previewWords.modes.interact,
      icon: IconInteractLinear,
      keys: "V",
      tip: previewWords.modeTips.interact,
    },
    {
      value: "comment",
      label: previewWords.modes.comment,
      icon: IconCommentLinear,
      keys: "C",
      tip: previewWords.modeTips.comment,
    },
    {
      value: "draw",
      label: previewWords.modes.draw,
      icon: IconPenLinear,
      keys: "D",
      tip: previewWords.modeTips.draw,
    },
  ] as const;
  const TUNE = {
    value: "tune",
    label: previewWords.modes.tune,
    icon: IconTuneLinear,
    keys: "T",
    tip: previewWords.modeTips.tune,
  } as const;
</script>

<div data-slot="modes">
  <BarSegments
    label={previewWords.previewMode}
    onValueChange={(next) => {
      if (next === "tune") {
        ontune?.();
      } else {
        onchange(previewMode(next) ?? "interact");
      }
    }}
    segments={tunes ? [...SEGMENTS, TUNE] : SEGMENTS}
    value={mode}
  />
</div>
