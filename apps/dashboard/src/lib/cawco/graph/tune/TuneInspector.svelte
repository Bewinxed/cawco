<script lang="ts">
  /**
   * The chosen element's values on the Controls face, laid out as a visual
   * design tool's inspector (the owner, 2026-12-01, naming Framer: "proper
   * icons / properly organized values"; and on the second round: not every
   * step laid out on the screen). Three sections under their titles,
   * Spacing, Shape and Text, one row per value on one grid: its name in the
   * leading column (a drag across it steps a figure's first field, as
   * Framer's labels scrub), then one compact field per figure or side
   * (TuneField), padding's two axes side by side, a type role's or an
   * ink's steps shown whole (TuneChoices; the owner's pin "/fuck-dropdowns",
   * 2026-12-01), and the undo glyph's column last, in the edit's ink on a
   * row he changed. Under a field: the place it is set where two places
   * hold it, each place a chip, and a value the scope can't write, sunk
   * with its reason (TuneStop).
   */
  import type { TuneProperty } from "@cawco/core/stage-tune";
  import { graphWords } from "@cawco/core/words/graph";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import type { Component } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconGapAcross,
    IconPalette,
    IconReset,
    IconTypeSize,
  } from "#lib/icons.js";
  import TuneChoices from "./TuneChoices.svelte";
  import TuneField, { scrubber } from "./TuneField.svelte";
  import type { GlyphKind } from "./TuneGlyph.svelte";
  import TuneStop from "./TuneStop.svelte";
  import {
    type FieldKey,
    fieldKey,
    type TuneFieldView,
    type TuneSession,
  } from "./tune-session.svelte";

  let { session }: { session: TuneSession } = $props();

  interface Field {
    /** Named steps (a type role, an ink), shown whole while their list is short; a figure's field otherwise. */
    draw?: "ink" | "type";
    field: string;
    glyph: { icon?: Component; kind?: GlyphKind };
    label: string;
    property: TuneProperty;
    /** It takes both fields' room. */
    wide?: boolean;
  }

  /** The inspector's grid: a value's name, two field columns of one width, the undo glyph's column. */
  const COLUMNS =
    "fit-content(var(--spacing-c-graph-move-name-w)) minmax(0, 1fr) minmax(0, 1fr) var(--spacing-c-btn-h-xs)";
  /** On a phone, one field column: padding's second field stacks under its first. */
  const COLUMNS_PHONE =
    "fit-content(var(--spacing-c-graph-move-name-w)) minmax(0, 1fr) var(--spacing-c-btn-h-xs)";
  const words = tuneFaceWords;
  const SECTIONS: {
    title: string;
    rows: { name: string; fields: Field[] }[];
  }[] = [
    {
      title: words.sections.spacing,
      rows: [
        {
          name: words.rows.padding,
          fields: [
            {
              property: "padding",
              field: "x",
              label: words.fields.paddingX,
              glyph: { kind: "across" },
            },
            {
              property: "padding",
              field: "y",
              label: words.fields.paddingY,
              glyph: { kind: "down" },
            },
          ],
        },
        {
          name: words.rows.margin,
          fields: [
            {
              property: "margin",
              field: "all",
              label: words.fields.margin,
              glyph: { kind: "margin" },
            },
          ],
        },
        {
          name: words.rows.gap,
          fields: [
            {
              property: "gap",
              field: "all",
              label: words.fields.gap,
              glyph: { icon: IconGapAcross },
            },
          ],
        },
      ],
    },
    {
      title: words.sections.shape,
      rows: [
        {
          name: words.rows.radius,
          fields: [
            {
              property: "radius",
              field: "all",
              label: words.fields.radius,
              glyph: { kind: "corner" },
            },
          ],
        },
      ],
    },
    {
      title: words.sections.text,
      rows: [
        {
          name: words.rows.size,
          fields: [
            {
              property: "font-size",
              field: "all",
              label: words.fields.size,
              glyph: { icon: IconTypeSize },
              draw: "type",
              wide: true,
            },
          ],
        },
        {
          name: words.rows.colour,
          fields: [
            {
              property: "color",
              field: "all",
              label: words.fields.colour,
              glyph: { icon: IconPalette },
              draw: "ink",
              wide: true,
            },
          ],
        },
      ],
    },
  ];
  const viewsOf = (fields: Field[]) =>
    fields.flatMap((field) => {
      const view = session.field(fieldKey(field.property, field.field));
      return view ? [{ field, view }] : [];
    });
  const scope = $derived(session.element?.scope ?? "line");
  /**
   * The most named steps shown whole; a longer list is a typeahead
   * (fuck-dropdowns: "A long list few people change → Typeahead"). Ours:
   * the brief's whole lists, the design system's ten type roles and five
   * inks, shown whole with their samples; a project whose scale is its
   * theme's whole colour namespace types instead.
   */
  const WHOLE = 12;
  const FILE_DIR = /^.*\//u;
</script>

