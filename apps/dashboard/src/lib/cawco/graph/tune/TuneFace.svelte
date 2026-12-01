<script lang="ts">
  /**
   * Tune on the Controls face, Scope first (the pitch's picked shape): the
   * chosen element at the face's head with This line or Every use (a newly
   * chosen element starts on This line), and the page outlines what that
   * moves at once; the values stand under it as an inspector, a value the
   * scope can't write sunk with its reason; the foot counts every change
   * waiting on any element and keeps them all. Before a click, the face
   * says what a click does; a click that chose nothing says why. While
   * the page reads a clicked element (about a second and a half), the face
   * names it beside the kit's spinner, and its fields' places hold as
   * skeletons once the wait outlasts its grace (The Real Wait Rule). The
   * head steps out to the chosen element's parent and back in, as a design
   * tool's Select parent does.
   */
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Skeleton } from "#lib/components/ui/skeleton/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconArrowDownDuotone,
    IconArrowUpDuotone,
    IconWarningTriangle,
  } from "#lib/icons.js";
  import TuneFoot from "./TuneFoot.svelte";
  import TuneInspector from "./TuneInspector.svelte";
  import TuneScope from "./TuneScope.svelte";
  import type { TuneSession } from "./tune-session.svelte";

  let { session }: { session: TuneSession } = $props();
  const element = $derived(session.element);
  /** The inspector's rows a read holds the place of: Spacing's three, Shape's one, Text's two. */
  /** The inspector's grid, which the skeletons hold the place of. */
  const COLUMNS =
    "fit-content(var(--spacing-c-graph-move-name-w)) minmax(0, 1fr)";
  const READING_ROWS = Array.from({ length: 6 }, (_, row) => row);
</script>

{#snippet stepButton(to: "parent" | "child")}
  {@const label =
    to === "parent" ? tuneFaceWords.selectParent : tuneFaceWords.selectChild}
  <Tip {label}>
    {#snippet children(tip)}
      <Button
        {...tip}
        aria-label={label}
        disabled={!element?.selection.ladder[to]}
        icon={to === "parent" ? IconArrowUpDuotone : IconArrowDownDuotone}
        onclick={() => session.step(to)}
        size="icon-xs"
        variant="ghost"
      />
    {/snippet}
  </Tip>
{/snippet}

<div
  class="flex min-h-0 min-w-0 flex-1 flex-col gap-space-4"
  data-slot="tune-face"
>
  {#if session.refusal}
    <p
      class="mark-line m-0 flex min-w-0 items-start gap-space-2 rounded-sm bg-status-attn-bg px-space-2 py-space-2 type-meta text-status-attn-ink text-pretty"
      role="status"
    >
      <IconWarningTriangle class="size-icon-sm flex-none" data-box />
      <span class="min-w-0 wrap-anywhere">{session.refusal}</span>
    </p>
  {/if}
  {#if session.reading}
    <header class="flex min-w-0 flex-col gap-space-3" aria-busy="true">
      <div class="flex h-c-btn-h-xs min-w-0 items-center gap-space-2">
        <h3 class="m-0 min-w-0 truncate type-label text-ink-strong">
          {session.reading}
        </h3>
        <Spinner
          aria-label={tuneFaceWords.reading(session.reading)}
          box="small"
          tone="muted"
        />
      </div>
      <div class="animate-wait-grace-in" aria-hidden="true">
        <Skeleton height="control-sm" radius="chip" width="title" />
      </div>
    </header>
    <div
      aria-hidden="true"
      class="grid min-w-0 animate-wait-grace-in grid-cols-(--cols) items-center gap-x-space-3 gap-y-space-2"
      style:--cols={COLUMNS}
    >
      {#each READING_ROWS as row (row)}
        <Skeleton line="label" radius="line" width="word" />
        <Skeleton height="field" radius="chip" />
      {/each}
    </div>
  {:else if element}
    <header class="flex min-w-0 flex-col gap-space-3">
      <div class="flex h-c-btn-h-xs min-w-0 items-center gap-space-2">
        <h3
          class="m-0 min-w-0 flex-1 truncate type-label text-ink-strong"
          title={element.selection.at}
        >
          {element.selection.name}
        </h3>
        <div class="flex flex-none items-center">
          {@render stepButton("parent")}
          {@render stepButton("child")}
        </div>
      </div>
      <TuneScope
        every={session.reachOf("every")}
        line={session.reachOf("line")}
        moves={element.scope}
        onscope={(next) => session.setScope(next)}
      />
    </header>
    <!-- The fields' scroll box holds their touch areas inside its own
         padding (drawn back out by its margin), so neither scrolls sideways
         nor shows a bar for a hit area alone. -->
    <div
      class="-mx-space-2 -my-space-2 min-h-0 flex-1 overflow-x-clip overflow-y-auto px-space-2 py-space-2"
    >
      <TuneInspector {session} />
    </div>
  {:else if !session.refusal}
    <p class="m-0 py-space-5 text-center type-body text-ink-muted">
      {tuneFaceWords.empty}
    </p>
  {/if}
  <TuneFoot
    covers={session.covers}
    keeping={session.keeping}
    onkeep={() => session.keep()}
    onresetall={() => session.resetAll()}
    pending={session.pending}
    status={session.status}
    writable={session.writable}
  />
</div>
