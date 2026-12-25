<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks, each as they drew it: the mono face for what is
      typed exactly (a path, a command, a key), a text size, a number
      field, and how wide it may run. `box` is what sizes the field in its row (its
      area's, when it has one); `field` is the field's own look. */
  const inputVariants = tv({
    slots: { box: "", field: "" },
    variants: {
      face: { mono: { field: "font-mono" } },
      text: {
        meta: { field: "type-meta" },
        label: { field: "type-label" },
        title: { field: "type-title" },
        code: { field: "type-code" },
        /** A code or a key typed exactly, the one thing its screen asks for
            (the onboarding's sign-in). Its box is set in it too: under a
            finger a field takes its box's size (design.css, the 16px floor). */
        display: {
          box: "text-display-sm",
          field: "type-code text-display-sm leading-display-sm",
        },
      },
      /** A field for a short figure (a share, minutes, thousands of
          tokens): the number field's width, tight pads, and its figure
          centred in tabular widths (DESIGN.md, The Tabular Figure Rule).
          The engine's step arrows are not drawn: Blink and WebKit keep
          their room at the field's end even while they are hidden, which
          stood the figure 7.5px before the field's centre; the arrow keys
          still step it. */
      field: {
        number: {
          box: "w-16",
          field:
            "px-items text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
        },
        /** A figure before its unit, at the field's end (a dial's value). */
        figure: { field: "text-end tabular-nums" },
        /** A colour as written (a dial's value): longer than its field, it
            ends in an ellipsis while the field hasn't the caret. */
        colour: { field: "text-ellipsis" },
      },
      /** Its share of a row: of code cells (`--code-flex`), or a value's, twice its key's. */
      flex: {
        code: { box: "flex-(--code-flex)" },
        value: { box: "flex-2" },
      },
      /** Its width. After `flex`: a later `flex-*` replaces its `basis-*`,
          so a key's width stands over a share's own basis. */
      measure: {
        shrink: { box: "min-w-0" },
        "cap-md": { box: "max-w-96" },
        /** A key's width in a list of keys and values (a task's own
            fields), its column's. */
        key: { box: "basis-24" },
      },
      /** A name edited where it stands in a list row (a setup's stage):
          the row's words at rest, with no edge, fill or shadow, and the
          field's edge only while it has the caret (theme.css `control-inline`), as the
          prose textarea's (DESIGN.md, Inputs and fields, Field frame). Its
          hover fill and edge are its own box, never pulled past it by a
          margin into a neighbour or its row's padding (owner's pin,
          onboarding-first-minutes #2); its words stand a row's inset in.
          Empty, it stands as the kit's field does, its edge the one thing
          that shows where to write. */
      look: {
        /** Inside a frame that draws the field (an input group): no
            surface of its own. */
        bare: { box: "min-w-0", field: "bg-transparent" },
        inline: {
          box: "min-w-0",
          field: "h-control-sm px-inset text-ellipsis text-tx control-inline",
        },
        /** A field in a list of keys and values (a task's own fields): a
            small button's height and its cell's tighter corner, flat, its
            example in the words' own ink at half strength. */
        cell: {
          box: "rounded-sm",
          field: "h-control-sm px-items control-flat placeholder:text-tx-2",
        },
        /** A heading's words renamed where they stand (a project's name in
            its page head): the heading's own type, size and ink in a
            hairline box as tall as its line, flat; muted while the rename
            is sent. */
        heading: {
          box: "flex rounded-xs",
          field:
            "block h-auto cursor-text overflow-hidden px-inside text-start text-ellipsis text-inherit font-inherit control-flat read-only:text-tx-2",
        },
        /** A row's title renamed where it stands (a session in the side
            list): the title's own type and line, in a hairline box that
            keeps the row's height, flat; muted while the rename is sent. */
        "row-title": {
          box: "flex rounded-xs",
          field:
            "block h-auto min-h-4 content-center overflow-clip px-inside text-ellipsis whitespace-nowrap type-label control-flat read-only:text-tx-2",
        },
        /** One line under what is typed, no box: the field that is a
            screen's whole question (theme.css `control-underline`). */
        line: {
          box: "rounded-none",
          field: "h-auto px-0 py-items control-underline",
        },
        /** An address typed exactly (a machine reached over SSH): its words
            a house step in. */
        address: { field: "px-inset" },
      },
      /** A value the person changed from what it was: the edit's ink, as
          the design graph marks a changed timing on itself; `quiet`, a
          row's words muted where the row stands back (a session in
          context but not the one open). */
      tone: {
        edited: { field: "text-accent" },
        quiet: { field: "text-tx-2" },
      },
      /** Its example (the placeholder) dimmer, under an exact address. */
      hint: { subtle: { field: "placeholder:text-tx-2" } },
    },
  });

  type InputLooks = VariantProps<typeof inputVariants>;
</script>

<script lang="ts">
  import type {
    HTMLInputAttributes,
    HTMLInputTypeAttribute,
  } from "svelte/elements";
  import FieldArea from "#lib/components/ui/field-area.svelte";
  import { IconUnfold } from "#lib/icons.js";
  import { cn, type WithElementRef } from "#lib/utils.js";

  type InputType = Exclude<HTMLInputTypeAttribute, "file">;

  type Props = WithElementRef<
    Omit<HTMLInputAttributes, "type" | "size"> &
      InputLooks &
      (
        | { type: "file"; files?: FileList }
        | { type?: InputType; files?: undefined }
      ) & {
        /**
         * The field's own touch area (DESIGN.md, The 44 Touch Rule): an
         * `<input>` draws no `::after`, so the field stands in a box of its
         * own size that carries it, under the field (`hitbox`, whose area stands under its content: the field
         * takes its own presses, its caret and its words' selection), and
         * a press on the area round it focuses the field. Off where a frame round the field is the control and
         * carries the area (InputGroup).
         */
        area?: boolean;
      }
  >;

  let {
    ref = $bindable(null),
    value = $bindable(),
    type,
    files = $bindable(),
    class: className,
    face,
    text,
    field: kind,
    measure,
    flex,
    look,
    tone,
    hint,
    area = true,
    "data-slot": dataSlot = "input",
    ...restProps
  }: Props = $props();
  const looks = $derived(
    inputVariants({ face, text, field: kind, measure, flex, look, tone, hint })
  );
  /** The field's own look, the same for a file picker and a text field.
      Its fill, edge and states are the control surface's (theme.css
      `control-field`): typed in, its edge steps up, the caret its focus.
      With an area, the field takes the area's radius (a look's own corner). */
  const own = $derived([
    look === "bare" ? "" : "control control-field",
    area ? "rounded-inherit" : "rounded-sm",
    "h-control-md w-full min-w-0",
    "px-inset text-tx",
    "type-body file:inline-flex file:h-7",
    // Under a coarse pointer its words are 16px or more, the size iOS
    // takes a field's focus at without zooming the page; a title's and a
    // display's are.
    text === "title" || text === "display" ? "" : "coarse:text-input-floor",
    "file:border-0 file:bg-transparent file:font-medium",
    "file:text-tx file:type-label",
    "placeholder:text-tx-2",
    "disabled:cursor-not-allowed",
  ]);
  /**
   * A field with suggestions (a `list`, its datalist) shows the house's
   * sort-vertical glyph at its end, as a select does (DESIGN.md, Inputs and
   * fields, Select trigger), never an engine's own arrow: Blink's
   * `::-webkit-calendar-picker-indicator` and WebKit's `::-webkit-list-button`
   * (WebCore html.css) are left unpainted where they stand (Blink takes an
   * author `opacity` there but not `display`), so a press on them still
   * opens the list; Gecko draws none. The field keeps the glyph's room
   * itself (`pe-field-glyph-end`), so typed text stops the field glyph's
   * room (theme.css `field-glyph`) before it in every engine. The glyph ends its words' inset (`items`) inside the
   * field's edge, as a select's and a native select's do: the area has no
   * edge of its own, so the glyph stands in a box laid on the field's
   * inside.
   */
  const suggests = $derived(!!restProps.list);
  /**
   * Words set the field's direction, so Arabic starts at its right edge;
   * what is typed exactly (a path, a command, a key: the mono face) and a
   * figure keep the page's.
   */
  const direction = $derived(
    (type === undefined || type === "text" || type === "search") &&
      face !== "mono" &&
      text !== "code" &&
      text !== "display"
      ? "auto"
      : undefined
  );
  /** Its classes: with an area, the caller's placement sizes the area and
      the field fills it; without one, they are the field's. */
  const fieldClasses = $derived(
    area
      ? cn(
          own,
          looks.field(),
          suggests &&
            "pe-field-glyph-end [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-list-button]:opacity-0"
        )
      : cn(own, looks.box(), looks.field(), className)
  );

  /** A press on the area beside the field: the field's own focus. */
</script>

{#snippet control()}
  {#if type === "file"}
    <input
      class={fieldClasses}
      data-slot={dataSlot}
      type="file"
      bind:this={ref}
      bind:files
      bind:value
      {...restProps}
    />
  {:else}
    <input
      class={fieldClasses}
      data-slot={dataSlot}
      dir={direction}
      placeholder={look === "inline" ? " " : undefined}
      {type}
      bind:this={ref}
      bind:value
      {...restProps}
    />
  {/if}
{/snippet}

{#if area}
  <FieldArea
    class={["rounded-sm", suggests && "relative", looks.box(), className]}
    field={ref}
    slot="input-area"
  >
    {@render control()}
    {#if suggests}
      <!-- The field's inside, its edge's hairline in from the area. -->
      <span aria-hidden="true" class="pointer-events-none absolute inset-px">
        <IconUnfold
          class="absolute top-1/2 end-inset size-icon-16 -translate-y-1/2 text-tx-2"
          data-slot="input-suggests"
        />
      </span>
    {/if}
  </FieldArea>
{:else}
  {@render control()}
{/if}
