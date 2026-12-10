<script lang="ts">
  import { findInWords } from "@cawco/core/words/find-in";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { IconArrowDownDuotone as IconArrowDown } from "#lib/icons.js";
  /**
   * The way back to the newest row, while the reader is scrolled away from it.
   * The transcript never moves under someone reading history — new rows land
   * below, out of sight — so this is what says there is more, and takes them
   * there in one glide.
   */
  import { rise } from "#lib/platform/motion/curves.svelte.js";

  let {
    onjump,
    back = false,
  }: {
    onjump: () => void;
    /**
     * Find closed at a place (find/conversation-find): in its place, the way
     * back to where the conversation was read as find opened.
     */
    back?: boolean;
  } = $props();
</script>

<!-- The small button's height: where it rests is measured from it. -->
<button
  class={elevatedVariants({
    press: true,
    look: "note",
    class:
      "py-0 select-none mark-line pressable inline-flex items-center gap-space-2 h-control-sm type-label text-tx",
  })}
  onclick={onjump}
  type="button"
  in:rise={"--duration-slow"}
  out:rise={"--duration-base"}
>
  <IconArrowDown class="size-icon-16" /><span
    >{back ? findInWords.back : "Jump to latest"}</span
  >
</button>
