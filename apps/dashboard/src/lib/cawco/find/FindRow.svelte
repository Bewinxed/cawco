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
   * The one finder row (find-rows.ts `Row`): its mark, the title with its
   * state's mark after it, its project, the facts that tell it apart and
   * its age, on one line; the reason it is here under it when a purpose, a
   * report or a moment matched. In a list narrower than 448px
   * (`@container/find-row`, so a phone's and a narrow pane's alike) the
   * facts stand on a line of their own under the title. It is 28px on the
   * desk, 44px with the reason; on a phone 44px, a finger's target, its
   * title wrapping to a second line rather than clipping, with a ⌄ at the
   * trailing end that unfolds the peek in place while the row body opens.
   *
   * How it stands is drawn as a mark and said in its spoken words.
   *
   * It is an option of the finder's listbox: the field keeps the focus and
   * names this row as its active descendant.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import LiveDot from "#lib/components/ui/live-dot/live-dot.svelte";
  import { IconChevronDown as ChevronDown } from "#lib/icons.js";
  import { loopInStep } from "#lib/platform/motion/in-step.svelte.js";
  import FindGlyph from "./FindGlyph.svelte";
  import { age, type Row } from "./find-rows";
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

  const ago = $derived(row.clock ?? age(row.at, now));
  const facts = $derived(row.facts ?? row.meta);
  /** Its list's rows each say their project, in a column of its own. */
  const inProjects = $derived(row.project !== undefined);
  /** The title's runs: its own, drawn as said only when one is a secret; otherwise its words, plain. */
  const titleRuns = $derived(
    row.titleParts.some((part) => part.secret)
      ? row.titleParts
      : [{ matched: false, text: row.title }]
  );
</script>

<div
  data-slot="slot"
  class="@container/find-row relative flex flex-none flex-col"
  data-bones-row
  data-flip
  data-key={row.key}
  data-phone={phone || undefined}
  role="none"
>
  <!-- The glyph, title, facts and age are the mark line (DESIGN.md The Mark
       Line Rule): the glyph's cell is a box on it, and the reason stands
       under it, a box the recipe leaves as it is. -->
  <button
    data-slot="row"
    {id}
    class="group/row relative box-border grid min-h-row-compact row-inset cursor-default grid-cols-(--row-cols) @sm/find-row:grid-cols-(--row-cols-wide) grid-rows-(--row-rows) content-center items-center gap-x-items rounded-sm mark-line py-inside text-start outline-off select-none row-fill press-tint data-peekable:pe-control-lg data-phone:min-h-control-lg"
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
    style="--row-cols: var(--spacing-icon-16) minmax(0, 1fr) auto; --row-cols-wide: var(--spacing-icon-16) minmax(0, 1fr) 18% 24% calc(var(--spacing) * 10); --row-rows: minmax(var(--spacing-icon-20), auto) auto auto"
  >
    <span
      data-slot="glyph"
      class="col-start-1 row-start-1 grid h-icon-20 w-icon-16 place-items-center text-tx-2 loops group-data-phone/row:self-box-start data-breathes:breathe tone-attn:text-needs tone-fail:text-danger tone-live:text-live"
      data-breathes={row.breathes ? "" : undefined}
      {@attach loopInStep}
      data-tone={row.state.tone}
      aria-hidden="true"
      data-box
    >
      <FindGlyph class="size-icon-16" glyph={row.glyph} />
    </span>
    <!-- The title and its state's mark, one element: the mark on the
         title's first line, never cut. -->
    <span
      class="mark-line col-start-2 row-start-1 flex min-w-0 items-center gap-inside group-data-phone/row:items-start"
      data-box
    >
      <!-- Its words trimmed to their x-height on the mark line, so the box
           clips (Gecko does not trim a scroll container). On a phone it
           wraps under a line clamp, a -webkit-box the trim does not reach:
           it is a box there (`data-box`), its lines whole and unpadded, and
           its row of the grid grows with them. -->
      <span
        data-slot="title"
        data-box={phone || undefined}
        class="min-w-0 overflow-clip leading-icon-20 text-ellipsis whitespace-nowrap text-tx type-label group-data-phone/row:line-clamp-2 group-data-phone/row:overflow-clip group-data-phone/row:leading-icon-20 group-data-phone/row:font-medium group-data-phone/row:whitespace-normal group-data-phone/row:type-body group-data-phone/row:line-clamp-std-2"
        {@attach said(titleRuns, shown)}
      ></span>
      {#if row.state.mark}
        <span
          data-slot="state"
          class="grid h-icon-20 flex-none place-items-center"
          aria-hidden="true"
          data-box
        >
          <LiveDot
            size="md"
            status={row.state.mark.status}
            tone={row.state.mark.tone}
          />
        </span>
      {/if}
    </span>
    {#if facts.length > 0 || row.project}
      <!-- Its project and the rest of its facts, each starting on a line
           every row of the list shares: the tracks are shares of the row's
           width, and the row's are the list's. On their own line under the
           title they run on. Each clips in its own words, so the ones
           before it stay. -->
      <span
        data-slot="facts"
        class="mark-line col-start-2 col-end-4 row-start-2 flex min-w-0 items-center gap-x-items leading-icon-16 text-tx-2 type-meta @sm/find-row:col-start-3 @sm/find-row:col-end-5 @sm/find-row:row-start-1 @sm/find-row:grid @sm/find-row:grid-cols-subgrid @sm/find-row:leading-icon-20"
        aria-hidden="true"
        data-box
      >
        {#if row.project}
          <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
            >{row.project}</span
          >
        {/if}
        <span
          class={[
            "mark-line flex min-w-0 items-center gap-x-items",
            inProjects ? "@sm/find-row:col-start-2" : "@sm/find-row:col-span-2",
          ]}
          data-box
        >
          {#each facts as fact (fact)}
            <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
              >{fact}</span
            >
          {/each}
        </span>
      </span>
    {/if}
    {#if ago}
      <span
        data-slot="num"
        class="col-start-3 row-start-1 text-end leading-icon-20 text-tx-2 type-meta num @sm/find-row:col-start-5 group-data-phone/row:self-box-start"
        aria-hidden="true">{ago}</span
      >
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
