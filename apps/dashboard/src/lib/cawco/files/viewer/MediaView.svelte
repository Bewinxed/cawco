<script lang="ts">
  /**
   * A picture, a video or a sound, as the platform shows it: the picture
   * whole at the viewer's width and never past its own, a clip or a sound in
   * CawCo's one player. Two fingers zoom a picture, to its own size and at
   * least four times the view's (file-zoom.svelte.ts). One that doesn't show gives its place to why: the
   * hub's words where it didn't serve the file, else that this browser can't
   * draw it.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import type { ServedFile } from "#lib/platform/hub-file.js";
  import MediaPlayer from "../../tasks/MediaPlayerLater.svelte";
  import { type MediaFault, mediaFault } from "../../tasks/media-fault";
  import { FileZoom } from "./file-zoom.svelte";

  let {
    kind,
    name,
    file,
    onfail,
  }: {
    kind: "image" | "video" | "audio";
    name: string;
    file: ServedFile;
    /** It isn't shown: why, and whether the file itself could not be read. */
    onfail: (why: string, unread: boolean) => void;
  } = $props();

  /** The picture's own width, px; 0 until it has loaded, and where it says none. */
  let natural = $state(0);
  let room = $state(0);
  const zoom = new FileZoom(() => Math.max(4, room > 0 ? natural / room : 0));

  const failed = ({ refused }: MediaFault) =>
    onfail(refused ?? fileCardWords.notPlayed(kind), refused !== null);
  const pictureFailed = async (picture: HTMLImageElement) => {
    const fault = await mediaFault(picture, file, name);
    if (fault) {
      failed(fault);
    }
  };
</script>

<div
  class="min-h-0 flex-1 overflow-auto fold-room-0 pt-side-room head-fade-scroller"
  data-slot="media-view"
  {@attach kind === "image" && zoom.fingers}
  {@attach frameSize(
    (node: HTMLElement) => node.clientWidth,
    (next) => {
      room = next;
    }
  )}
>
  <div class="w-file-zoomed p-inset" style:--file-zoomed="{zoom.by * 100}%">
    {#if kind === "image"}
      <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: a picture that fails to load gives its place to why. -->
      <img
        alt={name}
        class={[
          "block h-auto rounded-sm",
          natural > 0 ? "w-full max-w-file-page" : "max-w-full",
        ]}
        data-zoom-part
        onerror={({ currentTarget }) =>
          pictureFailed(currentTarget as HTMLImageElement)}
        onload={({ currentTarget }) => {
          natural = (currentTarget as HTMLImageElement).naturalWidth;
        }}
        style:--file-page-width="{natural * zoom.by}px"
        src={file.href}
      />
    {:else}
      <MediaPlayer capped {kind} {name} onfail={failed} source={file} />
    {/if}
  </div>
</div>
