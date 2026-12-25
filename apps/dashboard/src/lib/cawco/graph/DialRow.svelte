<script lang="ts">
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import { graphWords } from "@cawco/core/words/graph";
  import { Button } from "#lib/components/ui/button/index.js";
  /**
   * One control of the Dials face, a subgrid row of its inspector grid
   * (Dials, DialsProps): its name in the leading column, its control from
   * the controls' start edge, and the undo glyph's column last, held in
   * every row. A changed value keeps its own ink: the undo glyph after it,
   * in the edit's ink, stands only while it differs from the value it was
   * (the agent's, or a state's saved prop), and the was-value under it, led
   * by the glyph that puts it back (the owner's pick, graph-dials-questions
   * `changed-mark`). On a phone a colour's picker unfolds under its row,
   * across the face, as a second item of the grid.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { edgeVariants } from "#lib/components/ui/elevated/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Switch } from "#lib/components/ui/switch/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconReset } from "#lib/icons.js";
  import ColourPicker from "./ColourPicker.svelte";
  import DialChoice, { optionSaid, paint } from "./DialChoice.svelte";
  import DialColour from "./DialColour.svelte";
  import DialNumber from "./DialNumber.svelte";
  import { type DialValue, rangeOf } from "./dials";
  import { figureOf } from "./figures";
  import type { PropDial } from "./prop-dials";

  const words = graphWords;
  /** The input each form of words takes. */
  const INPUT_TYPE = {
    date: "date",
    time: "time",
    datetime: "datetime-local",
  } as const;

  let {
    dial,
    value,
    was,
    edited,
    open = false,
    onopenchange,
    held = null,
    lang,
    phone,
    idPrefix = "dial",
    onchange,
    onreset,
  }: {
    /** The control: an agent's dial, or a prop as one (its words' form read off its type and value). */
    dial: PropDial;
    /** What the control shows: his value, else `was`. */
    value: DialValue | undefined;
    /** The value it was: the agent's as written, or the state's saved prop. */
    was: DialValue | undefined;
    /** It differs from `was`: the undo glyph and the was-value stand. */
    edited: boolean;
    /** Its layer (a select's list, a colour's picker) stands open. */
    open?: boolean;
    onopenchange: (open: boolean) => void;
    /** A number control under the hand: dragged across, or typed into with these words in it. */
    held?: { as: "dragging" } | { as: "typing"; text: string } | null;
    lang: string | undefined;
    /** Under the phone line: a colour's picker unfolds under the row. */
    phone: boolean;
    /** Its field's id's lead, so two lists on one face never share an id. */
    idPrefix?: string;
    onchange: (value: DialValue) => void;
    /** Back to `was`. */
    onreset: () => void;
  } = $props();

  const name = $derived(dial.label ?? dial.name);
  const id = $derived(`${idPrefix}-${dial.name}`);
  /** A value said in words, one form everywhere: a figure, a space and its unit ("10 px", a select's "36px" too), a toggle on or off, words as they are. */
  const said = (one: DialValue | undefined): string => {
    if (typeof one === "number") {
      return `${figureOf(one, lang)}${dial.unit ? ` ${dial.unit}` : ""}`;
    }
    if (typeof one === "boolean") {
      return one ? words.dials.on : words.dials.off;
    }
    return optionSaid(String(one ?? ""));
  };
  /** A number writes its value at its field's end: the one it was stands under it there. */
  const atEnd = $derived(dial.kind === "number");
  /** Presses of an action so far: what its arg is set to. */
  let presses = $state(0);
  /** The phone's picker, under the row. */
  let picker = $state<HTMLElement>();
  const layer = $derived({ open, onOpenChange: onopenchange });
</script>

<div
  class="col-span-full grid min-w-0 grid-cols-subgrid items-start"
  data-dial-row={dial.name}
