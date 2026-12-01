<script lang="ts" module>
  /** A grip: the padding across, the padding down, the corner. */
  export type Grip = "across" | "down" | "corner";
</script>

<script lang="ts">
  /**
   * The Tune tool's grips on the chosen element (tsk-618): small capsules
   * of the house's glass (the bar glass's material, its hairline edge and
   * tile shadow), so they read as a light layer over the element and leave
   * it whole to judge (the owner, 2026-12-01: "more subtle, more liquid
   * glass style, and it will not prevent the user from seeing the element
   * they're editing"). One sits in the middle of each side's padding and
   * one in the corner. At rest each is a slim capsule; under the pointer it
   * widens and takes the selection's edge; held, it fills with the
   * selection's ink, and the step it stands on floats by the hand in a
   * glass capsule. Dragging a side's grip in toward the content opens that
   * axis's padding a step at a time, out closes it; the corner's grip in
   * rounds the corner. Under a finger each grip carries the 44 touch area;
   * arrow keys on a focused grip step it, as on the face's field. Grips and
   * fields set the same values, so a drag moves the field and a field
   * moves the grip with the edge it sits on.
   */
  import type { Marked } from "./TuneMarks.svelte";

  let {
    marked,
    across,
    down,
    corner,
    shown = null,
    onstep,
    onactive,
  }: {
    marked: Marked;
    /** Each axis's step as words, said while its grip is held. */
    across: string;
    down: string;
    corner: string;
    /** A grip drawn under the pointer or held as the page opens (a state to judge). */
    shown?: { grip: Grip; as: "hover" | "held" } | null;
    /** A grip moved its value `by` steps. */
    onstep: (which: Grip, by: number) => void;
    /** The grip under the pointer or held, or none, and whether it is held: the stage marks the padding it sets, and says a held grip's step in the element's tag. */
    onactive?: (which: Grip | null, held: boolean) => void;
  } = $props();
  let pointed = $state<Grip | null>(null);
  $effect(() => {
    onactive?.(held ?? pointed ?? shown?.grip ?? null, heldNow !== null);
  });

  /** The corner's grip stands this far in from the corner, px (`--spacing-space-3`). */
  const CORNER_IN = 11;
  /** A pointer moves this far for one step. */
  const STEP_PX = 10;
  let held = $state<Grip | null>(null);
  let from = { x: 0, y: 0, stepped: 0 };
  const heldNow = $derived(held ?? (shown?.as === "held" ? shown.grip : null));
  const hoverNow = $derived(shown?.as === "hover" ? shown.grip : null);

  const grip =
    (which: Grip, sign: { x: number; y: number }) => (node: HTMLElement) => {
      const press = (event: PointerEvent) => {
        event.preventDefault();
        event.stopPropagation();
        try {
          node.setPointerCapture(event.pointerId);
        } catch {
          // A pointer the platform no longer tracks: the drag goes on uncaptured.
        }
        held = which;
        from = { x: event.clientX, y: event.clientY, stepped: 0 };
      };
      const move = (event: PointerEvent) => {
        if (held !== which) {
          return;
        }
        const along =
          (event.clientX - from.x) * sign.x + (event.clientY - from.y) * sign.y;
        const steps = Math.trunc(along / STEP_PX);
        if (steps !== from.stepped) {
          onstep(which, steps - from.stepped);
          from.stepped = steps;
        }
      };
      const up = () => {
        held = null;
      };
      const enter = () => {
        pointed = which;
      };
      const leave = () => {
        pointed = null;
      };
      const key = (event: KeyboardEvent) => {
        const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[
          event.key
        ];
        if (by !== undefined) {
          event.preventDefault();
          onstep(which, by);
        }
      };
      node.addEventListener("pointerdown", press);
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", up);
      node.addEventListener("pointercancel", up);
      node.addEventListener("keydown", key);
      node.addEventListener("pointerenter", enter);
      node.addEventListener("pointerleave", leave);
      return () => {
        node.removeEventListener("pointerenter", enter);
        node.removeEventListener("pointerleave", leave);
        node.removeEventListener("pointerdown", press);
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", up);
        node.removeEventListener("pointercancel", up);
        node.removeEventListener("keydown", key);
      };
    };

  const { box, pad } = $derived(marked);
  /** Where each grip stands, px on the drawing. */
  const at = $derived<Record<Grip, { x: number; y: number }>>({
    across: { x: box.x + pad.left / 2, y: box.y + box.h / 2 },
    down: { x: box.x + box.w / 2, y: box.y + pad.top / 2 },
    corner: { x: box.x + box.w - CORNER_IN, y: box.y + CORNER_IN },
  });
  const words = $derived<Record<Grip, string>>({ across, down, corner });
  const NAMES: Record<Grip, string> = {
    across: "Padding left and right",
    down: "Padding top and bottom",
    corner: "Corner radius",
  };
  /** A grip's look now: held, under the pointer, or at rest. */
  const stateOf = (which: Grip): "held" | "hover" | "rest" => {
    if (heldNow === which) {
      return "held";
    }
    return hoverNow === which ? "hover" : "rest";
  };
  /** The house's glass, as the bar's capsules draw it (bar-glass), solid where transparency is reduced. */
  const GLASS =
    "border border-border-hairline bg-material-panel shadow-tile glass-backdrop contrast-more:border-border-contrast contrast-more:bg-surface-raised reduced-transparency:border-border-contrast reduced-transparency:bg-surface-raised";
</script>

{#snippet capsule(which: Grip, sign: { x: number; y: number })}
  {@const state = stateOf(which)}
  <button
    aria-label="{NAMES[which]}, {words[which]}"
    class={[
      GLASS,
      "touch-hit pointer-events-auto absolute start-(--x) top-(--y) -translate-x-1/2 -translate-y-1/2 rounded-pill border-selected-ink/50 transition-[width,height,background-color,border-color] duration-(--duration-control) ease-out focus-visible:outline-2 focus-visible:outline-focus-ring hover:border-selected-ink",
      which === "across" &&
        "h-space-5 w-space-1 cursor-ew-resize hover:w-space-2",
      which === "down" &&
        "h-space-1 w-space-5 cursor-ns-resize hover:h-space-2",
      which === "corner" &&
        "size-space-2 cursor-nesw-resize hover:size-space-3",
      state === "hover" && "border-selected-ink",
      state === "hover" && which === "across" && "w-space-2",
      state === "hover" && which === "down" && "h-space-2",
      state === "hover" && which === "corner" && "size-space-3",
      state === "held" && "border-selected-ink bg-selected-ink",
    ]}
    data-tune-grip={which}
    data-state={state}
    style:--x="{at[which].x}px"
    style:--y="{at[which].y}px"
    type="button"
    {@attach grip(which, sign)}
  ></button>
{/snippet}

<div class="pointer-events-none absolute inset-0 z-2" data-slot="tune-handles">
  {@render capsule("across", { x: 1, y: 0 })}
  {@render capsule("down", { x: 0, y: 1 })}
  {@render capsule("corner", { x: -0.7, y: 0.7 })}
</div>
