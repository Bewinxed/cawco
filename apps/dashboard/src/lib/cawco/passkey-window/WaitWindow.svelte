<script lang="ts">
  /**
   * The window once it stands on the site's own address, while the password
   * manager or the system asks: drawn over the site's page, none of which
   * runs or shows (apps/chrome-extension cover).
   */
  import {
    passkeyWords,
    passkeyHereWords as words,
  } from "@cawco/core/words/browser";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import WindowFrame from "./WindowFrame.svelte";

  let {
    site,
  }: {
    /** The site being signed in to. */
    site: string;
  } = $props();
</script>

<WindowFrame title={passkeyWords.title(site)}>
  <p
    class="m-0 flex items-center mark-inside type-body text-tx-2"
    role="status"
  >
    <Spinner aria-hidden="true" role="presentation" />
    {words.waiting}
  </p>
</WindowFrame>
