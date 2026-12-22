<script lang="ts" module>
  import type { ToolUpdateState } from "@cawco/core/tool-updates";
  import type { ToolSpec } from "@cawco/core/tools";

  /** One machine whose copy of the tool waits on the person (core `ToolBehind`, `needsYou`). */
  export interface ToolNeedLine {
    machine: string;
    machineId: string;
    online: boolean;
    /** Its daemon's `platform-arch` fingerprint (ui/machine-row `machineIcon`). */
    os: string;
    /** Its owner paused it: Update all leaves it. */
    pausedUntil: number | null;
    state: Extract<ToolUpdateState, { kind: "failed" | "own" | "asked" }>;
  }

  /**
   * A command-line tool some machines' copies of wait on the person for
   * (core tool-updates.ts: an update that failed, a copy the person
   * installed, or one the fleet asks about): one entry per tool, a line per
   * such machine. It leaves by itself once none waits.
   */
  export interface ToolItem {
    href: string;
    key: string;
    kind: "tool";
    lines: ToolNeedLine[];
    place: string;
    raisedAt: number;
    spec: ToolSpec;
    title: string;
    want: string;
  }
</script>

<script lang="ts">
  import { toolUpdateWords as words } from "@cawco/core/words/tool-updates";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  /**
   * Needs you's entry for a tool: its mark, "Update OpenCode on
   * 2 machines" (the machines that wait on the person), what it means, then a line per machine
   * on one grid (its OS mark, its name on one line, cut short with an
   * ellipsis where the room ends, the version found and why it waits
   * under it, and its press, Retry or Update, off while it is offline, at
   * the line's end).
   * Under a failed update, the installer's line that says why (core
   * `causeOf`), and "update failed" unfolds its whole output. Update all
   * from two, counted by the hub's own rule (`updateAllTakes`): never a copy
   * the person installed, never a paused machine. The row opens Configure ›
   * Command-line tools.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { machineIcon } from "#lib/components/ui/machine-row/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { updateAllTakes } from "../blocking";
  import { hasMark } from "../HarnessLogo.svelte";
  import RowFault from "../RowFault.svelte";
  import { span } from "../span";
  import { minute } from "../stores/clock.svelte";
  import { updateAllOf } from "../stores/tool-updates.svelte";
  import {
    pressInstall,
    pressPending,
    pressRefused,
  } from "../tool-presses.svelte";
  import NeedsRow from "./NeedsRow.svelte";

  let { item, onchoose }: { item: ToolItem; onchoose: () => void } = $props();

  const sendable = $derived(
    item.lines.filter((line) =>
      updateAllTakes(line.state, {
        status: line.online ? "online" : "offline",
        pausedUntil: line.pausedUntil,
      })
    ).length
  );

  /** The lines whose installer output is unfolded, by machine. */
  let opened = $state<Record<string, boolean>>({});

  let sending = $state(false);
  let allRefused = $state<string | null>(null);
  async function sendAll() {
    sending = true;
    allRefused = null;
    try {
      await updateAllOf([item.spec.id]);
    } catch (error) {
      allRefused = failureWords(error);
    } finally {
      sending = false;
    }
  }
</script>

<NeedsRow
  href={item.href}
  kind="tool"
  {onchoose}
  share="pane:{item.key}"
  title={item.title}
  wait={span(minute.now - item.raisedAt)}
  want={item.want}
