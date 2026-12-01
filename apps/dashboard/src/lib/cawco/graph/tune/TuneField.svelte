<script lang="ts" module>
  /** A pointer moves this far across a scrub handle for one step. */
  const SCRUB_PX = 12;

  /**
   * A drag across a handle (a field's glyph, its row's name) steps a value
   * as it goes, a step every SCRUB_PX, as Framer's labels scrub.
   */
  export const scrubber =
    (by: (move: number) => void, disabled: () => boolean) =>
    (node: HTMLElement) => {
      let start: { x: number; stepped: number } | null = null;
      const press = (event: PointerEvent) => {
        if (disabled() || event.button !== 0) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        start = { x: event.clientX, stepped: 0 };
        if (node.hasPointerCapture(event.pointerId) === false) {
          try {
            node.setPointerCapture(event.pointerId);
          } catch {
            // A pointer the platform no longer tracks: the drag goes on uncaptured.
          }
        }
      };
      const move = (event: PointerEvent) => {
        if (!start) {
          return;
        }
        const steps = Math.trunc((event.clientX - start.x) / SCRUB_PX);
        if (steps !== start.stepped) {
          by(steps - start.stepped);
          start.stepped = steps;
        }
      };
      const up = () => {
        start = null;
      };
      node.addEventListener("pointerdown", press);
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", up);
      node.addEventListener("pointercancel", up);
      return () => {
        node.removeEventListener("pointerdown", press);
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", up);
        node.removeEventListener("pointercancel", up);
      };
    };
</script>

<script lang="ts">
  /**
   * One value as a compact field, drawn as visual design tools draw a value
   * in their inspectors (Framer's and Subframe's style panels), one form
   * for every kind: its glyph leading (which value, which side; a type
   * role's "Aa" at its size, an ink's swatch), what it is, and its steps'
   * menu trailing. A figure (spacing, a corner) is typed, kept as the
   * nearest step; a type role or an ink reads as its token. Every field
   * takes the same gestures (the owner, 2026-12-01: "accept both dropdown
   * and scroll gestures"): the menu, a scroll over the field a step at a
   * time, the arrows, and a drag across its glyph (`scrubber`). Pointing at
   * a step in the menu shows it on the stage (`onpreview`) until the menu
   * closes or he picks one. A value written off the house steps names its
   * class in the advice ink.
   */
  import type { Component } from "svelte";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { IconChevronDown, IconWarningTriangle } from "#lib/icons.js";
  import TuneGlyph, { type GlyphKind } from "./TuneGlyph.svelte";
  import type { Step } from "./tune";

  let {
    scale,
    at,
    raw,
    label,
    glyph,
    draw = "figure",
    disabled = false,
    grid = null,
    onchange,
    onpreview,
    onfocus,
  }: {
    scale: readonly Step[];
    /** Its step; null while off the scale. */
    at: number | null;
    /** Off the scale: what it draws and the class that writes it. */
    raw?: { px: number; code: string };
    /** Its name, said to a reader. */
    label: string;
    glyph: { icon?: Component; kind?: GlyphKind };
    /** What the field is: a figure in px, a type role, an ink. */
    draw?: "figure" | "type" | "ink";
    disabled?: boolean;
    /** Where the steps resolve other than the theme's own (a 4px grid): said at the menu's head. */
    grid?: string | null;
    onchange: (next: number) => void;
    /** A step pointed at in the menu, shown on the stage; null when the pointing ends. */
    onpreview?: (step: number | null) => void;
    /** The field took focus: the stage marks the sides it sets. */
    onfocus?: () => void;
  } = $props();

  const last = $derived(scale.length - 1);
  const step = $derived(at === null ? undefined : scale[at]);
  const figure = $derived(step?.px ?? raw?.px ?? 0);
  let typing = $state<string | null>(null);
  let open = $state(false);
  /** The step nearest a figure in px. */
  const nearest = (px: number): number =>
    scale.reduce(
      (best, one, index) =>
        Math.abs((one.px ?? 0) - px) < Math.abs((scale[best]?.px ?? 0) - px)
          ? index
          : best,
      0
    );
  /**
   * What he typed, kept (the owner's "what about manual values?"; the
   * spec writes only the design system's steps, tsk-618 out of scope): a
   * step's name picks that step; a figure picks the step nearest it, so a
   * typed 13 lands on the step it is closest to, and only a step is ever
   * written.
   */
  const keep = () => {
    const words = typing?.trim() ?? "";
    typing = null;
    if (words === "") {
      return;
    }
    const named = scale.findIndex(
      (one) => one.token.toLowerCase() === words.toLowerCase()
    );
    const typed = Number(words.replace(/\s|px/giu, ""));
    const byFigure =
      draw !== "ink" && Number.isFinite(typed) ? nearest(typed) : -1;
    const next = named === -1 ? byFigure : named;
    if (next !== -1 && next !== at) {
      onchange(next);
    }
  };
  /** A move of `move` steps; from off the scale, the first lands on the nearest. */
  const by = (move: number) => {
    if (disabled) {
      return;
    }
    const from = at ?? nearest(figure);
    const to = Math.min(last, Math.max(0, from + (at === null ? 0 : move)));
    if (to !== at) {
      onchange(to);
    }
  };
  const key = (event: KeyboardEvent) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      typing = null;
      by(event.key === "ArrowUp" ? 1 : -1);
    } else if (event.key === "Enter") {
      keep();
    } else if (event.key === "Escape" && typing !== null) {
      event.preventDefault();
      event.stopPropagation();
      typing = null;
    }
  };

  /** Wheel travel for one step, px: a notch of a mouse wheel, a short swipe on a trackpad. */
  const WHEEL_PX = 40;
  /** A scroll over the field steps it; the page holds still while the pointer is on it. */
  const wheel = (node: HTMLElement) => {
    let travel = 0;
    const turn = (event: WheelEvent) => {
      if (disabled || open || draw !== "figure") {
        return;
      }
      event.preventDefault();
      travel += event.deltaY;
      const steps = Math.trunc(travel / WHEEL_PX);
      if (steps !== 0) {
        travel -= steps * WHEEL_PX;
        by(-steps);
      }
    };
    node.addEventListener("wheel", turn, { passive: false });
    return () => node.removeEventListener("wheel", turn);
  };
  const said = (one: Step): string =>
    one.px === undefined ? one.token : `${one.token}, ${one.px} px`;
