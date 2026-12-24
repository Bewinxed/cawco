<script lang="ts">
  /**
   * The agents found on the computer, one picked: each its mark and name,
   * and what a start on it still needs (a sign-in, its install under way).
   * One alone says nothing of its sign-in: the act beside it does.
   */
  import { firstRunWords } from "@cawco/core/words/onboarding";
  import { RadioGroup } from "bits-ui";
  import {
    chipsVariants,
    chipVariants,
  } from "#lib/components/ui/chip/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import HarnessLogo from "../HarnessLogo.svelte";
  import type { FoundAgent } from "./found";
  import type { Onboarding } from "./onboarding-flow.svelte";

  let { flow }: { flow: Onboarding } = $props();

  const words = firstRunWords.agents;
  const alone = $derived(flow.agents?.length === 1);
  /** What the chip says after the name; a ready agent says nothing. */
  const NEEDS: Record<FoundAgent["state"], string> = {
    ready: "",
    "signed-out": words.signedOut,
    installing: words.installing,
    failed: words.failed,
    outdated: words.outdated,
  };
</script>

{#snippet face(one: FoundAgent)}
  <span class="inline-flex" data-slot="lead"
    >{#if one.state === "installing"}<Spinner
        aria-hidden="true"
      />{:else}<HarnessLogo harness={one.kind} />{/if}</span
  >
  <span>{one.name}</span>
  {#if flow.agent?.kind === one.kind && flow.free}
    <span class="text-tx-2 type-meta">{words.free}</span>
  {:else if NEEDS[one.state] && !(alone && one.state === "signed-out")}
    <span
      class="text-tx-2 type-meta data-[state=failed]:text-danger data-[state=outdated]:text-caution"
      data-state={one.state}>{NEEDS[one.state]}</span
    >
  {/if}
{/snippet}

{#if alone && flow.agents}
  <!-- One agent there: named, with nothing to pick. -->
  <span
    class={chipVariants({
      variant: "setting",
      class: "self-start motion-safe:animate-ns-sec desk:self-center",
    })}
    data-variant="static">{@render face(flow.agents[0])}</span
  >
{:else}
  <RadioGroup.Root
    aria-label={words.label}
    class={chipsVariants({ class: "min-w-0" })}
    onValueChange={(kind) => {
      const picked = flow.agents?.find((one) => one.kind === kind);
      if (picked) {
        flow.pickAgent(picked.kind);
      }
    }}
    value={flow.agent?.kind ?? ""}
  >
    {#each flow.agents ?? [] as one, index (one.kind)}
      <RadioGroup.Item
        class={chipVariants({
          class: "items-center motion-safe:animate-ns-sec",
        })}
        style="--delay: {staggered(index)}"
        value={one.kind}
      >
        {@render face(one)}
      </RadioGroup.Item>
    {/each}
  </RadioGroup.Root>
{/if}
