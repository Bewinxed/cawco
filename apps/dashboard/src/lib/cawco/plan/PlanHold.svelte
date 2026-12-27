<script lang="ts">
  import { unbroken } from "@cawco/core/words/unbroken";
  /**
   * What a step waits on that no line of the graph says: a time, a pull
   * request, a run, a session, a task that is not beside it. Under the
   * hourglass a question that only waits stands under (waiting/WorkMark),
   * and the way to it, where it has one.
   */
  import { conversationHref } from "../links";
  import { boardStore } from "../stores/board.svelte";
  import WorkMark from "../waiting/WorkMark.svelte";
  import PlanRow from "./PlanRow.svelte";
  import type { PlanHold } from "./plan-line";
  import { getPlanWays } from "./plan-ways";

  let { hold }: { hold: PlanHold } = $props();

  const ways = getPlanWays();
  const way = $derived.by((): { href?: string; onpress?: () => void } => {
    const { opens } = hold;
    switch (opens?.kind) {
      case "artifact":
        return { onpress: () => ways.artifact(opens.id, opens.at) };
      case "session":
        return { href: conversationHref(opens.id, boardStore.instanceIndex) };
      case "task":
        return { onpress: () => ways.step(opens.step) };
      case "url":
        return { href: opens.url };
      case undefined:
        return {};
      default:
        return opens satisfies never;
    }
  });
</script>

<PlanRow
  class="type-meta text-tx-2 no-underline"
  data-slot="plan-hold"
  outside={hold.opens?.kind === "url"}
  {...way}
>
  <span class="grid h-lh w-icon-16 flex-none place-items-center">
    <WorkMark state="waiting" />
  </span>
  <span class="min-w-0 wrap-anywhere">{unbroken(hold.words)}</span>
</PlanRow>
