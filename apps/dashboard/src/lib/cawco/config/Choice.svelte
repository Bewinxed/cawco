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
   *
   * With `folds`, for options whose names can fill a phone's row: where the
   * segments would stand with less than the row's own side room between
   * their words, the choice is the kit's Select, its options one under
   * another. The segments stay laid out unseen, so the room they need is
   * read off them and they come back as soon as it is there.
   */
  import * as Select from "#lib/components/ui/select/index.js";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { clearOfFades } from "#lib/platform/motion/sideways.js";

  let {
    label,
    value,
    options,
    onchange,
    describedby,
    id,
    folds = false,
  }: {
    label: string;
    /** The id of the line that says what the chosen one means, where one stands beside it. */
    describedby?: string;
    value: T;
    options: { value: T; label: string; disabled?: boolean }[];
    onchange: (next: T) => void;
    /** The control's id, where a label points at it. */
    id?: string;
    /** Too many or too long names for a narrow row: there it is a Select. */
    folds?: boolean;
  } = $props();

  /** The row holds its options' words too tightly to tell them apart. */
  let tight = $state(false);
  const pick = (next: string) => {
    const picked = options.find((one) => one.value === next);
    if (picked) {
      onchange(picked.value);
    }
  };
  /** Whether the words, each a side room from the next, are wider than the row. */
  function crowded(row: HTMLElement): boolean {
    const style = getComputedStyle(row);
    const side = Number.parseFloat(style.paddingInlineStart) || 0;
    const room =
      row.clientWidth - side - (Number.parseFloat(style.paddingInlineEnd) || 0);
    const items = [
      ...row.querySelectorAll<HTMLElement>('[data-slot="toggle-group-item"]'),
    ];
    const words = items.reduce(
      (sum, item) =>
        sum +
        [...item.children].reduce(
          (left, end) => left - end.getBoundingClientRect().width,
          item.getBoundingClientRect().width
        ),
      0
    );
    return words + side * items.length > room;
  }
  const readRoom = frameSize(crowded, (next) => {
    tight = folds && next;
  });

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

{#snippet segments()}
  <div
    data-slot="choice"
    class="kit-edge-fade no-scrollbar -m-items flex min-w-0 overflow-x-auto px-items pt-items fold-room-items data-tight:invisible data-tight:absolute data-tight:inset-x-0 data-tight:h-0"
    data-tight={tight || undefined}
    inert={tight}
    {@attach chosenInView}
    {@attach folds && readRoom}
  >
    <ToggleGroup.Root
      aria-describedby={describedby}
      aria-label={label}
      class="min-w-0 flex-initial"
      onValueChange={pick}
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
{/snippet}

{#if folds}
  <div data-slot="choice-room" class="relative flex min-w-0 flex-col">
    {@render segments()}
    {#if tight}
      <Select.Root onValueChange={pick} type="single" {value}>
        <Select.Trigger
          {id}
          aria-describedby={describedby}
          aria-label={label}
          class="w-full"
          look="field"
          >{options.find((one) => one.value === value)?.label}</Select.Trigger
        >
        <Select.Content>
          {#each options as option (option.value)}
            <Select.Item
              disabled={option.disabled}
              label={option.label}
              value={option.value}
            />
          {/each}
        </Select.Content>
      </Select.Root>
    {/if}
  </div>
{:else}
  {@render segments()}
{/if}
