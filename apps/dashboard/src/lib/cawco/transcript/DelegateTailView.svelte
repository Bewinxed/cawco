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
</script>

<script lang="ts">
  import { type Fact, Facts } from "#lib/components/ui/facts/index.js";
  /**
   * A delegate's tail as it stands: its rows, one line each, oldest first,
   * or, with none, what the hub's names say of it (DelegateTail reads both
   * and moves the column; /dev/bones draws this with mock rows).
   */
  import { IconCpu } from "#lib/icons.js";
  import { loopInStep } from "#lib/platform/motion/in-step.svelte.js";
  import MessageBody from "../MessageBody.svelte";

  let {
    rows,
    facts,
    waits,
    column = $bindable(),
  }: {
    /** The command an ask waits on: the tool row that runs it is drawn in the needs ink. */
    waits?: string;
    /** The rows on screen, by key; a row whose data is gone draws empty. */
    rows: { key: string; row: TailRow | undefined }[];
    /** Its facts as the hub has them, drawn where it has no rows. */
    facts?: readonly Fact[];
    /** The column of rows, which the tail lifts as a row arrives. */
    column?: HTMLElement;
  } = $props();
</script>

{#if rows.length}
  <div data-slot="column" class="flex-none flex flex-col" bind:this={column}>
    {#each rows as { key, row } (key)}
      <div
        data-slot="row"
        data-bones-row
        class="group/row mark-line flex-none h-(--row) flex items-center gap-space-2 min-w-0 type-meta whitespace-nowrap kind-ask:text-needs kind-asked:text-tx-2 kind-fail:text-danger data-waits:text-needs"
        data-waits={(waits !== undefined &&
          row?.kind === "tool" &&
          row.arg === waits) ||
          undefined}
        data-delegate-tail-kind={row?.kind}
        data-kind={row?.kind}
      >
        {#if row?.kind === "tool"}
          {@const Icon = row.icon}
          <span
            class={[
              "flex-none size-icon-16 grid place-items-center",
              row.color,
              "group-data-waits/row:text-needs",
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
              "flex-initial min-w-0 overflow-clip text-ellipsis text-tx-2 group-data-waits/row:text-needs",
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
          {@const Icon = row.icon}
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
    class="m-0 flex-none h-(--row) flex items-center min-w-0 type-meta text-tx-2"
  >
    <Facts class="min-w-0" {facts} line="one" tone="inherit" />
  </p>
{/if}
