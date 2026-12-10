<script lang="ts">
  /**
   * What a change moves, chosen at the top of Tune's inspector as one full-width
   * segmented control: This line (elements drawn by this source line in the frame)
   * or Every use (every file using the shared declaration), with the files beyond
   * the drawing listed quietly underneath when Every use is active.
   */
  import type { TuneScope } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
  import { IconLayersLinear } from "#lib/icons.js";
  import type { TuneReachSum } from "./tune-session.svelte";

  let {
    moves: scope,
    line,
    every,
    onscope,
  }: {
    /** What a change moves now. */
    moves: TuneScope;
    /** What This line moves; null where no value can be written there. */
    line: TuneReachSum | null;
    /** What Every use moves; null where no value can be written there. */
    every: TuneReachSum | null;
    onscope: (next: TuneScope) => void;
  } = $props();

  const NAMED = 3;
  const FILE_STEM = /^.*\/|\.[a-z]+$/gu;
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

<div class="flex min-w-0 flex-col gap-space-1" data-slot="tune-scope">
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
      aria-label={line
        ? tuneFaceWords.thisLineCount(line.here)
        : tuneFaceWords.thisLine}
      class="flex-1"
      compact
      disabled={!line}
      value="line"
    >
      <span class="truncate">{tuneFaceWords.thisLine}</span>
      {#if line}
        <span class="type-meta text-tx-3 num">{line.here}</span>
      {/if}
    </ToggleGroup.Item>
    <ToggleGroup.Item
      aria-label={every
        ? tuneFaceWords.everyUseCount(every.files.length)
        : tuneFaceWords.everyUse}
      class="flex-1"
      compact
      disabled={!every}
      value="every"
    >
      <span class="truncate">{tuneFaceWords.everyUse}</span>
      {#if every}
        <span class="type-meta text-tx-3 num">{every.files.length}</span>
      {/if}
    </ToggleGroup.Item>
  </ToggleGroup.Root>
  {#if beyond}
    <p
      class="mark-line m-0 flex min-w-0 items-start gap-space-1 pt-space-1 type-meta text-tx-3 text-pretty"
    >
      <IconLayersLinear class="size-icon-16 flex-none" data-box />
      <span class="min-w-0 truncate">{beyond}</span>
    </p>
  {/if}
</div>
