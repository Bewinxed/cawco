<script lang="ts">
  /**
   * Home with one press made once it has drawn, for the builder's reading:
   * the design card's directions opened large together (the open act beside a
   * drawing's name, NeedPreview), or every thing that needs him laid out
   * past the first screen (its category's Show more). No state of the
   * product reaches either but the press, so the fixture makes it.
   */
  import { tick } from "svelte";
  import HomeShapeLive from "./home-shape-live.svelte";

  let { press }: { press: "directions" | "needs" } = $props();

  /** Where each press is made. */
  const TARGET = {
    directions: '[data-kind="preview"] [data-slot="option-open"] button',
    needs: "[data-head] > :first-child button",
  } as const;

  /** Frames it waits for its target, which stands once Home has laid out. */
  const FRAMES = 60;

  $effect(() => {
    const target = TARGET[press];
    let left = FRAMES;
    let frame = 0;
    const find = (): void => {
      const button = document.querySelector<HTMLButtonElement>(target);
      if (button) {
        button.click();
      } else if (left > 0) {
        left -= 1;
        frame = requestAnimationFrame(find);
      }
    };
    tick().then(find);
    return () => cancelAnimationFrame(frame);
  });
</script>

<HomeShapeLive />
