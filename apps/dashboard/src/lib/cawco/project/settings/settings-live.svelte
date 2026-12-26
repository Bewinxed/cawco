<script lang="ts">
  /**
   * The Settings view's page (settings-page-live.svelte) in the app's shell
   * as it ships, with its rail: the screen as the person meets it.
   */
  import type { ComponentProps } from "svelte";
  import Shell from "#lib/cawco/Shell.svelte";
  import SettingsPageLive from "./settings-page-live.svelte";

  let props: ComponentProps<typeof SettingsPageLive> = $props();
</script>

<!-- The frame is the window: the shell fills it, as it fills the page. -->
<div class="flex h-dvh w-dvw min-w-0">
  <Shell>
    <SettingsPageLive {...props} />
  </Shell>
</div>
