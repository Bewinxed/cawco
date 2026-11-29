<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
  import { chipsVariants } from "#lib/components/ui/chip/index.js";
  import { tv } from "#lib/utils.js";

  /**
   * How the options stand: `chips`, a row of option chips wrapping whole
   * chips (ui/chip `chipsVariants`); `list`, one full-width row per option,
   * for options that carry a description under their label; `tiles`, equal
   * tiles on a grid of `--tiles-cols` columns (`--tiles-cols-phone` under the
   * phone line), each its name over its note (OptionTiles), every row as
   * tall as the tallest, so a grid of tiles never stands ragged.
   */
  const optionGroupVariants = tv({
    base: chipsVariants(),
    variants: {
      layout: {
        chips: "",
        list: "grid grid-cols-1",
        tiles:
          "grid auto-rows-fr grid-cols-(--tiles-cols) max-phone:grid-cols-(--tiles-cols-phone)",
      },
    },
    defaultVariants: { layout: "chips" },
  });

  type OptionGroupLayout = VariantProps<typeof optionGroupVariants>["layout"];
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import {
    type FrameObserver,
    frameObserver,
  } from "#lib/platform/frame-observer.js";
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
   * `value` is the chosen set: one value at most for a single pick.
   */
  let {
    ref = $bindable(null),
    value = $bindable([]),
    multiple = false,
    disabled = false,
    glide = true,
    layout,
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
    /**
     * One pick whose mark moves: the kit's selection pill (`highlight`,
     * `look: "card"`, the chip's own picked edge over its picked fill) glides
     * from the option left to the one chosen, across a wrap too, the way
     * the segmented control's thumb slides; the options stand over it with
     * no fill or edge of their own while chosen. In chips or a list the
     * chosen mark travels with it: one shared mark springs from the ring
     * left to the ring chosen (`travels`). On unless turned off.
     */
    glide?: boolean;
    layout?: OptionGroupLayout;
    /** Enter on an option: the host's own act (continue, send, answer). */
    onenter?: (event: KeyboardEvent) => void;
  } = $props();

  setOptionGroup({
    value: () => value,
    multiple: () => multiple,
    disabled: () => disabled,
    glide: () => glide && !multiple,
    layout: () => layout ?? "chips",
    setValue: (next) => {
      value = next;
    },
  });

  /**
   * One pick gliding, with a ring on each option (chips or a list, not
   * tiles): the chosen mark is one shared mark over the rings, which all
   * stay empty, and it springs from the ring left to the ring chosen
   * (--duration-slow, --ease-spring, on `translate` alone), alongside the
   * pill. It lands at once on its first pick, when the group's box
   * changes, and with less motion.
   */
  const travels = $derived(
    glide && !multiple && (layout ?? "chips") !== "tiles"
  );
  /** The shared mark's place, from the group's padding box; null with nothing chosen. */
  let markAt = $state<{ x: number; y: number } | null>(null);
  /** Whether the mark's last move springs, or lands at once. */
  let springs = $state(false);

  /**
   * Where the shared mark goes, read on the layout a delivery has just done
   * (frameObserver `inside`): the chosen ring's place in the group. Answered
   * by its write, so no read here lays the page out.
   */
  function measureMark(root: HTMLElement, spring: boolean): () => void {
    const ring = [
      ...root.querySelectorAll<HTMLElement>(
        '[data-slot="option"][aria-checked="true"] [data-slot="option-mark"]'
      ),
    ].find((one) => one.closest('[data-slot="option-group"]') === root);
    if (!ring) {
      return () => {
        markAt = null;
      };
    }
    const box = root.getBoundingClientRect();
    const at = ring.getBoundingClientRect();
    const next = {
      x: at.left - box.left - root.clientLeft + root.scrollLeft,
      y: at.top - box.top - root.clientTop + root.scrollTop,
    };
    return () => {
      springs = spring && markAt !== null;
      markAt = next;
    };
  }

  /** The group's own size observer, while the mark travels; a pick asks it to read again. */
  let markSizes: FrameObserver | undefined;
  /** Whether the next read is a pick's, which springs. */
  let pickedSince = false;

  // A new pick: read where its ring stands in the next delivery.
  $effect(() => {
    if (!travels) {
      return;
    }
    value.join();
    untrack(() => {
      pickedSince = true;
      if (markSizes && !markSizes.readInFrame()) {
        markSizes.readNext();
      }
    });
  });

  /** The group's box changing (a wrap, a new width) moves the rings: the mark follows at once. */
  const followBox = (root: HTMLElement) => {
    const sizes = frameObserver(null, {
      inside: () => {
        const spring = pickedSince;
        pickedSince = false;
        return measureMark(root, spring);
      },
    });
    sizes.observe(root);
    markSizes = sizes;
    return () => {
      sizes.disconnect();
      markSizes = undefined;
    };
  };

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
  class={cn(optionGroupVariants({ layout }), travels && "relative", className)}
  aria-disabled={disabled || undefined}
  data-layout={layout ?? "chips"}
  data-slot="option-group"
  onkeydown={keydown}
  role={multiple ? "group" : "radiogroup"}
  bind:this={ref}
  {...restProps}
  {@attach glide && !multiple
    ? highlight({
        rows: '[data-slot="option"]',
        selected: '[data-slot="option"][aria-checked="true"]',
        axis: "xy",
        ghost: false,
        look: "card",
      })
    : undefined}
  {@attach travels ? followBox : undefined}
>
  {@render children?.()}
  {#if travels}
    <span
      aria-hidden="true"
      class="pointer-events-none absolute top-0 left-0 z-3 size-icon-md translate-x-(--mark-x) translate-y-(--mark-y) rounded-pill radio-on data-springs:motion-safe:transition-[translate] data-springs:motion-safe:duration-(--duration-slow) data-springs:motion-safe:ease-spring not-data-placed:opacity-0"
      data-placed={markAt !== null || undefined}
      data-slot="option-chosen-mark"
      data-springs={springs || undefined}
      style:--mark-x={markAt ? `${markAt.x}px` : undefined}
      style:--mark-y={markAt ? `${markAt.y}px` : undefined}
    ></span>
  {/if}
</div>
