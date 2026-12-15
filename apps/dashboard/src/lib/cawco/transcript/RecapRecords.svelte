<script lang="ts">
  /**
   * A return's recap's records (core `ReturnRecap`), each a link in its own
   * words: what waits on the person, what landed, and where tasks moved to.
   * Each kind's name stands once, in one column, its records whole in the
   * other, with no box of their own and nothing to open. The card over the
   * composer (RecapCard) and the line where it happened (SystemLine) both
   * draw it.
   */
  import { referenceRuns } from "@cawco/core/reference-faces";
  import type { ReturnRecap } from "@cawco/core/return-recap";
  import { commonWords } from "@cawco/core/words/common";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import { cn } from "#lib/utils.js";
  import { stageLabel } from "../project-tasks";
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
    /** What waits now, pressed to open where it asks; none, what waited as the recap was drawn, by its links. */
    waits?: {
      /** Why a row's last open did not go. */
      faultOf: (row: WaitingRow) => string | null;
      onopen: (row: WaitingRow) => void;
      rows: WaitingRow[];
    };
  } = $props();

  /** One record: its words, the press that opens it (none where the dashboard holds nothing by it), and its stage. */
  interface RecapRecord {
    fault: string | null;
    key: string;
    open: (() => unknown) | null;
    state?: string;
    words: string;
  }

  const here = sessionHere();
  const beside = besideHere();
  /** Why a record's last open did not go, by its link. */
  const refused = $state<Record<string, string | null>>({});

  /** A record by its link, named as the dashboard names it now. */
  function linked(link: string, state?: string): RecapRecord {
    const run = referenceRuns(link).find((one) => "href" in one);
    if (!(run && "href" in run)) {
      return { key: link, words: link, open: null, fault: null, state };
    }
    const { href, label } = run;
    const face = referenceFace(href);
    return {
      key: link,
      words: face?.words ?? label,
      open: face
        ? async () => {
            refused[link] = await followReference(href, here?.(), beside?.());
          }
        : null,
      fault: refused[link] ?? null,
      state,
    };
  }

  const kinds = $derived(
    [
      {
        name: waits ? commonWords.needsYou : returnRecapWords.waited,
        records: waits
          ? waits.rows.map((row): RecapRecord => ({
              key: row.key,
              words: row.words,
              open: () => waits.onopen(row),
              fault: waits.faultOf(row),
            }))
          : recap.waiting.map((link) => linked(link)),
      },
      {
        name: returnRecapWords.landed,
        records: recap.landed.map((one) => linked(one.work)),
      },
      {
        name: returnRecapWords.moved,
        records: recap.moved.map((one) => linked(one.task, stageLabel(one.to))),
      },
    ].filter((kind) => kind.records.length > 0)
  );
</script>

{#if kinds.length > 0}
  <dl
    class={cn(
      "m-0 grid grid-cols-(--recap-cols) gap-x-space-4 gap-y-space-2 type-label text-tx",
      className
    )}
    style:--recap-cols="auto minmax(0, 1fr)"
  >
    {#each kinds as kind (kind.name)}
      <dt class="text-tx-2">{kind.name}</dt>
      <dd class="m-0 flex min-w-0 flex-col gap-space-1">
        {#each kind.records as record (record.key)}
          <div class="flex flex-wrap items-baseline gap-x-space-3">
            {#if record.open}
              <button
                class="hitbox pointer-coarse:hitbox:touch-area pointer-fine:hitbox:pointer-area focus-halo min-w-0 border-none bg-transparent p-0 text-start text-pretty text-tx underline decoration-line underline-offset-2 wrap-anywhere focus-visible:rounded-xs hover:text-accent can-hover:motion-safe:transition-[color] can-hover:motion-safe:duration-(--duration-fast) can-hover:motion-safe:ease-out"
                onclick={record.open}
                type="button">{record.words}</button
              >
            {:else}
              <span class="min-w-0 text-pretty wrap-anywhere"
                >{record.words}</span
              >
            {/if}
            {#if record.state}
              <span class="type-meta text-tx-2">{record.state}</span>
            {/if}
            <RowFault
              again={() => record.open?.()}
              class="basis-full"
              reason={record.fault}
            />
          </div>
        {/each}
      </dd>
    {/each}
  </dl>
{/if}
