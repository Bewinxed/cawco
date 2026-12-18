<script lang="ts">
  import { wellVariants } from "#lib/components/ui/well/index.js";

  /** A repository's social image: its 2:1 card (GitHub's 1280 by 640), the whole picture in it; a picture of another shape stands in its middle. */
  let { src }: { src: string } = $props();
</script>

<span
  class={wellVariants({
    flush: true,
    class:
      "relative block aspect-2/1 w-full max-w-64 overflow-clip fold-flat rounded-xs outline-1 -outline-offset-1 outline-image-edge",
  })}
>
  <img
    alt=""
    class="absolute inset-0 size-full object-contain"
    decoding="async"
    {src}
  />
</span>
