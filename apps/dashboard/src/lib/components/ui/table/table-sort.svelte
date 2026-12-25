<script lang="ts">
  /**
   * A column head that sorts its table at a press: the head's own words in
   * the head's own type, and while its column holds the order, full ink and
   * the way it runs. The arrow takes no room: the words stand where they
   * stand unsorted, on the edge of what is under them, and the arrow hangs
   * beside them on the column's inner side, centred on their line. The head
   * around it says `aria-sort`.
   */
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import { IconChevronDown, IconChevronUp } from "#lib/icons.js";

  let {
    sorted,
    edge,
    children,
    ...rest
  }: HTMLButtonAttributes & {
    /** Which way its column orders the rows; false while another does. */
    sorted: false | "asc" | "desc";
    /** Its column stands on its end edge. */
    edge?: "end";
    children: Snippet;
  } = $props();

  const Arrow = $derived(sorted === "asc" ? IconChevronUp : IconChevronDown);
</script>

<!-- A button's own words take no case from the head: it asks for it. -->
<button
  class={[
    "relative cursor-pointer whitespace-nowrap [text-transform:inherit] rounded-xs text-inherit focus-inset hitbox hitbox:pointer-area pointer-coarse:hitbox:touch-area can-hover:hover:text-tx",
    sorted && "text-tx",
  ]}
  data-slot="table-sort"
  type="button"
  {...rest}
>
  {@render children()}
  {#if sorted}
    <Arrow
      aria-hidden="true"
      class={[
        "absolute inset-y-0 my-auto size-icon-16",
        edge === "end" ? "end-full me-inside" : "start-full ms-inside",
      ]}
    />
  {/if}
</button>
