<script lang="ts">
  /**
   * What a change moves, chosen and said for what it is: This line, every
   * element the line that draws the element draws (counted in its frame);
   * Every use, every element and file that uses the place the value is set
   * (counted in files), and under it the files beyond the drawing by name,
   * each counting every change waiting on the element together.
   * A scope no value of the element can be written at stands disabled.
   */
  import type { TuneScope } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import Choice from "#lib/cawco/config/Choice.svelte";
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

  /** The files Every use names beyond the drawing: the first three. */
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

<div class="flex min-w-0 flex-col gap-space-2" data-slot="tune-scope">
  <Choice
    label={tuneFaceWords.scope}
    onchange={onscope}
    options={[
      {
        value: "line",
        label: line
          ? tuneFaceWords.thisLineCount(line.here)
          : tuneFaceWords.thisLine,
        disabled: !line,
      },
      {
        value: "every",
        label: every
          ? tuneFaceWords.everyUseCount(every.files.length)
          : tuneFaceWords.everyUse,
        disabled: !every,
      },
    ]}
    value={scope}
  />
  {#if beyond}
    <p
      class="mark-line m-0 flex min-w-0 items-start gap-space-1 type-meta text-ink-muted text-pretty"
    >
      <IconLayersLinear class="size-icon-sm flex-none" data-box />
      <span>{beyond}</span>
    </p>
  {/if}
</div>
