<script lang="ts" module>
  const NONE: ReadonlySet<string> = new Set();

  /** The hidden secret a press landed on, by key; null for anywhere else. */
  export const hiddenAt = (event: MouseEvent): string | null =>
    event.target instanceof Element
      ? (event.target
          .closest("[data-secret]:not([data-shown])")
          ?.getAttribute("data-secret") ?? null)
      : null;
</script>

<script lang="ts">
  /**
   * The one finder row (find-rows.ts `Row`): its mark, which says what it is
   * and how it stands, the title with its age after it, never cut, its project and the
   * facts that tell it apart, on one line and one baseline; the reason it is here under it when a purpose, a
   * report or a moment matched. In a list narrower than 448px
   * (`@container/find-row`, so a phone's and a narrow pane's alike) the
   * facts stand on a line of their own under the title, and on a phone the
   * age at the row's end. It is 28px on the
   * desk, 44px with the reason; on a phone 44px, a finger's target, its
   * title wrapping to a second line rather than clipping, with a ⌄ at the
   * trailing end that unfolds the peek in place while the row body opens.
   *
   * How it stands is drawn by its lead mark alone and said in its spoken
   * words (the owner's pin, 2026-12-26: "why doesn't the thing's own icon
   * indicate that").
   *
   * It is an option of the finder's listbox: the field keeps the focus and
   * names this row as its active descendant.
   */
  import type { Component } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconChevronDown as ChevronDown, IconFolder } from "#lib/icons.js";
  import { loopInStep } from "#lib/platform/motion/in-step.svelte.js";
  import FindGlyph from "./FindGlyph.svelte";
  import { age, type Row } from "./find-rows";
  import { machineMark, placesHere, projectMark } from "./place-marks";
  import { said } from "./said";

  let {
    row,
    id,
    now,
    active = false,
    phone = false,
    peekable = false,
    peeked = false,
    shown = NONE,
    onpick,
    onpeek,
    onhover,
    onsecret,
    posinset,
    setsize,
  }: {
    row: Row;
    id: string;
    now: number;
    active?: boolean;
    phone?: boolean;
    /** A ⌄ that unfolds the peek (a phone's touch target; the desk peeks with →). */
    peekable?: boolean;
    peeked?: boolean;
    /** The secrets the person showed, by key; the rest are dots. */
    shown?: ReadonlySet<string>;
    onpick: () => void;
    onpeek?: () => void;
    onhover?: () => void;
    /** A press on a hidden secret: show it, rather than opening the row. */
    onsecret?: (key: string) => void;
    /** Its position in a list drawn only near the view, from 1, and that list's length: what a screen reader says of it. */
    posinset?: number;
    setsize?: number;
  } = $props();

  const places = placesHere();

  /** What the age is the age of, as its tip says it. */
  const lastActive = (since: string): string =>
    since === "now" ? "Active now" : `Last active ${since} ago`;
  const ago = $derived(row.clock ?? age(row.at, now));
  const facts = $derived(row.facts ?? row.meta);
  /** Its list's rows each say their project, in a column of its own. */
  const inProjects = $derived(row.project !== undefined);
  /** Its machine's glyph and hue, as the machines list draws it. */
  const onMachine = $derived(
    row.machineId === undefined ? null : machineMark(places, row.machineId)
  );
  /** A project's or a machine's own row leads with the mark its name wears in the other rows. */
  const lead = $derived.by(() => {
    if (row.place === "machine" && onMachine) {
      return { glyph: onMachine.icon, hue: onMachine.hue };
    }
    return {
      glyph: row.glyph,
      hue:
        row.place === "project"
          ? projectMark(places, row.projectId)
          : undefined,
    };
  });
  /** The title whole, for one its line cut; none where it holds a secret, or where it wraps under a finger. */
  const tip = $derived(
    phone || row.titleParts.some((part) => part.secret) ? undefined : row.title
  );
  /** The title's runs: its own, drawn as said only when one is a secret; otherwise its words, plain. */
  const titleRuns = $derived(
    row.titleParts.some((part) => part.secret)
      ? row.titleParts
      : [{ matched: false, text: row.title }]
  );
</script>

