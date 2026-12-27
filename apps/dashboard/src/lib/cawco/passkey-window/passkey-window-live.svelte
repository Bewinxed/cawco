<script lang="ts">
  /** The extension's windows one at a time, as the browser opens them. */
  import AskWindow from "./AskWindow.svelte";
  import IconWindow from "./IconWindow.svelte";
  import WaitWindow from "./WaitWindow.svelte";

  let {
    shows,
    address,
  }: {
    shows: "connect" | "sign-in" | "waiting" | "icon";
    address?: string;
  } = $props();

  const SITE = "github.com";
  /** The windows of a real run go on to the next by the extension's own hand. */
  const pressed = () => {
    /* Nothing to go on to in a story. */
  };
</script>

<!-- The window as the browser opens it (apps/chrome-extension): larger once the browser may ask in it. -->
<div
  class={[
    "max-w-full ground-here",
    shows === "waiting" ? "h-100 w-120" : "h-64 w-110",
  ]}
>
  {#if shows === "waiting"}
    <WaitWindow site={SITE} />
  {:else if shows === "icon"}
    <IconWindow {address} ondisconnect={pressed} />
  {:else}
    <AskWindow
      address={address ?? ""}
      asker="Set up the booking calendar"
      first={shows === "connect"}
      onno={pressed}
      onyes={pressed}
      site={SITE}
    />
  {/if}
</div>
