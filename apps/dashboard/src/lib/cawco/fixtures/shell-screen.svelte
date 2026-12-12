<script lang="ts" module>
  /** Whether the page's workspace is started: by the first Shell a frame draws. */
  let workspaceStarted = false;
</script>

<script lang="ts">
  /**
   * The real Shell as a states file's screen: laid out at the frame's width,
   * so a desk's frame draws the desk's Shell and a phone's the phone's (the
   * stage answers its media queries and `matchMedia` there). The frame is
   * the screen: the Shell's fixed layers (its sheets, the hang layer) stand
   * in it (`contain: strict`), and its floats too, kept out of the top
   * layer (`data-layer-frame`), and what it still portals (the phone's
   * side sheet's host, a canvas's stage: bits-ui's Portal) is drawn in it,
   * in the frame's scheme and at its width.
   *
   * `opens` names what a person presses to open the part the story is
   * about, pressed once it is shown (press-shown.ts): a control the width
   * hides is never pressed, so the part stands as the app draws it there.
   * `band` cuts the frame to the screen's top band of that height, where
   * the bar stands; without it the frame is a screen tall.
   */
  import { BitsConfig } from "bits-ui";
  import { browser } from "$app/env";
  import Shell from "../Shell.svelte";
  import { startWorkspace } from "../workspace/workspace.svelte";
  import { pressShown } from "./press-shown";

  let {
    railHidden = false,
    opens,
    band,
  }: {
    /** The desk's rail put away behind its toggle. */
    railHidden?: boolean;
    /** What a person presses to open the part, as a selector. */
    opens?: string;
    /** The top band's height, as CSS: the frame shows that much of the screen. */
    band?: string;
  } = $props();

  // The workspace started as the app starts it (start.ts `startApp`): once
  // a page, in the browser, before the Shell draws, and never stopped, so
  // what follows the workspace's tabs (follows.svelte.ts) has them to
  // follow. Started and stopped by each frame, the last frame to go took
  // the page's tabs with it while others still drew a Shell.
  if (browser && !workspaceStarted) {
    workspaceStarted = true;
    startWorkspace();
  }

  /** Where what the Shell still portals stands: in the frame. */
  let layer = $state<HTMLElement | null>(null);
</script>

<div
  data-layer-frame
  class={[
    "relative w-full overflow-clip contain-strict",
    band === undefined ? "h-190" : "h-band",
  ]}
  style:--band={band}
  {@attach opens === undefined ? undefined : pressShown(opens)}
>
  <div class="absolute inset-x-0 top-0 h-190 [&_[data-slot=shell]]:h-full!">
    {#if layer}
      <BitsConfig defaultPortalTo={layer}>
        <Shell {railHidden}>
          {#snippet children()}{/snippet}
        </Shell>
      </BitsConfig>
    {/if}
  </div>
  <div bind:this={layer}></div>
</div>
