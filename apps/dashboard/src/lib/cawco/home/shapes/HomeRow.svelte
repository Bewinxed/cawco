<script lang="ts" module>
  import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
  import type { ShapeProject, WorkState } from "./home-shape";

  /** A row's state: a piece of work's, or waiting on him. */
  type RowState = WorkState | "needs";

  /**
   * Each state's mark on Home, in its row's lead column (DESIGN.md, State:
   * "Running work shows a live mark"; finished things are still): what
   * moves turns its working glyph, what a machine that went away holds its
   * muted away glyph, what came back its done glyph, drawn once and held,
   * and what needs him the loud one.
   */
  const MARK: Record<RowState, GlyphStatus> = {
    needs: "needs",
    moving: "working",
    held: "away",
    done: "done",
  };

  /** Each state in words, for a screen reader: the mark never says it alone. */
  const WORD: Record<RowState, string> = {
    needs: "Needs you",
    moving: "Moving",
    held: "Machine away",
    done: "Came back",
  };
</script>

<script lang="ts">
  /**
   * One row of Home, in every shape (tsk-652): its one mark in the lead
   * column, its name, the one plain sentence of what it is doing or wants,
   * where it runs, and its age at the trailing edge, on the kit's row grid
   * (ui/row), so marks, words and ages share rails down the list. The
   * whole row opens it; what stands under it (`below`, a permission's
   * Deny and Approve) takes its own presses. Its age stands on its name's
   * baseline: the trailing cell takes its baseline from the age's words
   * (`self-baseline`) rather than centring it as a mark.
   */
  import type { Snippet } from "svelte";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { Row } from "#lib/components/ui/row/index.js";
  import ProjectLink from "./ProjectLink.svelte";

  let {
    state,
    title,
    doing = "",
    project,
    facts = [],
    age = "",
    href,
    held = false,
    brief = false,
    below,
  }: {
    state: RowState;
    title: string;
    /** What it is doing or wants, in one plain sentence; none where what stands under it says it. */
    doing?: string;
    /** Its project, quiet, opening its page. */
    project?: ShapeProject;
    /** What came of it, after its project, quiet ("2 files changed"). */
    facts?: string[];
    age?: string;
    href: string;
    /** Its machine is away: it stands dimmed. */
    held?: boolean;
    /** Two lines, its name and its sentence: where it runs is read out but not drawn (a desk's narrow column). */
    brief?: boolean;
    below?: Snippet;
  } = $props();

  const mark = $derived(MARK[state]);
  /** Where it runs and what came of it, in words. */
  const where = $derived(
    [...(project ? [project.name] : []), ...facts].join(", ")
  );
  /** What came back or waits on him: its sentence at full ink. */
  const unread = $derived(state !== "moving" && state !== "held");
</script>

<Row
  class="relative [&_[data-slot=row-trail]>span]:self-baseline"
  data-held={held || undefined}
  data-state={state}
  {below}
>
  {#snippet lead()}
    <span class="pointer-events-none relative in-data-held:opacity-55">
      <LiveDot size="lg" status={mark} />
    </span>
  {/snippet}
  <a
    data-slot="cover"
    class="press-tint focus-inset absolute -inset-x-space-2 inset-y-0 rounded-sm hover:bg-ui"
    {href}
    ><span class="sr-only"
      >{WORD[state]}: {title}. {doing}{brief && where ? ` ${where}` : ""}</span
    ></a
  >
  <span
    class="pointer-events-none relative block overflow-x-clip text-ellipsis whitespace-nowrap type-label text-tx in-data-held:opacity-55"
    data-slot="title">{title}</span
  >
  {#if doing}
    <span
      class={[
        "pointer-events-none relative block overflow-x-clip text-ellipsis whitespace-nowrap type-body in-data-held:opacity-55",
        unread ? "text-tx" : "text-tx-2",
      ]}
      data-slot="doing">{doing}</span
    >
  {/if}
  {#if where && !brief}
    <!-- Its project and what came of it, each its own item a gap apart. -->
    <span
      class="pointer-events-none relative flex min-w-0 gap-space-2 overflow-x-clip whitespace-nowrap type-meta text-tx-2 in-data-held:opacity-55"
      data-slot="where"
    >
      {#if project}
        <span class="min-w-0 truncate"><ProjectLink {project} /></span>
      {/if}
      {#each facts as fact (fact)}
        <span class="flex-none">{fact}</span>
      {/each}
    </span>
  {/if}
  {#snippet trail()}
    {#if age}
      <span
        class="pointer-events-none relative type-meta num text-tx-2 in-data-held:opacity-55"
        >{age}</span
      >
    {/if}
  {/snippet}
</Row>
