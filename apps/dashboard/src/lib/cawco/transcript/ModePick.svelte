<script lang="ts">
  /**
   * The session's own permission picker, asked where the person acted when
   * the session must start again to do what they asked (a send that wakes
   * it, a rewind) and it has no mode it can start on: its row records none
   * and none was ever chosen for its harness on its machine, or the one it
   * names is one its machine doesn't take (core `ModeAsk`). The rows are the
   * ones the session's details card
   * offers (ToolChips' permission chip: PermissionSection in an NsPopover),
   * for its harness on its machine, those the machine doesn't take disabled
   * with why. The pick goes to `onpick`, which starts the session again on
   * it (`relaunchSession`) and then does what was asked.
   *
   * It hangs from `anchor`, the control the person pressed (the row's
   * Choose a mode, its Send edited message), which takes the focus back as
   * it closes.
   */
  import type { HarnessKind } from "@cawco/core/harness/kinds";
  import { modeRefusal } from "@cawco/core/harness/mode-refusal";
  import type { PermissionMode } from "@cawco/core/harness/modes";

  import { permissionModesFor } from "../permission-modes";
  import NsPopover from "../spawn/NsPopover.svelte";
  import PermissionSection from "../spawn/PermissionSection.svelte";
  import { boardStore } from "../stores/board.svelte";

  let {
    id,
    open,
    onchange,
    machineId,
    harness,
    onpick,
    anchor,
  }: {
    id: string;
    open: boolean;
    onchange: (open: boolean) => void;
    machineId: string;
    harness: HarnessKind;
    /** A mode picked: start the session again on it, then go on. */
    onpick: (mode: PermissionMode) => unknown;
    /** The control it hangs from, which the focus goes back to. */
    anchor: HTMLElement | null;
  } = $props();

  const machine = $derived(
    boardStore.machines.find((row) => row.machineId === machineId)
  );
  const report = $derived(
    machine?.harnesses?.find((row) => row.harness === harness)
  );
  const modes = $derived(
    permissionModesFor(harness).map((mode) => {
      const refused = modeRefusal(
        machine?.hostname ?? machineId,
        harness,
        mode.value,
        report?.capabilities.permissionModes
      );
      return {
        value: mode.value,
        disabled: refused !== undefined,
        reason: refused,
      };
    })
  );
</script>

<NsPopover
  align="start"
  aria-label="Permission mode"
  {anchor}
  {id}
  label="Choose a permission mode"
  {onchange}
  onclosefocus={() => {
    anchor?.focus({ preventScroll: true });
    return anchor !== null;
  }}
  {open}
  width={340}
>
  <PermissionSection
    embedded
    {harness}
    {modes}
    onchange={onpick}
    restarts
    value={null}
  />
</NsPopover>
