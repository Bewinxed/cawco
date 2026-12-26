<script lang="ts">
  /**
   * A session on a task of the plan's line (PlanLine), as the way into it: a
   * row that leads with its agent's own mark and says what it is doing now
   * in its own words (session-doing.svelte.ts), with the arrow that says it
   * opens. The press opens the session itself. Its title stands before its
   * words only where it is not the task's own, which an attempt's is, and
   * its machine only where another session is on the same task (`apart`).
   *
   * One that has stopped moving says for how long, one that failed says why,
   * and one whose machine is away says so: its mark plays those. At work the
   * mark holds still, as the task's mark or its to-do's shows the work.
   */
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { IconChevronRight } from "#lib/icons.js";
  import { machineMark, placesHere } from "../find/place-marks";
  import { conversationHref } from "../links";
  import { boardStore } from "../stores/board.svelte";
  import type { PlanWorker } from "./plan-line";
  import { SessionOnTask } from "./session-on-task.svelte";

  let {
    apart,
    task,
    worker,
  }: {
    /** Another session is on the task too, so it says its machine. */
    apart: boolean;
    worker: PlanWorker;
    /** The task's name, which its title is not said beside. */
    task: string;
  } = $props();

  const on = new SessionOnTask(
    () => worker,
    () => task
  );
  const places = placesHere();
  const place = $derived(
    on.machine ? machineMark(places, on.machine.machineId) : null
  );
</script>

<a
  aria-label={on.label}
  class="focus-inset row-fill press-tint row-inset flex min-h-row-compact items-center gap-items rounded-sm py-inside type-body text-tx-2 no-underline row-under"
  data-session={on.id}
  data-slot="plan-worker"
  data-state={on.state}
  href={conversationHref(on.id, boardStore.instanceIndex)}
>
  <span class="grid h-lh w-icon-16 flex-none place-items-center">
    <AgentMark
      agent={on.agent}
      bare
      size="dot"
      state={on.state}
      still={on.state !== "needs"}
    />
  </span>
  {#if on.title}
    <span class="max-w-2/5 flex-none truncate text-tx">{on.title}</span>
  {/if}
  <span
    class={["min-w-0 flex-1 truncate", on.state === "failed" && "text-danger"]}
  >
    <MorphText text={on.words} />
  </span>
  {#if apart && place && on.machine}
    {const Place = $derived(place.icon)}
    <span class="flex flex-none items-center gap-inside type-meta">
      <Place
        aria-hidden="true"
        class="size-icon-16 text-(--place-ink)"
        style="--place-ink: {place.hue}"
      />
      {on.machine.hostname}
    </span>
  {/if}
  <IconChevronRight aria-hidden="true" class="size-icon-16 flex-none" />
</a>
