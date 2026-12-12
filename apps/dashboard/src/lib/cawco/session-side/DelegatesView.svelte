<script lang="ts">
  /**
   * The session's delegates and the sessions it started, oldest first, each
   * a row that says what it is doing by its live mark (ChildMark): working,
   * done, failed or stopped; words only where the mark can't say it (what
   * it waits on, why it failed: `childNote`), and how long it has run. The
   * row opens its conversation; a queued one has none yet and stands
   * still.
   */
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import { Button } from "#lib/components/ui/button/index.js";
  import { conversationHref } from "../links";
  import { boardStore } from "../stores/board.svelte";
  import { minute } from "../stores/clock.svelte";
  import type { TrayChild } from "../stores/delegates.svelte";
  import ChildMark from "./ChildMark.svelte";
  import { childNote, span } from "./child-state";

  let { delegates }: { delegates: TrayChild[] } = $props();
</script>

{#snippet cells(child: TrayChild)}
  {@const note = childNote(child, minute.now)}
  <ChildMark {child} />
  <span class="min-w-0 flex-auto truncate text-start text-tx"
    >{child.title}</span
  >
  {#if note}
    <span
      class={[
        "min-w-0 max-w-1/2 truncate type-meta",
        child.state === "failed" ? "text-danger" : "text-tx-2",
      ]}>{note}</span
    >
  {/if}
  <span class="flex-none num type-meta text-tx-2"
    >{span(child.createdAt, child.endedAt ?? minute.now)}</span
  >
{/snippet}

<ul
  aria-label={words.delegates}
  class="m-0 flex list-none flex-col p-0"
  data-slot="delegates"
>
  {#each delegates as child (child.id)}
    <li class="flex min-w-0">
      <Button
        align="row"
        class="w-full"
        disabled={!!child.queued}
        gap="loose"
        href={child.queued
          ? undefined
          : conversationHref(child.instanceId, boardStore.instanceIndex)}
        ring="inset"
        size="compact"
        variant="ghost"
        width="shrink"
      >
        {@render cells(child)}
      </Button>
    </li>
  {/each}
</ul>
