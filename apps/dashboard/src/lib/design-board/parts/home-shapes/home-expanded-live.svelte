<script lang="ts">
  /**
   * Home with the design card's directions opened large together (its one
   * Expand, NeedPreview), for the builder's reading: no state of the
   * product reaches the open dialog but the press, so the fixture makes
   * it once Home has drawn.
   */
  import { tick } from "svelte";
  import HomeShapeLive from "./home-shape-live.svelte";

  $effect(() => {
    tick().then(() => {
      document
        .querySelector<HTMLButtonElement>(
          '[data-kind="preview"] button[aria-haspopup="dialog"]'
        )
        ?.click();
    });
  });
</script>

<HomeShapeLive />
