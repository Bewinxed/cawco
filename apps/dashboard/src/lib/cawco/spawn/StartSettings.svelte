<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  /**
   * How the session starts, on Start's line before it (SessionFooter
   * `settings`): two of the kit's segment switches, each a press anywhere
   * flips. Lifetime: Persistent (a database, cyan) or Ephemeral (a flame,
   * orange), the lifetime chip's glyphs. Memory: with its instruction
   * files, memory, skills and hooks (layers, blue) or without them (a leaf,
   * green, core `SpawnPayload.clean`). A fork carries its lifetime and a
   * fork or a continuation its memory, so each stands only where it is
   * offered.
   */
  import {
    type SegmentOption,
    SegmentSwitch,
  } from "#lib/components/ui/segment-switch/index.js";
  import {
    IconDatabase as Database,
    IconFire as Fire,
    IconLayers as Layers,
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
  const LIFETIME: SegmentOption[] = [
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
  const MEMORY: SegmentOption[] = [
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

{#if lifetime}
  <SegmentSwitch
    label={options.lifetime}
    onchange={(next) => onlifetime(next === "ephemeral")}
    options={LIFETIME}
    value={ephemeral ? "ephemeral" : "persistent"}
  />
{/if}
{#if context}
  <SegmentSwitch
    label={options.memory}
    onchange={(next) => onclean(next === "clean")}
    options={MEMORY}
    value={clean ? "clean" : "memory"}
  />
{/if}
