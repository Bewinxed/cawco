<script lang="ts">
  /**
   * The end of a row with no box of its own that opens something (a task's
   * title, a to-do): the "›" its neighbours in a
   * box always wear, in their column, while the pointer is on it,
   * and always where there is no pointer to show it. The row takes no ground: over a raised
   * row, filled too, there were two alike and neither read as the one pointed
   * at (the owner's pin, 26 December 2026, "double highlight"). It stands in
   * a `group/row`, whose words take the line under them.
   */
  import { IconChevronRight } from "#lib/icons.js";

  let {
    linked = false,
  }: {
    /** A chip brought the person to its row: it stands as pointed at. */
    linked?: boolean;
  } = $props();
</script>

<span
  class={[
    "ms-auto grid h-lh w-icon-16 flex-none place-items-center text-tx-2 transition-opacity",
    !linked && "can-hover:opacity-0 can-hover:group-hover/row:opacity-100",
  ]}
>
  <IconChevronRight aria-hidden="true" class="size-icon-16" />
</span>
