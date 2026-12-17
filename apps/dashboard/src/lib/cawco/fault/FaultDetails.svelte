<script lang="ts">
  /**
   * What a fault's Show details opens: the error word for word in the house
   * well, with Copy beside it, as a fault's command stands (RowFault). It scrolls inside past a
   * dozen lines, so a long stack never pushes the fault's own action out of reach.
   */
  import { regionFaultWords } from "@cawco/core/words/region-fault";
  import CopyButton from "#lib/components/ui/copy-button/copy-button.svelte";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { unfold } from "#lib/platform/motion/fold.svelte.js";

  let {
    id,
    details,
    floating = false,
  }: {
    id: string;
    details: string;
    /** It stands over what lies under it: a tab strip's, over the pane. */
    floating?: boolean;
  } = $props();
</script>

<div
  data-slot="fault-details"
  {id}
  data-floating={floating || undefined}
  class={floating
    ? elevatedVariants({
        look: "note",
        class:
          "flex w-full min-w-0 items-start gap-items py-inside ps-inset pe-inside",
      })
    : wellVariants({
        pad: "line",
        class: "flex w-full min-w-0 items-start gap-items",
      })}
  transition:unfold
>
  <pre
    class="kit-edge-fade-block fade-len-row m-0 max-h-48 min-w-0 flex-1 overflow-y-auto overscroll-contain pt-inside scroll-foot-inside text-start text-tx-2 type-code liga-none whitespace-pre-wrap wrap-anywhere">{details}</pre>
  <CopyButton
    aria-label={regionFaultWords.copyError}
    class="flex-none"
    size="xs"
    text={details}>{regionFaultWords.copy}</CopyButton
  >
</div>
