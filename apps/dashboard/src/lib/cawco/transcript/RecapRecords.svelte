<script lang="ts">
  /**
   * What a return's recap says happened (core `ReturnRecap`), whole and in
   * its own words, so it reads without a press: first what waits on the
   * person, each question in full with the act that answers it; then, in the
   * order they happened, the commits the session made by their subjects, the
   * work that landed by its report's headline, and the tasks that moved.
   * Opening a record is the second act, its name a link in the line under it
   * or in its sentence. The card over the composer (RecapCard) and the line
   * where it happened (SystemLine) both draw it.
   */
  import { referenceRuns } from "@cawco/core/reference-faces";
  import type { ReturnRecap } from "@cawco/core/return-recap";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import { Button } from "#lib/components/ui/button/index.js";
  import { cn } from "#lib/utils.js";
  import RowFault from "../RowFault.svelte";
  import { followReference, referenceFace } from "../references";
  import { sessionHere } from "../session-here";
  import { besideHere } from "../tasks/beside-here";
  import type { WaitingRow } from "../waiting/rows";

  let {
    class: className,
    recap,
    waits,
  }: {
    class?: string;
    recap: ReturnRecap;
    /** What waits now, each answered where it asks; none, what waited as the recap was drawn, by its names. */
    waits?: {
      /** Why a row's last open did not go. */
      faultOf: (row: WaitingRow) => string | null;
      onopen: (row: WaitingRow) => void;
      rows: WaitingRow[];
    };
  } = $props();

  /** A record's name and the press that opens it; none where the dashboard holds nothing by it. */
  interface Named {
    fault: string | null;
    open: (() => unknown) | null;
    words: string;
  }

  /** Something that happened, as its line says it. */
  type Happened =
    | { at?: number; key: string; kind: "commit"; subject: string }
    | {
        at?: number;
        headline: string | null;
        key: string;
        kind: "landed";
        work: Named;
      }
    | { at?: number; key: string; kind: "moved"; stage: string; task: Named };

  const here = sessionHere();
  const beside = besideHere();
  /** Why a record's last open did not go, by its link. */
  const refused = $state<Record<string, string | null>>({});

  /** A record by its link, named as the dashboard names it now. */
  function named(link: string): Named {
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
      ...(recap.commits ?? []).map((one, n): Happened => ({
        kind: "commit",
        key: `commit:${n}`,
        at: one.at,
        subject: one.subject,
      })),
      ...recap.landed.map((one): Happened => ({
        kind: "landed",
        key: one.work,
        at: one.at,
        headline: one.headline,
        work: named(one.work),
      })),
      ...recap.moved.map((one): Happened => ({
        kind: "moved",
        key: one.task,
        at: one.at,
        // In the sentence's own case: "moved to in progress".
        stage: one.to.replace(/[-_]+/gu, " ").trim(),
        task: named(one.task),
      })),
    ].sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
  );
  /** What waited as the recap was drawn, on the transcript's line. */
  const waited = $derived(waits ? [] : recap.waiting.map(named));

  /** When it happened, in the reader's own time. */
  const clock = (at: number): string =>
    new Date(at).toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
</script>

<!-- A record's name, opening it: the kit's link look, its words its own. -->
{#snippet link(one: Named)}
  {#if one.open}
    <button
      class="hitbox pointer-coarse:hitbox:touch-area pointer-fine:hitbox:pointer-area focus-halo inline border-none bg-transparent p-0 text-start text-inherit underline decoration-line underline-offset-2 focus-visible:rounded-xs hover:text-accent can-hover:motion-safe:transition-[color] can-hover:motion-safe:duration-(--duration-fast) can-hover:motion-safe:ease-out"
      onclick={one.open}
      type="button">{one.words}</button
    >
  {:else}
    <span>{one.words}</span>
  {/if}
{/snippet}

{#if (waits?.rows.length ?? 0) + waited.length + happened.length > 0}
  <div class={cn("flex flex-col gap-space-4", className)}>
    {#if waits && waits.rows.length > 0}
      <!-- What waits on them now, each question whole with its answer's act. -->
      <ul class="m-0 flex list-none flex-col gap-space-2 p-0">
        {#each waits.rows as row (row.key)}
          <li class="flex flex-col gap-space-1">
            <div class="flex items-start gap-space-3">
              <p
                class="m-0 min-w-0 flex-auto type-body text-pretty wrap-break-word text-tx"
              >
                {row.words}
              </p>
              <Button
                class="flex-none"
                label={returnRecapWords.act(row.kind)}
                onclick={() => waits.onopen(row)}
                size="xs"
              />
            </div>
            <RowFault
              again={() => waits.onopen(row)}
              reason={waits.faultOf(row)}
            />
          </li>
        {/each}
      </ul>
    {/if}
    {#if waited.length > 0}
      <ul class="m-0 flex list-none flex-col gap-space-2 p-0">
        {#each waited as one, n (n)}
          <li class="flex flex-col">
            <p class="m-0 type-body text-pretty wrap-break-word text-tx">
              {@render link(one)}
            </p>
            <p class="m-0 type-meta text-tx-2">{returnRecapWords.waited}</p>
          </li>
        {/each}
      </ul>
    {/if}
    {#if happened.length > 0}
      <!-- What happened, in order: when on the lead, what in the body's
           words, and under it what kind of thing it was with the way to it. -->
      <ol class="m-0 flex list-none flex-col gap-space-2 p-0">
        {#each happened as one (one.key)}
          <li class="flex items-baseline gap-space-3">
            <time
              class="min-w-ch-5 flex-none type-meta num text-tx-2"
              datetime={one.at ? new Date(one.at).toISOString() : undefined}
              >{one.at ? clock(one.at) : ""}</time
            >
            <div class="flex min-w-0 flex-auto flex-col">
              {#if one.kind === "commit"}
                <p class="m-0 type-body text-pretty wrap-break-word text-tx">
                  {one.subject}
                </p>
              {:else if one.kind === "landed"}
                <p class="m-0 type-body text-pretty wrap-break-word text-tx">
                  {#if one.headline}{one.headline}{:else}{@render link(
                      one.work
                    )}{/if}
                </p>
                <p class="m-0 type-meta text-pretty wrap-break-word text-tx-2">
                  {returnRecapWords.landed}
                  {@render link(one.work)}
                </p>
                <RowFault
                  again={() => one.work.open?.()}
                  reason={one.work.fault}
                />
              {:else}
                <p class="m-0 type-body text-pretty wrap-break-word text-tx">
                  {@render link(one.task)}
                  {returnRecapWords.movedTo(one.stage)}
                </p>
                <RowFault
                  again={() => one.task.open?.()}
                  reason={one.task.fault}
                />
              {/if}
            </div>
          </li>
        {/each}
      </ol>
    {/if}
  </div>
{/if}
