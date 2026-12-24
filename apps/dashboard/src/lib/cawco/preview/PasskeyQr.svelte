<script lang="ts">
  /**
   * A passkey QR overlay in the take-over view: a FIDO URI from the
   * browser's page, rendered as a scannable QR for the person's phone.
   * Shows inside the browser well over the stream, auto-dismisses when
   * the take-over ends or the QR expires. The QR is also posted to the page's
   * window, where the CawCo Chrome extension's content script (if installed)
   * hears it and scans for the phone's advert; the advert comes back the same
   * way and goes to the hub over this page's own socket. Under the QR, a line
   * says which machine to keep the phone near, then to finish on the phone, or
   * what keeps the phone from being heard. The store lets an expired QR go.
   */
  import type { BrowserKey, PasskeyQrFrame } from "@cawco/core/browser";
  import { isRecord } from "@cawco/core/is-record";
  import { passkeyWords } from "@cawco/core/words/browser";
  import { Button } from "#lib/components/ui/button/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { QrCode } from "#lib/components/ui/qr-code/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { appear } from "#lib/platform/arrives.js";
  import { sendIfOpen } from "../hub/socket.svelte";
  import { dismissPasskeyQr } from "../stores/passkey-qr.svelte";
  import { passkeyStatus } from "../stores/passkey-relay.svelte";

  let {
    frame,
    browserKey,
  }: {
    frame: PasskeyQrFrame;
    browserKey: BrowserKey;
  } = $props();

  /** The QR goes to the CawCo Chrome extension's content script, if one listens on this page. */
  $effect(() => {
    window.postMessage(
      {
        type: "cawco:passkey_qr",
        fidoUri: frame.fidoUri,
        rpOrigin: frame.rpOrigin,
        raisedAt: frame.raisedAt,
        browserKey,
      },
      window.location.origin
    );
  });

  /** An advert the extension captured goes to the hub over this page's own socket. */
  $effect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== window || event.origin !== window.location.origin) {
        return;
      }
      const data: unknown = event.data;
      if (!isRecord(data) || data.type !== "cawco:passkey_advert") {
        return;
      }
      const { serviceData, rssi, capturedAt } = data;
      if (
        typeof serviceData !== "string" ||
        typeof rssi !== "number" ||
        typeof capturedAt !== "number"
      ) {
        return;
      }
      sendIfOpen({
        verb: "frames",
        machineId: "",
        payload: { kind: "passkey_advert", serviceData, rssi, capturedAt },
      });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  });

  const title = $derived(
    frame.rpOrigin
      ? passkeyWords.title(frame.rpOrigin.replace(/^https?:\/\//u, ""))
      : passkeyWords.titleBare
  );

  const relay = $derived(passkeyStatus(browserKey));
  /** The phone is listened for, or is being met. */
  const live = $derived(
    relay?.status === "scanning" || relay?.status === "captured"
  );

  /** How the hub's relay of the phone's Bluetooth advert is going, in words. */
  const relayLine = $derived.by(() => {
    if (!relay || relay.status === "ended") {
      return null;
    }
    const machines = relay.scanningMachines ?? [];
    if (relay.status === "scanning") {
      return passkeyWords.relay.scanning(machines);
    }
    return relay.status === "denied"
      ? passkeyWords.relay.denied(machines[0] ?? "")
      : passkeyWords.relay[relay.status];
  });

  function dismiss() {
    dismissPasskeyQr(browserKey);
  }
</script>

<!-- A card centred in the browser well, over the stream. -->
<div
  class="absolute inset-0 z-2 grid place-items-center bg-veil p-inset"
  data-slot="passkey-qr-overlay"
  transition:appear
>
  <div
    class={elevatedVariants({
      look: "panel",
      class: "flex w-full max-w-90 flex-col items-center gap-groups",
    })}
    data-slot="passkey-qr-card"
  >
    <div class="flex flex-col gap-inside text-center">
      <h3 class="m-0 type-title text-balance wrap-anywhere text-tx">
        {title}
      </h3>
      <p class="m-0 type-body text-tx-2">{passkeyWords.scan}</p>
    </div>

    <QrCode label={passkeyWords.qrCode} size="lg" value={frame.fidoUri} />

    {#if relayLine}
      <p
        class="mark-line m-0 flex items-start gap-items type-body text-tx"
        role="status"
      >
        {#if live}
          <span class="mark-cell"
            ><Spinner aria-hidden="true" role="presentation" /></span
          >
        {/if}
        <span class="mark-text text-center text-balance">{relayLine}</span>
      </p>
    {/if}

    <Button
      label={passkeyWords.hide}
      onclick={dismiss}
      size="sm"
      variant="neutral"
    />
  </div>
</div>
