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
  import { Button } from "#lib/components/ui/button/index.js";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconAgent, IconClose, IconReset, IconTrash } from "#lib/icons.js";
  import { dur, easeOut } from "#lib/platform/motion/curves.svelte.js";
  import TuneAgentLine from "./TuneAgentLine.svelte";
  import TuneAgentMark from "./TuneAgentMark.svelte";
  import TuneInkPicker from "./TuneInkPicker.svelte";
  import TuneShadowPicker from "./TuneShadowPicker.svelte";
  import TuneStop from "./TuneStop.svelte";
  import TuneStrokePicker from "./TuneStrokePicker.svelte";
  import TuneTypePicker from "./TuneTypePicker.svelte";
  import type { TuneOffers } from "./tune-offers";
  import {
    type FieldKey,
    fallbackSaid,
    fieldKey,
    type TuneFieldView,
    type TuneSession,
  } from "./tune-session.svelte";

  let {
    session,
    offers = null,
  }: {
    session: TuneSession;
    /** How a value whose edit goes to the agent is drawn; none draws today's refusal. */
    offers?: TuneOffers | null;
  } = $props();

  const COLUMNS = "calc(var(--spacing) * 14) minmax(0, 1fr) auto";
  /** With the agent's ghost beside a name, the names' column grows to hold the longest whole. */
  const COLUMNS_GHOST =
    "minmax(calc(var(--spacing) * 14), max-content) minmax(0, 1fr) auto";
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
  /** A field whose edit goes to the agent at the element's scope. */
  const byAgent = (key: FieldKey) => offers?.offerOf(key) === "agent";
  /** The handles' values the agent is on, under the face (the handles have no line of their own): their runs, and in the named look each moved one waiting for it. */
  const spatialRuns = $derived(
    offers
      ? SPATIAL_KEYS.flatMap(({ key, name }) => {
          const run = offers.runOf(key);
          // Said under the control: a moved one waiting for the agent says so here too.
          const says =
            offers.look === "named" &&
            byAgent(key) &&
            session.field(key)?.changed === true;
          return run || says ? [{ key, name, run }] : [];
        })
      : []
  );
</script>

