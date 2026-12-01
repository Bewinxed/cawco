<script lang="ts" module>
  /** The sides of the box the stage marks: the spacing field last focused. */
  export type BoxSide = "margin" | "padX" | "padY";
</script>

<script lang="ts">
  /**
   * The clicked element's values on the Controls face, laid out as a
   * visual design tool's inspector (the owner, 2026-12-01, naming Framer:
   * "proper icons / properly organized values"; and on the second round:
   * not every step laid out on the screen). Three sections under their
   * titles, Spacing, Shape and Text, one row per value on one grid: its
   * name in the leading column, then one compact field per value or side
   * (TuneField: its glyph, its figure, its token's menu), padding's two
   * axes side by side as Framer sets width beside height, and the undo
   * glyph's column last, in the edit's ink on a row he changed. What a
   * shape hangs under a value (a stop) is `below`'s, across the row.
   */
  import { graphWords } from "@cawco/core/words/graph";
  import type { Component, Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconGapAcross,
    IconPalette,
    IconReset,
    IconTypeSize,
  } from "#lib/icons.js";
  import TuneField, { scrubber } from "./TuneField.svelte";
  import type { GlyphKind } from "./TuneGlyph.svelte";
  import {
    stepWords,
    type Tuned,
    type TunedElement,
    type TuneValue,
  } from "./tune";

  let {
    element,
    tuned,
    side = $bindable("padX"),
    blocked = () => false,
    grid = null,
    onchange,
    onreset,
    onpreview,
    below,
    hasBelow = () => false,
  }: {
    element: TunedElement;
    tuned: Tuned;
    /** The sides the stage marks: the spacing field last focused. */
    side?: BoxSide;
    blocked?: (value: TuneValue) => boolean;
    /** Where the spacing steps resolve other than the theme's own, said in each menu. */
    grid?: string | null;
    onchange: (value: TuneValue, to: number) => void;
    onreset: (value: TuneValue) => void;
    /** A step pointed at in a field's menu, shown on the stage; null when the pointing ends. */
    onpreview?: (value: TuneValue, step: number | null) => void;
    below?: Snippet<[TuneValue]>;
    /** A value with something hung under it. */
    hasBelow?: (value: TuneValue) => boolean;
  } = $props();

  interface Field {
    draw?: "figure" | "ink" | "type";
    glyph: { icon?: Component; kind?: GlyphKind };
    label: string;
    prop: TuneValue["prop"];
    side?: BoxSide;
    /** It takes both fields' room. */
    wide?: boolean;
  }

  /** The inspector's grid: a value's name, then its fields. */
  const COLUMNS =
    "fit-content(var(--spacing-c-graph-move-name-w)) minmax(0, 1fr)";
  /** A row's fields: two of equal width, then the undo glyph; on a phone one under the other. */
  const FIELDS = "minmax(0, 1fr) minmax(0, 1fr) auto";
  const FIELDS_PHONE = "minmax(0, 1fr) auto";
  const valueFor = (prop: TuneValue["prop"]) =>
    element.values.find((one) => one.prop === prop);
  const changed = (value: TuneValue) =>
    tuned[value.prop] !== undefined && tuned[value.prop] !== value.at;
  const rawOf = (value: TuneValue) =>
    value.at === null && value.raw && tuned[value.prop] === undefined
      ? { px: Number.parseFloat(value.raw.said), code: value.raw.code }
      : undefined;
  /** A value moved `move` steps from where it stands, held to its scale. */
  const stepBy = (value: TuneValue, move: number) => {
    const from = tuned[value.prop] ?? value.at;
    const to =
      from === null
        ? 0
        : Math.min(value.scale.length - 1, Math.max(0, from + move));
    if (to !== from) {
      onchange(value, to);
    }
  };
  const SECTIONS: {
    title: string;
    rows: { name: string; fields: Field[] }[];
  }[] = [
    {
      title: "Spacing",
      rows: [
        {
          name: "Padding",
          fields: [
            {
              prop: "padX",
              label: "Padding left and right",
              glyph: { kind: "across" },
              side: "padX",
            },
            {
              prop: "padY",
              label: "Padding top and bottom",
              glyph: { kind: "down" },
              side: "padY",
            },
          ],
        },
        {
          name: "Margin",
          fields: [
            {
              prop: "margin",
              label: "Margin",
              glyph: { kind: "margin" },
              side: "margin",
            },
          ],
        },
        {
          name: "Gap",
          fields: [
            { prop: "gap", label: "Gap", glyph: { icon: IconGapAcross } },
          ],
        },
      ],
    },
    {
      title: "Shape",
      rows: [
        {
          name: "Radius",
          fields: [
            {
              prop: "radius",
              label: "Corner radius",
              glyph: { kind: "corner" },
            },
          ],
        },
      ],
    },
    {
      title: "Text",
      rows: [
        {
          name: "Size",
          fields: [
            {
              prop: "size",
              label: "Font size",
              glyph: { icon: IconTypeSize },
              draw: "type",
              wide: true,
            },
          ],
        },
        {
          name: "Colour",
          fields: [
            {
              prop: "colour",
              label: "Text colour",
              glyph: { icon: IconPalette },
              draw: "ink",
              wide: true,
            },
          ],
        },
      ],
    },
  ];
  const rowsOf = (fields: Field[]) =>
    fields.flatMap((field) => {
      const value = valueFor(field.prop);
      return value ? [{ field, value }] : [];
    });
