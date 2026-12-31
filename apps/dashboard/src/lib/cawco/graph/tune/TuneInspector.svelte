<script lang="ts">
  import { graphWords } from "@cawco/core/words/graph";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { Button } from "#lib/components/ui/button/index.js";
  /**
   * Compact 6-row Tune inspector body: spatial properties (padding, gap,
   * margin, radius) live directly on the canvas as interactive handles, while
   * the floating card holds Size, Text, Fill, Border, Outline, and Shadow in
   * six tight rows, plus compact revert chips for on-canvas spatial edits.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconClose, IconReset, IconTrash } from "#lib/icons.js";
  import Coded from "../../Coded.svelte";
  import TuneInkPicker from "./TuneInkPicker.svelte";
  import TuneShadowPicker from "./TuneShadowPicker.svelte";
  import TuneStrokePicker from "./TuneStrokePicker.svelte";
  import TuneTypePicker from "./TuneTypePicker.svelte";
  import {
    type FieldKey,
    fallbackSaid,
    fieldKey,
    type TuneFieldView,
    type TuneSession,
  } from "./tune-session.svelte";

  let { session }: { session: TuneSession } = $props();

  /** The names, each with the mark that can stand after it ("Outline" and a glyph); the values; Remove. */
  const COLUMNS = "calc(var(--spacing) * 15) minmax(0, 1fr) auto";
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

  /** What is wrong with a stroke's width and colour: once where it is the same of both, else each under its own name. */
  const strokeLines = (width: TuneFieldView, colour: TuneFieldView) =>
    width.lines.join("\n") === colour.lines.join("\n")
      ? width.lines
      : [
          ...width.lines.map((line) =>
            words.about(words.strokeParts.width, line)
          ),
          ...colour.lines.map((line) =>
            words.about(words.strokeParts.colour, line)
          ),
        ];

  const spatialEdits = $derived(
    SPATIAL_KEYS.flatMap(({ key, name }) => {
      const view = session.field(key);
      return view?.changed ? [{ key, name, view }] : [];
    })
  );
  /** What is wrong with each, under its own name: a handle dragged on the canvas opens no popover to read it in. A field let go because the element shows its step already says so too. */
  const spatialLines = $derived(
    SPATIAL_KEYS.flatMap(({ key, name }) => {
      const view = session.field(key);
      return view && (view.changed || view.alike)
        ? view.lines.map((line) => words.about(name, line))
        : [];
    })
  );
</script>