>
  {#if dial.kind === "action"}
    <!-- An action: its name is its button's, which stands from the names'
         edge, the heads' and the rows' one start, over the name's column
         and the control's. -->
    <Button
      class="col-span-2 justify-self-start"
      onclick={() => {
        presses += 1;
        onchange(presses);
      }}
      size="sm"
      variant="neutral">{name}</Button
    >
  {:else}
    <label
      class="flex min-h-control-md min-w-0 items-center type-label text-tx text-pretty wrap-anywhere"
      for={id}>{name}</label
    >
    <div
      class="flex min-h-control-md min-w-0 items-center"
      data-dial={dial.name}
    >
      {#if dial.kind === "number"}
        {const start = $derived(Number(was ?? 0))}
        <div class="min-w-0 flex-1" {id}>
          <DialNumber
            {dial}
            dragging={held?.as === "dragging"}
            label={name}
            {lang}
            onchange={(next) => onchange(next)}
            range={rangeOf(dial, start)}
            typing={held?.as === "typing" ? held.text : null}
            value={Number(value ?? start)}
          />
        </div>
      {:else if dial.kind === "color" && dial.options?.length}
        <!-- A colour among the design system's: its swatches, picked. -->
        <DialChoice
          {id}
          label={name}
          onchange={(next) => onchange(next)}
          {onopenchange}
          options={dial.options}
          swatches
          value={String(value ?? "")}
        />
      {:else if dial.kind === "color"}
        <div class="min-w-0 flex-1" {id}>
          <DialColour
            inline={phone}
            label={name}
            onchange={(next) => onchange(next)}
            {...layer}
            value={String(value ?? "")}
            was={edited ? String(was ?? "") : null}
          />
        </div>
      {:else if dial.kind === "select"}
        <DialChoice
          {id}
          label={name}
          onchange={(next) => onchange(next)}
          {onopenchange}
          {open}
          options={dial.options ?? []}
          value={String(value ?? "")}
        />
      {:else if dial.kind === "toggle"}
        <Switch
          checked={value === true}
          {id}
          onCheckedChange={(next: boolean) => onchange(next)}
        />
      {:else if dial.format === "date" || dial.format === "time" || dial.format === "datetime"}
        <!-- A date, a time or both: the platform's own picker in the kit's
             field (the kit has no calendar of its own yet). -->
        <Input
          {id}
          measure="shrink"
          oninput={(event) => onchange(event.currentTarget.value)}
          type={INPUT_TYPE[dial.format]}
          value={String(value ?? "")}
        />
      {:else}
        <!-- Free words: one line holding the value, its end an ellipsis
             while it is longer; pressed, it takes the caret and his own
             words (the kit's field written where it stands). Each key sets
             it, so the drawing follows and none waits for the field to be
             left. -->
        <Input
          dir="auto"
          {id}
          look="inline"
          measure="shrink"
          oninput={(event) => onchange(event.currentTarget.value)}
          type={dial.format === "url" ? "url" : "text"}
          value={String(value ?? "")}
        />
      {/if}
    </div>
    <!-- The undo glyph's column, held in every row: a changed
         value's way back, in the edit's ink. -->
    <span class="flex h-control-md w-6 items-center justify-center">
      {#if edited}
        {const wasSaid = $derived(said(was))}
        <Tip label={words.dials.resetTo(wasSaid)}>
          {#snippet children(tip)}
            <Button
              {...tip}
              aria-label={words.dials.resetSaid(name, wasSaid)}
              data-edited={dial.name}
              icon={IconReset}
              onclick={onreset}
              size="icon-xs"
              tone="edited"
              variant="ghost"
            />
          {/snippet}
        </Tip>
      {/if}
    </span>
    {#if edited}
      <!-- The value it was, written under his where his stands (a figure
           under a figure, at the field's end), led by the glyph that puts
           it back. Its words are the undo glyph's name, so a reader hears
           them once. -->
      <p
        aria-hidden="true"
        class={[
          "mark-line col-start-2 m-0 flex min-w-0 items-center gap-inside pt-inside type-meta text-tx-2",
          atEnd && "justify-end",
        ]}
        data-slot="dial-was"
      >
        <IconReset class="size-icon-16 flex-none" data-box />
        {#if dial.kind === "color"}
          <span
            data-box
            class={edgeVariants({
              rise: "flat",
              class:
                "checker block size-3 flex-none overflow-clip fold-flat rounded-xs",
            })}
            ><span
              class="block size-full bg-(--was)"
              style:--was={paint(String(was ?? ""))}
            ></span></span
          >
        {/if}
        <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap num"
          >{said(was)}</span
        >
      </p>
    {/if}
  {/if}
</div>
{#if phone && dial.kind === "color" && open}
  <!-- On a phone the picker unfolds under its row across the
       face, and is brought into view once it stands. -->
  <Unfold
    class="col-span-full"
    onintroend={() => picker && bringIntoView(picker)}
    ><div bind:this={picker} class="min-w-0 scroll-mb-inset" data-own-drag>
      <ColourPicker
        onchange={(next) => onchange(next)}
        onclose={() => onopenchange(false)}
        value={String(value ?? "")}
        wide
      />
    </div></Unfold
  >
{/if}