<!-- A place's name after its mark in its own hue; a fact with none keeps
     the mark's room where the names stand in a column, so they start on one
     line. The name alone sets the baseline, and alone gives way. -->
{#snippet marked(
  name: string,
  Glyph?: Component<SVGAttributes<SVGSVGElement>>,
  hue?: string
)}
  <span class="mark-line inline-flex min-w-0 items-center mark-inside" data-box>
    {#if Glyph}
      <Glyph
        class="size-icon-16 flex-none text-(--place-ink)"
        style="--place-ink: {hue}"
      />
    {:else}
      <span class="hidden w-icon-16 flex-none @sm/find-row:block" data-box
      ></span>
    {/if}
    <span
      class="min-w-0 self-baseline overflow-clip text-ellipsis whitespace-nowrap"
      >{name}</span
    >
  </span>
{/snippet}

<div
  data-slot="slot"
  class="relative col-span-full grid flex-none grid-cols-(--row-cols) @sm/find-row:grid-cols-(--row-cols-wide)"
  data-bones-row
  data-flip
  data-key={row.key}
  data-phone={phone || undefined}
  role="none"
  style="--row-cols: var(--find-cols, max-content minmax(0, 1fr) auto auto); --row-cols-wide: var(--find-cols, max-content minmax(0, 1fr) 18% 24%)"
>
  <!-- The glyph, title, facts and age are the mark line (DESIGN.md The Mark
       Line Rule): the glyph's cell is a box on it, and the reason stands
       under it, a box the recipe leaves as it is. -->
  <button
    data-slot="row"
    {id}
    class="group/row relative box-border col-span-full grid min-h-row-compact row-inset cursor-default grid-cols-subgrid grid-rows-(--row-rows) content-center items-center rounded-sm mark-line py-inside text-start outline-off select-none row-fill press-tint data-peekable:pe-control-lg data-phone:min-h-control-lg"
    aria-describedby={peeked ? `${id}-peek` : undefined}
    aria-label={row.spoken}
    aria-posinset={posinset}
    aria-selected={active}
    aria-setsize={setsize}
    data-active={active ? "" : undefined}
    data-find-row
    data-row-lit={active}
    data-has-reason={row.reason === null ? undefined : ""}
    data-peekable={peekable || undefined}
    data-phone={phone || undefined}
    onclick={(event) => {
      const secret = hiddenAt(event);
      if (secret && onsecret) {
        onsecret(secret);
        return;
      }
      onpick();
    }}
    onpointermove={onhover}
    role="option"
    tabindex="-1"
    type="button"
    style="--row-rows: minmax(var(--spacing-icon-20), auto) auto auto"
  >
    <!-- An icon that asks for the person has its faint part raised: at half
         ink, thin lines in the needs hue read as grey. -->
    <span
      data-slot="glyph"
      class={[
        "col-start-1 row-start-1 me-items grid h-icon-20 w-icon-16 place-items-center loops group-data-phone/row:self-box-start data-breathes:breathe tone-attn:text-needs tone-attn:[&_path[opacity]]:opacity-80 tone-fail:text-danger tone-live:text-live tone-off:text-tx-3",
        lead.hue ? "text-(--place-ink)" : "text-tx-2",
      ]}
      data-breathes={row.breathes ? "" : undefined}
      {@attach loopInStep}
      data-tone={row.state.tone}
      aria-hidden="true"
      data-box
      style:--place-ink={lead.hue}
    >
      <FindGlyph class="size-icon-16" glyph={lead.glyph} />
    </span>
    <!-- The title and its age, one element: the age beside its words, never cut. -->
    <span
      class="mark-line col-start-2 row-start-1 flex min-w-0 items-baseline gap-inside self-baseline"
      data-box
    >
      <!-- Its words trimmed to their x-height on the mark line, so the box
           clips (Gecko does not trim a scroll container). On a phone it
           wraps under a line clamp, a -webkit-box the trim does not reach:
           it is a box there (`data-box`), its lines whole and unpadded, and
           its row of the grid grows with them. -->
      <!-- The box a cut name is uncovered through as its column widens
           (motion/rows `data-flip-cell`). -->
      <span
        class="mark-line flex min-w-0 items-baseline overflow-clip fold-flat"
        data-box
        data-flip-cell="cut"
      >
        <span
          data-slot="title"
          data-box={phone || undefined}
          class="min-w-0 overflow-clip leading-icon-20 text-ellipsis whitespace-nowrap text-tx type-label group-data-phone/row:line-clamp-2 group-data-phone/row:overflow-clip group-data-phone/row:leading-icon-20 group-data-phone/row:font-medium group-data-phone/row:whitespace-normal group-data-phone/row:type-body group-data-phone/row:line-clamp-std-2"
          title={tip}
          {@attach said(titleRuns, shown)}
        ></span>
      </span>
      {#if ago}
        <span
          data-flip-cell
          data-slot="num"
          class="flex-none leading-icon-16 text-tx-2 type-meta num group-data-phone/row:@max-sm/find-row:ms-auto"
          aria-hidden="true"
          title={row.clock || phone ? undefined : lastActive(ago)}>{ago}</span
        >
      {/if}
    </span>
    {#if facts.length > 0 || row.project}
      <!-- Its project and the rest of its facts, each in a column every row
           of the list shares, as wide as the widest shown (design.css
           `find-rows`; a row of no such list has shares of its own width).
           They stand on the title's baseline, on a line short enough to
           leave the row's height. Under the title, in a narrow list, they
           run on. Each clips in its own words, so the ones before it stay. -->
      <span
        data-slot="facts"
        class="mark-line col-start-2 -col-end-1 row-start-2 flex min-w-0 items-baseline gap-x-items self-baseline leading-icon-16 text-tx-2 type-meta @sm/find-row:col-start-3 @sm/find-row:row-start-1 @sm/find-row:gap-x-0 @sm/find-row:grid @sm/find-row:grid-cols-subgrid"
        aria-hidden="true"
        data-box
      >
        {#if row.project}
          <span
            class="flex min-w-0 @sm/find-row:ps-groups"
            data-box
            data-flip-cell
          >
            {@render marked(
              row.project,
              IconFolder,
              projectMark(places, row.projectId)
            )}
          </span>
        {/if}
        <span
          class={[
            "mark-line flex min-w-0 items-baseline gap-x-items @sm/find-row:ps-groups",
            inProjects ? "@sm/find-row:col-start-2" : "@sm/find-row:col-span-2",
          ]}
          data-box
          data-flip-cell
        >
          {#each facts as fact, at (fact)}
            {#if at === 0 && onMachine}
              {@render marked(fact, onMachine.icon, onMachine.hue)}
            {:else if at === 0 && inProjects}
              {@render marked(fact)}
            {:else}
              <span
                class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
                >{fact}</span
              >
            {/if}
          {/each}
        </span>
      </span>
    {/if}
    {#if row.reason}
      <!-- One box, its words clipped in it: a grid item is a block, so it
           ellipsizes (and on a phone clamps) its own line, as wide as its
           column. -->
      <span
        data-slot="reason"
        class="col-start-2 -col-end-1 row-start-3 min-w-0 overflow-clip leading-icon-16 text-ellipsis whitespace-nowrap text-tx-2 type-meta group-data-phone/row:line-clamp-2 group-data-phone/row:overflow-clip group-data-phone/row:leading-icon-16 group-data-phone/row:font-normal group-data-phone/row:whitespace-normal group-data-phone/row:type-label group-data-phone/row:line-clamp-std-2"
        aria-hidden="true"
        data-box
        {@attach said(row.reason.parts, shown, {
          before: ` ${row.reason.source} “`,
          after: "”",
        })}><span class="me-inside">↳</span></span
      >
    {/if}
  </button>
  {#if peekable}
    <span class="absolute inset-y-0 end-0 grid place-items-center">
      <Button
        aria-controls={`${id}-peek`}
        aria-expanded={peeked}
        aria-label={peeked ? "Fold" : "Peek"}
        onclick={(event) => {
          event.stopPropagation();
          onpeek?.();
        }}
        size="icon-lg"
        tone="muted"
        variant="ghost"
      >
        <ChevronDown
          class="size-icon-16 group-aria-expanded/button:rotate-180 motion-safe:transition-[rotate] motion-safe:duration-(--duration-base) motion-safe:ease-in-out"
        />
      </Button>
    </span>
  {/if}
</div>
