<script lang="ts">
  import { unbroken } from "@cawco/core/words/unbroken";
  /**
   * A session on a plan's task, as the way into it: its agent's mark, which
   * says who it is and moves while it works, and what it is doing now, in
   * its own words. An agent's name is no news beside its mark (the owner's
   * pins on this card and on the @ menu, 26 December 2026) and neither is
   * the machine it runs on, until that is why it stands still
   * (session-on-task.svelte.ts `words`); a screen reader hears both. One
   * that shares its task goes by its own title first. A to-do with a session
   * of its own is one row with it (`todo`).
   */
  import type { Snippet } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { conversationHref } from "../links";
  import { boardStore } from "../stores/board.svelte";
  import type { PlanWorker } from "./plan-line";
  import { SessionOnTask } from "./session-on-task.svelte";

  let {
    lit = false,
    ontask = false,
    stands,
    still = false,
    task,
    todo,
    worker,
  }: {
    /** A chip brought the person to it. */
    lit?: boolean;
    /** It stands apart from its task, so it says the task's name in its title's place. */
    ontask?: boolean;
    /** How its to-do stands, in words, for a screen reader. */
    stands?: string;
    /** A to-do of the task moves for it already. */
    still?: boolean;
    /** The task's name, which its title is not said beside. */
    task: string;
    /** The to-do it was given, its mark and its words. */
    todo?: Snippet;
    worker: PlanWorker;
  } = $props();

  const on = new SessionOnTask(
    () => worker,
    () => task
  );
  const about = $derived(ontask ? task : on.title);
</script>

<a
  aria-label={stands ? `${stands}. ${on.label}` : on.label}
  class="plan-row flex-col gap-y-inside type-meta text-tx-2 no-underline"
  data-row-lit={lit || undefined}
  data-session={on.id}
  data-slot="plan-session"
  data-state={on.state}
  href={conversationHref(on.id, boardStore.instanceIndex)}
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
      {#if about}
        <span class="wrap-anywhere">{unbroken(about)}</span>
      {/if}
      <span
        class={[
          "min-w-0 wrap-anywhere",
          on.works && "text-tx",
          on.state === "failed" && "text-danger",
        ]}
      >
        <MorphText text={unbroken(on.words)} wrap />
      </span>
    </span>
  </span>
</a>
