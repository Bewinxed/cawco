<script lang="ts">
  /**
   * What a return's recap says happened (core `ReturnRecap`), so it catches
   * the person up with nothing to open: first what waits on them, each
   * question whole, pressed to answer it where it asks; then, in the order it happened, what the session said (each
   * reply's first line), the commits it made, the work that landed (its
   * report's headline) and the tasks that moved. Each line leads with its
   * kind's mark; one that opens somewhere is pressed whole, the list's ghost
   * under it. The card over the composer (RecapCard) and the line where it
   * happened (SystemLine) both draw it.
   */
  import { referenceRuns } from "@cawco/core/reference-faces";
  import type { ReturnRecap } from "@cawco/core/return-recap";
  import { commonWords } from "@cawco/core/words/common";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import type { Component } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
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
  /** What waits on them: now, each opening where it is answered; on the transcript's line, as it waited when the recap was drawn. */
  const waiting = $derived(
    waits
      ? waits.rows.map((row): Happened => ({
          mark: "waited",
          key: row.key,
          at: 0,
          words: row.words,
          open: () => waits.onopen(row),
          fault: waits.faultOf(row),
        }))
      : recap.waiting.map((link): Happened => ({
          ...linked(link),
          mark: "waited",
          key: link,
          at: 0,
        }))
  );
  /** What the session said, in order. */
  const said = $derived(happened.filter((one) => one.mark === "reply"));
  /** What changed, a changelog's sections in the order it reads: what landed, the commits, the tasks that moved; each in order. */
  const changes = $derived(
    (
      [
        ["landed", returnRecapWords.landed],
        ["commit", returnRecapWords.commits],
        ["moved", returnRecapWords.tasks],
      ] as const
    ).flatMap(([kind, name]) => {
      const list = happened.filter((one) => one.mark === kind);
      return list.length > 0 ? [{ kind, name, list }] : [];
    })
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
  <!-- A reply holds two lines, its press opening it whole; the rest read whole. -->
  <span
    class={cn(
      "min-w-0 flex-auto text-pretty wrap-break-word",
      one.mark === "reply" && "line-clamp-2"
    )}>{one.words}</span
  >
{/snippet}

<!-- Lines of one kind of news, each pressed whole where it opens somewhere. -->
{#snippet lines(list: Happened[], compact = false)}
  <ol
    class={cn(
      "m-0 flex list-none flex-col p-0",
      compact ? "type-meta" : "type-body"
    )}
  >
    {#each list as one (one.key)}
      <li class="flex flex-col">
        {#if one.open}
          <button
            class="focus-inset press-tint -mx-space-2 flex items-start gap-space-2 rounded-sm border-none bg-transparent px-space-2 py-space-1 text-start text-inherit text-tx"
            data-recap-open
            onclick={one.open}
            type="button"
          >
            {@render line(one)}
          </button>
        {:else}
          <div class="flex items-start gap-space-2 py-space-1 text-tx">
            {@render line(one)}
          </div>
        {/if}
        <RowFault again={() => one.open?.()} reason={one.fault} />
      </li>
    {/each}
  </ol>
{/snippet}

<!-- A section: its quiet name over its lines. -->
{#snippet section(name: string, list: Happened[], compact = false)}
  <section class="flex min-w-0 flex-col gap-space-1">
    <h3 class="m-0 type-meta text-tx-2">{name}</h3>
    {@render lines(list, compact)}
  </section>
{/snippet}

<!-- Two columns where the room holds them: what needs them and what the
     session said on the leading side, and what changed on the other as a
     changelog, compact, its sections in order; one column under that, in
     the same order, what needs them first. -->
{#if waiting.length + happened.length > 0}
  <div
    class={cn(
      "@container relative grid grid-cols-1 gap-space-4 @tiles-pair:grid-cols-(--recap-cols)",
      className
    )}
    style:--recap-cols={changes.length > 0
      ? "minmax(0, 3fr) minmax(0, 2fr)"
      : "minmax(0, 1fr)"}
    {@attach highlight({ rows: "[data-recap-open]" })}
  >
    {#if waiting.length + said.length > 0}
      <div class="flex min-w-0 flex-col gap-space-4">
        {#if waiting.length > 0}
          {@render section(
            waits ? commonWords.needsYou : returnRecapWords.waited,
            waiting
          )}
        {/if}
        {#if said.length > 0}
          {@render section(returnRecapWords.said, said)}
        {/if}
      </div>
    {/if}
    {#if changes.length > 0}
      <div
        class="flex min-w-0 flex-col gap-space-4 @tiles-pair:border-s @tiles-pair:border-line @tiles-pair:ps-space-4"
      >
        {#each changes as group (group.kind)}
          {@render section(group.name, group.list, true)}
        {/each}
      </div>
    {/if}
  </div>
{/if}
