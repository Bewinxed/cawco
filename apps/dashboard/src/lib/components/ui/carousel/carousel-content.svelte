<script lang="ts">
  import emblaCarouselSvelte from "embla-carousel-svelte";
  import { fromAction } from "svelte/attachments";
  import type { HTMLAttributes } from "svelte/elements";
  import { on } from "svelte/events";
  import { cn, type WithElementRef } from "#lib/utils.js";
  import { type EmblaCarouselConfig, getEmblaContext } from "./context.js";

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();

  const emblaCtx = getEmblaContext("<Carousel.Content/>");
  const config = $derived<EmblaCarouselConfig>({
    options: {
      container: "[data-embla-container]",
      slides: "[data-embla-slide]",
      ...emblaCtx.options,
      axis: emblaCtx.orientation === "horizontal" ? "x" : "y",
    },
    plugins: emblaCtx.plugins,
  });
</script>

<div
  class="overflow-hidden fold-flat"
  data-slot="carousel-content"
  {@attach (node) =>
    on(node, "emblaInit", (event) => {
      if (event instanceof CustomEvent) {
        emblaCtx.onInit(event);
      }
    })}
  {@attach fromAction(emblaCarouselSvelte, () => config)}
>
  <div
    class={cn(
      "flex",
      emblaCtx.orientation === "horizontal"
        ? "-ms-items"
        : "-mt-items flex-col",
      className
    )}
    data-embla-container=""
    bind:this={ref}
    {...restProps}
  >
    {@render children?.()}
  </div>
</div>