{#snippet sourcePick(view: TuneFieldView, label: string)}
  <div class="flex min-w-0 flex-wrap items-center gap-space-1 pt-space-1">
    <span class="type-meta text-tx-3">{words.setIn}</span>
    <!-- One source of several: the kit's segmented pick, its track in a
         scroller of its own where the paths outrun the row. -->
    <div class="min-w-0 max-w-full overflow-x-auto">
      <ToggleGroup.Root
        aria-label="{label}: {words.setIn}"
        bind:value={
          () => String(view.chosen),
          (next) => {
            // A press on the chosen source keeps it chosen.
            if (next && Number(next) !== view.chosen) {
              session.setSource(view.key, Number(next));
            }
          }
        }
        type="single"
      >
        {#each view.choices as choice (choice.index)}
          <Tip label={choice.at}>
            {#snippet children(tip)}
              <ToggleGroup.Item
                {...tip}
                class="max-w-full"
                value={String(choice.index)}
              >
                <span class="block max-w-full truncate type-code"
                  >{choice.at.replace(FILE_DIR, "")}</span
                >
              </ToggleGroup.Item>
            {/snippet}
          </Tip>
        {/each}
      </ToggleGroup.Root>
    </div>
  </div>
{/snippet}

{#snippet removed(view: TuneFieldView)}
  <div
    class="flex h-row-compact min-w-0 items-center gap-space-2"
    data-tune-removed
  >
    <span class="flex-none type-meta font-medium text-accent"
      >{words.removed}</span
    >
    <span class="min-w-0 truncate type-meta text-tx-2"
      >{fallbackSaid(view.fallback)}</span
    >
  </div>
{/snippet}

{#snippet removeButton(name: string, onremove: () => void)}
  <div
    class="col-start-3 flex items-center opacity-0 transition-opacity duration-(--duration-fast) ease-out group-focus-within/row:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100"
  >
    <Tip label={words.remove}>
      {#snippet children(tip)}
        <Button
          {...tip}
          aria-label={words.removeSaid(name)}
          icon={IconTrash}
          onclick={onremove}
          size="icon-xs"
          variant="ghost"
        />
      {/snippet}
    </Tip>
  </div>
{/snippet}

{#snippet rowLabel(
  name: string,
  changed: boolean,
  was: string,
  onreset: () => void,
  agent: FieldKey | null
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
    {#if agent && offers?.look === "mark"}
      <TuneAgentMark run={offers.runOf(agent)} />
    {/if}
  </div>
{/snippet}

<!-- Under a control whose edit goes to the agent: who makes it (named), or
     the agent's run once pressed (every look; the mark's only once it
     missed, its ghost telling the rest). -->
{#snippet agentLine(key: FieldKey)}
  {@const run = offers?.runOf(key) ?? null}
  {#if offers && (offers.look === "named" || (offers.look === "own" && run) || run?.kind === "missed")}
    <div class="col-start-2 min-w-0">
      <TuneAgentLine onagain={() => offers.onagain(key)} {run} />
    </div>
  {/if}
{/snippet}

<div class="flex min-w-0 flex-col gap-space-2" data-slot="tune-inspector">
  <div
    class="grid min-w-0 grid-cols-(--cols) items-center gap-x-space-2 gap-y-space-1"
    style:--cols={offers?.look === "mark" ? COLUMNS_GHOST : COLUMNS}
  >
    {#each CARD_ROWS as row (row.name)}
      {#if row.kind === "single"}
        {@const view = session.field(row.key)}
        {#if view}
          <div
            class="group/row col-span-full grid grid-cols-subgrid items-center gap-y-space-1"
            data-tune-row={row.name}
          >
            {@render rowLabel(
              row.name,
              view.changed,
              view.was,
              () => session.reset(view.key),
              byAgent(view.key) ? view.key : null
            )}

            <div class="col-start-2 min-w-0">
              {#if view.removed.length > 0}
                {@render removed(view)}
              {:else if row.draw === "type"}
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
            {#if view.remove && view.removed.length === 0}
              {@render removeButton(row.name, () => session.remove(view.key))}
            {/if}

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
            {:else if byAgent(view.key)}
              {@render agentLine(view.key)}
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
            {@render rowLabel(
              row.name,
              changed,
              was,
              () => {
                if (widthView.changed) {
                  session.reset(widthView.key);
                }
                if (colorView.changed) {
                  session.reset(colorView.key);
                }
              },
              byAgent(widthView.key) ? widthView.key : null
            )}

            <div class="col-start-2 min-w-0">
              {#if widthView.removed.length > 0}
                {@render removed(widthView)}
              {:else}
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
              {/if}
            </div>
            {#if widthView.remove && widthView.removed.length === 0}
              {@render removeButton(row.name, () => {
                session.remove(widthView.key);
                if (colorView.remove) {
                  session.remove(colorView.key);
                }
              })}
            {/if}

            {#if widthView.stop && (colorView.stop || widthView.removeRefused)}
              <div class="col-start-2 min-w-0">
                <TuneStop
                  moves={scope}
                  onask={() => session.ask(widthView.key)}
                  onscope={(next) => session.setScope(next)}
                  stop={widthView.stop}
                />
              </div>
            {:else if byAgent(widthView.key)}
              {@render agentLine(widthView.key)}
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
        {@const editValue =
          item.view.removed.length > 0
            ? words.removed
            : (item.view.committed?.name ?? item.view.manual)}
        <Tip label={graphWords.dials.resetTo(item.view.was)}>
          {#snippet children(tip)}
            <Button
              size="xs"
              look="edit"
              {...tip}
              aria-label={graphWords.dials.resetSaid(item.name, item.view.was)}
              onclick={() => session.reset(item.key)}
            >
              {#if offers?.look === "mark" && byAgent(item.key)}
                <IconAgent class="size-icon-16 flex-none opacity-75" />
              {/if}
              <span class="truncate font-medium">{item.name}</span>
              {#if editValue}
                <span class="truncate opacity-80">{editValue}</span>
              {/if}
              <IconClose class="size-icon-16 flex-none opacity-75" />
            </Button>
          {/snippet}
        </Tip>
      {/each}
    </div>
  {/if}

  {#if spatialRuns.length > 0}
    <div
      class="flex min-w-0 flex-col gap-space-1 border-t border-ui pt-space-2"
      data-slot="tune-agent-runs"
    >
      {#each spatialRuns as item (item.key)}
        <TuneAgentLine
          name={item.name}
          onagain={() => offers?.onagain(item.key)}
          run={item.run}
        />
      {/each}
    </div>
  {/if}
</div>
