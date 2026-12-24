<!--
  A page that takes answers, in a frame no other window reaches
  (platform/lone-frame.svelte.ts): a decision page in the Decisions tab
  (PageFrame), a page in a reply (BlockPreview). The panel's own frame is
  made the same way (frame-node.svelte.ts).
-->
<script lang="ts">
  import type { FramePlace } from "@cawco/core/page-wire";
  import { loneFrame } from "#lib/platform/lone-frame.svelte.js";

  let {
    class: className,
    frame = $bindable(null),
    lazy = false,
    onload,
    place = {},
    src,
    title,
  }: {
    class: string;
    frame?: HTMLIFrameElement | null;
    /** Loads as it nears the view. */
    lazy?: boolean;
    onload: () => void;
    place?: FramePlace;
    src: string;
    title: string;
  } = $props();
</script>

<div
  class="contents"
  {@attach loneFrame(
    () => ({
      host: { class: `relative ${className}` },
      ...(lazy ? { loading: "lazy" as const } : {}),
      place,
      src,
      title,
    }),
    {
      loaded: () => onload(),
      made: (node) => {
        frame = node;
      },
    }
  )}
></div>
