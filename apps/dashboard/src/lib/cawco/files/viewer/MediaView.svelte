<script lang="ts">
  /**
   * A picture, a video or a sound, as the platform shows it: the picture
   * whole at the viewer's width and never past its own, a clip or a sound in
   * CawCo's one player. One that doesn't load says why, in the hub's words.
   */
  import type { HubFile } from "#lib/platform/hub-file.js";
  import MediaPlayer from "../../tasks/MediaPlayerLater.svelte";
  import { mediaProblem } from "../../tasks/media-problem";

  let {
    kind,
    name,
    file,
    onfail,
  }: {
    kind: "image" | "video" | "audio";
    name: string;
    file: HubFile;
    onfail: (why: string) => void;
  } = $props();
</script>

<div
  class="min-h-0 flex-1 overflow-y-auto fold-room-0 pt-side-room head-fade-scroller"
  data-slot="media-view"
>
  <div class="p-inset">
    {#if kind === "image"}
      <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: a picture that fails to load gives its place to why. -->
      <img
        alt={name}
        class="block h-auto max-w-full rounded-sm"
        onerror={async () => onfail(await mediaProblem(file, name))}
        src={file.href}
      />
    {:else}
      <MediaPlayer capped {kind} {name} source={file} />
    {/if}
  </div>
</div>
