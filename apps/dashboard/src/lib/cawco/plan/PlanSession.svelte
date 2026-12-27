<script lang="ts">
  import { unbroken } from "@cawco/core/words/unbroken";
  /**
   * A session on a plan's step, as the way into it: its agent's mark, which
   * says who it is and moves while it works, and what it is doing now, in
   * its own words. An agent's name is no news beside its mark (the owner's
   * pins on this card and on the @ menu, 26 December 2026) and neither is
   * the machine it runs on, until that is why it stands still
   * (session-on-task.svelte.ts `words`); a screen reader hears both. One
   * that goes by another name than its step says it first. A to-do with a
   * session of its own is one row with it (`todo`).
   */
  import type { Snippet } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { conversationHref } from "../links";
  import { boardStore } from "../stores/board.svelte";
  import PlanRow from "./PlanRow.svelte";
  import type { PlanWorker } from "./plan-line";
  import { getPlanPlace } from "./plan-place.svelte";
  import { SessionOnTask } from "./session-on-task.svelte";

  let {
    lit = false,
    stands,
    step,
    still = false,
    todo,
    worker,
  }: {
    /** A chip brought the person to it. */
    lit?: boolean;
    /** How its to-do stands, in words, for a screen reader. */
    stands?: string;
    /** Its step's name, which its title is not said beside. */
    step: string;
    /** A to-do of the task moves for it already. */
    still?: boolean;
    /** The to-do it was given, its mark and its words. */
    todo?: Snippet;
    worker: PlanWorker;
  } = $props();

  const place = getPlanPlace();
  const on = new SessionOnTask(
    () => worker,
    () => step,
    () => place.held
  );
</script>

<PlanRow
  aria-label={stands ? `${stands}. ${on.label}` : on.label}
  class="flex-col gap-y-inside type-meta text-tx-2 no-underline"
  data-session={on.id}
  data-slot="plan-session"
  data-state={on.state}
  href={conversationHref(on.id, boardStore.instanceIndex)}
  {lit}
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
        still={still && on.works}
      />
    </span>
    <span
      class="flex min-w-0 flex-auto flex-wrap items-baseline gap-x-items"
      data-slot="plan-session-words"
    >
      {#if on.title}
        <span class="wrap-anywhere">{unbroken(on.title)}</span>
      {/if}
      <span
        class={[
          "line-clamp-2 min-w-0 wrap-anywhere",
          on.works && "text-tx",
          on.state === "failed" && "text-danger",
          on.state === "needs" && "text-needs",
        ]}
      >
        <MorphText text={unbroken(on.words)} wrap />
      </span>
    </span>
  </span>
</PlanRow>
