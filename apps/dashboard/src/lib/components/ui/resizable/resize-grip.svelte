<script lang="ts">
  /**
   * A grip that resizes one box by one length, where no pane group holds
   * the boxes (paneforge lays panes out in a flex row of its own; a card's
   * columns are a grid): a column's width, a card's height. The house
   * divider (`LINE`, resizable-handle) drawn between two columns (`line`),
   * or nothing at rest on a box's own edge (`edge`), its band under the
   * pointer and held, wider under a finger. A drag tracks the pointer one
   * to one from the length it started at (`value`), clamped to `min` and
   * `max`; the page under it
   * is covered for the drag's length by one box showing the resize cursor,
   * as the pane divider's is (`resizable-cover`). Focused, the arrows along
   * its axis step it by `items` (by `sections` with Shift), Home and End
   * take it to its ends, and a double click puts its default back
   * (`onreset`). It says each length as it goes (`onresize`), `done` once
   * the drag or the key lets go, for what keeps it.
   */
  import { Portal } from "bits-ui";
  import { cn } from "#lib/utils.js";
  import { LINE } from "./resizable-handle.svelte";

  /** A step of the arrows: `items`, and `sections` with Shift (theme.css). */
  const STEP = 8;
  const STEP_BIG = 32;

  let {
    axis,
    value,
    min,
    max,
    label,
    grows = "forward",
    look = "line",
    placed = false,
    away = false,
    class: className,
    onresize,
    onreset,
    ...rest
  }: {
    /** The axis the length runs along: `x` a width, `y` a height. */
    axis: "x" | "y";
    /** The length it stands at, px. */
    value: number;
    min: number;
    max: number;
    /** What it resizes, read out: "Resize the question card". */
    label: string;
    /** `back`: the length grows as the pointer goes up or left (a grip on a box's top edge). */
    grows?: "forward" | "back";
    /** The house divider between two columns, or a box's own edge with no line at rest. */
    look?: "line" | "edge";
    /** Shown only where the layout it stands in places it (a card's columns, theme.css `ask-columns`); put away elsewhere. */
    placed?: boolean;
    /** Put away while what it sizes is not there to size (a card on the composer's stack not standing whole): no press, no focus, nothing read out. Kept mounted, so its listeners stay. */
    away?: boolean;
    class?: string;
    onresize: (px: number, done: boolean) => void;
    onreset: () => void;
    /** Its hooks for the layout it stands in (`data-*`). */
    [data: `data-${string}`]: unknown;
  } = $props();

  /** How it is held: by a pointer's drag, by the keys while focused, or not. */
  let active = $state<"pointer" | "keyboard" | null>(null);
  let start: { at: number; value: number; id: number } | null = null;
  let last = 0;

  const clamp = (px: number): number =>
    Math.round(Math.min(max, Math.max(min, px)));
  const along = (event: PointerEvent): number =>
    axis === "x" ? event.clientX : event.clientY;

  function down(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the browser no longer tracks (a script's): it moves the grip all the same.
    }
    start = { at: along(event), value, id: event.pointerId };
    last = value;
    active = "pointer";
  }

  function move(event: PointerEvent) {
    if (!start || event.pointerId !== start.id) {
      return;
    }
    const travel = along(event) - start.at;
    last = clamp(start.value + (grows === "back" ? -travel : travel));
    onresize(last, false);
  }

  function up(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (!start || event.pointerId !== start.id) {
      return;
    }
    const moved = last !== start.value;
    start = null;
    active = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    // A press that never moved (half a double click) keeps nothing.
    if (moved) {
      onresize(last, true);
    }
  }

  /** Where a key takes the length: an arrow along its axis a step, Home and End its ends; none for any other key. */
  function keyed(event: KeyboardEvent): number | null {
    const step = event.shiftKey ? STEP_BIG : STEP;
    const keys: Record<string, number> = {
      [axis === "x" ? "ArrowRight" : "ArrowUp"]: value + step,
      [axis === "x" ? "ArrowLeft" : "ArrowDown"]: value - step,
      Home: min,
      End: max,
    };
    return keys[event.key] ?? null;
  }

  function key(event: KeyboardEvent) {
    const next = keyed(event);
    if (next === null) {
      return;
    }
    event.preventDefault();
    active = "keyboard";
    onresize(clamp(next), true);
  }
</script>

<!-- A separator a reader hears with its length and its ends (WAI-ARIA,
     window splitter): a width's line is vertical, a height's horizontal. -->
<hr
  aria-label={label}
  aria-orientation={axis === "x" ? "vertical" : "horizontal"}
  aria-valuemax={Math.round(max)}
  aria-valuemin={Math.round(min)}
  aria-valuenow={Math.round(value)}
  class={cn(
    "relative m-0 overflow-visible border-0 touch-none select-none outline-none",
    "after:absolute after:content-['']",
    axis === "x"
      ? "h-auto w-px cursor-ew-resize after:inset-y-0 after:left-1/2 after:w-3 coarse:after:w-5 after:-translate-x-1/2"
      : "h-px cursor-ns-resize after:inset-x-0 after:top-1/2 after:h-3 coarse:after:h-5 after:-translate-y-1/2",
    LINE,
    look === "edge" && "bg-transparent",
    (placed || away) && "hidden",
    className
  )}
  data-active={active ?? undefined}
  data-direction={axis === "y" ? "vertical" : undefined}
  data-slot="resize-grip"
  ondblclick={onreset}
  onfocusout={() => {
    if (active === "keyboard") {
      active = null;
    }
  }}
  onkeydown={key}
  onlostpointercapture={() => {
    start = null;
    if (active === "pointer") {
      active = null;
    }
  }}
  onpointercancel={up}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  tabindex="0"
  {...rest}
/>
{#if active === "pointer"}
  <Portal>
    <div
      aria-hidden="true"
      class={[
        "fixed inset-0 z-(--layer-top) touch-none select-none",
        axis === "x" ? "cursor-ew-resize" : "cursor-ns-resize",
      ]}
      data-slot="resizable-cover"
    ></div>
  </Portal>
{/if}
