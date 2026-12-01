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
        try {
          node.setPointerCapture(event.pointerId);
        } catch {
          // A pointer the platform no longer tracks: the drag goes on uncaptured.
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
   * in their inspectors (Framer's and Subframe's style panels): its glyph
   * leading (which value, which side; a type role's "Aa" at its size, an
   * ink's swatch), what it is, and its steps' menu trailing. A figure
   * (spacing, a corner) is typed and kept as the nearest step; typing a
   * step's name picks it; a type size or an ink reads as its step's name.
   * A figure takes the menu, a scroll over the field a step at a time, the
   * arrows and a drag across its glyph (`scrubber`); a list of named steps
   * (a type size, an ink) takes the menu or typing, never a drag or a
   * scroll through it. Pointing at a step in the menu draws it on the page
   * (`onpoint`) until the menu closes or he picks one. A value written off
   * the design system's steps names its class in the advice ink. Only the
   * steps the scope can write are offered.
   */
  import type { TuneStep } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import type { Component } from "svelte";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { IconChevronDown, IconWarningTriangle } from "#lib/icons.js";
  import TuneGlyph, { type GlyphKind } from "./TuneGlyph.svelte";
  import { stepSaid, type TuneFieldView } from "./tune-session.svelte";

  let {
    view,
    label,
    glyph,
    draw = "figure",
    onset,
    onstep,
    onpoint,
  }: {
    view: TuneFieldView;
    /** Its name, said to a reader. */
    label: string;
    glyph: { icon?: Component; kind?: GlyphKind };
    /** What the field is: a figure in px, a type size, an ink. */
    draw?: "figure" | "type" | "ink";
    /** A step chosen, by its token. */
    onset: (token: string) => void;
    /** A move of `by` steps. */
    onstep: (by: number) => void;
    /** A step pointed at in the menu, drawn on the page; null when the pointing ends. */
    onpoint: (token: string | null) => void;
  } = $props();

  const disabled = $derived(view.stop !== null || view.steps.length === 0);
  /** A step's figure in px, or its value's own words for an ink. */
  const figureOf = (value: string) => {
    const figure = Number.parseFloat(value);
    return Number.isFinite(figure)
      ? String(Math.round(figure * 100) / 100)
      : value;
  };
  const shown = $derived(
    draw === "figure"
      ? figureOf(view.step?.value ?? view.off?.value ?? view.value)
      : (view.step?.name ?? view.off?.code ?? "")
  );
  /** Its step's place on its scale, from 1; 0 off the steps. */
  const place = $derived(
    view.step
      ? view.steps.findIndex((one) => one.token === view.step?.token) + 1
      : 0
  );
  /** Written off the steps as nothing at all (`gap-0`, `py-0`): no advice, a zero needs none. */
  const zero = $derived(Number.parseFloat(view.off?.value ?? "") === 0);
  let typing = $state<string | null>(null);
  let open = $state(false);

  /** The step nearest a figure in px. */
  const nearest = (px: number): TuneStep | null => {
    let best: TuneStep | null = null;
    let gap = Number.POSITIVE_INFINITY;
    for (const one of view.steps) {
      const at = Number.parseFloat(one.value);
      if (Number.isFinite(at) && Math.abs(at - px) < gap) {
        gap = Math.abs(at - px);
        best = one;
      }
    }
    return best;
  };
  /**
   * What he typed, kept: a step's name picks that step; a figure picks the
   * step nearest it, so only a step is ever written.
   */
  const keep = () => {
    const words = typing?.trim() ?? "";
    typing = null;
    if (words === "") {
      return;
    }
    const named = view.steps.find(
      (one) =>
        one.name.toLowerCase() === words.toLowerCase() || one.token === words
    );
    const typed = Number(words.replace(/\s|px/giu, ""));
    const next =
      named ??
      (draw !== "ink" && Number.isFinite(typed) ? nearest(typed) : null);
    if (next && next.token !== view.step?.token) {
      onset(next.token);
    }
  };
  const key = (event: KeyboardEvent) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      typing = null;
      if (!disabled) {
        onstep(event.key === "ArrowUp" ? 1 : -1);
      }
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
  /** A scroll over a figure's field steps it; the face holds still while the pointer is on it. */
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
        onstep(-steps);
      }
    };
    node.addEventListener("wheel", turn, { passive: false });
    return () => node.removeEventListener("wheel", turn);
  };
