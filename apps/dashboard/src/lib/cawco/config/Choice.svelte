<script lang="ts" generics="T extends string">
  /**
   * A choice between a few named options: the kit's segmented control, on one
   * line (DESIGN.md, Segmented: one groove, never two rows). Where the row is
   * narrower than its segments, the segments first give up the room at their
   * sides, down to their words (the kit item's `fit`), so a phone's row holds
   * six short options whole: Effort's Unset to max at 390. Only a row
   * narrower than the words alone scrolls sideways under the house edge
   * fade; the scroller pads into an equal negative margin, so every
   * segment's touch area stays whole (DESIGN.md, The 44 Touch Rule).
   */
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
  import { clearOfFades } from "#lib/platform/motion/sideways.js";

  let {
    label,
    value,
    options,
    onchange,
    describedby,
  }: {
    label: string;
    /** The id of the line that says what the chosen one means, where one stands beside it. */
    describedby?: string;
    value: T;
    options: { value: T; label: string; disabled?: boolean }[];
    onchange: (next: T) => void;
  } = $props();

  /**
   * The chosen segment stands whole in the row, clear of the fades: when the
   * row scrolls, it is brought in by the least it takes whenever the choice
   * changes (sideways only; the page never moves for it).
   */
  function chosenInView(row: HTMLElement) {
    // Read so this runs again when the choice changes.
    if (!value) {
      return;
    }
    const item = row.querySelector<HTMLElement>(
      '[data-slot="toggle-group-item"][data-state="on"]'
    );
    const to = item ? clearOfFades(row, item) : null;
    if (to !== null) {
      row.scrollLeft = to;
    }
  }
</script>

<div
  data-slot="choice"
  class="kit-edge-fade no-scrollbar -m-items flex min-w-0 overflow-x-auto px-items pt-items fold-room-items"
  {@attach chosenInView}
>
  <ToggleGroup.Root
    aria-describedby={describedby}
    aria-label={label}
    class="min-w-0 flex-initial"
    onValueChange={(next) => {
      const picked = options.find((one) => one.value === next);
      if (picked) {
        onchange(picked.value);
      }
    }}
    type="single"
    {value}
  >
    {#each options as option (option.value)}
      <ToggleGroup.Item disabled={option.disabled} fit value={option.value}>
        {option.label}
      </ToggleGroup.Item>
    {/each}
  </ToggleGroup.Root>
</div>