</script>

<!-- A step's own mark, drawn as what it sets. -->
{#snippet mark(one: Step | undefined, large: boolean)}
  {#if draw === "ink"}
    <span
      aria-hidden="true"
      class={[
        "block flex-none rounded-full border border-border-control bg-(--paint)",
        large ? "size-icon-lg" : "size-icon-md",
      ]}
      data-box
      style:--paint={one?.paint}
    ></span>
  {:else if draw === "type"}
    <span
      aria-hidden="true"
      class="flex w-space-7 flex-none items-center justify-center text-(length:--size) leading-none"
      data-box
      style:--size="{Math.min(one?.px ?? 13, large ? 20 : 16)}px">Aa</span
    >
  {:else if glyph.icon}
    <glyph.icon class="size-icon-md" />
  {:else}
    <TuneGlyph class="size-icon-md" kind={glyph.kind} />
  {/if}
{/snippet}

<div class="min-w-0" data-tune-field {@attach wheel}>
  <InputGroup.Root data-disabled={disabled || undefined}>
    <InputGroup.Addon>
      <!-- A figure's glyph scrubs it; a list of named steps (a type role,
           an ink) is chosen, never dragged through (the owner's pin). -->
      <span
        aria-hidden="true"
        class={[
          "flex items-center text-ink-row",
          draw === "figure" && "cursor-ew-resize touch-none",
        ]}
        data-box
        data-tune-scrub={draw === "figure" || undefined}
        {@attach scrubber(by, () => disabled || draw !== "figure")}
      >
        {@render mark(step, false)}
      </span>
    </InputGroup.Addon>
    <InputGroup.Input
      aria-label={label}
      aria-valuenow={figure}
      aria-valuetext={step ? said(step) : `${raw?.code}, ${figure} px`}
      autocomplete="off"
      {disabled}
      face={draw === "figure" ? undefined : "mono"}
      inputmode={draw === "figure" ? "decimal" : "text"}
      onblur={keep}
      onfocus={() => onfocus?.()}
      oninput={(event) => {
        typing = event.currentTarget.value;
      }}
      onkeydown={key}
      role="spinbutton"
      spellcheck={false}
      value={typing ??
        (draw === "figure" ? String(figure) : (step?.token ?? ""))}
    />
    <InputGroup.Addon align="inline-end">
      <DropdownMenu.Root
        bind:open={
          () => open,
          (next) => {
            open = next;
            if (!next) {
              onpreview?.(null);
            }
          }
        }
      >
        <DropdownMenu.Trigger {disabled}>
          {#snippet child({ props })}
            <InputGroup.Button
              {...props}
              aria-label="{label}: {step
                ? said(step)
                : `${raw?.code}, not a design token`}"
              onfocus={() => onfocus?.()}
            >
              {#if !step}
                <IconWarningTriangle class="text-status-attn-ink" />
                <span class="font-mono text-status-attn-ink">{raw?.code}</span>
              {:else if draw === "figure"}
                <span class="font-mono text-ink-muted">{step.token}</span>
              {:else if draw === "type"}
                <span class="text-ink-muted num">{step.px} px</span>
              {/if}
              <IconChevronDown class="text-ink-muted" />
            </InputGroup.Button>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" side="bottom" width="wide">
          {#if grid}
            <DropdownMenu.Label>{grid}</DropdownMenu.Label>
          {/if}
          <DropdownMenu.RadioGroup
            onValueChange={(next: string) => {
              const index = scale.findIndex((one) => one.token === next);
              onpreview?.(null);
              if (index !== -1) {
                onchange(index);
              }
            }}
            value={step?.token ?? ""}
          >
            {#each scale as one, index (one.token)}
              <DropdownMenu.RadioItem
                onfocus={() => onpreview?.(index)}
                onpointerenter={() => onpreview?.(index)}
                value={one.token}
              >
                {#if draw !== "figure"}{@render mark(one, true)}{/if}
                <span class="flex-1 font-mono">{one.token}</span>
                {#if one.px !== undefined}
                  <span class="type-meta text-ink-muted num">{one.px} px</span>
                {/if}
              </DropdownMenu.RadioItem>
            {/each}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </InputGroup.Addon>
  </InputGroup.Root>
</div>
