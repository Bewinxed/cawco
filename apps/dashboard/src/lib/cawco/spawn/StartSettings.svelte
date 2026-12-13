<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  /**
   * How the session starts, on Start's line before it (SessionFooter
   * `settings`): two icon switchers, the kit's segmented control
   * (ToggleGroup, its groove and gliding lens) at the chips' height, each
   * segment its glyph, the picked one with its word beside it, the others
   * named by their tooltip and the same words as their name; the control's
   * width follows the word through the house morph. Each glyph in its own label hue whether picked or not (the lens
   * marks the pick). Lifetime: Persistent (a database, cyan) or Ephemeral
   * (a flame, orange), the lifetime chip's glyphs. Memory: with its
   * instruction files, memory, skills and hooks (layers, blue) or without
   * them (a leaf, green, core `SpawnPayload.clean`). A fork carries its
   * lifetime and a fork or a continuation its memory, so each stands only
   * where it is offered.
   */
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconDatabase as Database,
    IconFire as Fire,
    IconLayers as Layers,
    IconLeaf as Leaf,
  } from "#lib/icons.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";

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
    {
      value: "persistent",
      word: options.persistentName,
      name: options.persistent,
      icon: Database,
      ink: "text-label-cyan",
    },
    {
      value: "ephemeral",
      word: options.ephemeralName,
      name: options.ephemeral,
      icon: Fire,
      ink: "text-label-orange",
    },
  ];
  const MEMORY = [
    {
      value: "memory",
      word: options.withMemoryName,
      name: options.withMemory,
      icon: Layers,
      ink: "text-label-blue",
    },
    {
      value: "clean",
      word: options.noMemoryName,
      name: options.noMemory,
      icon: Leaf,
      ink: "text-label-green",
    },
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
    {@attach morph({ width: true })}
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
      {@const picked = segment.value === value}
      <!-- The picked one is named by its word; the others by their tooltip. -->
      <Tip disabled={picked} label={segment.name}>
        {#snippet children(tip)}
          <ToggleGroup.Item
            {...tip}
            aria-label={segment.name}
            value={segment.value}
          >
            <Icon class={segment.ink} />
            {#if picked}<span>{segment.word}</span>{/if}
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
