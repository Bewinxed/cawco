<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { chipsVariants } from "#lib/components/ui/chip/index.js";
  import { tv } from "#lib/utils.js";

  /**
   * How the options stand: `chips`, a row of option chips wrapping whole
   * chips (ui/chip `chipsVariants`); `grid`, the same chips on equal
   * columns, as many as hold a chip's least width (`--option-cell`), each
   * chip filling its column and its words wrapping inside it, so every
   * chip's leading edge stands on a column line and the rows never run
   * ragged (the owner's pin 2 on Home's question card: "where is there zero
   * alignment effort here"); `list`, one full-width row per option,
   * for options that carry a description under their label; `tiles`, equal
   * tiles on a grid of `--tiles-cols` columns (`--tiles-cols-phone` under the
   * phone line), each its name over its note (OptionTiles), every row as
   * tall as the tallest, so a grid of tiles never stands ragged.
   *
   * `rows` (tiles): `even`, every row as tall as the tallest; `own`, each
   * row as tall as what it holds, for tiles that stand under a picture of
   * their own (a reply's Pick, a design's directions), where an even row
   * would stretch a tile's name to its picture's height; `shown`, the same
   * for options that show their answer (OptionShown), the rows further
   * apart than a picture stands from its name. The tiles of one row share
   * their rows either way (each a subgrid).
   */
  const optionGroupVariants = tv({
    base: chipsVariants(),
    variants: {
      layout: {
        chips: "",
        grid: "grid grid-cols-[repeat(auto-fill,minmax(min(100%,var(--option-cell,--spacing(28))),1fr))]",
        list: "grid grid-cols-1",
        tiles:
          "grid grid-cols-(--tiles-cols) max-phone:grid-cols-(--tiles-cols-phone)",
      },
      rows: { even: "", own: "", shown: "" },
    },
    compoundVariants: [
      { layout: "tiles", rows: "even", class: "auto-rows-fr" },
      { layout: "tiles", rows: "own", class: "auto-rows-auto" },
      // Options that show their answer (OptionShown): each row as tall as
      // it holds, and `groups` between one option's name and the next
      // one's picture, twice the room from a picture to its own name, so
      // each name reads as its picture's (the owner's pin 26 on the
      // preview pick: "there's no visual separation to know which option
      // is which").
      { layout: "tiles", rows: "shown", class: "auto-rows-auto gap-y-groups" },
    ],
    defaultVariants: { layout: "chips", rows: "even" },
  });

  type OptionGroupLayout = VariantProps<typeof optionGroupVariants>["layout"];
  type OptionGroupRows = VariantProps<typeof optionGroupVariants>["rows"];
</script>

