<!--
  A transcript that cannot be caught up says so in one line over the rows the
  reader holds (stores/sessions.svelte.ts `SessionState.behind`), and goes when the
  read lands. Its machine is reconnecting (the hub heard from it moments
  ago: a hub that just restarted, a dropped connection), a wait said with no
  toast, until the hub's deadline for it passes on the clock
  (`reconnectingNow`); or it is
  offline; either way the rest comes in once the hub says it is back
  (`readBehind`). Or its machine refuses the harness CLI the conversation is
  read through: the hub's sentence and Try again, and a pane's rest in once
  its fix lands. Or the read failed: the line says so in the error formula,
  the hub's own sentence for why, beside Try again, which reads it now, as
  the backoff does by itself (`readAgainLater`). Never a toast (DESIGN.md,
  The Work Outlives Its Surface Rule): the failure stands here, over the rows
  it concerns, until a read lands. A hub sentence runs long (a held read's
  is three clauses), so the line wraps at any width.

  It is for rows no composer stands over: a line at the foot of a delegate's
  well (`InlineTranscript`), in its flow, and under the transcript of a pane
  that cannot be written to (SessionPane). A conversation with a composer
  says it in the composer's connection row (pane-said.svelte.ts
  `notCaughtUp`). Its words are set as the strip before the first row sets
  why an older page could not be read.
-->
<script lang="ts">
  import { machineLabel } from "@cawco/core/machine-names";
  import { commonWords } from "@cawco/core/words/common";
  import { Button } from "#lib/components/ui/button/index.js";
  import { rise } from "#lib/platform/arrives.js";
  import { boardStore } from "../stores/board.svelte";
  import type { ReadFault } from "../stores/sessions.svelte";
  import { reconnectingNow } from "../stores/transcript-reads.svelte";

  let {
    fault,
    onretry,
  }: {
    fault: ReadFault;
    onretry: () => void;
  } = $props();

  /** The offline machine's name as the fleet lists it. */
  const machine = $derived.by(() => {
    if (fault.reason !== "offline") {
      return "";
    }
    const row = boardStore.machines.find(
      (listed) => listed.machineId === fault.machineId
    );
    return row ? machineLabel(row.hostname) : fault.machineId;
  });
</script>

<div
  data-slot="behind"
  class="flex flex-wrap items-center justify-center gap-x-items p-items type-meta text-tx-2 text-center"
  role="status"
  in:rise={"--duration-slow"}
  out:rise={"--duration-base"}
>
  {#if reconnectingNow(fault)}
    <p class="min-w-0 text-balance">
      <span data-slot="name" class="whitespace-nowrap">{machine}</span>
      is reconnecting. The rest comes in once it's back.
    </p>
  {:else if fault.reason === "offline"}
    <p class="min-w-0 text-balance">
      Not caught up: <span data-slot="name" class="whitespace-nowrap"
        >{machine}</span
      > is offline. The rest comes in once it's back.
    </p>
  {:else if fault.reason === "refused"}
    <!-- The machine refuses the harness CLI the conversation is read
         through: a pane reads the rest once its fix lands (SessionPane). -->
    <p class="min-w-0 text-pretty wrap-anywhere">
      Not caught up: {fault.message}.
    </p>
    <Button onclick={onretry} pad="none" size="xs" variant="link"
      >{commonWords.tryAgain}</Button
    >
  {:else}
    <p class="min-w-0 text-pretty wrap-anywhere">
      Not caught up: {fault.message}. It's read again by itself.
    </p>
    <!-- The kit link: an action in the line, in the link's ink, never plain
         words beside the words it answers. -->
    <Button onclick={onretry} pad="none" size="xs" variant="link"
      >{commonWords.tryAgain}</Button
    >
  {/if}
</div>
