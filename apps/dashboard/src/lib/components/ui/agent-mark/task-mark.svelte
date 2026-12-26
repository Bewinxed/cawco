<script lang="ts" module>
  /** How a task stands, as its mark says it. */
  export type TaskMarkState =
    "idle" | "working" | "needs" | "done" | "failed" | "stopped";

  const INK: Record<TaskMarkState, string> = {
    idle: "text-tx-2",
    working: "text-live",
    needs: "text-needs",
    done: "text-success",
    failed: "text-danger",
    stopped: "text-tx-2",
  };

  /** The squares its progress lights (scripts/lib/dot-matrix/tasks.ts `TASK_STEPS`). */
  const STEPS = 15;
  /** By when the list has turned into its "!" or cross, in ms (scripts/lib/dot-matrix/tasks.ts `over`). */
  const TURNED_MS = 600;
</script>

<script lang="ts">
  /**
   * A task's live mark, beside the agents' own (agent-mark.svelte) in the
   * same dot-matrix language and at the size of their `dot`, on its fine
   * grid (7×7, 14px): a list of three lines, lit as far as its to-dos are
   * done. Working, a light writes on from there; idle (not started, or
   * waiting on something else), it stands still at its progress in the
   * text's second ink; needing you or failed, the list turns into an "!" or
   * a cross and back; done, into a check once, as it happens, which it keeps
   * (reached.svelte.ts); stopped, it is dimmed and struck through. A task
   * with a to-do that moves holds its own mark `still`: one thing moves for
   * one piece of work. With `holds`, the list turns into its "!" or cross once,
   * as that happens, and keeps it until the state changes: among a plan's
   * tasks a list says nothing its row doesn't. Under reduced motion the list stands at its progress,
   * and needing you or failed holds its "!" or cross.
   *
   * It says nothing to a screen reader: its row or chip says the state and
   * the count in words.
   */
  import type { HTMLAttributes } from "svelte/elements";
  import { keepDevicePixel } from "#lib/platform/device-ratio.svelte.js";
  import { inStep } from "#lib/platform/motion/in-step.svelte.js";
  import { restOffscreen } from "#lib/platform/motion/rest.js";
  import { cn } from "#lib/utils.js";
  import { reached, turning } from "./reached.svelte.js";
  import "#lib/tokens/agent-mark.css";

  let {
    state,
    done = 0,
    total = 0,
    still: held = false,
    holds = false,
    class: className,
    ...rest
  }: HTMLAttributes<HTMLSpanElement> & {
    state: TaskMarkState;
    /** Its to-dos done, of `total`; none known: it stands at its start. */
    done?: number;
    total?: number;
    /** Something of it moves already, so it stands at its progress. */
    still?: boolean;
    /** Needing you or failed, it keeps the "!" or the cross and doesn't turn back into the list. */
    holds?: boolean;
  } = $props();

  /** Whole squares only, so it never says more is done than is. */
  const lit = $derived(
    total > 0 ? Math.floor((Math.min(done, total) / total) * STEPS) : 0
  );
  const strip = $derived(state === "idle" || state === "working" ? lit : state);
  const finished = reached(() => state === "done");
  const asks = $derived(holds && (state === "needs" || state === "failed"));
  const turn = turning(() => asks, TURNED_MS);
  const still = $derived(
    (asks && !turn.current) ||
      (held && !turn.current) ||
      state === "idle" ||
      state === "stopped" ||
      (state === "done" && !finished.current)
  );
  const once = $derived((state === "done" && !still) || turn.current);
  const step = inStep();
  keepDevicePixel();
</script>

<span
  aria-hidden="true"
  class={cn(
    "lead-mark dm dm-fit-fine [&_.dm-strip]:before:hidden",
    INK[state],
    className
  )}
  data-box
  data-slot="task-mark"
  data-state={state}
  {...rest}
  style:--loop-at={once ? undefined : step.delay}
  {@attach restOffscreen}
>
  <span class="dm-win dm-task-{strip}">
    <span
      class={[
        "dm-strip",
        once && "dm-once",
        turn.current && "dm-turns",
        state === "done" && "after:animate-none",
        still && "dm-held",
        !(still || once) && "loops",
      ]}
      {@attach step.keep}
    ></span>
  </span>
</span>
