<script lang="ts">
  /**
   * A template pose as a picture: `cawPose`'s shared drawing of the pose's
   * file, copied onto this canvas, and again when the scheme or the display
   * changes. A pose is a rest with no drawn enter, so the first time his
   * picture lands here he fades in as the apps bring in a file with none
   * (assets/mascot/README.md, Contract: opacity 0 to 1 and scale from
   * --press-scale over --duration-slow on --ease-out), then rests; with less motion
   * he is simply there. No Rive runs here once he is drawn.
   *
   * `size` is the picture's side, his whole artboard, which is the pose's
   * layout box. If the runtime or the file does not load, the box stays
   * empty.
   */
  import type { CawPose } from "./Caw.svelte";
  import { cawPose, copyStill, whenDrawn } from "./caw-still.svelte";

  let {
    pose,
    size,
  }: {
    pose: CawPose;
    /** Side of his artboard in px: the pose's layout box. */
    size: number;
  } = $props();

  /** He has come in, fading up as he is first painted: a repaint for another scheme or display is simply there. */
  let landed = $state(false);

  function paint(canvas: HTMLCanvasElement) {
    const file = pose;
    const still = cawPose(file, size);
    const put = (picture: HTMLCanvasElement) => {
      copyStill(canvas, still, picture);
      landed = true;
    };
    if (still.picture) {
      put(still.picture);
      return;
    }
    return whenDrawn(still, file, put);
  }
</script>

<span
  aria-hidden="true"
  class="block flex-none size-(--side) pointer-events-none select-none"
  style:--side="{size}px"
>
  <canvas
    class="block size-full motion-safe:data-landed:animate-pose-in"
    data-landed={landed || undefined}
    {@attach paint}
  ></canvas>
</span>
