<script lang="ts" module>
  import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
  import type { ShapeState } from "./home-shape";

  /** Each state's one mark on Home: only what needs you, what runs, what failed and what is away carry one. */
  const MARK: Record<ShapeState, GlyphStatus | null> = {
    needs: "needs",
    working: "working",
    thinking: "thinking",
    failed: "failed",
    away: "away",
    yours: null,
    idle: null,
  };

  /** Each state in words, for a screen reader: the mark never says it alone. */
  const WORD: Record<ShapeState, string> = {
    needs: "Needs you",
    working: "Working",
    thinking: "Thinking",
    failed: "Failed",
    away: "Machine away",
    yours: "Your turn",
    idle: "Idle",
  };
</script>

<script lang="ts">
  /**
   * One row of Home, in every shape (tsk-652): its one mark in the lead
   * column, its name, the one plain sentence of what it is doing or wants,
   * where it runs, and its age at the trailing edge, on the kit's row grid
   * (ui/row), so marks, words and ages share rails down the list. The
   * whole row opens it; what stands under it (`below`, a permission's
   * Deny and Approve) takes its own presses. A row that is fine carries no
   * mark, so the one that needs you is the one the eye finds.
   */
  import type { Snippet } from "svelte";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { Row } from "#lib/components/ui/row/index.js";

  let {
    state,
    title,
    doing = "",
    where = "",
    age = "",
    href,
    held = false,
    below,
  }: {
    state: ShapeState;
    title: string;
    /** What it is doing or wants, in one plain sentence; none where what stands under it says it. */
    doing?: string;
    /** Its project and machine, quiet. */
    where?: string;
    age?: string;
    href: string;
    /** Its machine is away: it stands dimmed. */
    held?: boolean;
    below?: Snippet;
  } = $props();

  const mark = $derived(MARK[state]);
  /** A reply waiting to be read, or an ask: its sentence at full ink. */
  const unread = $derived(state === "yours" || state === "needs");
</script>

<Row class="relative" data-held={held || undefined} data-state={state} {below}>
  {#snippet lead()}
    {#if mark}
      <span class="pointer-events-none relative in-data-held:opacity-55">
        <LiveDot size="lg" status={mark} />
      </span>
    {/if}
  {/snippet}
  <a
    data-slot="cover"
    class="press-tint focus-inset absolute -inset-x-space-2 inset-y-0 rounded-sm hover:bg-ui"
    {href}><span class="sr-only">{WORD[state]}: {title}. {doing}</span></a
  >
  <span
    class="pointer-events-none relative block overflow-x-clip text-ellipsis whitespace-nowrap type-label text-tx in-data-held:opacity-55"
    data-slot="title">{title}</span
  >
  {#if doing}
    <span
      class={[
        "pointer-events-none relative line-clamp-2 line-clamp-std-2 type-body wrap-anywhere in-data-held:opacity-55",
        unread ? "text-tx" : "text-tx-2",
      ]}
      data-slot="doing">{doing}</span
    >
  {/if}
  {#if where}
    <span
      class="pointer-events-none relative block overflow-x-clip text-ellipsis whitespace-nowrap type-meta text-tx-2 in-data-held:opacity-55"
      data-slot="where">{where}</span
    >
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