{#snippet lines(said: string[])}
  {#each said as line (line)}
    <p class="m-0 type-meta text-pretty wrap-anywhere text-tx-2">
      <Coded text={line} />
    </p>
  {/each}
{/snippet}

{#snippet notes(
  views: TuneFieldView[],
  label: string,
  said = views.flatMap((view) => view.lines)
)}
  <!-- What is wrong with a value, in one line, or what each of its sides does;
       and, for one Tune can't trace to one place, each place it could come
       from, the one a change writes picked. -->
  {const listed = $derived(
    views.filter(
      (view) => view.offer.change.places.length > 0 && view.removed.length === 0
    )
  )}
  {#if said.length > 0 || listed.length > 0}
    <div
      class="col-span-full flex min-w-0 flex-col gap-inside pt-inside pb-inside"
    >
      {@render lines(said)}
      {#each listed as view (view.key)}
        {@render places(view, label)}
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet places(view: TuneFieldView, label: string)}
  <OptionGroup
    aria-label="{label}: {words.setIn}"
    bind:value={
      () => [String(view.offer.change.chosen)],
      (next) => {
        const [picked] = next;
        if (
          picked !== undefined &&
          Number(picked) !== view.offer.change.chosen
        ) {
          session.setSource(view.key, Number(picked));
        }
      }
    }
    layout="list"
  >
    {#each view.offer.change.places as place (place.index)}
      <OptionGroupItem value={String(place.index)}>
        <span class="flex min-w-0 flex-col">
          <!-- What tells the place apart keeps its words: beside its class, or on the line under it. -->
          <span class="flex min-w-0 flex-wrap items-baseline gap-x-items">
            <span class="max-w-full truncate type-code text-tx"
              >{place.set}</span
            >
            {#if place.note}
              <span
                class="max-w-full type-meta text-pretty wrap-anywhere text-tx-2"
                ><Coded text={place.note} /></span
              >
            {/if}
          </span>
          <span class="truncate type-meta text-tx-3 num"
            >{place.at.replace(FILE_DIR, "")}</span
          >
        </span>
      </OptionGroupItem>
    {/each}
  </OptionGroup>
{/snippet}

{#snippet removed(view: TuneFieldView)}
  <div
    class="flex h-row-compact min-w-0 items-center gap-items"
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
    class="col-start-3 flex items-center self-center opacity-0 transition-opacity duration-(--duration-fast) ease-out group-focus-within/row:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100"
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

{#snippet rowName(name: string, ink: string)}
  <span
    class={[
      "flex-none type-meta font-medium select-none transition duration-(--duration-slow) ease-out",
      ink,
    ]}>{name}</span
  >
{/snippet}

{#snippet rowLabel(
  name: string,
  changed: boolean,
  was: string,
  onreset: () => void,
  pending = false
)}
  <!-- Every name starts on the face's edge: a changed one's dot hangs in the
       room before it, and what acts on the value (its way back, the agent's
       wait) follows the name. -->
  <div class="col-start-1 flex h-row-compact items-center gap-inside">
    {#if changed && !pending}
      <Tip label={graphWords.dials.resetTo(was)}>
        {#snippet children(tip)}
          <button
            {...tip}
            aria-label={graphWords.dials.resetSaid(name, was)}
            class="focus-inset group/reset relative flex h-full flex-none cursor-pointer items-center gap-inside rounded-xs text-accent"
            onclick={onreset}
            type="button"
          >
            <span
              aria-hidden="true"
              class="absolute inset-y-0 end-full flex w-items items-center justify-center"
              ><span class="size-1 rounded-pill bg-accent"></span></span
            >
            {@render rowName(name, "text-accent")}
            <IconReset
              class="size-icon-16 flex-none opacity-0 transition-opacity duration-(--duration-fast) ease-out group-focus-visible/reset:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100"
            />
          </button>
        {/snippet}
      </Tip>
    {:else}
      {@render rowName(name, changed ? "text-accent" : "text-tx-2")}
      {#if pending}
        <Tip label={words.withAgent}>
          {#snippet children(tip)}
            <span {...tip} class="flex flex-none" role="status">
              <Spinner aria-label={words.withAgent} tone="muted" />
            </span>
          {/snippet}
        </Tip>
      {/if}
    {/if}
  </div>
{/snippet}

<div class="flex min-w-0 flex-col gap-items" data-slot="tune-inspector">
  <div
    class="grid min-w-0 grid-cols-(--cols) items-center gap-x-items gap-y-inside"
    style:--cols={COLUMNS}
  >
    {#each CARD_ROWS as row (row.name)}
      {#if row.kind === "single"}
        {const view = $derived(session.field(row.key))}
        {#if view}
          <!-- Its name and its value on one baseline; the swatches of an ink are centred on it. -->
          <div
            class={[
              "group/row col-span-full grid grid-cols-subgrid gap-y-inside",
              row.draw === "ink" ? "items-center" : "items-baseline",
            ]}
            data-tune-row={row.name}
          >
            {@render rowLabel(
              row.name,
              view.changed,
              view.was,
              () => session.reset(view.key),
              view.pending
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
            {#if view.offer.remove && view.removed.length === 0}
              {@render removeButton(row.name, () => session.remove(view.key))}
            {/if}

            {@render notes([view], row.label)}
          </div>
        {/if}
      {:else}
        {const widthView = $derived(session.field(row.widthKey))}
        {const colorView = $derived(session.field(row.colorKey))}
        {#if widthView && colorView}
          {const changed = $derived(widthView.changed || colorView.changed)}
          {const was = $derived(
            widthView.changed ? widthView.was : colorView.was
          )}
          <div
            class="group/row col-span-full grid grid-cols-subgrid items-baseline gap-y-inside"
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
              widthView.pending || colorView.pending
            )}

            <div class="col-start-2 min-w-0">
              {#if widthView.removed.length > 0}
                {@render removed(widthView)}
              {:else}
                <TuneStrokePicker
                  {colorView}
                  defaultWidth={row.defaultWidth}
                  label={row.label}
                  onpointColor={(token, width) =>
                    session.point(
                      colorView.key,
                      token,
                      width ? { [widthView.key]: width } : {}
                    )}
                  onpointWidth={(token) => session.point(widthView.key, token)}
                  onsetColor={(token) => session.set(colorView.key, token)}
                  onsetWidth={(token) => session.set(widthView.key, token)}
                  {widthView}
                />
              {/if}
            </div>
            {#if widthView.offer.remove && widthView.removed.length === 0}
              {@render removeButton(row.name, () => {
                session.remove(widthView.key);
                if (colorView.offer.remove) {
                  session.remove(colorView.key);
                }
              })}
            {/if}

            {@render notes(
              [widthView, colorView],
              row.label,
              strokeLines(widthView, colorView)
            )}
          </div>
        {/if}
      {/if}
    {/each}
  </div>

  {#if spatialEdits.length > 0 || spatialLines.length > 0}
    <Unfold
      ><div
        class="flex min-w-0 flex-wrap items-center gap-inside border-t border-ui pt-items"
        data-slot="tune-spatial-edits"
      >
        {#each spatialEdits as item (item.key)}
          {const editValue = $derived(
            item.view.removed.length > 0
              ? words.removed
              : (item.view.committed?.name ?? item.view.typed)
          )}
          <Tip label={graphWords.dials.resetTo(item.view.was)}>
            {#snippet children(tip)}
              <Button
                size="xs"
                look="edit"
                {...tip}
                aria-label={graphWords.dials.resetSaid(
                  item.name,
                  item.view.was
                )}
                onclick={() => session.reset(item.key)}
              >
                <span class="truncate font-medium">{item.name}</span>
                {#if editValue}
                  <span class="truncate opacity-80">{editValue}</span>
                {/if}
                <IconClose class="size-icon-16 flex-none opacity-75" />
              </Button>
            {/snippet}
          </Tip>
        {/each}
        {#if spatialLines.length > 0}
          <div class="flex min-w-0 basis-full flex-col gap-inside">
            {@render lines(spatialLines)}
          </div>
        {/if}
      </div></Unfold
    >
  {/if}
</div>
