<script lang="ts">
  /**
   * The window once it stands on the site's own address, while the password
   * manager or the system asks: drawn over the site's page, none of which
   * runs or shows (apps/chrome-extension cover).
   */
  import {
    newPasskeyWords,
    passkeyHereWords,
    passkeyWords,
  } from "@cawco/core/words/browser";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import WindowFrame from "./WindowFrame.svelte";

  let {
    creates,
    site,
  }: {
    /** The site asks for a new passkey. */
    creates: boolean;
    /** The site that asks. */
    site: string;
  } = $props();
</script>

<WindowFrame title={(creates ? newPasskeyWords : passkeyWords).title(site)}>
  <p
    class="m-0 flex items-center mark-inside type-body text-tx-2"
    role="status"
  >
    <Spinner aria-hidden="true" role="presentation" />
    {(creates ? passkeyHereWords.create : passkeyHereWords.signIn).waiting}
  </p>
</WindowFrame>
