<script lang="ts" module>
  import { spawnWords } from "@cawco/core/words/spawn";
  import { IconLayers as Layers, IconLeaf as Leaf } from "#lib/icons.js";
  import type { ChoiceOption } from "./ChoiceRows.svelte";

  /** Its two options, which the session options' popover (OptionsChip) lists too. */
  export const CONTEXT: ChoiceOption<boolean>[] = [
    {
      value: false,
      name: spawnWords.context.full,
      desc: spawnWords.context.fullDesc,
      icon: Layers,
      hue: "var(--color-label-cyan)",
    },
    {
      value: true,
      name: spawnWords.context.clean,
      desc: spawnWords.context.cleanDesc,
      icon: Leaf,
      hue: "var(--color-label-yellow)",
    },
  ];
</script>

<script lang="ts">
  /**
   * The session's context as a composer chip, beside Lifetime and in its
   * pattern: its instruction files, memory, skills and hooks as every
   * session has them, or clean, with none of them (core
   * `SpawnPayload.clean`), so a run can be compared with and without them.
   * Off by default.
   */
  import ChoiceChip from "./ChoiceChip.svelte";

  let {
    clean,
    onclean,
    open,
    onchange,
  }: {
    clean: boolean;
    onclean: (clean: boolean) => void;
    open: boolean;
    onchange: (open: boolean) => void;
  } = $props();
</script>

<ChoiceChip
  id="session-context"
  label={spawnWords.context.chip}
  {onchange}
  onpick={onclean}
  {open}
  options={CONTEXT}
  value={clean}
/>
