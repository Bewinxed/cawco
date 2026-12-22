<script lang="ts" module>
  import type { Component } from "svelte";

  /** A row the tail adds after the transcript's own: the question waiting, or the failure. */
  export interface TailNote {
    key: string;
    kind: "ask" | "asked" | "fail";
    text: string;
  }

  /** One line of the tail, as read off the delegate's transcript (DelegateTail). */
  export type TailRow =
    | {
        key: string;
        kind: "tool";
        icon: Component;
        color: string;
        verb: string;
        arg: string;
        /** Its argument is code (a path, a command), set in the code role; else words. */
        code: boolean;
        live: boolean;
      }
    | { key: string; kind: "reason" }
    | { key: string; kind: "say" | "stream"; text: string }
    | { key: string; kind: "peer"; icon: Component; lead: string; name: string }
    | TailNote;

  /** A row being taken: which one arrives, which one goes, and how. */
  export interface TailLift {
    /** The other of the lift's two names (design.css `tail-lift`), so one starts over right after another. */
    again: boolean;
    key: string;
    leaving: string | null;
    /** The column lifts under it; with less motion the row only fades in. */
    moves: boolean;
    over: string;
  }
</script>

<script lang="ts">
  import { type Fact, Facts } from "#lib/components/ui/facts/index.js";
  /**
   * A delegate's tail as it stands: its rows, one line each, oldest first,
   * or, with none, what the hub's names say of it (DelegateTail reads both
   * and says when a row is taken; /dev/bones draws this with mock rows).
   */
  import { IconCpu } from "#lib/icons.js";
  import { loopInStep } from "#lib/platform/motion/in-step.svelte.js";
  import MessageBody from "../MessageBody.svelte";

  let {
    rows,
    facts,
    lifts = null,
    column = $bindable(),
  }: {
    /** The rows on screen, by key; a row whose data is gone draws empty. */
    rows: { key: string; row: TailRow | undefined }[];
    /** Its facts as the hub has them, drawn where it has no rows. */
    facts?: readonly Fact[];
    /** The row it is taking, while it does. */
    lifts?: TailLift | null;
    /** The column of rows, which the tail lifts as a row arrives. */
    column?: HTMLElement;
  } = $props();
  /** The lift under way, by the name it runs under. */
  const liftName = $derived.by(() => {
    if (!lifts?.moves) {
      return;
    }
    return lifts.again ? "again" : "once";
  });
</script>

{#if rows.length}
  <div
    data-slot="column"
    class="tail-lift flex-none flex flex-col"
    data-lifts={liftName}
    bind:this={column}
    style:--lift-over={lifts?.over}
  >
    {#each rows as { key, row } (key)}
      <div
        data-slot="row"
        data-bones-row
        class="mark-line flex-none h-delegate-tail-view-row flex items-center gap-items min-w-0 type-meta whitespace-nowrap kind-ask:text-needs kind-asked:text-tx-2 kind-fail:text-danger"
        data-arrives={key === lifts?.key || undefined}
        data-delegate-tail-kind={row?.kind}
        data-kind={row?.kind}
        data-leaves={key === lifts?.leaving || undefined}
      >
        {#if row?.kind === "tool"}
          {const Icon = $derived(row.icon)}
          <span
            class={[
              "flex-none size-icon-16 grid place-items-center",
              row.color,
              row.live && "breathe loops",
            ]}
            {@attach loopInStep}
            data-box><Icon class="size-icon-16 block" /></span
          >
          {#if row.verb}
            <span class="flex-none font-medium">{row.verb}</span>
          {/if}
          <span
            class={[
              "flex-initial min-w-0 overflow-clip text-ellipsis text-tx-2",
              row.code && "type-code",
            ]}>{row.arg}</span
          >
        {:else if row?.kind === "reason"}
          <span
            class="flex-none size-icon-16 grid place-items-center text-tx-2"
            data-box><IconCpu class="size-icon-16 block" /></span
          >
          <span class="flex-none font-normal text-tx-2">Reasoning</span>
        {:else if row?.kind === "say"}
          <span
            data-slot="text"
            class="flex-initial min-w-0 overflow-clip text-ellipsis"
            >{row.text}</span
          >
        {:else if row?.kind === "stream"}
          <!-- The line being written, one line tall however the message
               renders. -->
          <span
            data-slot="text"
            class="flex-initial min-w-0 overflow-clip text-ellipsis"
            data-box><MessageBody source={row.text} streaming /></span
          >
        {:else if row?.kind === "peer"}
          {const Icon = $derived(row.icon)}
          <span
            class="flex-none size-icon-16 grid place-items-center text-tx-2"
            data-box><Icon class="size-icon-16 block" /></span
          >
          <span class="flex-none font-normal text-tx-2">{row.lead}</span>
          <span
            data-slot="text"
            class="flex-initial min-w-0 overflow-clip text-ellipsis"
            >{row.name}</span
          >
        {:else if row}
          <span
            data-slot="text"
            class="flex-initial min-w-0 overflow-clip text-ellipsis"
            >{row.text}</span
          >
        {/if}
      </div>
    {/each}
  </div>
{:else if facts && facts.length > 0}
  <!-- Its facts as the hub has them: state, project, role, machine, age. -->
  <p
    data-slot="facts"
    class="m-0 flex-none h-delegate-tail-view-row flex items-center min-w-0 type-meta text-tx-2"
  >
    <Facts class="min-w-0" {facts} line="one" tone="inherit" />
  </p>
{/if}
