<script lang="ts">
  /**
   * The agent's controls (its canvas spec's `dials`) and, under them, the
   * props of the state on the stage (the owner's pick, 2026-11-10: the
   * artifact panel's Inspect folds into Dials): the values the person tunes
   * on the drawing, read down one inspector grid as a tool's properties
   * panel is (Storybook's Controls, Framer's and Leva's panels): each
   * control one row (DialRow), its name in the leading column
   * (`c-graph-move-name-w`, the Animation face's names' column, so the two
   * faces read down one edge), its control in the next from one start edge,
   * one field high, and the undo glyph's column last, held in every row so
   * no control changes width as its value changes. Controls the agent puts
   * under a heading stand under it (the section head); the props stand
   * under the component's name, one more heading of the same grid, each as
   * the dial of its kind (prop-dials.ts), and first among them the dials of
   * its lists, which draw fewer of the state's own records and keep their
   * values as the agent's dials do: on the drawing, never in its file.
   *
   * A changed value keeps its own ink: the undo glyph after it, in the
   * edit's ink, stands only while it differs from what it was (the agent's
   * value, a prop's saved one; the owner's pick, graph-dials-questions
   * `changed-mark`), and takes it back. Under the rows, once anything
   * changed, Reset all takes every value back and leaves Undo reset in its
   * place until anything changes again; once a prop differs from the saved
   * state, Save writes it into the state and Save as new state adds one
   * from it. The foot stands under the scroller, so a long list keeps it in
   * reach and no row moves as it comes and goes. His dial values are the
   * artifact's answer and go to the agent by themselves.
   *
   * Narrower than `--container-timeline` (the phone's drawer, a room at its
   * least) the name's column shares the row with its control, two to three.
   */
  import { nameWords } from "@cawco/core/name-words";
  import { graphWords } from "@cawco/core/words/graph";
  import { MediaQuery } from "svelte/reactivity";
  import { BarSegments } from "#lib/components/ui/bar-glass/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import {
    IconReset,
    IconTextEmojiLinear,
    IconTextEmptyLinear,
    IconTextLinear,
    IconTextLongLinear,
    IconTextNoSpacesLinear,
    IconTextRightToLeftLinear,
  } from "#lib/icons.js";
  import DialRow from "./DialRow.svelte";
  import {
    changedOf,
    clampTo,
    type DialValue,
    type DialValues,
    type GraphDial,
    rangeOf,
  } from "./dials";
  import type { ContentCase, ContentCaseName } from "./prop-dials";

  const primary = claimPrimary();

  const words = graphWords;
  /** Each case's glyph in the switch: the saved words, then the cases. */
  const CASE_ICON = {
    saved: IconTextLinear,
    empty: IconTextEmptyLinear,
    long: IconTextLongLinear,
    noSpaces: IconTextNoSpacesLinear,
    emoji: IconTextEmojiLinear,
    rightToLeft: IconTextRightToLeftLinear,
  } satisfies Record<ContentCaseName | "saved", unknown>;

  /** The props of the state on the stage, as the face lists them. */
  interface StateProps {
    /** The component the state mounts: its name heads the props. */
    component: string;
    /**
     * The cases its words can be put in, all its text props at once
     * (prop-dials.ts `contentCases`), and his pick of one: its fill, or
     * null for the saved words.
     */
    content?: {
      cases: readonly ContentCase[];
      onpick: (fill: Record<string, string> | null) => void;
    };
    /** His values not saved yet, by name. */
    edits: DialValues;
    onchange: (name: string, value: DialValue) => void;
    /** These props back to as saved; `all`: Reset all, which Undo reset takes back. */
    onreset: (names: string[], all: boolean) => void;
    onsave: () => void;
    onsavenew: () => void;
    /** Its props, each as the dial of its kind (prop-dials.ts `propDials`). */
    props: readonly GraphDial[];
    /** Each prop's value as the state's file mounts it, by name. */
    saved: DialValues;
    /** Save, or Save as new state, under way. */
    saving?: "save" | "new" | null;
  }

  let {
    dials,
    lists = null,
    written,
    values,
    state: stateProps = null,
    undoable = false,
    open = $bindable(null),
    held = null,
    lang,
    onchange,
    onreset,
    onundo,
  }: {
    dials: readonly GraphDial[];
    /** The dials of the state's lists (prop-dials.ts `listDials`), and the component whose props they are; none where it draws no list. */
    lists?: { component: string; dials: readonly GraphDial[] } | null;
    /** Each control's value as the agent wrote it, or as the state holds it (read off the drawing), by name. */
    written: DialValues;
    /** His values, by name: each control he turned. */
    values: DialValues;
    /** The state's props, under the dials; none where the stage read none. */
    state?: StateProps | null;
    /** Reset all was just pressed, and nothing has changed since: Undo reset stands. */
    undoable?: boolean;
    /** The control whose layer stands open (a select's list, a colour's picker), by name (a prop's as `prop:<name>`); null while none is. */
    open?: string | null;
    /** A number control held under the hand, by name: dragged across, or typed into with these words in it. */
    held?:
      | { name: string; as: "dragging" }
      | { name: string; as: "typing"; text: string }
      | null;
    lang: string | undefined;
    onchange: (name: string, value: DialValue) => void;
    /** These controls back to as written; `all`: Reset all, which Undo reset takes back. */
    onreset: (names: string[], all: boolean) => void;
    onundo?: () => void;
  } = $props();

  const listed = $derived(lists?.dials ?? []);
  const changed = $derived(changedOf([...dials, ...listed], written, values));
  /** The component whose props the face lists: its lists' dials, its props, or both; null where it lists none. */
  const propsOf = $derived.by(() => {
    if (stateProps && stateProps.props.length > 0) {
      return stateProps.component;
    }
    return listed.length > 0 ? (lists?.component ?? null) : null;
  });
  const propsChanged = $derived(
    stateProps
      ? changedOf(stateProps.props, stateProps.saved, stateProps.edits)
      : []
  );
  /** The case the text props stand in now: `saved` while all hold their saved words, a case while each it reaches holds its words and the rest their saved; none once he wrote his own. */
  const contentPicked = $derived.by(() => {
    const own = stateProps;
    const cases = own?.content?.cases ?? [];
    if (!own) {
      return "saved";
    }
    const names = [...new Set(cases.flatMap((one) => Object.keys(one.fill)))];
    const now = (name: string) => own.edits[name] ?? own.saved[name];
    const at = (fill: Record<string, string>) =>
      names.every((name) =>
        name in fill ? now(name) === fill[name] : now(name) === own.saved[name]
      );
    if (at({})) {
      return "saved";
    }
    return cases.find((one) => at(one.fill))?.is ?? "";
  });
  /** The case a resting pointer stands on in the text switch, null while none: its words stand in the text rows until it leaves (the owner's pick on pin 15, "Show it on hover"), nothing pressed or sent. */
  let previewing = $state<string | null>(null);
  /** The text rows' words while a case is previewed, by prop name: the case's where it reaches, the saved elsewhere. */
  const previewed = $derived.by(() => {
    const cases = stateProps?.content?.cases ?? [];
    if (!stateProps || previewing === null) {
      return null;
    }
    const fill = cases.find((one) => one.is === previewing)?.fill ?? {};
    const names = new Set(cases.flatMap((one) => Object.keys(one.fill)));
    const { saved } = stateProps;
    return Object.fromEntries(
      [...names].map((name) => [name, name in fill ? fill[name] : saved[name]])
    );
  });
  /** Under the phone line a colour's picker unfolds under its row, across the face. */
  const phone = new MediaQuery(PHONE_QUERY);
  /** The controls in their headings' order: those under none first, then each heading's. */
  const sections = $derived.by(() => {
    const heads: (string | null)[] = [];
    for (const dial of dials) {
      const head = dial.group ?? null;
      if (!heads.includes(head)) {
        heads.push(head);
      }
    }
    return [
      ...heads.filter((head) => head === null),
      ...heads.filter((head) => head !== null),
    ].map((head) => ({
      head,
      dials: dials.filter((dial) => (dial.group ?? null) === head),
    }));
  });

  /**
   * The inspector grid: the names' column as wide as its longest name (the
   * Animation face's names' width at most, a longer one wrapping), the
   * control in the rest, and the undo glyph's column held in every row, so
   * every control starts on one edge and ends on another, no strip of air
   * between a name and its control. The grid stands no wider than a name's
   * column, a control's and the glyph's (`--grid-max`), so on a wide room
   * the undo glyph stays beside what it marks.
   */
  const COLUMNS =
    "fit-content(calc(var(--spacing) * 48)) minmax(0, 1fr) calc(var(--spacing) * 6)";
  /** Narrow: the name takes what it needs up to two fifths, its control the rest. */
  const NARROW_COLUMNS =
    "fit-content(40%) minmax(0, 1fr) calc(var(--spacing) * 6)";
  /** A list's figure held to the records it has: a figure typed past them draws no more. */
  const inList = (dial: GraphDial, next: DialValue): DialValue =>
    typeof next === "number"
      ? Math.round(clampTo(next, rangeOf(dial, next)))
      : next;
  /** A layer's open and close, for the control named `key`. */
  const layerOf = (key: string) => (next: boolean) => {
    if (next) {
      open = key;
    } else if (open === key) {
      open = null;
    }
  };
  function resetAll() {
    if (changed.length > 0) {
      onreset(changed, true);
    }
    if (stateProps && propsChanged.length > 0) {
      stateProps.onreset(propsChanged, true);
    }
  }
