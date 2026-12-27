<script lang="ts" module>
  import { fileAt, type ServedFile } from "#lib/platform/hub-file.js";
  import { hubFileRead } from "#lib/platform/hub-read.js";

  /** Bytes from the front of a base64 payload: enough for any header read below. */
  const HEAD = 65_536;

  /**
   * An image's own width and height, read from the header of its bytes, for
   * the formats agents and browsers hand back (PNG, JPEG, GIF, WebP). A
   * `data:` image carries its size in its first bytes, so its box is known
   * before it decodes; null when the header says nothing this reads.
   */
  interface Size {
    height: number;
    width: number;
  }
  /** 14-bit fields in WebP headers: 2^14. */
  const FOURTEEN_BITS = 16_384;

  function webpSize(text: string, view: DataView): Size | null {
    const chunk = text.slice(12, 16);
    const le24 = (i: number) =>
      view.getUint16(i, true) + view.getUint8(i + 2) * 65_536;
    if (chunk === "VP8X") {
      return { width: le24(24) + 1, height: le24(27) + 1 };
    }
    if (chunk === "VP8L") {
      const bits = view.getUint32(21, true);
      return {
        width: (bits % FOURTEEN_BITS) + 1,
        height: (Math.floor(bits / FOURTEEN_BITS) % FOURTEEN_BITS) + 1,
      };
    }
    if (chunk === "VP8 ") {
      return {
        width: view.getUint16(26, true) % FOURTEEN_BITS,
        height: view.getUint16(28, true) % FOURTEEN_BITS,
      };
    }
    return null;
  }

  /**
   * JPEG: walk the segments to the frame header (SOF0–SOF15, less the DHT,
   * JPG and DAC markers that share the range).
   */
  function jpegSize(view: DataView): Size | null {
    let i = 2;
    while (i + 9 < view.byteLength) {
      if (view.getUint8(i) !== 0xff) {
        return null;
      }
      const marker = view.getUint8(i + 1);
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      ) {
        return { width: view.getUint16(i + 7), height: view.getUint16(i + 5) };
      }
      i += 2 + view.getUint16(i + 2);
    }
    return null;
  }

  function dataImageSize(src: string): Size | null {
    const comma = src.indexOf(",");
    const b64 = src.slice(comma + 1, comma + 1 + HEAD - (HEAD % 4));
    const text = atob(b64);
    const view = new DataView(
      Uint8Array.from(text, (char) => char.charCodeAt(0)).buffer
    );
    // PNG: the IHDR chunk follows the 8-byte signature.
    if (text.startsWith("\x89PNG")) {
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (text.startsWith("GIF8")) {
      return {
        width: view.getUint16(6, true),
        height: view.getUint16(8, true),
      };
    }
    if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") {
      return webpSize(text, view);
    }
    if (text.startsWith("\xff\xd8")) {
      return jpegSize(view);
    }
    return null;
  }

  /**
   * A video's captions file, looked up once per address for the page's
   * life: its text as a blob URL the `<track>` reads, or null when there is
   * none.
   */
  const sidecars = new Map<string, Promise<string | null>>();
  function sidecarCaptions(file: ServedFile): Promise<string | null> {
    let found = sidecars.get(file.href);
    if (!found) {
      found = hubFileRead(file.ask())
        .then(({ blob }) => URL.createObjectURL(blob))
        .catch(() => null);
      sidecars.set(file.href, found);
    }
    return found;
  }
</script>

