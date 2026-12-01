<script lang="ts">
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  /**
   * Layout in use. Layers: the four planes stacked as the product stacks them,
   * each piece on its real z-index token, so their order on the board is the
   * order on screen. Containers: a real row list at either side of the
   * `xs` tier, where its second line moves from beside its mark to under it.
   * Breakpoints follow the viewport, which one frame can't change; the
   * graph's width switch shows them.
   */
  import RowFrame from "#lib/components/ui/row/row-frame.svelte";
  import theme from "../tokens/theme.css?raw";

  const LAYERS = [
    {
      name: "Toasts and the screen's edges",
      token: "top",
      z: "z-(--layer-top)",
    },
    {
      name: "Popovers, menus, dialogs, tooltips",
      token: "float",
      z: "z-(--layer-float)",
    },
    {
      name: "Sheets and Caw's float",
      token: "sheet",
      z: "z-(--layer-sheet)",
    },
    {
      name: "The top bar and the bulk bar",
      token: "bar",
      z: "z-(--layer-bar)",
    },
  ];

  /**
   * A plane's z-index as its token declares it in the theme: the value
   * every layer of the product stands on, read from the source, never off
   * the drawn element (a computed-style read laid the board out as it
   * mounted).
   */
  const zOf = (token: string) =>
    theme.match(new RegExp(`--layer-${token}:\\s*([^;]+);`, "u"))?.[1]?.trim();
</script>

<div class="flex flex-col gap-space-6">
  <figure class="flex min-w-0 flex-col gap-space-2">
    <figcaption class="text-tx-2 type-meta">Layers, back to front</figcaption>
    <!-- A plane is no wider than the box less how far the front plane is
         moved in (`--plane-reach`), so the front one ends inside the box
         on a phone too. -->
    <div
      class="relative isolate grid h-72"
      style:--plane-reach={`calc(${LAYERS.length - 1} * var(--spacing-space-8))`}
    >
      {#each LAYERS as layer, index (layer.token)}
        <div
          class={[
            elevatedVariants({
              look: "float",
              class:
                "col-start-1 row-start-1 h-28 w-64 max-w-[calc(100%-var(--plane-reach))] translate-x-(--plane-x) translate-y-(--plane-y) p-space-3",
            }),
            layer.z,
          ]}
          data-level={LAYERS.length - index}
          style:--plane-x={`calc(${LAYERS.length - 1 - index} * var(--spacing-space-8))`}
          style:--plane-y={`calc(${LAYERS.length - 1 - index} * (var(--spacing-space-8) + var(--spacing-space-4)))`}
        >
          <p class="type-label">{layer.name}</p>
          <p class="text-tx-2 tabular-nums type-meta">
            {layer.token} · z {zOf(layer.token)}
          </p>
        </div>
      {/each}
    </div>
  </figure>

  <figure class="flex min-w-0 flex-col gap-space-2">
    <figcaption class="text-tx-2 type-meta">
      Containers: the same rows in a box under 320px and over it. Under, the
      line below a row moves under its mark
    </figcaption>
    <div class="flex flex-wrap items-start gap-space-4">
      <div class="w-72"><RowFrame withBelow /></div>
      <div class="w-96"><RowFrame withBelow /></div>
    </div>
  </figure>

  <p class="text-tx-2 type-meta">
    Breakpoints: phone under 640px, desk from 900px. They follow the window, so
    switch this graph's width to 390 or 1440 to see them.
  </p>
</div>