<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { cn, type WithElementRef } from "#lib/utils.js";
  import { setOptionGroup } from "./state.svelte.js";

  /**
   * A set of options answered by one pick, or by several: the roles of Base
   * UI's Radio Group and Checkbox Group (https://base-ui.com/react/components/radio-group,
   * https://base-ui.com/react/components/checkbox-group) and WAI-ARIA APG's
   * radio pattern (https://www.w3.org/WAI/ARIA/apg/patterns/radio/):
   * `radiogroup` of `radio`s for one pick, `group` of `checkbox`es for
   * several, one tab stop for the group. Its keys are APG's radio group in a
   * toolbar, where an arrow moves focus without checking: the arrows and
   * Home/End move focus, a click, a tap, Space or the option's digit picks,
   * and Enter never picks; the group hands Enter to its host (`onenter`),
   * whose own act it is. A digit is heard only while focus is in the group
   * (WCAG 2.1.4).
   *
   * `value` is the chosen set: one value at most for a single pick. A
   * single pick is shown by one mark that moves, in every group: the kit's
   * selection pill (`highlight`, `look: "card"`, the option's own picked
   * edge over its picked fill) glides from the option left to the one
   * chosen, across a wrap too, the way the segmented control's thumb
   * slides, and the options stand over it with no pick of their own (the
   * owner's pins: "do i have to repeat the morphing highlight feedback
   * every time"). An unpicked option under the pointer shows its ring
   * alone, never the pick's fill (the toggle's rule, pin 8).
   *
   * `readonly`: a record of a pick already made: its options stand at full
   * ink, the chosen one marked, each still reached by Tab and the arrows
   * and read as checked or not (several picks' checkboxes as read-only,
   * `aria-readonly`, which a checkbox takes and a radio does not), but a
   * press, Space or a digit changes nothing, and none of them tints under
   * the pointer or the press (`control-record`). What it records is said
   * in words beside it by its host.
   */
  let {
    ref = $bindable(null),
    value = $bindable([]),
    multiple = false,
    disabled = false,
    readonly = false,
    layout,
    rows,
    onenter,
    onkeydown,
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>, HTMLDivElement> & {
    value?: string[];
    /** Several options may be chosen at once. */
    multiple?: boolean;
    disabled?: boolean;
    /** A record of a pick already made: read as it stands, changed by no press. */
    readonly?: boolean;
    layout?: OptionGroupLayout;
    /** Tiles: every row as tall as the tallest, each as tall as it holds, or options that show their answer (OptionShown). */
    rows?: OptionGroupRows;
    /** Enter on an option: the host's own act (continue, send, answer). */
    onenter?: (event: KeyboardEvent) => void;
  } = $props();

  setOptionGroup({
    value: () => value,
    multiple: () => multiple,
    disabled: () => disabled,
    readonly: () => readonly,
    glide: () => !multiple,
    layout: () => layout ?? "chips",
    setValue: (next) => {
      value = next;
    },
  });

  /** Focus's steps by arrow: the options wrap, so either axis means the next one. */
  const STEPS: Record<string, number | undefined> = {
    ArrowRight: 1,
    ArrowDown: 1,
    ArrowLeft: -1,
    ArrowUp: -1,
  };

  /** This group's own options that can take focus, in the order they stand. */
  function ownOptions(root: HTMLElement): HTMLButtonElement[] {
    return [
      ...root.querySelectorAll<HTMLButtonElement>('[data-slot="option"]'),
    ].filter(
      (option) =>
        option.closest('[data-slot="option-group"]') === root &&
        !option.disabled
    );
  }

  /** Where an arrow, Home or End takes focus from option `at` of `count`; null for any other key. */
  function stepTo(
    key: string,
    at: number,
    count: number,
    root: HTMLElement
  ): number | null {
    if (key === "Home") {
      return 0;
    }
    if (key === "End") {
      return count - 1;
    }
    const step = STEPS[key];
    if (!step) {
      return null;
    }
    const across = key === "ArrowLeft" || key === "ArrowRight";
    const flip = across && getComputedStyle(root).direction === "rtl";
    return (at + (flip ? -step : step) + count) % count;
  }

  /** A key the group never takes: a chord, or a key still being composed. */
  const passes = (event: KeyboardEvent): boolean =>
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.isComposing;

  /** A digit: the option wearing it, pressed as a click presses it (its own handler first). */
  function pressDigit(event: KeyboardEvent, options: HTMLButtonElement[]) {
    const option = options.find((o) => o.dataset.digit === event.key);
    if (!option) {
      return;
    }
    event.preventDefault();
    option.focus();
    option.click();
  }

  function keydown(event: KeyboardEvent & { currentTarget: HTMLDivElement }) {
    onkeydown?.(event);
    if (passes(event)) {
      return;
    }
    const root = event.currentTarget;
    const options = ownOptions(root);
    const at = options.findIndex(
      (option) => event.target instanceof Node && option.contains(event.target)
    );
    if (at === -1) {
      return;
    }
    if (event.key === "Enter") {
      // The button's own Enter would press the option: Enter never picks.
      event.preventDefault();
      if (!event.shiftKey) {
        onenter?.(event);
      }
      return;
    }
    if (event.key >= "1" && event.key <= "9") {
      pressDigit(event, options);
      return;
    }
    const next = stepTo(event.key, at, options.length, root);
    if (next !== null) {
      event.preventDefault();
      options[next]?.focus();
    }
  }
</script>

<!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: a radiogroup is a composite widget; its keys are the group's own (WAI-ARIA APG radio pattern). -->
<!-- biome-ignore lint/a11y/noStaticElementInteractions: its role is radiogroup or group, set from `multiple`. -->
<div
  class={cn(
    optionGroupVariants({ layout, rows }),
    !multiple && "isolate",
    className
  )}
  aria-disabled={disabled || undefined}
  data-layout={layout ?? "chips"}
  data-slot="option-group"
  onkeydown={keydown}
  role={multiple ? "group" : "radiogroup"}
  bind:this={ref}
  {...restProps}
  {@attach multiple
    ? undefined
    : highlight({
        // Each option is a row, but one that shows its answer, whose card
        // (OptionShown) is the row: it draws its own raised ground, and the
        // pill rings it.
        rows: '[data-slot="option-shown"], [data-slot="option"]:not([data-slot="option-shown"] > *)',
        selected:
          '[data-slot="option-shown"]:has(> [aria-checked="true"]), [data-slot="option"][aria-checked="true"]:not([data-slot="option-shown"] > *)',
        axis: "xy",
        ghost: false,
        look: "card",
        bases: true,
      })}
>
  {@render children?.()}
</div>