<script lang="ts">
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import transcriptShotBones from "#lib/components/ui/skeleton/bones/transcript-shot.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import {
    type LightboxShot,
    lightbox,
  } from "../lightbox/lightbox-state.svelte";
  import { firstPicture } from "../tasks/first-picture";
  import MediaFaultLine from "../tasks/MediaFaultLine.svelte";
  import { type MediaFault, mediaFault } from "../tasks/media-fault";

  let {
    src,
    alt,
    caption,
    captions,
    path,
    size = "card",
    video = false,
  }: {
    src: string;
    alt: string;
    caption?: string;
    /** Where a video's sidecar `.vtt` would be served from. */
    captions?: ServedFile;
    path?: string;
    size?: "thumb" | "card";
    /** A clip rather than a picture: played in place, with the browser's own controls. */
    video?: boolean;
  } = $props();

  /**
   * The captions this video has: undefined while the lookup runs, so the
   * video goes in with its `default` track already inside it.
   */
  let track = $state<{ for: string; url: string | null }>();
  /** Its captions' address: a source made again for the same file is the same file. */
  const captionsAt = $derived(captions?.href);
  $effect(() => {
    const at = captionsAt;
    const file = untrack(() => captions);
    if (!(video && at && file)) {
      return;
    }
    let live = true;
    sidecarCaptions(file).then((found) => {
      if (live) {
        track = { for: at, url: found };
      }
    });
    return () => {
      live = false;
    };
  });
  const captionsReady = $derived(!captionsAt || track?.for === captionsAt);

  let image = $state<HTMLImageElement>();
  let loaded = $state<string>();
  /** Why what `src` names isn't shown: a new address is tried fresh. */
  let failed = $state<{ src: string; fault: MediaFault } | null>(null);
  const fault = $derived(failed?.src === src ? failed.fault : null);
  const file = $derived(fileAt(src));
  /** Its file's name, or what it is where it has none. */
  const name = $derived(path?.split("/").at(-1) || alt);
  /** Its element failed: loaded once more, or why it isn't shown. */
  async function whenFailed(node: Element): Promise<void> {
    if (!(
      node instanceof HTMLImageElement || node instanceof HTMLMediaElement
    )) {
      return;
    }
    const of = file;
    const found = await mediaFault(node, of, name);
    if (found) {
      failed = { src: of.href, fault: found };
    }
  }
  /**
   * An image the browser already had when this mounted (a row scrolled back
   * into view, a pane come back) is simply there: its skeleton goes before
   * it is ever painted.
   */
  function mounted(img: HTMLImageElement): void {
    if (img.complete && img.naturalWidth > 0) {
      loaded = src;
    }
  }
  /**
   * A card's image, drawn at its own size inside the 240px box (never wider
   * than the box, never taller than 240px), and the placeholder standing in
   * exactly that box. The size is the image's own, from its header: a
   * `data:` image carries it in its first bytes, so its box is right from
   * the first frame; a picture served by URL gives it as soon as its header
   * has arrived, which is when the browser lays the still-loading image out
   * at that size — heard below — and before it has finished loading.
   */
  let served = $state<{ src: string; width: number; height: number } | null>(
    null
  );
  const intrinsic = $derived.by(() => {
    if (size !== "card") {
      return null;
    }
    if (src.startsWith("data:")) {
      return dataImageSize(src);
    }
    return served?.src === src ? served : null;
  });
  function sized(img: HTMLImageElement) {
    if (size !== "card" || src.startsWith("data:")) {
      return;
    }
    // Its size in the next frame after the browser laid it out at it
    // (frameObserver): the card's shape is taken from it.
    const watch = frameObserver(() => {
      if (img.naturalWidth > 0) {
        served = {
          src: img.currentSrc || src,
          width: img.naturalWidth,
          height: img.naturalHeight,
        };
        watch.disconnect();
      }
    });
    watch.observe(img);
    return () => watch.disconnect();
  }

  /** A drawn picture as the lightbox shows it, zooming out of its own box. */
  function shotOf(img: HTMLImageElement): LightboxShot {
    return {
      src: img.src,
      alt: img.alt,
      caption: img.dataset.caption,
      path: img.dataset.path,
      width: img.naturalWidth,
      height: img.naturalHeight,
      element: img,
      cropped: img.dataset.shot === "thumb",
    };
  }

  /**
   * The lightbox opens on this picture among every picture of its message
   * (the nearest `data-gallery`), so the reader can swipe between them.
   */
  function open(): void {
    if (!image) {
      return;
    }
    const pictures = [
      ...(image
        .closest("[data-gallery]")
        ?.querySelectorAll<HTMLImageElement>("img[data-shot]") ?? [image]),
    ];
    lightbox.open({
      kind: "image",
      shots: pictures.map(shotOf),
      index: pictures.indexOf(image),
    });
  }
</script>

<figure
  data-thumb={size === "thumb" || undefined}
  class="group/shot m-0 w-full max-w-full data-thumb:w-12"
