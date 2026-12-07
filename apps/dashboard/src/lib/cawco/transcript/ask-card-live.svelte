<script lang="ts">
  /**
   * An ask card as the composer holds it (tsk-676): the real card, grown
   * from the composer's pill across the conversation's column on the
   * shell's raised ground, its body as tall as the room over the pill
   * allows (`--ask-max`). What the composer draws round it (the pill, the
   * grown shape's tween) is the composer's own and stays out.
   */
  import type { ComponentProps } from "svelte";
  import { elevatedVariants, rise } from "#lib/components/ui/elevated/index.js";
  import Prompt from "./Prompt.svelte";

  let props: ComponentProps<typeof Prompt> = $props();

  const level = rise("panel");
</script>

<div class="min-h-dvh bg-bg p-space-4 max-phone:p-space-2">
  <div
    class={elevatedVariants({
      look: "panel",
      flush: true,
      class: "mx-auto w-full max-w-desk",
    })}
    data-level={level}
    style:--ask-max="calc(100dvh - var(--spacing-space-8))"
  >
    <Prompt {...props} />
  </div>
</div>
