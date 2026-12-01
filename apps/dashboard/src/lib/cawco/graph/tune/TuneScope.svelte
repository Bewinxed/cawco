<script lang="ts">
  /**
   * What a change moves, chosen and said for what it is (the review of
   * round three: "This one" moved all four tiles, since the line that draws
   * an element is its identity, tsk-618 constraint 3). This line: every
   * element that line draws, counted here, the line named. Every use: those,
   * and the files beyond the stage it reaches, by name. Where every change
   * is set in one place the two are one, and This line stands disabled.
   */
  import Choice from "#lib/cawco/config/Choice.svelte";
  import { IconLayersLinear } from "#lib/icons.js";
  import { beyondSaid, type Reach, type Scope } from "./tune";

  let {
    moves: scope,
    line,
    every,
    single = false,
    onscope,
  }: {
    /** What a change moves now. */
    moves: Scope;
    /** What This line moves; null where no change can be written there. */
    line: Reach | null;
    /** What Every use moves; null where no change can be written there. */
    every: Reach | null;
    /** Every change is set in one place: the scopes are one. */
    single?: boolean;
    onscope: (next: Scope) => void;
  } = $props();

  const shown = $derived(single ? "every" : scope);
  const beyond = $derived(
    shown === "every" && every ? beyondSaid(every) : null
  );
</script>

<div class="flex min-w-0 flex-col gap-space-2" data-slot="tune-scope">
  <Choice
    label="What a change moves"
    onchange={onscope}
    options={[
      {
        value: "one",
        label: line ? `This line · ${line.here}` : "This line",
        disabled: single || !line,
      },
      {
        value: "every",
        label: every ? `Every use · ${every.files} files` : "Every use",
        disabled: !every,
      },
    ]}
    value={shown}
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
