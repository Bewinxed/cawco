<script lang="ts">
  /**
   * The Settings view's page (settings-page-live.svelte) at the width and
   * place it has in the app, with the rail's room beside it empty: for a
   * state judged by what the view itself says and does.
   */
  import type { ComponentProps } from "svelte";
  import SettingsPageLive from "./settings-page-live.svelte";

  let props: ComponentProps<typeof SettingsPageLive> = $props();
</script>

<div class="ms-rail flex h-dvh min-w-0 max-phone:ms-0">
  <SettingsPageLive {...props} />
</div>
