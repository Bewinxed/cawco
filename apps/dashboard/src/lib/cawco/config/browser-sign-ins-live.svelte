<script lang="ts">
  /**
   * Settings › Browsers as the app draws it, on the Configure store its
   * layout gives it, holding the sign-ins a story names (its states file's).
   */
  import type { KeptSignIn } from "@cawco/core/browser";
  import { detach } from "@cawco/core/detach";
  import BrowsersPage from "../../../routes/(app)/config/browsers/+page.svelte";
  import { holdSignIns } from "./browser-sign-ins-fixtures";
  import { ConfigStore, provideConfig } from "./store.svelte";

  let { signIns }: { signIns: KeptSignIn[] } = $props();

  provideConfig(new ConfigStore());
  $effect(() => {
    detach(holdSignIns(signIns), "the story's sign-ins");
  });
</script>

<div class="flex h-dvh flex-col ground-here">
  <BrowsersPage />
</div>
