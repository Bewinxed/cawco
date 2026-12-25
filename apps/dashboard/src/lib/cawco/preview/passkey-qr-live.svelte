<script lang="ts">
  /**
   * The passkey card as a person meets it, played from the start at each
   * press of Play again, and scanned at a press of Phone scans it.
   */
  import type { PasskeyQrFrame } from "@cawco/core/browser";
  import { takePasskeyStatus } from "../stores/passkey-relay.svelte";
  import PasskeyQr from "./PasskeyQr.svelte";

  let {
    again = 0,
    scanned = false,
    frame,
  }: {
    /** Counts the presses of Play again. */
    again?: number;
    /** Whether the phone read the code. */
    scanned?: boolean;
    frame: PasskeyQrFrame;
  } = $props();

  $effect(() => {
    takePasskeyStatus(
      scanned
        ? { kind: "passkey_status", key: frame.key, status: "captured" }
        : {
            kind: "passkey_status",
            key: frame.key,
            status: "scanning",
            scanningMachines: ["Omars-MacBook-Pro"],
          }
    );
  });
</script>

{#key again}
  <PasskeyQr browserKey={frame.key} {frame} />
{/key}
