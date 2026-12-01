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
   * One value as a compact field, drawn as visual design tools draw a
   * figure in their inspectors (Framer's and Subframe's style panels): its
   * glyph leading (which value, which side), its figure, and its step's name
   * trailing. A figure (spacing, a corner) is typed and kept as the nearest
   * step, or a step's name picks that step; the arrows, a scroll over the
   * field and a drag across its glyph (`scrubber`) move it a step at a time.
   * Every step is a figure he knows, so no menu holds them (fuck-dropdowns:
   * "Something the person knows → Typed input").
   *
   * A list of named steps too long to show whole (TuneChoices shows a short
   * one) is the same field, typed as a typeahead: the platform's suggestion
   * list (`datalist`) offers the steps whose names hold what he typed, the
   * steps in the design system's order; never a drag or a scroll through
   * it. A value written off the design system's steps names its class in
   * the advice ink. Only the steps the scope can write are offered.
   */
  import type { TuneStep } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import type { Component } from "svelte";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { IconWarningTriangle } from "#lib/icons.js";
  import TuneGlyph, { type GlyphKind } from "./TuneGlyph.svelte";
  import { stepSaid, type TuneFieldView } from "./tune-session.svelte";

  let {
    view,
    label,
    glyph,
    draw = "figure",
    onset,
    onstep,
  }: {
    view: TuneFieldView;
    /** Its name, said to a reader. */
    label: string;
    glyph: { icon?: Component; kind?: GlyphKind };
    /** What the field is: a figure in px, or a long list of named steps (a type role, an ink) typed as a typeahead. */
    draw?: "figure" | "named";
    /** A step chosen, by its token. */
    onset: (token: string) => void;
    /** A move of `by` steps. */
    onstep: (by: number) => void;
  } = $props();

  const uid = $props.id();
  const disabled = $derived(view.stop !== null || view.steps.length === 0);
  /** A step's figure in px. */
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
  const said = $derived(
    view.step
      ? stepSaid(view.step)
      : tuneFaceWords.offStep(view.off?.code ?? view.value)
  );
  let typing = $state<string | null>(null);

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
      (draw === "figure" && Number.isFinite(typed) ? nearest(typed) : null);
    if (next && next.token !== view.step?.token) {
      onset(next.token);
    }
  };
  const key = (event: KeyboardEvent) => {
    if (
      draw === "figure" &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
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
      if (disabled || draw !== "figure") {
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
        {#if glyph.icon}
          <glyph.icon class="size-icon-md" />
        {:else}
          <TuneGlyph class="size-icon-md" kind={glyph.kind} />
        {/if}
      </span>
    </InputGroup.Addon>
    {#if draw === "figure"}
      <InputGroup.Input
        aria-label={label}
        aria-valuemax={view.steps.length > 0 ? view.steps.length : undefined}
        aria-valuemin={view.steps.length > 0 ? 1 : undefined}
        aria-valuenow={place > 0 ? place : undefined}
        aria-valuetext={said}
        autocomplete="off"
        {disabled}
        inputmode="decimal"
        onblur={keep}
        oninput={(event) => {
          typing = event.currentTarget.value;
        }}
        onkeydown={key}
        role="spinbutton"
        spellcheck={false}
        value={typing ?? shown}
      />
    {:else}
      <InputGroup.Input
        aria-label={label}
        autocomplete="off"
        {disabled}
        face="mono"
        list="{uid}-steps"
        onblur={keep}
        onchange={(event) => {
          // A suggestion picked from the list lands whole: kept at once.
          typing = event.currentTarget.value;
          keep();
        }}
        oninput={(event) => {
          typing = event.currentTarget.value;
        }}
        onkeydown={key}
        spellcheck={false}
        value={typing ?? shown}
      />
      <datalist id="{uid}-steps">
        {#each view.steps as one (one.token)}
          <option value={one.name}></option>
        {/each}
      </datalist>
    {/if}
    <InputGroup.Addon align="inline-end">
      {#if !view.step && view.off?.written && !zero}
        <IconWarningTriangle class="text-status-attn-ink" />
        <span class="font-mono text-status-attn-ink">{view.off?.code}</span>
      {:else if !view.step && view.off?.written}
        <span class="font-mono text-ink-muted">{view.off?.code}</span>
      {:else if view.step && draw === "figure"}
        <span class="font-mono text-ink-muted">{view.step.name}</span>
      {/if}
    </InputGroup.Addon>
  </InputGroup.Root>
</div>
