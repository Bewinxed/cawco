<script lang="ts">
  /**
   * The fleet's machines as a pick, each by its OS mark and its name, one
   * that is offline saying so: where a folder goes (Add folder, and a
   * place's Move and Copy elsewhere), or with `multiple` the machines a
   * routine's command runs on.
   */
  import { settingsViewWords as words } from "@cawco/core/words/settings-view";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { machineIcon } from "#lib/components/ui/machine-row/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import type { FleetMachine } from "./records";

  let {
    machines,
    value,
    labelledby,
    multiple = false,
    disabled = false,
    onpick,
  }: {
    machines: FleetMachine[];
    /** The machines picked, by id: one at most without `multiple`. */
    value: readonly string[];
    /** The id of the field's label. */
    labelledby: string;
    /** Several may be picked at once. */
    multiple?: boolean;
    disabled?: boolean;
    onpick: (machineIds: string[]) => void;
  } = $props();
</script>

<OptionGroup
  aria-labelledby={labelledby}
  bind:value={() => [...value], onpick}
  {disabled}
  {multiple}
>
  {#each machines as machine (machine.id)}
    {const Glyph = $derived(machineIcon(machine.os))}
    <OptionGroupItem value={machine.id}>
      <span class="mark-line flex min-w-0 items-center gap-x-items">
        <Glyph aria-hidden="true" class="size-icon-16 flex-none" />
        <span>{machine.name}</span>
        {#if !machine.online}
          <Badge data-box variant="attn"><span>{words.places.away}</span></Badge
          >
        {/if}
      </span>
    </OptionGroupItem>
  {/each}
</OptionGroup>
