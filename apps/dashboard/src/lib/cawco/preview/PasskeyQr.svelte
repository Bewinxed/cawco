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
  import { faviconUrl } from "@cawco/core/tool-presentation";
  import { passkeyWords } from "@cawco/core/words/browser";
  import { Button } from "#lib/components/ui/button/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { QrCode } from "#lib/components/ui/qr-code/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { IconKey } from "#lib/icons.js";
  import { appear } from "#lib/platform/arrives.js";
  import { sendToHub } from "../hub/socket.svelte";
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
      sendToHub({
        verb: "frames",
        machineId: "",
        payload: { kind: "passkey_advert", serviceData, rssi, capturedAt },
      });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  });

  const site = $derived(frame.rpOrigin ? new URL(frame.rpOrigin) : undefined);
  const title = $derived(
    site ? passkeyWords.title(site.host) : passkeyWords.titleBare
  );
  /** The site's own icon, as the hub serves it. */
  const icon = $derived(site && faviconUrl(site.hostname));
  /** The icon that did not load. */
  let broken = $state<string>();

  const relay = $derived(passkeyStatus(browserKey));
  /** The one machine the line names. */
  const machine = $derived(
    relay?.scanningMachines?.length === 1
      ? relay.scanningMachines[0]
      : undefined
  );
  /** The phone read the code, and the sign-in goes on there. */
  const taken = $derived(relay?.status === "captured");

  /** What to do now: scan, and near which machine; then finish on the phone; or what keeps it from being heard. */
  const line = $derived.by(() => {
    if (!relay || relay.status === "ended") {
      return passkeyWords.scan;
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
      class: "flex w-full max-w-84 flex-col gap-groups",
    })}
    data-slot="passkey-qr-card"
  >
    <QrCode
      label={passkeyWords.qrCode}
      size="lg"
      {taken}
      value={frame.fidoUri}
    />

    <!-- One lead column for the site's icon and the live mark, one edge for the words. -->
    <div class="flex flex-col gap-items">
      <h3
        class="mark-line m-0 flex items-start gap-items type-title wrap-anywhere text-tx"
      >
        <span class="mark-cell w-icon-20">
          {#if icon && icon !== broken}
            <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: onerror is an image-load callback: a site with no icon shows the key -->
            <img
              class="block size-icon-20 rounded-xs"
              alt=""
              onerror={() => {
                broken = icon;
              }}
              src={icon}
            />
          {:else}
            <IconKey class="size-icon-20 text-tx-2" />
          {/if}
        </span>
        <span class="mark-text">{title}</span>
      </h3>
      <p
        class="mark-line m-0 flex items-start gap-items type-body text-tx-2"
        role="status"
      >
        <span class="mark-cell w-icon-20">
          {#if taken}
            <Spinner aria-hidden="true" role="presentation" />
          {/if}
        </span>
        <!-- The machine's name whole on one line: a browser breaks after its
             hyphens, and "Omars-" over "MacBook-Pro" reads as two names. -->
        <span class="mark-text text-pretty"
          >{#if machine && line.endsWith(machine)}{line.slice(
              0,
              -machine.length
            )}<span class="inline-block max-w-full wrap-anywhere"
              >{machine}</span
            >{:else}{line}{/if}</span
        >
      </p>
    </div>

    <Button
      label={passkeyWords.hide}
      onclick={dismiss}
      size="sm"
      variant="neutral"
    />
  </div>
</div>
