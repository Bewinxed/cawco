<script lang="ts">
  /**
   * ToolChips as a session's details draw them (workspace/SessionDetails):
   * compact, each chip its mark and its whole words, the effort's picker and
   * the mode's opening on their own popover. The mock holds the level and
   * the mode a press sets.
   */
  import type { EffortLevel } from "@cawco/core/harness/kinds";
  import type { PermissionMode } from "@cawco/core/harness/modes";
  import ToolChips from "./ToolChips.svelte";

  let {
    effort: startEffort = "high",
    permission: startPermission = "acceptEdits",
    readonly = false,
  }: {
    effort?: EffortLevel | null;
    permission?: PermissionMode | null;
    readonly?: boolean;
  } = $props();

  let effort = $state<EffortLevel | null>(null);
  let permission = $state<PermissionMode | null>(null);
  $effect.pre(() => {
    effort = startEffort;
    permission = startPermission;
  });
</script>

<div class="flex items-center gap-items p-inset" data-slot="details-chips">
  <ToolChips
    closeOnCommit
    id="details"
    {readonly}
    size="compact"
    tools={{
      effort,
      efforts: ["low", "medium", "high", "xhigh", "max"],
      harness: "claude",
      modes: [
        { value: "default", disabled: false },
        { value: "acceptEdits", disabled: false },
        { value: "plan", disabled: false },
        { value: "fullSend", disabled: false },
      ],
      oneffort: (level) => {
        effort = level;
      },
      onpermission: (mode) => {
        permission = mode;
      },
      permission,
    }}
  />
</div>
