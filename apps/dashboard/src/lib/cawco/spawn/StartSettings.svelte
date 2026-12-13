<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  /**
   * How the session starts, on Start's line before it (SessionFooter
   * `settings`): two icon switchers, the kit's segmented control
   * (ToggleGroup, its groove and gliding lens) at the chips' height, each
   * segment a glyph alone with its own tooltip and the same words as its
   * name. Lifetime: Persistent (a database) or Ephemeral (an hourglass).
   * Memory: with its instruction files, memory, skills and hooks (a book)
   * or without them (a leaf, core `SpawnPayload.clean`). A fork carries its
   * lifetime and a fork or a continuation its memory, so each stands only
   * where it is offered.
   */
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconBook as Book,
    IconDatabase as Database,
    IconHourglass as Hourglass,
    IconLeaf as Leaf,
  } from "#lib/icons.js";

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
    /** Memory is offered (neither a fork's nor a continuation's). */
    context?: boolean;
  } = $props();

  const { options } = spawnWords;
  const LIFETIME = [
    { value: "persistent", name: options.persistent, icon: Database },
    { value: "ephemeral", name: options.ephemeral, icon: Hourglass },
  ];
  const MEMORY = [
    { value: "memory", name: options.withMemory, icon: Book },
    { value: "clean", name: options.noMemory, icon: Leaf },
  ];
</script>

{#snippet switcher(
  label: string,
  value: string,
  segments: typeof LIFETIME,
  onpick: (next: string) => void
)}
  <ToggleGroup.Root
    aria-label={label}
    class="flex-none"
    onValueChange={(next) => {
      if (next) {
        onpick(next);
      }
    }}
    type="single"
    {value}
  >
    {#each segments as segment (segment.value)}
      {@const Icon = segment.icon}
      <Tip label={segment.name}>
        {#snippet children(tip)}
          <ToggleGroup.Item
            {...tip}
            aria-label={segment.name}
            value={segment.value}
          >
            <Icon />
          </ToggleGroup.Item>
        {/snippet}
      </Tip>
    {/each}
  </ToggleGroup.Root>
{/snippet}

{#if lifetime}
  {@render switcher(
    options.lifetime,
    ephemeral ? "ephemeral" : "persistent",
    LIFETIME,
    (next) => onlifetime(next === "ephemeral")
  )}
{/if}
{#if context}
  {@render switcher(
    options.memory,
    clean ? "clean" : "memory",
    MEMORY,
    (next) => onclean(next === "clean")
  )}
{/if}
