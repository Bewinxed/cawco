<script lang="ts">
  /**
   * A save the hub refused because the file moved since the edit began: what
   * differs, and the two ways on. The words of the edit stand under it,
   * untouched.
   */
  import { bringIntoView, scrollersOf } from "@cawco/core/bring-into-view";
  import { memoryWords as words } from "@cawco/core/words/memory";
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";

  let {
    children,
    busy,
    forcing,
    failed = false,
    onlatest,
    onmine,
  }: {
    /** What differs: a DiffView for each part that does. */
    children: Snippet;
    /** A save is out. */
    busy: boolean;
    /** That save is Save mine anyway. */
    forcing: boolean;
    /** The last Save mine anyway failed. */
    failed?: boolean;
    onlatest: () => void;
    onmine: () => void;
  } = $props();

  let box = $state<HTMLElement | null>(null);

  /**
   * Scrolls it into view for the save that was just refused, the focus and
   * the caret left where they are; at once with less motion. Save stands at
   * the page's foot, so a box opened over what was scrolled past was never
   * seen. One taller than its room shows its first line and what follows.
   */
  export function reveal() {
    const [scroller] = scrollersOf(box);
    const lede = box?.firstElementChild;
    if (!(box && lede && scroller)) {
      return;
    }
    const room = scroller.view.bottom - scroller.view.top;
    bringIntoView(box.offsetHeight > room ? lede : box, {
      behavior: motionOk.current ? "smooth" : "instant",
    });
  }
</script>

<Unfold
  ><!-- It lands with its section's heading over it. -->
  <div
    class="flex flex-col gap-items scroll-mt-12 scroll-mb-items"
    bind:this={box}
  >
    <p class="type-meta text-caution" role="alert">{words.changedElsewhere}</p>
    {@render children()}
    <div data-slot="acts" class="flex flex-wrap gap-items">
      <Button disabled={busy} onclick={onlatest} size="sm" variant="neutral">
        {words.takeLatest}
      </Button>
      <Button
        disabled={busy && !forcing}
        {failed}
        label={words.saveMine}
        onclick={onmine}
        pending={busy && forcing}
        pendingLabel={words.saving}
        size="sm"
        variant="neutral"
      />
    </div>
  </div></Unfold
>
