<script lang="ts">
  /**
   * The kit's screen frame (ScreenFrame) in a frame of its own (its states
   * file's): a page drawn at a phone's size, framed under its address, or
   * floating over the preview's well. The page it holds stands as a real
   * surface does: its title in the Liquid Glass bar (BarFloat, a BarGlass
   * title), its acts in their own glass, its content clearing the bar (the
   * owner's pin 35: "the title is not how our liquid glass titles are").
   */
  import {
    BarFloat,
    BarGlass,
    BarItem,
  } from "#lib/components/ui/bar-glass/index.js";
  import { IconMore } from "#lib/icons.js";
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
  <ScreenFrame class="h-120 w-62" {float} {look}>
    <BarFloat tint="bg-bg">
      {#snippet leading()}
        <BarGlass form="title">
          <BarItem form="title" label="Usage" tip={false}>
            <span class="min-w-0 text-tx type-title">Usage</span>
          </BarItem>
        </BarGlass>
      {/snippet}
      {#snippet trailing()}
        <BarGlass form="group">
          <BarItem icon={IconMore} label="More" />
        </BarGlass>
      {/snippet}
    </BarFloat>
    <!-- Its words' box starts where the bar's items do (theme.css
         `bar-item-edge`) and its words take a mark box's room inside it, as
         the title's do, so both stand on one text edge (the owner's pin 43:
         "the alignment on this is all wrong"); it clears the bar at rest. -->
    <div class="px-bar-item-edge pt-bar-float">
      <p class="m-0 mark-box mark-h-row-compact type-body text-tx-2">
        3 sessions this hour on build-box
      </p>
    </div>
  </ScreenFrame>
</div>