</script>

<div
  class="grid min-w-0 grid-cols-(--cols) items-center gap-x-space-3 gap-y-space-2"
  data-slot="tune-inspector"
  style:--cols={COLUMNS}
>
  {#each SECTIONS as section, index (section.title)}
    <h4
      class={[
        "col-span-full m-0 type-label text-ink-strong",
        index > 0 && "mt-space-2 border-t border-border-hairline pt-space-4",
      ]}
    >
      {section.title}
    </h4>
    {#each section.rows as row (row.name)}
      {@const values = rowsOf(row.fields)}
      {@const moved = values.filter((one) => changed(one.value))}
      {@const first = values[0]}
      <!-- The row's name scrubs its first value, as Framer's labels do. -->
      <span
        class={[
          "flex h-c-input-h min-w-0 items-center self-start truncate type-label text-ink-muted select-none",
          !first?.field.draw && "cursor-ew-resize touch-none",
        ]}
        {@attach scrubber(
          (move) => {
            if (first) {
              stepBy(first.value, move);
            }
          },
          () => !first || blocked(first.value) || first.field.draw !== undefined
        )}>{row.name}</span
      >
      <div
        class="grid min-w-0 grid-cols-(--fields) items-center gap-x-space-2 gap-y-space-2 max-phone:grid-cols-(--fields-phone)"
        style:--fields={FIELDS}
        style:--fields-phone={FIELDS_PHONE}
      >
        {#each values as { field, value }, at (field.prop)}
          <div
            class={[
              "min-w-0",
              field.wide && "col-span-2 max-phone:col-span-1",
              at > 0 && "max-phone:col-start-1",
            ]}
            data-tune-row={value.prop}
          >
            <TuneField
              at={tuned[value.prop] ?? value.at}
              disabled={blocked(value)}
              draw={field.draw}
              glyph={field.glyph}
              grid={["padX", "padY", "margin", "gap"].includes(value.prop)
                ? grid
                : null}
              label={field.label}
              onchange={(next) => onchange(value, next)}
              onfocus={() => {
                const { side: marks } = field;
                if (marks) {
                  side = marks;
                }
              }}
              onpreview={(next) => onpreview?.(value, next)}
              raw={rawOf(value)}
              scale={value.scale}
            />
          </div>
        {/each}
        <!-- The undo glyph stands beside the field it puts back. -->
        <span
          class={[
            "flex size-c-btn-h-xs items-center justify-center",
            values.length === 1 && !first?.field.wide
              ? "col-start-2 max-phone:col-start-2"
              : "col-start-3 max-phone:col-start-2",
            "row-start-1",
          ]}
        >
          {#if moved.length > 0}
            {@const was = moved
              .map((one) => stepWords(one.value, one.value.at))
              .join(" and ")}
            <Tip label={graphWords.dials.resetTo(was)}>
              {#snippet children(tip)}
                <Button
                  {...tip}
                  aria-label={graphWords.dials.resetSaid(row.name, was)}
                  icon={IconReset}
                  onclick={() => {
                    for (const one of moved) {
                      onreset(one.value);
                    }
                  }}
                  press="pressable"
                  size="icon-xs"
                  tone="edited"
                  variant="ghost"
                />
              {/snippet}
            </Tip>
          {/if}
        </span>
      </div>
      {#if below}
        {#each values.filter( (one) => hasBelow(one.value) ) as { value } (value.prop)}
          <div class="col-start-2 min-w-0">
            {@render below(value)}
          </div>
        {/each}
      {/if}
    {/each}
  {/each}
</div>
