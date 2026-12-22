<script lang="ts">
  import type { StageColor, StageIcon, StageKind } from "@cawco/core/views";
  import { setupPageWords } from "@cawco/core/words/onboarding";
  import { type Snippet, tick } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { MediaQuery } from "svelte/reactivity";
  import type { TaskSummary } from "#lib/cawco/project-tasks.js";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { stepVariants } from "#lib/components/ui/elevated/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  /**
   * One stage's column: its name and count, a quiet word for its kind under
   * them, and its cards in order. The board draws one per stage and takes
   * drops on it (`ondrop`); a view's StageColumn draws the same column with
   * nothing to drop. A `you` column stands on the same band as the rest:
   * its head carries the Needs-you glyph and its kind word the attn ink,
   * so the status reads glyph, then word, then hue, and coral stays the
   * action's (DESIGN.md, The Coral Is Where You Act Rule). A stage with a
   * look of its own (stages.md `icon:`, `color:`) leads its name with that
   * glyph in its section hue (stage-look.ts); a `you` stage keeps the
   * Needs-you glyph, its status. A column lands from the stage of Caw's
   * setup draft it was (`data-share="stage:<name>"`, SetupDraft) when the
   * draft is set up: one object, never two (motion/share).
   */
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { IconNeedsYou } from "#lib/icons.js";
  import {
    reflow,
    reflowsFrom,
    reread,
  } from "#lib/platform/motion/rows.svelte.js";
  import { land, waiting } from "#lib/platform/motion/share.svelte.js";
  import { boardDrag } from "./board-dnd.svelte.js";
  import { markOf } from "./stage-look";
  import TaskCard from "./TaskCard.svelte";
  import { taskShare } from "./task-share.js";

  let {
    label,
    kind,
    color,
    icon,
    cards,
    hrefOf,
    dateOf = () => null,
    onopen,
    closed = false,
    over = false,
    drop,
    foot,
    fresh = null,
    moving,
    refused,
    archived = false,
    picked,
    onpick,
    picking = false,
  }: {
    /** The board's Archived rail: its cards are archived tasks, and its kind line says so. */
    archived?: boolean;
    /** Whether a card is picked for a bulk change; without it, no card is pickable. */
    picked?: (id: string) => boolean;
    /** Ticks or unticks a card; `range` with Shift, from the last one ticked. */
    onpick?: (id: string, on: boolean, range: boolean) => void;
    /** Any card on the board is picked: every card's tick stands. */
    picking?: boolean;
    label: string;
    kind: StageKind | null;
    /** Its mark's hue (stages.md `color:`); none: the muted ink. */
    color?: StageColor;
    /** Its mark's glyph (stages.md `icon:`); none: no mark. */
    icon?: StageIcon;
    cards: TaskSummary[];
    hrefOf: (id: string) => string;
    dateOf?: (id: string) => string | null;
    onopen: (id: string) => void;
    /** A card in the air may not come here: the column steps back. */
    closed?: boolean;
    /** A drop would land here. */
    over?: boolean;
    /** Makes the column a drop target. */
    drop?: Attachment<HTMLElement>;
    /** What stands under the cards: the board's new task. */
    foot?: Snippet;
    /** The card just added from the board: marked new for a moment (`row-flash`). */
    fresh?: string | null;
    /** A card whose move the hub has not answered: it stands here, moving. */
    moving?: (id: string) => boolean;
    /** A move the hub refused: the card is back here, the reason under it. */
    refused?: (id: string) => { again: () => void; reason: string } | null;
  } = $props();

  const count = $derived(cards.length);

  /**
   * The cards a column draws until the page is live: a first screen of them,
   * a tall desk's column (1600px of cards some 90px apart). The server's
   * HTML carries these alone: every card is some 7 KB of markup, and a board
   * of a few hundred tasks was most of a megabyte of HTML, all but a screen
   * of it below the fold. The rest are drawn in the task after the column
   * mounts, and read where they stand (`reread`): none of them is taken for
   * an arrival to animate.
   */
  const FIRST_CARDS = 16;
  let whole = $state(false);
  let list = $state<HTMLElement>();
  $effect(() => {
    const later = setTimeout(() => {
      whole = true;
      tick().then(() => reread(reflowsFrom(list ?? null)));
    });
    return () => clearTimeout(later);
  });
  const drawn = $derived(whole ? cards : cards.slice(0, FIRST_CARDS));
  /**
   * A phone's column holds all its cards and the page scrolls them; at a
   * desk the column scrolls its own, under the house edge fade (DESIGN.md:
   * hidden content has a fade that draws).
   */
  const phone = new MediaQuery(PHONE_QUERY);
  /** The quiet word under the name: the stage's kind, or what the column holds. */
  const kindWord = $derived.by(() => {
    if (kind) {
      return setupPageWords.kinds[kind];
    }
    return archived ? "Archived" : "Not in stages.md";
  });
  /** A stage named after its kind ("Done") says it once: the line keeps its room, so every column's cards start level. */
  const repeats = $derived(
    kindWord.toLocaleLowerCase() === label.trim().toLocaleLowerCase()
  );
