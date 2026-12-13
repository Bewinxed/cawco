<script lang="ts" module>
  import { spawnWords } from "@cawco/core/words/spawn";
  import { IconDatabase as Database, IconFire as Fire } from "#lib/icons.js";
  import type { ChoiceOption } from "./ChoiceRows.svelte";

  /** Its two options, which the session options' popover (OptionsChip) lists too. */
  export const LIFETIME: ChoiceOption<boolean>[] = [
    {
      value: false,
      name: spawnWords.lifetime.persistent,
      desc: spawnWords.lifetime.persistentDesc,
      icon: Database,
      hue: "var(--color-label-cyan)",
    },
    {
      value: true,
      name: spawnWords.lifetime.ephemeral,
      desc: spawnWords.lifetime.ephemeralDesc,
      icon: Fire,
      hue: "var(--color-label-orange)",
    },
  ];
</script>

<script lang="ts">
  /**
   * Session lifetime as a composer chip. Choosing between keeping a session
   * and letting it end with its task is a decision worth a look at both
   * options, so the chip opens them rather than flipping on a click.
   */
  import ChoiceChip from "./ChoiceChip.svelte";

  let {
    ephemeral,
    onlifetime,
    open,
    onchange,
  }: {
    ephemeral: boolean;
    onlifetime: (ephemeral: boolean) => void;
    open: boolean;
    onchange: (open: boolean) => void;
  } = $props();
</script>

<ChoiceChip
  id="session-lifetime"
  label={spawnWords.lifetime.chip}
  {onchange}
  onpick={onlifetime}
  {open}
  options={LIFETIME}
  value={ephemeral}
/>