>
  {#if video && !fault}
    <div
      class={wellVariants({
        flush: true,
        class:
          "relative flex items-center justify-start w-full h-60 text-tx-2 group-data-thumb/shot:w-12 group-data-thumb/shot:h-12",
      })}
      data-slot="shot-box"
    >
      {#if captionsReady}
        <!-- Captions come from the sidecar .vtt when the video has one; a video without one has none to show. Svelte and Biome read only an unconditional <track>. -->
        <!-- svelte-ignore a11y_media_has_caption: the <track> is conditional on the sidecar .vtt, which the compiler does not read -->
        <!-- biome-ignore lint/a11y/useMediaCaption: the <track> is conditional on the sidecar .vtt, which Biome does not read -->
        <video
          aria-label={alt}
          class="block max-w-full max-h-60 h-full object-contain"
          controls
          onerror={({ currentTarget }) => whenFailed(currentTarget)}
          playsinline
          preload="metadata"
          {src}
          {@attach firstPicture(src)}
        >
          {#if track?.url}
            <track
              default
              kind="captions"
              label="Captions"
              src={track.url}
              srclang="en"
            />
          {/if}
        </video>
      {/if}
    </div>
  {:else if fault && size === "card"}
    <MediaFaultLine
      again={() => {
        failed = null;
      }}
      {fault}
      {name}
      source={file}
    />
  {:else if fault}
    <!-- A thumbnail has room for a word, no sentence and no press. -->
    <div
      class={wellVariants({
        class:
          "relative flex flex-col items-start justify-center w-12 h-12 text-tx-2 type-meta",
      })}
      data-slot="shot-box"
    >
      <span>{video ? "Video" : "Image"} not available</span>
    </div>
  {:else}
    <button
      class={wellVariants({
        flush: true,
        class:
          "select-none relative flex items-center justify-start w-full h-60 text-tx-2 group-data-thumb/shot:w-12 group-data-thumb/shot:h-12",
      })}
      data-slot="shot-box"
      aria-label={`Open ${alt}`}
      onclick={open}
      type="button"
    >
      <span
        data-sized={intrinsic !== null || undefined}
        class="group/frame relative flex items-center w-full h-full rounded-sm data-sized:w-(--frame-w) data-sized:h-auto data-sized:aspect-(--frame-ratio)"
        style:--frame-ratio="var(--w) / var(--h)"
        style:--frame-w={"min(100%, calc(var(--w) * 1px), calc(calc(var(--spacing) * 60) * var(--w) / var(--h)))"}
        style:--h={intrinsic?.height}
        style:--w={intrinsic?.width}
      >
        <!-- The picture stands unseen under its skeleton, in the page so
             it loads, and the skeleton hands its place to it once it has.
             Fetched as its row mounts (the list mounts only the rows near
             the view): a lazy image waits for a rendering update to find it
             in view, and a page reloaded while hidden has none, so a phone
             coming back to it showed the empty box for 1.8s. -->
        <SkeletonOf
          label={waitWords.screenshot}
          bones={transcriptShotBones}
          class="w-full"
          column
          fill
          loading={loaded !== src}
          mounted
          place="transcript:shot"
        >
          <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: image load/error lifecycle events; the containing button owns interaction. -->
          <img
            {alt}
            class="block my-auto self-start max-w-full max-h-60 object-contain group-data-thumb/shot:w-full group-data-thumb/shot:h-full group-data-thumb/shot:object-cover group-data-sized/frame:w-full group-data-sized/frame:h-full"
            data-caption={caption}
            data-path={path}
            data-shot={size}
            decoding="async"
            height={intrinsic?.height}
            onerror={({ currentTarget }) => whenFailed(currentTarget)}
            onload={() => {
              loaded = src;
            }}
            {src}
            width={intrinsic?.width}
            bind:this={image}
            {@attach mounted}
            {@attach sized}
          />
        </SkeletonOf>
      </span>
    </button>
  {/if}
  {#if caption || path}
    <figcaption class="flex flex-col gap-inside mt-items type-meta text-tx-2">
      {#if caption}
        <span>{caption}</span>
      {/if}
      {#if path}
        <code data-slot="path" class="type-code wrap-anywhere">{path}</code>
      {/if}
    </figcaption>
  {/if}
</figure>
