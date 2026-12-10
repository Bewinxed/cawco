<script lang="ts">
  import { graphWords } from "@cawco/core/words/graph";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  /**
   * Compact 6-row Tune inspector body: spatial properties (padding, gap,
   * margin, radius) live directly on the canvas as interactive handles, while
   * the floating card holds Size, Text, Fill, Border, Outline, and Shadow in
   * six tight rows, plus compact revert chips for on-canvas spatial edits.
   */
  import { slide } from "svelte/transition";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconClose, IconReset } from "#lib/icons.js";
  import { dur, easeOut } from "#lib/platform/motion/curves.svelte.js";
  import TuneInkPicker from "./TuneInkPicker.svelte";
  import TuneShadowPicker from "./TuneShadowPicker.svelte";
  import TuneStop from "./TuneStop.svelte";
  import TuneStrokePicker from "./TuneStrokePicker.svelte";
  import TuneTypePicker from "./TuneTypePicker.svelte";
  import {
    type FieldKey,
    fieldKey,
    type TuneFieldView,
    type TuneSession,
  } from "./tune-session.svelte";

  let { session }: { session: TuneSession } = $props();

  const COLUMNS = "calc(var(--spacing) * 14) minmax(0, 1fr)";
  const FILE_DIR = /^.*\//u;
  const words = tuneFaceWords;

  interface SingleRow {
    allowClear?: boolean;
    draw: "type" | "ink" | "shadow";
    key: FieldKey;
    kind: "single";
    label: string;
    name: string;
  }
  interface StrokeRow {
    colorKey: FieldKey;
    defaultWidth: string;
    kind: "stroke";
    label: string;
    name: string;
    widthKey: FieldKey;
  }

  const CARD_ROWS: (SingleRow | StrokeRow)[] = [
    {
      kind: "single",
      name: words.rows.size,
      label: words.fields.size,
      key: fieldKey("font-size", "all"),
      draw: "type",
    },
    {
      kind: "single",
      name: words.rows.text,
      label: words.fields.colour,
      key: fieldKey("color", "all"),
      draw: "ink",
    },
    {
      kind: "single",
      name: words.rows.fill,
      label: words.fields.fill,
      key: fieldKey("background-color", "all"),
      draw: "ink",
      allowClear: true,
    },
    {
      kind: "stroke",
      name: words.rows.border,
      label: words.rows.border,
      widthKey: fieldKey("border-width", "all"),
      colorKey: fieldKey("border-color", "all"),
      defaultWidth: "1px",
    },
    {
      kind: "stroke",
      name: words.rows.outline,
      label: words.rows.outline,
      widthKey: fieldKey("outline-width", "all"),
      colorKey: fieldKey("outline-color", "all"),
      defaultWidth: "2px",
    },
    {
      kind: "single",
      name: words.rows.shadow,
      label: words.fields.shadow,
      key: fieldKey("box-shadow", "all"),
      draw: "shadow",
    },
  ];

  const SPATIAL_KEYS: { key: FieldKey; name: string }[] = [
    { key: fieldKey("padding", "x"), name: "Padding X" },
    { key: fieldKey("padding", "y"), name: "Padding Y" },
    { key: fieldKey("gap", "all"), name: words.rows.gap },
    { key: fieldKey("margin", "all"), name: words.rows.margin },
    { key: fieldKey("radius", "all"), name: words.rows.radius },
  ];

  const scope = $derived(session.element?.scope ?? "line");
  const spatialEdits = $derived(
    SPATIAL_KEYS.flatMap(({ key, name }) => {
      const view = session.field(key);
      return view?.changed ? [{ key, name, view }] : [];
    })
  );
</script>