</script>

<!-- A step's own mark, drawn as what it sets. -->
{#snippet mark(value: string | undefined, large: boolean)}
  {#if draw === "ink"}
    <span
      aria-hidden="true"
      class={[
        "block flex-none rounded-full border border-border-control bg-(--paint)",
        large ? "size-icon-lg" : "size-icon-md",
      ]}
      data-box
      style:--paint={value}
    ></span>
  {:else if draw === "type"}
    <span
      aria-hidden="true"
      class="flex w-space-7 flex-none items-center justify-center text-(length:--size) leading-none"
      data-box
      style:--size="{Math.min(
        Number.parseFloat(value ?? '') || 13,
        large ? 20 : 16
      )}px">Aa</span
    >
  {:else if glyph.icon}
    <glyph.icon class="size-icon-md" />
  {:else}
    <TuneGlyph class="size-icon-md" kind={glyph.kind} />
  {/if}
{/snippet}

<div class="min-w-0" data-tune-field={view.key} {@attach wheel}>
  <InputGroup.Root data-disabled={disabled || undefined}>
    <InputGroup.Addon>
      <span
        aria-hidden="true"
        class={[
          "flex items-center text-ink-row",
          draw === "figure" && !disabled && "cursor-ew-resize touch-none",
        ]}
        data-box
        data-tune-scrub={draw === "figure" || undefined}
        {@attach scrubber(onstep, () => disabled || draw !== "figure")}
      >
        {@render mark(view.step?.value ?? view.value, false)}
      </span>
    </InputGroup.Addon>
    <InputGroup.Input
      aria-label={label}
      aria-valuemax={view.steps.length > 0 ? view.steps.length : undefined}
      aria-valuemin={view.steps.length > 0 ? 1 : undefined}
      aria-valuenow={place > 0 ? place : undefined}
      aria-valuetext={view.step
        ? stepSaid(view.step)
        : tuneFaceWords.offStep(view.off?.code ?? view.value)}
      autocomplete="off"
      {disabled}
      face={draw === "figure" ? undefined : "mono"}
      inputmode={draw === "figure" ? "decimal" : "text"}
      onblur={keep}
      oninput={(event) => {
        typing = event.currentTarget.value;
      }}
      onkeydown={key}
      role="spinbutton"
      spellcheck={false}
      value={typing ?? shown}
    />
    <InputGroup.Addon align="inline-end">
      <DropdownMenu.Root
        bind:open={
          () => open,
          (next) => {
            open = next;
            if (!next) {
              onpoint(null);
            }
          }
        }
      >
        <DropdownMenu.Trigger {disabled}>
          {#snippet child({ props })}
            <InputGroup.Button
              {...props}
              aria-label="{label}: {view.step
                ? stepSaid(view.step)
                : tuneFaceWords.offStep(view.off?.code ?? view.value)}"
            >
              {#if !view.step && view.off?.written && !zero}
                <IconWarningTriangle class="text-status-attn-ink" />
                <span class="font-mono text-status-attn-ink"
                  >{view.off?.code}</span
                >
              {:else if !view.step && view.off?.written}
                <span class="font-mono text-ink-muted">{view.off?.code}</span>
              {:else if view.step && draw === "figure"}
                <span class="font-mono text-ink-muted">{view.step.name}</span>
              {:else if view.step && draw === "type"}
                <span class="text-ink-muted num"
                  >{figureOf(view.step.value)} px</span
                >
              {/if}
              <IconChevronDown class="text-ink-muted" />
            </InputGroup.Button>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" side="bottom" width="wide">
          <DropdownMenu.RadioGroup
            onValueChange={(next: string) => {
              onpoint(null);
              onset(next);
            }}
            value={view.step?.token ?? ""}
          >
            {#each view.steps as one (one.token)}
              <DropdownMenu.RadioItem
                onfocus={() => onpoint(one.token)}
                onpointerenter={() => onpoint(one.token)}
                value={one.token}
              >
                {#if draw !== "figure"}{@render mark(one.value, true)}{/if}
                <span class="flex-1 font-mono">{one.name}</span>
                {#if draw !== "ink"}
                  <span class="type-meta text-ink-muted num"
                    >{figureOf(one.value)} px</span
                  >
                {/if}
              </DropdownMenu.RadioItem>
            {/each}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </InputGroup.Addon>
  </InputGroup.Root>
</div>
