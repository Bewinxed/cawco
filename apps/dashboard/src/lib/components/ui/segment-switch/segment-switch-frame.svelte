<script lang="ts">
  /**
   * The kit's segment switch in a frame of its own (its states file's), on
   * the answers New Session's footer gives it, or three for a setting with
   * more. It holds its answer as its owner would, and a press changes it.
   */
  import { spawnWords } from "@cawco/core/words/spawn";
  import {
    IconDatabase,
    IconFire,
    IconLayers,
    IconLeaf,
    IconMonitor,
    IconMoon,
    IconSun,
  } from "#lib/icons.js";
  import SegmentSwitch, { type SegmentOption } from "./segment-switch.svelte";

  let {
    setting,
    picked,
  }: {
    /** Which setting it answers. */
    setting: "lifetime" | "memory" | "theme";
    /** The answer it opens on. */
    picked: string;
  } = $props();

  const { options: said } = spawnWords;
  const SETTINGS: Record<
    typeof setting,
    { label: string; options: SegmentOption[] }
  > = {
    lifetime: {
      label: said.lifetime,
      options: [
        {
          value: "persistent",
          word: said.persistentName,
          name: said.persistent,
          icon: IconDatabase,
          ink: "text-label-cyan",
        },
        {
          value: "ephemeral",
          word: said.ephemeralName,
          name: said.ephemeral,
          icon: IconFire,
          ink: "text-label-orange",
        },
      ],
    },
    memory: {
      label: said.memory,
      options: [
        {
          value: "memory",
          word: said.withMemoryName,
          name: said.withMemory,
          icon: IconLayers,
          ink: "text-label-blue",
        },
        {
          value: "clean",
          word: said.noMemoryName,
          name: said.noMemory,
          icon: IconLeaf,
          ink: "text-label-green",
        },
      ],
    },
    theme: {
      label: "Theme",
      options: [
        {
          value: "light",
          word: "Light",
          name: "Light",
          icon: IconSun,
          ink: "text-label-yellow",
        },
        {
          value: "dark",
          word: "Dark",
          name: "Dark",
          icon: IconMoon,
          ink: "text-label-purple",
        },
        {
          value: "system",
          word: "System",
          name: "As the system is set",
          icon: IconMonitor,
          ink: "text-label-cyan",
        },
      ],
    },
  };
  const shown = $derived(SETTINGS[setting]);
  // Its owner's answer: opened on `picked`, then whatever was pressed.
  let held = $state<string | null>(null);
  const value = $derived(held ?? picked);
</script>

<div class="p-space-4">
  <SegmentSwitch
    label={shown.label}
    onchange={(next) => {
      held = next;
    }}
    options={shown.options}
    {value}
  />
</div>