</script>

<section
  class={wellVariants({
    look: "lane",
    class:
      "group/col flex min-h-0 flex-col max-phone:snap-start transition-[background-color,opacity] duration-(--duration-fast) ease-out data-closed:opacity-50 data-over:bg-ui",
  })}
  data-slot="column"
  aria-label="{label}, {count} {count === 1 ? 'task' : 'tasks'}"
  data-closed={closed ? "" : undefined}
  data-kind={kind ?? "none"}
  data-over={over ? "" : undefined}
  data-picking={picking ? "" : undefined}
  {@attach drop}
  {@attach land(() => `stage:${label}`)}
>
  <!-- The lane's pad steps the head and the foot in; the list takes it back
       and pads inside its own scroll, so a card's edge draws inside the clip. -->
  <header data-slot="head" class="flex flex-col gap-0 pb-items">
    <span class="mark-line flex min-h-6 items-center gap-items">
      {#if kind === "you"}
        <IconNeedsYou
          aria-hidden="true"
          class="-me-inside size-icon-16 flex-none text-caution"
        />
      {:else if kind}
        {const mark = $derived(markOf({ kind, icon, color }))}
        <span
          aria-hidden="true"
          class="-me-inside grid flex-none place-items-center text-(--stage-hue)"
          data-box
          data-slot="stage-mark"
          style:--stage-hue={mark.hue}><mark.glyph class="size-icon-16" /></span
        >
      {/if}
      <h3
        data-slot="name"
        class="min-w-0 overflow-clip type-label text-ellipsis whitespace-nowrap text-tx"
      >
        {label}
      </h3>
      <!-- Drawn only above 0 (DESIGN.md, The Earned Count Rule); the
           section's name says the number whatever it is. -->
      {#if count > 0}
        <span data-num data-slot="count" class="num ms-auto type-meta text-tx-2"
          ><MorphText steady text={String(count)} /></span
        >
      {/if}
    </span>
    <span
      data-slot="kind"
      class={[
        "flex-none type-meta whitespace-nowrap text-tx-2 group-kind-you/col:text-caution",
        repeats && "invisible",
      ]}>{kindWord}</span
    >
  </header>
  <ol
    data-slot="cards"
    class={[
      !phone.current && "kit-edge-fade-block",
      "flex min-h-control-lg flex-auto list-none -mx-inset -my-inside flex-col gap-items overflow-y-auto px-inset pt-inside fold-room-inside max-phone:flex-none max-phone:overflow-visible",
    ]}
    bind:this={list}
    {...reflow()}
  >
    {#each drawn as task (task.id)}
      {const fault = $derived(refused?.(task.id) ?? null)}
      {const on = $derived(picked?.(task.id) ?? false)}
      <!-- A card that moved here flies in, or its ghost does: its row is not
           uncovered as a new one. -->
      <li
        class="group/card group/task data-pickable:relative data-new:[&>[data-task-card]]:animate-row-flash"
        aria-busy={moving?.(task.id) || undefined}
        data-archived={archived || undefined}
        data-flip
        data-flip-enter={waiting(taskShare(task.id)) || boardDrag.aloft(task.id)
          ? "own"
          : undefined}
        data-moving={moving?.(task.id) || undefined}
        data-new={fresh === task.id || undefined}
        data-pickable={onpick ? "" : undefined}
        data-picked={on || undefined}
      >
        <TaskCard
          date={dateOf(task.id)}
          href={hrefOf(task.id)}
          {onopen}
          {task}
        />
        {#if onpick}
          <!-- The tick stands beside the card, not in it: the card is a link.
               It stands over the card, so it stands on the card's step
               (`steps-up`, as the card's own `surface-flow` steps): its
               recess is cut into the card, never into the column under it. -->
          <span
            class={stepVariants({
              step: "up",
              class: "absolute end-inset top-2.5 flex",
            })}
          >
            <Checkbox
              data-task-column-pick
              aria-label="Pick {task.id} {task.title}"
              checked={on}
              onclick={(event: MouseEvent) => {
                event.preventDefault();
                onpick(task.id, !on, event.shiftKey);
              }}
              reveal="card-pick"
            />
          </span>
        {/if}
        {#if moving?.(task.id)}
          <span
            data-slot="moving"
            class="mark-line flex items-center mark-inside pt-inside pb-0 type-meta text-tx-2"
            ><Spinner aria-hidden="true" box="small" /><span>Moving…</span
            ></span
          >
        {/if}
        <RowFault
          again={fault?.again}
          end="var(--spacing-items)"
          indent="var(--spacing-items)"
          reason={fault?.reason}
        />
      </li>
    {/each}
  </ol>
  {#if foot}
    <!-- At the column's foot at every width: on a desk the list fills the
         column above it; on a phone the list is as tall as its cards, and
         the foot still stands at the column's end, not under its head. -->
    <div data-slot="foot" class="mt-auto flex-none [&>*]:w-full">
      {@render foot()}
    </div>
  {/if}
</section>