</script>

<!-- The card's two parts each stand under a head that says what it is,
     in the row role and strong ink: the agent's dials, the component's own
     props. -->
{#snippet partHead(text: string)}
  <h3
    class="col-span-full m-0 flex min-w-0 items-end text-tx type-title text-pretty"
  >
    {text}
  </h3>
{/snippet}
<!-- A heading the agent wrote over some of its dials: in the label role and
     muted ink, under the part's head, set apart by the space above it. -->
{#snippet groupHead(text: string)}
  <h4
    class="col-span-full m-0 flex min-h-6 min-w-0 items-end text-tx-2 type-label"
  >
    <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
      >{text}</span
    >
  </h4>
{/snippet}

<!-- A dial whose value the drawing keeps: the agent's, or a list's. -->
{#snippet drawnRow(dial: GraphDial, turn: (next: DialValue) => void)}
  <DialRow
    {dial}
    edited={changed.includes(dial.name)}
    held={held?.name === dial.name ? held : null}
    {lang}
    onchange={turn}
    onopenchange={layerOf(dial.name)}
    onreset={() => onreset([dial.name], false)}
    open={open === dial.name}
    phone={phone.current}
    value={values[dial.name] ?? written[dial.name]}
    was={written[dial.name]}
  />
{/snippet}

<!-- Its rows' scroll is its own (`head-fade-scope`): a
     scrolled list of dials never drives the head fade of the card it rises
     in, which is the page's (SideSurface HeadFade). -->
<div
  class="@container/dials flex min-h-0 min-w-0 flex-1 flex-col head-fade-scope"
  data-slot="dials"
  style:--cols={COLUMNS}
  style:--narrow={NARROW_COLUMNS}
>
  <!-- Its scroller clips: it stands a step out and pads the step back, so
       a focus ring on its edge is drawn whole (The One Ring Rule); under a
       finger its foot holds the last row's touch areas too (The 44 Touch
       Rule's `::after` reaches past a switch), so nothing scrolls short, and
       its end the undo glyphs', out to the card's edge, so the rows never
       pan sideways.
       It takes its rows' height, up to what the face has. -->
  <div
    class="kit-edge-fade-block -m-inside min-h-0 min-w-0 flex-initial overflow-y-auto px-inside pt-inside fold-room-inside head-fade-scroller coarse:-me-inset coarse:pe-inset coarse:fold-room-inset"
    data-slot="dials-rows"
  >
    <!-- One grid for every section, so each control starts on one edge
         whatever its heading; each section a subgrid of it, each control
         its own subgrid row, its name beside it, rows a step apart as a
         panel's are. -->
    <!-- Under a floating head the rows clear it at rest (`--face-top`). -->
    <div aria-hidden="true" class="h-face-room"></div>
    <div
      class="grid min-w-0 max-w-124 grid-cols-(--cols) gap-x-items gap-y-groups @max-sm/dials:grid-cols-(--narrow)"
      data-slot="dials-grid"
    >
      {#if dials.length > 0}
        <section
          aria-label={propsOf === null ? undefined : words.dials.agentHead}
          class="col-span-full grid min-w-0 grid-cols-subgrid gap-y-items"
          data-slot="dials-agent"
        >
          {#if propsOf !== null}
            {@render partHead(words.dials.agentHead)}
          {/if}
          <div
            class="col-span-full grid min-w-0 grid-cols-subgrid gap-y-groups"
          >
            {#each sections as section (section.head)}
              <section
                aria-label={section.head ?? undefined}
                class="col-span-full grid min-w-0 grid-cols-subgrid gap-y-items"
              >
                {#if section.head}
                  {@render groupHead(section.head)}
                {/if}
                {#each section.dials as dial (dial.name)}
                  {@render drawnRow(dial, (next) => onchange(dial.name, next))}
                {/each}
              </section>
            {/each}
          </div>
        </section>
      {/if}
      {#if propsOf !== null}
        {const own = $derived(stateProps)}
        {const title = $derived(words.dials.propsHead(nameWords(propsOf)))}
        <!-- After the agent's part, a hairline across the card and the
             space of a part's gap on each side of it: where one ends. -->
        <section
          aria-label={title}
          class={[
            "col-span-full grid min-w-0 grid-cols-subgrid gap-y-items",
            dials.length > 0 && "border-t border-t-ui pt-groups",
          ]}
          data-slot="dials-props"
        >
          <!-- The part's head carries the props' own control on its line,
               at its end, out of the props' columns: it acts on all of
               them, so it stands with what names them, not among them
               (the owner's pin 12: it read as "another option in the
               picker, not a feature of the picker"). -->
          <div
            class="col-span-full flex min-w-0 flex-wrap items-center justify-between gap-x-groups gap-y-items"
            data-slot="dials-props-head"
          >
            <h3 class="m-0 min-w-0 text-tx type-title text-pretty">
              {title}
            </h3>
            {#if own?.content && own.content.cases.length > 0}
              {const pick = $derived(own.content)}
              <!-- The kit's segmented control in its glass (BarSegments):
                   one glyph a case, the chosen one washed; never a menu
                   (the owner's pin 14). Hovering a case shows it in the
                   text rows (pin 15). -->
              <BarSegments
                label={words.dials.content}
                onpreview={(next) => {
                  previewing = next;
                }}
                onValueChange={(next) =>
                  pick.onpick(
                    pick.cases.find((one) => one.is === next)?.fill ?? null
                  )}
                segments={[
                  {
                    value: "saved",
                    label: words.dials.cases.saved,
                    icon: CASE_ICON.saved,
                  },
                  ...pick.cases.map((one) => ({
                    value: one.is,
                    label: one.label,
                    icon: CASE_ICON[one.is],
                  })),
                ]}
                value={contentPicked}
              />
            {/if}
          </div>
          <div class="col-span-full grid min-w-0 grid-cols-subgrid gap-y-items">
            {#each listed as dial (dial.name)}
              {@render drawnRow(dial, (next) =>
                onchange(dial.name, inList(dial, next))
              )}
            {/each}
            {#each own?.props ?? [] as prop (prop.name)}
              <DialRow
                dial={prop}
                edited={propsChanged.includes(prop.name)}
                idPrefix="prop"
                {lang}
                onchange={(next) => own?.onchange(prop.name, next)}
                onopenchange={layerOf(`prop:${prop.name}`)}
                onreset={() => own?.onreset([prop.name], false)}
                open={open === `prop:${prop.name}`}
                phone={phone.current}
                value={previewed && prop.name in previewed
                  ? previewed[prop.name]
                  : (own?.edits[prop.name] ?? own?.saved[prop.name])}
                was={own?.saved[prop.name]}
              />
            {/each}
          </div>
        </section>
      {/if}
    </div>
  </div>
  {#if changed.length > 0 || propsChanged.length > 0 || undoable}
    <!-- Under the rows, on the grid's edges: the way back at the names'
         start, the state's saves at the controls' end, together on a line
         of their own where one line can't hold all three. -->
    <div
      class="grid min-w-0 max-w-124 flex-none grid-cols-(--cols) gap-x-items pt-items @max-sm/dials:grid-cols-(--narrow)"
      data-slot="dials-foot"
    >
      <div class="col-span-full flex min-w-0 flex-wrap items-center gap-inside">
        {#if changed.length > 0 || propsChanged.length > 0}
          <Button
            aria-label={words.dials.resetAllSaid}
            class="-ms-items"
            data-slot="reset-all"
            icon={IconReset}
            label={words.resetAll}
            onclick={resetAll}
            size="sm"
            variant="ghost"
          />
        {:else}
          <Button
            class="mark-hang"
            data-slot="undo-reset"
            onclick={onundo}
            size="sm"
            variant="ghost">{words.undoReset}</Button
          >
        {/if}
        {#if stateProps && propsChanged.length > 0}
          <div
            class="ms-auto flex flex-wrap items-center justify-end gap-items"
          >
            <Button
              data-slot="save-new"
              disabled={!!stateProps.saving}
              label={words.dials.saveNew}
              onclick={stateProps.onsavenew}
              pending={stateProps.saving === "new"}
              pendingLabel={words.dials.saving}
              size="sm"
              variant="ghost"
            />
            <Button
              {primary}
              data-slot="save"
              disabled={!!stateProps.saving}
              label={words.dials.save}
              onclick={stateProps.onsave}
              pending={stateProps.saving === "save"}
              pendingLabel={words.dials.saving}
              size="sm"
            />
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>
