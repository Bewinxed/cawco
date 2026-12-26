<script lang="ts">
  import { unbroken } from "@cawco/core/words/unbroken";
  /**
   * A session on a plan's task, as the way into it: a raised control, which
   * nothing else among the plan's rows is. Its agent's mark says who it is
   * and how it stands, and nothing beside it says that again: an agent's
   * name is no news (the owner's pins on this card and on the @ menu, 26
   * December 2026), and a screen reader hears it in the row's label. Its
   * words are what it is doing now, whole, under its title where that is not
   * the task's own. Its machine is named at the row's end where the plan's
   * sessions run on several (`placed`), on every row or on none; in a narrow
   * card it stands under the words. A to-do with a session of its own heads
   * that session's box (`todo`), so it is never read as one more on the task.
   */
  import type { Snippet } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { IconChevronRight } from "#lib/icons.js";
  import { machineMark, placesHere } from "../find/place-marks";
  import { conversationHref } from "../links";
  import { boardStore } from "../stores/board.svelte";
  import type { PlanWorker } from "./plan-line";
  import { SessionOnTask } from "./session-on-task.svelte";

  let {
    depth = 0,
    ontask = false,
    placed = false,
    stands,
    task,
    todo,
    worker,
  }: {
    /** How far in its to-do stands under its task. */
    depth?: number;
    /** It stands apart from its task, so it says the task's name in its title's place. */
    ontask?: boolean;
    /** The plan's sessions run on several machines, so each names its own. */
    placed?: boolean;
    /** How its to-do stands, in words, for a screen reader. */
    stands?: string;
    /** The task's name, which its title is not said beside. */
    task: string;
    /** The to-do it was given, its mark and its words. */
    todo?: Snippet;
    worker: PlanWorker;
  } = $props();

  const on = new SessionOnTask(
    () => worker,
    () => task,
    () => placed
  );
  const about = $derived(ontask ? task : on.title);
  const places = placesHere();
  const place = $derived(
    on.machine ? machineMark(places, on.machine.machineId) : null
  );
</script>

<a
  aria-label={stands ? `${stands}. ${on.label}` : on.label}
  class="control press-tint focus-inset flex w-full items-start gap-items rounded-sm row-raised row-tap text-start type-body text-tx no-underline"
  data-session={on.id}
  data-slot="plan-session"
  data-state={on.state}
  href={conversationHref(on.id, boardStore.instanceIndex)}
>
  <span
    class="flex min-w-0 flex-auto flex-col gap-inside row-nested"
    style:--depth={depth}
  >
    {#if todo}
      <span class="flex items-start gap-items">{@render todo()}</span>
    {/if}
    <span class="flex items-start gap-items">
      <span class="grid h-lh w-icon-16 flex-none place-items-center">
        <AgentMark
          agent={on.agent}
          bare
          size="dot"
          state={on.state}
          still={on.state !== "needs"}
        />
      </span>
      <span
        class="flex min-w-0 flex-auto flex-wrap items-start gap-x-items"
        data-slot="plan-session-words"
      >
        <span class="min-w-0 flex-auto basis-full @sm/plan:basis-0">
          {#if about}
            <span class="block text-tx-2">{unbroken(about)}</span>
          {/if}
          <span
            class={[
              "block wrap-anywhere",
              !on.works && on.state !== "failed" && "text-tx-2",
              on.state === "failed" && "text-danger",
            ]}
          >
            <MorphText text={unbroken(on.words)} wrap />
          </span>
        </span>
        {#if placed && place && on.machine}
          {const Place = $derived(place.icon)}
          <!-- On the first line of its words, centred on it as the marks are. -->
          <span class="flex h-lh flex-none items-center">
            <span class="flex items-center gap-inside type-meta text-tx-2">
              <Place
                aria-hidden="true"
                class="size-icon-16 text-(--place-ink)"
                style="--place-ink: {place.hue}"
              />
              {on.machine.hostname}
            </span>
          </span>
        {/if}
      </span>
    </span>
  </span>
  <span class="grid h-lh flex-none place-items-center">
    <IconChevronRight aria-hidden="true" class="size-icon-16 text-tx-2" />
  </span>
</a>
