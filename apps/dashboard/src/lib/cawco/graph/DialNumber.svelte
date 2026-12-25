<script lang="ts">
  import { untrack } from "svelte";
  /**
   * A number control (core canvas-dial.ts `CanvasDial`, kind `number`): one field
   * a control high, as every other control is, its fill running from its
   * leading edge to where the value stands in its range and its figure and
   * unit at its trailing end (the owner's pick, graph-dials-questions
   * `number-form`: a field with a fill, as Dessn's fields and the house
   * Effort chip draw theirs). A drag across it sets the value where the
   * pointer stands; a press without a drag takes the caret to type a figure,
   * set at every key it reads as one (Enter or leaving it writes it as the
   * page does; Escape, or a field left with no figure in it, puts back the
   * one it was). bits-ui has
   * no number field: the drag is the field's own, on the platform's text
   * input, a spinbutton to a reader.
   *
   * Up and Down a step, Shift or Page Up and Page Down ten, Home and End
   * the range's ends. A figure typed past an end is kept as typed (the fill
   * stands at that end). The figure keeps its own ink whatever its value:
   * a changed value is marked by its row's undo glyph, the agent's value
   * written under it (Dials).
   */
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { scrub, shareAcross } from "#lib/platform/motion/scrub.js";
  import {
    clampTo,
    type DialRange,
    type GraphDial,
    shareOf,
    snapTo,
  } from "./dials";
  import { figureOf } from "./figures";

  let {
    dial,
    value,
    range,
    lang,
    label,
    dragging = $bindable(false),
    typing = $bindable(null),
    onchange,
  }: {
    dial: GraphDial;
    value: number;
    range: DialRange;
    lang: string | undefined;
    /** Its name, said to a reader. */
    label: string;
    /** A drag across it is under way. */
    dragging?: boolean;
    /** The figure while he types it; null while he doesn't. */
    typing?: string | null;
    onchange: (next: number) => void;
  } = $props();

  let field = $state<HTMLInputElement | null>(null);
  /** The field holds the caret: a press in it places the caret, and a drag selects, as in any field. */
  let focused = $state(false);
  const shown = $derived(typing ?? figureOf(value, lang));
  const share = $derived(shareOf(value, range));
  /** A typed figure, in the page's language or with a point: its number; null when it is none. */
  const parsed = (text: string): number | null => {
    const said = text.replace(/\s/gu, "").replace(",", ".");
    const next = Number(said);
    return said !== "" && Number.isFinite(next) ? next : null;
  };
  /** The value as typing began; null while he doesn't type. */
  let before: number | null = null;
  const set = (next: number) => {
    if (next !== value) {
      onchange(next);
    }
  };
  /** The words in the field as typed: their figure is the value, and while they are none, the value is the one it was. */
  const type = (text: string) => {
    before ??= value;
    typing = text;
    set(parsed(text) ?? before);
  };
  /** Typing is over: the figure stands as the page writes it. */
  const rest = () => {
    typing = null;
    before = null;
  };
  /** Steps by the keys: a step, ten with Shift or Page keys, the ends with Home and End. */
  const stepKey = (event: KeyboardEvent) => {
    const by =
      event.shiftKey || event.key.startsWith("Page")
        ? range.step * 10
        : range.step;
    const to: Record<string, number> = {
      ArrowUp: value + by,
      ArrowDown: value - by,
      PageUp: value + by,
      PageDown: value - by,
      Home: range.min,
      End: range.max,
    };
    if (event.key === "Enter") {
      rest();
      field?.select();
      return;
    }
    if (event.key === "Escape" && typing !== null) {
      // The figure back as it was; Escape goes no further (the room stays).
      event.preventDefault();
      event.stopPropagation();
      set(before ?? value);
      rest();
      field?.blur();
      return;
    }
    if (event.key in to) {
      event.preventDefault();
      rest();
      // A step stops at the range's ends; a figure typed past one is kept until stepped.
      onchange(clampTo(snapTo(to[event.key] ?? value, range), range));
    }
  };

  // --- The drag ----------------------------------------------------------

  /** The value where the pointer stands across the field. */
  const valueAt = (x: number, frame: HTMLElement): number => {
    const at = Math.min(1, Math.max(0, shareAcross(x, frame)));
    return clampTo(
      snapTo(range.min + at * (range.max - range.min), range),
      range
    );
  };
  /** A drag across the field; a press on it that doesn't travel takes the caret, the figure selected to type over. */
  const drag = scrub({
    scrolls: true,
    take: (_, frame) => {
      if (focused) {
        return null;
      }
      const was = value;
      return {
        move: ({ x }) => {
          dragging = true;
          set(valueAt(x, frame));
        },
        lift: () => {
          dragging = false;
        },
        cancel: () => {
          dragging = false;
          set(was);
        },
        press: () => {
          field?.focus();
          // Once the press's own click has landed: its caret would undo the selection.
          requestAnimationFrame(() => field?.select());
        },
      };
    },
  });
  /** Until it holds the caret, a press on the figure is the field's (a drag or a press), never the caret's. */
  const hold = (event: MouseEvent) => {
    if (!focused) {
      event.preventDefault();
    }
  };
</script>

<!-- The field: its fill to the value, its figure and unit at its end. A
     press anywhere on it is the field's own (`drag`), so the figure
     takes the caret only from a press without a drag. -->
<!-- `data-own-drag`: in the phone's drawer a drag across the field is the
     field's, never the drawer's. -->
<InputGroup.Root
  {@attach drag}
  data-dial-field
  data-own-drag
  data-dragging={dragging || undefined}
  onmousedown={hold}
  {share}
>
  <InputGroup.Input
    aria-label={label}
    aria-valuemax={range.max}
    aria-valuemin={range.min}
    aria-valuenow={value}
    aria-valuetext="{figureOf(value, lang)}{dial.unit ?? ''}"
    autocomplete="off"
    bind:ref={field}
    field="figure"
    inputmode="decimal"
    onblur={() => {
      focused = false;
      rest();
    }}
    onfocus={() => {
      focused = true;
    }}
    oninput={(event) => type(event.currentTarget.value)}
    onkeydown={stepKey}
    role="spinbutton"
    spellcheck={false}
    value={shown}
    {@attach (node: HTMLInputElement) => {
      // Words held in it as it mounts (a states file's typing) hold the caret, as typing does.
      if (untrack(() => typing) !== null) {
        node.focus();
      }
    }}
  />
  {#if dial.unit}
    <InputGroup.Addon align="inline-end" look="unit">
      {dial.unit}
    </InputGroup.Addon>
  {/if}
</InputGroup.Root>
