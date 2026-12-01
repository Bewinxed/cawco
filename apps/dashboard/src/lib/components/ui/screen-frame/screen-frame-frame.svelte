<script lang="ts">
  /**
   * The kit's screen frame (ScreenFrame) in a frame of its own (its states
   * file's): a page drawn at a phone's size, framed under its address, or
   * floating over the preview's well.
   */
  import ScreenFrame from "./screen-frame.svelte";

  let {
    look = "phone",
    float = false,
  }: {
    /** A phone's glass, or a page in the app's frame. */
    look?: "phone" | "framed";
    /** It stands over the page round it. */
    float?: boolean;
  } = $props();
</script>

<div class="grid place-items-center bg-bg-2 p-space-6">
  <ScreenFrame
    class="flex h-120 w-62 flex-col gap-space-2 p-space-4"
    {float}
    {look}
  >
    <p class="m-0 type-title text-tx">Usage</p>
    <p class="m-0 type-body text-tx-2">3 sessions this hour on build-box</p>
  </ScreenFrame>
</div>
