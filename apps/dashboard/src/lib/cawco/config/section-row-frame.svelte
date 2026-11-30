<script lang="ts">
  /**
   * A section's rows in their list (RowList) as a settings section draws
   * them: one led by its tile with a badge after its name, one of two lines
   * with its switch and its ⋯ menu, and one whose meta is a folder's path.
   */
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { IconFolder, IconKey, IconServer } from "#lib/icons.js";
  import RowList from "./RowList.svelte";
  import SectionRow from "./SectionRow.svelte";

  let synced = $state(true);
  const actions = [
    { label: "Rename", onselect: () => undefined },
    { label: "Remove", destructive: true, onselect: () => undefined },
  ];
</script>

<div class="w-full max-w-phone rounded-lg bg-bg px-space-4 py-space-3">
  <RowList label="Connections">
    <SectionRow icon={IconServer} name="build-box">
      {#snippet badge()}
        <Badge variant="live"><span>Live</span></Badge>
      {/snippet}
    </SectionRow>
    <SectionRow
      {actions}
      enabled={synced}
      icon={IconKey}
      meta="Used by 3 harnesses on 2 machines"
      name="Anthropic API key"
      ontoggle={(next) => {
        synced = next;
      }}
    />
    <SectionRow
      code
      icon={IconFolder}
      meta="~/code/cockpit/apps/dashboard"
      name="Workspace directory"
      {actions}
    />
  </RowList>
</div>