>
  {#snippet lead()}
    {#if hasMark(item.spec.id)}
      <!-- The harness's own live mark, at rest: the row is about its CLI. -->
      <AgentMark agent={item.spec.id} data-box size="dot" />
    {/if}
  {/snippet}
  {#snippet below()}
    <span
      data-slot="meta"
      class="pointer-events-none relative col-start-2 col-end-4 row-3 overflow-hidden type-meta text-ellipsis whitespace-nowrap text-tx-2"
      >{item.place}</span
    >
    <!-- A line per machine, every line on the list's one grid, so each
         column starts at one x. The name and its version stand in one
         column, the version under the name, so the name has the room the
         press leaves: beside it in a column of their own, an auto track
         took the version's whole run before the name's flexible one was
         given any, and the name broke a letter to a line. -->
    <ul
      class="relative col-start-2 col-end-4 row-4 m-0 mt-items grid list-none grid-cols-(--line-cols) gap-x-items gap-y-inside p-0 type-meta"
      style:--line-cols="var(--spacing-icon-16) minmax(0, 1fr) auto"
    >
      {#each item.lines as line (line.machineId)}
        {const pending = $derived(pressPending(line.machineId, item.spec.id))}
        {const refused = $derived(pressRefused(line.machineId, item.spec.id))}
        {const why = $derived(words.lineWhy[line.state.kind])}
        {const outputId = $derived(
          `tool-output-${item.spec.id}-${line.machineId}`
        )}
        {const Machine = $derived(machineIcon(line.os))}
        <li class="mark-line col-span-full grid grid-cols-subgrid gap-y-inside">
          <!-- The machine's mark as its row draws it (ui/machine-row). -->
          <Machine
            aria-hidden="true"
            class="mark-line col-start-1 row-start-1 size-icon-16 self-center text-tx-2"
            data-box
          />
          <span
            class="col-start-2 row-start-1 min-w-0 truncate text-tx"
            title={line.machine}>{line.machine}</span
          >
          {#if line.state.found || why}
            <span class="col-start-2 row-start-2 min-w-0 text-tx-2"
              >{#if line.state.found}<code class="num type-code"
                  >{line.state.found}</code
                >{/if}{#if why}<span
                  class={line.state.found ? "ms-items" : undefined}
                  >{#if line.state.kind === "failed" && line.state.output}<button
                      aria-controls={outputId}
                      aria-expanded={opened[line.machineId] === true}
                      class="hitbox pointer-fine:hitbox:pointer-area pointer-coarse:hitbox:touch-area rounded-xs text-danger underline decoration-dotted underline-offset-2 hover:text-tx"
                      onclick={() => {
                        opened[line.machineId] = !opened[line.machineId];
                      }}
                      type="button">{why}</button
                    >{:else}{why}{/if}</span
                >{/if}</span
            >
          {/if}
          <Button
            class="col-start-3 row-span-2 row-start-1 self-center"
            data-box
            disabled={!line.online}
            failed={refused !== undefined}
            label={line.state.kind === "failed" ? words.retry : words.update}
            onclick={() => pressInstall(line.machineId, item.spec.id)}
            {pending}
            pendingLabel={words.pressing}
            size="xs"
            variant="ghost"
          />
          <!-- What stands under the line: the cause, the output, a refusal. -->
          {#if (line.state.kind === "failed" && (line.state.cause || opened[line.machineId])) || refused}
            <div
              class="col-start-2 col-end-4 row-start-3 flex min-w-0 flex-col gap-inside"
              data-box
            >
              {#if line.state.kind === "failed" && line.state.cause}
                <!-- The installer's own line that says why, under the name. -->
                <code class="line-clamp-2 type-code wrap-anywhere text-danger"
                  >{line.state.cause}</code
                >
              {/if}
              {#if line.state.kind === "failed" && opened[line.machineId]}
                <Unfold
                  ><pre
                    id={outputId}
                    class={wellVariants({
                      look: "code",
                      class:
                        "max-h-56 overflow-auto whitespace-pre-wrap wrap-anywhere",
                    })}>{line.state.output}</pre></Unfold
                >
              {/if}
              {#if refused}
                <!-- The line's own press is the way on. -->
                <RowFault reason={refused} />
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if sendable > 1 || allRefused}
      <div
        class="relative col-start-2 col-end-4 row-5 mt-items flex flex-col items-end gap-inside"
      >
        <RowFault reason={allRefused} />
        <Button
          label={words.updateAll(sendable)}
          onclick={sendAll}
          pending={sending}
          pendingLabel={words.pressing}
          size="sm"
          variant="neutral"
        />
      </div>
    {/if}
  {/snippet}
</NeedsRow>
