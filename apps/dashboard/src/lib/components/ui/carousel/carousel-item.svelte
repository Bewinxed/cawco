<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";

  /** One slide: the carousel's whole width. */
  let { children, ...restProps }: HTMLAttributes<HTMLDivElement> = $props();
</script>

<!-- biome-ignore lint/a11y/useSemanticElements: fieldset would add unwanted default border/legend semantics to a carousel slide -->
<div
  aria-roledescription="slide"
  class="min-w-0 shrink-0 grow-0 basis-full"
  data-slot="carousel-item"
  role="group"
  {...restProps}
>
  {@render children?.()}
</div>
