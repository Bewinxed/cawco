<script lang="ts">
  /**
   * What a change moves, chosen at the top of Tune's inspector as one full-width
   * segmented control: This line (what this source line draws) or Every use (every
   * file using the shared declaration). While a change waits, each says what it
   * moves, with its unit: This line its elements in the frame once the page has
   * counted them ("6 here"), Every use its files ("1 file"), with those beyond the drawing listed quietly underneath,
   * and why no count can be made where one can't.
   */
  import type { TuneScope } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
  import { IconLayers } from "#lib/icons.js";
  import Coded from "../../Coded.svelte";
  import { countOf, type TuneReachSum } from "./tune-session.svelte";

  let {
    moves: scope,
    line,
    every,
    onscope,
  }: {
    /** What a change moves now. */
    moves: TuneScope;
    /** What the waiting changes move at This line; null where no value can be written there. */
    line: TuneReachSum | null;
    /** What the waiting changes move at Every use; null where no value can be written there. */
    every: TuneReachSum | null;
    onscope: (next: TuneScope) => void;
  } = $props();

  const NAMED = 3;
  const FILE_STEM = /^.*\/|\.[a-z]+$/gu;
  const moves = $derived(countOf(line?.moves));
  const said = $derived((scope === "line" ? line : every)?.moves);
  const uncounted = $derived(said?.kind === "uncounted" ? said.why : null);
  const files = $derived(every?.files.length ?? 0);
  const beyond = $derived.by(() => {
    if (scope !== "every" || !every || every.beyond.length === 0) {
      return null;
    }
    const names = every.beyond
      .slice(0, NAMED)
      .map((file) => file.replace(FILE_STEM, ""));
    return tuneFaceWords.beyond(names, every.beyond.length - names.length);
  });
</script>

{#snippet counted(name: string, count: string | null)}
  <!-- The name and its count on one baseline. -->
  <span class="flex min-w-0 items-baseline gap-x-items">
    <span class="truncate">{name}</span>
    {#if count !== null}
      <span class="type-meta text-tx-3 num">{count}</span>
    {/if}
  </span>
{/snippet}

<div class="flex min-w-0 flex-col gap-inside" data-slot="tune-scope">
  <ToggleGroup.Root
    aria-label={tuneFaceWords.scope}
    fill
    onValueChange={(next) => {
      if (next === "line" || next === "every") {
        onscope(next);
      }
    }}
    type="single"
    value={scope}
  >
    <ToggleGroup.Item
      aria-label={moves === null
        ? tuneFaceWords.thisLine
        : tuneFaceWords.thisLineCount(moves)}
      class="flex-1"
      disabled={!line}
      fit
      value="line"
    >
      {@render counted(
        tuneFaceWords.thisLine,
        moves === null ? null : tuneFaceWords.thisLineHere(moves)
      )}
    </ToggleGroup.Item>
    <ToggleGroup.Item
      aria-label={files > 0
        ? tuneFaceWords.everyUseCount(files)
        : tuneFaceWords.everyUse}
      class="flex-1"
      disabled={!every}
      fit
      value="every"
    >
      {@render counted(
        tuneFaceWords.everyUse,
        files > 0 ? tuneFaceWords.everyUseFiles(files) : null
      )}
    </ToggleGroup.Item>
  </ToggleGroup.Root>
  {#if beyond}
    <p
      class="mark-line m-0 flex min-w-0 items-start mark-inside pt-inside type-meta text-tx-3 text-pretty"
    >
      <IconLayers class="size-icon-16 flex-none" data-box />
      <span class="min-w-0 wrap-anywhere">{beyond}</span>
    </p>
  {/if}
  {#if uncounted}
    <p class="m-0 pt-inside type-meta text-tx-2 text-pretty">
      <Coded text={uncounted} />
    </p>
  {/if}
</div>
