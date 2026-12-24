<script lang="ts">
  /**
   * No agent on the computer: the ones CawCo can put there, each with the
   * account it is used with. A press installs it, and the request is
   * written meanwhile.
   */
  import { harnessName } from "@cawco/core/harness/kinds";
  import { firstRunWords } from "@cawco/core/words/onboarding";
  import { iconCardVariants } from "#lib/components/ui/icon-card/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import HarnessLogo from "../HarnessLogo.svelte";
  import { installable } from "./found";
  import type { Onboarding } from "./onboarding-flow.svelte";

  let { flow }: { flow: Onboarding } = $props();
  const kinds = $derived(flow.machine ? installable(flow.machine) : []);
</script>

<ul
  class="m-0 grid list-none gap-items p-0 desk:grid-cols-agents"
  style:--count={kinds.length}
>
  {#each kinds as kind, index (kind)}
    <li
      class="grid motion-safe:animate-ns-sec"
      style:--delay={staggered(index)}
    >
      <button
        class={iconCardVariants({
          class:
            "gap-items desk:grid desk:min-h-40 desk:grid-rows-(--rows) max-desk:grid max-desk:grid-cols-(--row) max-desk:items-center max-desk:gap-x-groups max-desk:gap-y-0",
        })}
        aria-busy={flow.asked === kind || undefined}
        aria-disabled={flow.asked && flow.asked !== kind ? "true" : undefined}
        onclick={() => flow.install(kind)}
        style:--rows="1fr auto 2lh"
        style:--row="calc(var(--spacing) * 10) minmax(0, 1fr)"
        type="button"
      >
        {#if flow.asked === kind}
          <span class="grid size-10 place-content-center max-desk:row-span-2"
            ><Spinner aria-hidden="true" /></span
          >
        {:else}
          <HarnessLogo class="size-10 max-desk:row-span-2" harness={kind} />
        {/if}
        <span class="type-title">{harnessName(kind)}</span>
        <span class="text-pretty text-tx-2"
          >{firstRunWords.install.uses[kind]}</span
        >
      </button>
    </li>
  {/each}
</ul>