<!-- Where two places hold a value: which one a change writes, each place
     shown whole as a chip by its file's short name (its whole path its
     tooltip), as the kit's one pick. -->
{#snippet sourcePick(view: TuneFieldView, label: string)}
  <div class="flex min-w-0 items-start gap-space-2">
    <span
      class="flex h-c-btn-h-sm flex-none items-center type-meta text-ink-muted"
      >{words.setIn}</span
    >
    <OptionGroup
      aria-label="{label}: {words.setIn}"
      bind:value={
        () => [String(view.chosen)],
        (next) => {
          const [picked] = next;
          if (picked !== undefined && Number(picked) !== view.chosen) {
            session.setSource(view.key, Number(picked));
          }
        }
      }
    >
      {#each view.choices as choice (choice.index)}
        <Tip label={choice.at}>
          {#snippet children(tip)}
            <OptionGroupItem {...tip} value={String(choice.index)}
              ><span class="min-w-0 truncate font-mono type-meta"
                >{choice.at.replace(FILE_DIR, "")}</span
              ></OptionGroupItem
            >
          {/snippet}
        </Tip>
      {/each}
    </OptionGroup>
  </div>
{/snippet}

<!-- One grid for every row (each row a subgrid of it): the name's column,
     two field columns of one width, and the undo glyph's own column, so
     like fields share a width and the undo stands in one place. On a phone
     the second field stacks under the first. -->
<div
  class="grid min-w-0 grid-cols-(--cols) items-center gap-x-space-3 gap-y-space-2 max-phone:grid-cols-(--cols-phone)"
  data-slot="tune-inspector"
  style:--cols={COLUMNS}
  style:--cols-phone={COLUMNS_PHONE}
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
      {@const views = viewsOf(row.fields)}
      {@const moved = views.filter((one) => one.view.changed)}
      {@const first = views[0]}
      <!-- A row of named steps shown whole may wrap: its name and its undo
           stand at its first line of options, a chip's height. -->
      {@const listed = first?.field.draw !== undefined}
      <div
        class="col-span-full grid grid-cols-subgrid items-center gap-y-space-2"
        data-tune-row={row.name}
      >
        <!-- The row's name scrubs its first figure, as Framer's labels do. -->
        <span
          class={[
            "col-start-1 row-start-1 flex min-w-0 items-center truncate type-label text-ink-muted select-none",
            listed ? "h-c-btn-h-sm self-start" : "h-c-input-h",
            first &&
              !first.field.draw &&
              first.view.stop === null &&
              "cursor-ew-resize touch-none",
          ]}
          {@attach scrubber(
            (by) => {
              if (first) {
                session.stepBy(first.view.key, by);
              }
            },
            () =>
              !first ||
              first.view.stop !== null ||
              first.field.draw !== undefined
          )}>{row.name}</span
        >
        {#each views as { field, view }, at (view.key)}
          <div
            class={[
              "row-start-1 min-w-0",
              field.wide && "col-start-2 -col-end-2",
              !field.wide && at === 0 && "col-start-2",
              !field.wide &&
                at > 0 &&
                "col-start-3 max-phone:col-start-2 max-phone:row-start-2",
            ]}
          >
            {#if field.draw && view.steps.length <= WHOLE}
              <TuneChoices
                draw={field.draw}
                label={field.label}
                onpoint={(token) => session.point(view.key, token)}
                onset={(token) => session.set(view.key, token)}
                {view}
              />
            {:else}
              <TuneField
                draw={field.draw ? "named" : "figure"}
                glyph={field.glyph}
                label={field.label}
                onset={(token) => session.set(view.key, token)}
                onstep={(by) => session.stepBy(view.key, by)}
                {view}
              />
            {/if}
          </div>
        {/each}
        <!-- The undo glyph's own column, at the row's first line. -->
        <span
          class={[
            "-col-start-2 -col-end-1 row-start-1 flex w-c-btn-h-xs items-center justify-center",
            listed ? "h-c-btn-h-sm self-start" : "h-c-btn-h-xs",
          ]}
        >
          {#if moved.length > 0}
            {@const was = moved.map((one) => one.view.was).join(" and ")}
            <Tip label={graphWords.dials.resetTo(was)}>
              {#snippet children(tip)}
                <Button
                  {...tip}
                  aria-label={graphWords.dials.resetSaid(row.name, was)}
                  icon={IconReset}
                  onclick={() => {
                    for (const one of moved) {
                      session.reset(one.view.key as FieldKey);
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
        {#each views as { field, view } (view.key)}
          {#if view.choices.length > 1 && view.stop === null}
            <div class="col-start-2 -col-end-2 min-w-0">
              {@render sourcePick(view, field.label)}
            </div>
          {/if}
          {#if view.stop}
            <div class="col-start-2 -col-end-2 min-w-0">
              <TuneStop
                moves={scope}
                onask={() => session.ask(view.key)}
                onscope={(next) => session.setScope(next)}
                stop={view.stop}
              />
            </div>
          {/if}
        {/each}
      </div>
    {/each}
  {/each}
</div>