{#snippet sourcePick(view: TuneFieldView, label: string)}
  <div class="flex min-w-0 flex-wrap items-center gap-space-1 pt-space-1">
    <span class="type-meta text-tx-3">{words.setIn}</span>
    <!-- biome-ignore lint/a11y/useSemanticElements: <fieldset> carries browser-default chrome inside a compact inline picker -->
    <div
      aria-label="{label}: {words.setIn}"
      class="flex min-w-0 flex-wrap items-center gap-space-1"
      role="group"
    >
      {#each view.choices as choice (choice.index)}
        {@const active = choice.index === view.chosen}
        <Tip label={choice.at}>
          {#snippet children(tip)}
            <button
              {...tip}
              aria-pressed={active}
              class={[
                "focus-inset cursor-pointer rounded-xs px-space-2 py-space-1 type-code leading-sm transition duration-(--duration-slow) ease-out",
                active
                  ? "bg-bg text-tx ring-1 ring-ui-2"
                  : "bg-bg-2 text-tx-2 can-hover:hover:text-tx",
              ]}
              onclick={() => {
                if (!active) {
                  session.setSource(view.key, choice.index);
                }
              }}
              type="button"
            >
              <span class="block max-w-full truncate"
                >{choice.at.replace(FILE_DIR, "")}</span
              >
            </button>
          {/snippet}
        </Tip>
      {/each}
    </div>
  </div>
{/snippet}

{#snippet rowLabel(
  name: string,
  changed: boolean,
  was: string,
  onreset: () => void
)}
  <div class="col-start-1 flex h-row-compact min-w-0 items-center gap-space-1">
    {#if changed}
      <Tip label={graphWords.dials.resetTo(was)}>
        {#snippet children(tip)}
          <button
            {...tip}
            aria-label={graphWords.dials.resetSaid(name, was)}
            class="focus-inset group/reset flex size-icon-16 flex-none cursor-pointer items-center justify-center rounded-xs text-accent transition duration-(--duration-slow) ease-out"
            onclick={onreset}
            type="button"
          >
            <span
              aria-hidden="true"
              class="size-space-1 rounded-pill bg-accent group-focus-visible/reset:hidden group-hover/row:hidden"
            ></span>
            <IconReset
              class="hidden size-icon-16 group-focus-visible/reset:block group-hover/row:block"
            />
          </button>
        {/snippet}
      </Tip>
    {/if}
    <span
      class={[
        "min-w-0 truncate type-meta font-medium select-none transition duration-(--duration-slow) ease-out",
        changed ? "text-accent" : "text-tx-2",
      ]}>{name}</span
    >
  </div>
{/snippet}

<div class="flex min-w-0 flex-col gap-space-2" data-slot="tune-inspector">
  <div
    class="grid min-w-0 grid-cols-(--cols) items-center gap-x-space-2 gap-y-space-1"
    style:--cols={COLUMNS}
  >
    {#each CARD_ROWS as row (row.name)}
      {#if row.kind === "single"}
        {@const view = session.field(row.key)}
        {#if view}
          <div
            class="group/row col-span-full grid grid-cols-subgrid items-center gap-y-space-1"
            data-tune-row={row.name}
          >
            {@render rowLabel(row.name, view.changed, view.was, () =>
              session.reset(view.key)
            )}

            <div class="col-start-2 min-w-0">
              {#if row.draw === "type"}
                <TuneTypePicker
                  label={row.label}
                  onpoint={(token) => session.point(view.key, token)}
                  onset={(token) => session.set(view.key, token)}
                  onstep={(by) => session.stepBy(view.key, by)}
                  {view}
                />
              {:else if row.draw === "shadow"}
                <TuneShadowPicker
                  label={row.label}
                  onpoint={(token) => session.point(view.key, token)}
                  onset={(token) => session.set(view.key, token)}
                  {view}
                />
              {:else}
                <TuneInkPicker
                  allowClear={row.allowClear}
                  label={row.label}
                  onpoint={(token) => session.point(view.key, token)}
                  onset={(token) => session.set(view.key, token)}
                  {view}
                />
              {/if}
            </div>

            {#if view.choices.length > 1 && view.stop === null}
              <div class="col-start-2 min-w-0">
                {@render sourcePick(view, row.label)}
              </div>
            {/if}
            {#if view.stop}
              <div class="col-start-2 min-w-0">
                <TuneStop
                  moves={scope}
                  onask={() => session.ask(view.key)}
                  onscope={(next) => session.setScope(next)}
                  stop={view.stop}
                />
              </div>
            {/if}
          </div>
        {/if}
      {:else}
        {@const widthView = session.field(row.widthKey)}
        {@const colorView = session.field(row.colorKey)}
        {#if widthView && colorView}
          {@const changed = widthView.changed || colorView.changed}
          {@const was = widthView.changed ? widthView.was : colorView.was}
          <div
            class="group/row col-span-full grid grid-cols-subgrid items-center gap-y-space-1"
            data-tune-row={row.name}
          >
            {@render rowLabel(row.name, changed, was, () => {
              if (widthView.changed) {
                session.reset(widthView.key);
              }
              if (colorView.changed) {
                session.reset(colorView.key);
              }
            })}

            <div class="col-start-2 min-w-0">
              <TuneStrokePicker
                {colorView}
                defaultWidth={row.defaultWidth}
                label={row.label}
                onpointColor={(token) => session.point(colorView.key, token)}
                onpointWidth={(token) => session.point(widthView.key, token)}
                onsetColor={(token) => session.set(colorView.key, token)}
                onsetWidth={(token) => session.set(widthView.key, token)}
                {widthView}
              />
            </div>

            {#if widthView.stop && colorView.stop}
              <div class="col-start-2 min-w-0">
                <TuneStop
                  moves={scope}
                  onask={() => session.ask(widthView.key)}
                  onscope={(next) => session.setScope(next)}
                  stop={widthView.stop}
                />
              </div>
            {/if}
          </div>
        {/if}
      {/if}
    {/each}
  </div>

  {#if spatialEdits.length > 0}
    <div
      class="flex min-w-0 flex-wrap items-center gap-space-1 border-t border-ui pt-space-2"
      data-slot="tune-spatial-edits"
      transition:slide={{ duration: dur("--duration-slow"), easing: easeOut }}
    >
      {#each spatialEdits as item (item.key)}
        {@const editValue = item.view.committed?.name ?? item.view.manual}
        <Tip label={graphWords.dials.resetTo(item.view.was)}>
          {#snippet children(tip)}
            <button
              {...tip}
              aria-label={graphWords.dials.resetSaid(item.name, item.view.was)}
              class="focus-inset inline-flex max-w-full cursor-pointer items-center gap-space-1 rounded-pill bg-highlight px-space-2 py-space-1 type-meta text-accent transition duration-(--duration-slow) ease-out can-hover:hover:bg-ui"
              onclick={() => session.reset(item.key)}
              type="button"
            >
              <span class="truncate font-medium">{item.name}</span>
              {#if editValue}
                <span class="truncate opacity-80">{editValue}</span>
              {/if}
              <IconClose class="size-icon-16 flex-none opacity-75" />
            </button>
          {/snippet}
        </Tip>
      {/each}
    </div>
  {/if}
</div>
