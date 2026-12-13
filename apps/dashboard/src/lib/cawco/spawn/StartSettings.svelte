<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  /**
   * How the session starts, on Start's line before it (SessionFooter
   * `settings`): two toggle chips, the setting chip of the chip row pressed
   * or not (`aria-pressed`: `control` draws its coral edge when on), one press flipping each.
   * Ephemeral, off for a session that stays on the board; and a start
   * without its instruction files, memory, skills and hooks (core
   * `SpawnPayload.clean`), named by what it leaves out. Each one's sentence
   * is a short tooltip. A fork carries its lifetime and a fork or a
   * continuation its context, so each stands only where it is offered.
   */
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconFire as Fire, IconLeaf as Leaf } from "#lib/icons.js";

  let {
    ephemeral,
    clean,
    onlifetime,
    onclean,
    lifetime = true,
    context = true,
  }: {
    ephemeral: boolean;
    clean: boolean;
    onlifetime: (ephemeral: boolean) => void;
    onclean: (clean: boolean) => void;
    /** Lifetime is offered (not a fork's). */
    lifetime?: boolean;
    /** The clean start is offered (neither a fork's nor a continuation's). */
    context?: boolean;
  } = $props();

  const chip = chipVariants({ variant: "setting", class: "flex-none" });
</script>

{#if lifetime}
  <Tip label={spawnWords.options.ephemeralTip}>
    {#snippet children(tip)}
      <button
        {...tip}
        aria-pressed={ephemeral}
        class={chip}
        data-slot="ephemeral"
        onclick={() => onlifetime(!ephemeral)}
        type="button"
      >
        <Fire class="text-label-orange" />
        <span>{spawnWords.lifetime.ephemeral}</span>
      </button>
    {/snippet}
  </Tip>
{/if}
{#if context}
  <Tip label={spawnWords.options.cleanTip}>
    {#snippet children(tip)}
      <button
        {...tip}
        aria-pressed={clean}
        class={chip}
        data-slot="clean"
        onclick={() => onclean(!clean)}
        type="button"
      >
        <Leaf class="text-label-yellow" />
        <span>{spawnWords.options.cleanStart}</span>
      </button>
    {/snippet}
  </Tip>
{/if}
