<script lang="ts">
  /**
   * What a return's recap says happened (core `ReturnRecap`), so it catches
   * the person up with nothing to open: first what waits on them, each
   * question whole beside the act that answers it, as a delegate's card lists
   * its asks; then, in the order it happened, what the session said (each
   * reply's first line), the commits it made, the work that landed (its
   * report's headline) and the tasks that moved. Each line leads with its
   * kind's mark; one that opens somewhere is pressed whole, the list's ghost
   * under it. The card over the composer (RecapCard) and the line where it
   * happened (SystemLine) both draw it.
   */
  import { referenceRuns } from "@cawco/core/reference-faces";
  import type { ReturnRecap } from "@cawco/core/return-recap";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import type { Component } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { IconSuccess, IconTaskList, IconTerminal } from "#lib/icons.js";
  import { cn } from "#lib/utils.js";
  import RowFault from "../RowFault.svelte";
  import { followReference, referenceFace } from "../references";
  import { sessionHere } from "../session-here";
  import { sessionAgentMark } from "../session-status";
  import { besideHere } from "../tasks/beside-here";
  import type { WaitingRow } from "../waiting/rows";
  import { askOpenAt } from "./open-at.svelte";

  let {
    class: className,
    instanceId,
    recap,
    waits,
  }: {
    class?: string;
    /** The session it tells of: its replies open in its own transcript. */
    instanceId: string;
    recap: ReturnRecap;
    /** What waits now, each answered where it asks; none, what waited as the recap was drawn, by its names. */
    waits?: {
      /** Why a row's last open did not go. */
      faultOf: (row: WaitingRow) => string | null;
      onopen: (row: WaitingRow) => void;
      rows: WaitingRow[];
    };
  } = $props();

  /** One line of what happened: its mark, its words, and where it opens. */
  interface Happened {
    at: number;
    /** Why its last open did not go. */
    fault: string | null;
    key: string;
    mark: "reply" | "commit" | "landed" | "moved" | "waited";
    open: (() => unknown) | null;
    words: string;
  }

  const here = sessionHere();
  const beside = besideHere();
  /** Why a line's last open did not go, by its key. */
  const refused = $state<Record<string, string | null>>({});

  const GLYPHS: Record<
    "commit" | "landed" | "moved",
    Component<{ class?: string }>
  > = {
    commit: IconTerminal,
    landed: IconSuccess,
    moved: IconTaskList,
  };

  /** A record by its link: the dashboard's name for it, and its open. */
  function linked(link: string): Pick<Happened, "open" | "words" | "fault"> {
    const run = referenceRuns(link).find((one) => "href" in one);
    if (!(run && "href" in run)) {
      return { words: link, open: null, fault: null };
    }
    const { href, label } = run;
    const face = referenceFace(href);
    return {
      words: face?.words ?? label,
      open: face
        ? async () => {
            refused[link] = await followReference(href, here?.(), beside?.());
          }
        : null,
      fault: refused[link] ?? null,
    };
  }

  const happened = $derived(
    [
      ...(recap.replies ?? []).map((one): Happened => ({
        mark: "reply",
        key: `reply:${one.record}`,
        at: one.at,
        words: one.line,
        open: () => askOpenAt(instanceId, one.record),
        fault: null,
      })),
      ...(recap.commits ?? []).map((one, n): Happened => ({
        mark: "commit",
        key: `commit:${n}`,
        at: one.at,
        words: one.subject,
        open: null,
        fault: null,
      })),
      ...recap.landed.map((one): Happened => {
        const work = linked(one.work);
        return {
          ...work,
          mark: "landed",
          key: one.work,
          at: one.at ?? 0,
          words: one.headline ?? work.words,
        };
      }),
      ...recap.moved.map((one): Happened => {
        const task = linked(one.task);
        return {
          ...task,
          mark: "moved",
          key: one.task,
          at: one.at ?? 0,
          // In the sentence's own case: "moved to in progress".
          words: `${task.words} ${returnRecapWords.movedTo(
            one.to.replace(/[-_]+/gu, " ").trim()
          )}`,
        };
      }),
    ].sort((a, b) => a.at - b.at)
  );
  /** What waited as the recap was drawn, on the transcript's line. */
  const waited = $derived(
    waits
      ? []
      : recap.waiting.map((link): Happened => ({
          ...linked(link),
          mark: "waited",
          key: link,
          at: 0,
        }))
  );
  const agent = $derived(sessionAgentMark(instanceId));
</script>

<!-- A line's mark, centred on its first line. -->
{#snippet mark(one: Happened)}
  <span aria-hidden="true" class="flex h-lh w-icon-16 flex-none items-center">
    {#if one.mark === "reply"}
      <AgentMark
        agent={agent.agent ?? ""}
        bare
        size="dot"
        state={agent.state}
      />
    {:else if one.mark === "waited"}
      <LiveDot status="needs" />
    {:else}
      {@const Glyph = GLYPHS[one.mark]}
      <Glyph
        class={cn(
          "size-icon-16",
          one.mark === "landed" ? "text-success" : "text-tx-2"
        )}
      />
    {/if}
  </span>
{/snippet}

{#snippet line(one: Happened)}
  {@render mark(one)}
  <span class="min-w-0 flex-auto text-pretty wrap-break-word line-clamp-2"
    >{one.words}</span
  >
{/snippet}

{#if (waits?.rows.length ?? 0) + waited.length + happened.length > 0}
  <div
    class={cn("relative flex flex-col gap-space-3", className)}
    {@attach highlight({ rows: "[data-recap-open]" })}
  >
    {#if waits && waits.rows.length > 0}
      <!-- What waits on them now, each question whole with its answer's
           act at the line's end, as a delegate's card lists its asks; under
           a phone's width the act takes its own row from the words' edge. -->
      <ul class="m-0 flex list-none flex-col gap-space-2 p-0">
        {#each waits.rows as row (row.key)}
          <li class="flex flex-col">
            <div class="flex items-start gap-space-2 type-body text-tx">
              <span
                aria-hidden="true"
                class="flex h-lh w-icon-16 flex-none items-center"
                ><LiveDot status="needs" /></span
              >
              <div
                class="flex min-w-0 flex-auto items-start gap-space-2 max-phone:flex-col max-phone:gap-space-1"
              >
                <span class="min-w-0 flex-auto text-pretty wrap-break-word"
                  >{row.words}</span
                >
                <Button
                  class="flex-none"
                  label={returnRecapWords.act(row.kind)}
                  onclick={() => waits.onopen(row)}
                  size="sm"
                />
              </div>
            </div>
            <RowFault
              again={() => waits.onopen(row)}
              reason={waits.faultOf(row)}
            />
          </li>
        {/each}
      </ul>
    {/if}
    {#if waited.length + happened.length > 0}
      <ol class="m-0 flex list-none flex-col p-0">
        {#each [...waited, ...happened] as one (one.key)}
          <li class="flex flex-col">
            {#if one.open}
              <button
                class="focus-inset press-tint -mx-space-2 flex items-start gap-space-2 rounded-sm border-none bg-transparent px-space-2 py-space-1 text-start type-body text-tx"
                data-recap-open
                onclick={one.open}
                type="button"
              >
                {@render line(one)}
              </button>
            {:else}
              <div
                class="flex items-start gap-space-2 py-space-1 type-body text-tx"
              >
                {@render line(one)}
              </div>
            {/if}
            <RowFault again={() => one.open?.()} reason={one.fault} />
          </li>
        {/each}
      </ol>
    {/if}
  </div>
{/if}
