<script lang="ts" module>
  import {
    type FrameObserver,
    frameObserver,
  } from "#lib/platform/frame-observer.js";

  /** Each face's canvas waiting for the frame that first lays it out, and what paints it. */
  const waiting = new Map<Element, () => void>();
  let faces: FrameObserver | null = null;
  /** The faces' one observer: what each canvas waiting is painted with, written once every site has read. */
  function facesOf(): FrameObserver {
    faces ??= frameObserver(() => undefined, { inside: paintWaiting });
    return faces;
  }
  function paintWaiting(
    entries: readonly ResizeObserverEntry[]
  ): (() => void) | undefined {
    const draws: (() => void)[] = [];
    for (const entry of entries) {
      const draw = waiting.get(entry.target);
      if (draw) {
        waiting.delete(entry.target);
        faces?.unobserve(entry.target);
        draws.push(draw);
      }
    }
    return draws.length > 0
      ? () => {
          for (const draw of draws) {
            draw();
          }
        }
      : undefined;
  }

  /**
   * The faces a first paint draws, pictured ahead by the mascot's
   * `faces.mjs` on Rive's own runtime as `cawStill` pictures them: each
   * file at each side, light and dark, at 1x, 2x and 3x. Files, not inlined:
   * only the scheme's and the display's are fetched.
   */
  const SERVED = import.meta.glob<string>("../../assets/caw-faces/*.png", {
    query: "?no-inline",
    import: "default",
    eager: true,
  });
  /** A face's served pictures for a scheme, at 1x, 2x and 3x; none where none was pictured. */
  const servedPictures = (
    file: string,
    px: number,
    scheme: "light" | "dark"
  ): [string, string, string] | undefined => {
    const at = (ratio: number) =>
      SERVED[`../../assets/caw-faces/${file}-${px}-${scheme}@${ratio}x.png`];
    const [one, two, three] = [at(1), at(2), at(3)];
    return one && two && three ? [one, two, three] : undefined;
  };

  /** A face's served picture for a scheme, as a CSS image; none where none was pictured. */
  const servedFace = (
    file: string,
    px: number,
    scheme: "light" | "dark"
  ): string | undefined => {
    const pictures = servedPictures(file, px, scheme);
    return pictures
      ? `image-set(${pictures.map((url, i) => `url("${url}") ${i + 1}x`).join(", ")})`
      : undefined;
  };

  /**
   * A face's served picture for each scheme, as a preload's `imagesrcset`
   * (the display's ratio is the one fetched): for a face the first paint
   * draws, whose picture is otherwise asked for only once the page is first
   * styled, the frame before it paints.
   */
  export const servedFaceSets = (
    file: string,
    px: number
  ): { light: string; dark: string } | undefined => {
    const set = (scheme: "light" | "dark") =>
      servedPictures(file, px, scheme)
        ?.map((url, i) => `${url} ${i + 1}x`)
        .join(", ");
    const [light, dark] = [set("light"), set("dark")];
    return light && dark ? { light, dark } : undefined;
  };
</script>

<script lang="ts">
  /**
   * Caw's still as a picture beside a word: `cawStill`'s shared drawing of
   * his file, copied onto this canvas in the frame that lays it out, after
   * that layout (frame-observer's `inside`), and again when the scheme
   * or the display changes. Copied as it mounted, its context laid the page
   * out again in the middle of the mount: each face a transcript's wheel
   * brought in cost its task a style and a layout (2.5ms on a CPU four
   * times slower, transcript-holds' steady wheel). A face put away is
   * painted when it is next laid out. Nothing plays and nothing fades.
   *
   * `size` is the side of his still's box, which is the face's layout box;
   * the canvas reaches CAW_STILL_BLEED past it on every side, unclipped, for
   * his dark rim. If the runtime or the file does not load, the box stays
   * empty.
   */
  import type { CawFile } from "./Caw.svelte";
  import {
    CAW_STILL_BLEED,
    cawStill,
    copyStill,
    whenDrawn,
  } from "./caw-still.svelte";

  let {
    status,
    size = 18,
    inherit = false,
  }: {
    status: CawFile;
    /** Side of his still's box in px: the face's layout box, and the size his still is drawn at. */
    size?: number;
    /**
     * The face's layout box takes its side from where it stands (`--side`
     * on its parent, where a container query decides it): the box stands
     * at its size from the first paint, and `size` is only the size his
     * still is drawn at, the box's as last read.
     */
    inherit?: boolean;
  } = $props();

  function paint(canvas: HTMLCanvasElement) {
    const file = status;
    const still = cawStill(file, size);
    const put = (picture: HTMLCanvasElement) => {
      copyStill(canvas, still, picture);
      // His own copy stands now: the served picture under it goes.
      canvas.dataset.painted = "";
    };
    const { picture: ready } = still;
    if (ready) {
      waiting.set(canvas, () => put(ready));
      facesOf().observe(canvas);
      return () => {
        if (waiting.delete(canvas)) {
          faces?.unobserve(canvas);
        }
      };
    }
    return whenDrawn(still, file, put);
  }
</script>

<span
  aria-hidden="true"
  data-caw-face
  class="relative inline-block flex-none size-(--side) pointer-events-none select-none"
  data-box
  style:--bleed="{CAW_STILL_BLEED}px"
  style:--side={inherit ? undefined : `${size}px`}
>
  <!-- A canvas is painted on whole device pixels wherever its row's layout
       puts it: the browser snaps a replaced box's painted rectangle to the
       grid, and the picture is copied one to one. So nothing moves it here: a
       sub-pixel translate to "align" it is a transform, which is not snapped,
       and it resamples the picture it was meant to sharpen. -->
  <!-- Under the canvas until it is painted, his picture served for the
       scheme (`servedFace`): the server's page draws him, where the canvas
       stood empty until the runtime had drawn him after takeover. -->
  <canvas
    class="absolute inset-canvas-inset size-canvas-side bg-contain bg-no-repeat bg-(image:--face-light) dark:bg-(image:--face-dark) data-painted:bg-none"
    style:--face-light={servedFace(status, size, "light")}
    style:--face-dark={servedFace(status, size, "dark")}
    {@attach paint}
  ></canvas>
</span>
