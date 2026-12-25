<script lang="ts">
  /**
   * A picture, a video or a sound, as the platform shows it: the picture
   * whole at the viewer's width and never past its own, a clip or a sound in
   * CawCo's one player. One that doesn't show gives its place to why: the
   * hub's words where it didn't serve the file, else that this browser can't
   * draw it.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import type { HubFile } from "#lib/platform/hub-file.js";
  import MediaPlayer from "../../tasks/MediaPlayerLater.svelte";
  import { mediaRefused } from "../../tasks/media-problem";

  let {
    kind,
    name,
    file,
    onfail,
  }: {
    kind: "image" | "video" | "audio";
    name: string;
    file: HubFile;
    /** It isn't shown: why, and whether the file itself could not be read. */
    onfail: (why: string, unread: boolean) => void;
  } = $props();

  const failed = async () => {
    const at = file.href;
    const refused = await mediaRefused(file, name);
    if (at === file.href) {
      onfail(refused ?? fileCardWords.notPlayed(kind), refused !== null);
    }
  };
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
        onerror={failed}
        src={file.href}
      />
    {:else}
      <MediaPlayer capped {kind} {name} onfail={failed} source={file} />
    {/if}
  </div>
</div>
