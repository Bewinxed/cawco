<script lang="ts">
  /** The connected CawCo in the icon's popup (dashboard passkey-window/IconWindow). */
  import IconWindow from "@cawco/dashboard/passkey-window/IconWindow.svelte";
  import "@cawco/dashboard/passkey-window/window.css";
  import { disconnect } from "../../lib/connected";

  let { connected }: { connected: string[] } = $props();

  let address = $derived<string | undefined>(connected[0]);
</script>

<div class="w-88">
  <IconWindow
    address={address && new URL(address).host}
    ondisconnect={async () => {
      await disconnect();
      address = undefined;
    }}
  />
</div>
