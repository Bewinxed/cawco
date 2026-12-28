<script lang="ts">
  /**
   * A passkey QR overlay in the take-over view: a FIDO URI from the
   * browser's page, rendered as a scannable QR for the person's phone.
   * Shows inside the browser well over the stream, auto-dismisses when
   * the take-over ends or the QR expires. Over the QR
   * stands what the browser ask said: the site, the session and project that
   * ask, and why. Under it, where the phone has to be, then to finish on it,
   * or what keeps it from being heard; last, the passkeys on this computer
   * (passkey-here.svelte.ts), where this browser can ask for one. The store
   * lets an expired QR go.
   *
   * Every way to answer is in sight at once: the code gives up its size to
   * the words, down to one a camera reads at arm's length, and stands beside
   * them where the well is short.
   */
  import type { BrowserKey, PasskeyQrFrame } from "@cawco/core/browser";
  import {
    newPasskeyWords,
    passkeyHereWords,
    passkeyWords,
  } from "@cawco/core/words/browser";
  import { commonWords } from "@cawco/core/words/common";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import { QrCode } from "#lib/components/ui/qr-code/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import {
    IconClose,
    IconKey,
    IconLaptop,
    IconPhone,
    IconWindow,
  } from "#lib/icons.js";
  import { appear } from "#lib/platform/arrives.js";
  import { sessionProjectName } from "../home/home-state.svelte";
  import SiteIcon from "../SiteIcon.svelte";
  import { sessionLabel } from "../session-name";
  import { sessionAgentMark } from "../session-status";
  import { passkeyStatus } from "../stores/passkey-relay.svelte";
  import type { HereOffer } from "./passkey-here.svelte";

  let {
    frame,
    browserKey,
    here,
    onclose,
  }: {
    frame: PasskeyQrFrame;
    browserKey: BrowserKey;
    /** The passkeys on this computer; absent where this browser can't ask for one. */
    here?: HereOffer | undefined;
    /** The person closed the card: they won't answer, so the page's request ends. */
    onclose: () => void;
  } = $props();

  const words = $derived(frame.creates ? newPasskeyWords : passkeyWords);
  const hereWords = $derived(
    frame.creates ? passkeyHereWords.create : passkeyHereWords.signIn
  );

  const site = $derived(frame.rpOrigin ? new URL(frame.rpOrigin) : undefined);
  const title = $derived(
    site ? words.title(frame.asked?.site ?? site.host) : words.titleBare
  );
  /** The asking session's harness's live mark. */
  const agent = $derived(
    frame.asked ? sessionAgentMark(frame.asked.instanceId) : undefined
  );
  /** The project the asking session works in. */
  const project = $derived(
    frame.asked ? sessionProjectName(frame.asked.instanceId) : undefined
  );

  const relay = $derived(passkeyStatus(browserKey));
  /** The phone read the code, and it goes on there. */
  const taken = $derived(relay?.status === "captured");

  /** What the code itself can't say: where the phone has to be, what is next, or what to fix. */
  const next = $derived(
    relay && relay.status !== "ended"
      ? words.relay[relay.status](relay.scanningMachines ?? [])
      : null
  );
  /** The row under the code is about a machine, else about the phone: the one that would keep a new passkey, too. */
  const NextIcon = $derived(
    (relay?.status === "scanning" && !frame.creates) ||
      relay?.status === "denied"
      ? IconLaptop
      : IconPhone
  );
</script>

{#snippet fact(words: string)}
  <span class="block type-meta text-pretty wrap-anywhere text-tx-2"
    >{words}</span
  >
{/snippet}

<!-- A card centred in the browser well, over the stream. Every line on it is
     one row: a tile as tall as its two lines, a name, a fact under it. Over the code, what
     a person coming from other work needs: the site, who asks, what for. -->
<div
  class="@container-size absolute inset-0 z-2 flex items-center justify-center bg-veil px-inset pt-inset fold-room-groups"
  data-slot="passkey-qr-overlay"
  transition:appear
>
  <div
    class={elevatedVariants({
      look: "dialog",
      class:
        "flex max-h-full w-full max-w-88 flex-col gap-groups overflow-y-auto fold-room-inset short-room:grid short-room:max-w-136 short-room:grid-cols-auto-fluid short-room:grid-rows-stack-of-three short-narrow-room:grid short-narrow-room:grid-cols-auto-fluid",
    })}
    data-slot="passkey-qr-card"
  >
    <div
      class="flex flex-none flex-col gap-groups short-room:col-start-2 short-narrow-room:col-span-full"
    >
      <div class="flex items-center gap-items">
        <IconTile size="lg">
          <SiteIcon class="size-icon-20" host={site?.hostname} />
        </IconTile>
        <div class="min-w-0 flex-auto">
          <h3 class="m-0 type-title text-pretty wrap-anywhere text-tx">
            {title}
          </h3>
          {#if frame.asked?.site && site}
            {@render fact(site.host)}
          {/if}
        </div>
        <Button
          class="-me-inside self-start"
          aria-label={commonWords.close}
          onclick={onclose}
          size="icon-xs"
          variant="ghost"><IconClose /></Button
        >
      </div>

      {#if frame.asked}
        <!-- Who asks, and under it their words, as wide as the code. -->
        <div class="flex flex-col gap-items" data-slot="asker">
          <div class="flex items-center gap-items">
            <IconTile size="lg">
              <AgentMark
                agent={agent?.agent ?? ""}
                bare
                size="row"
                state={agent?.state ?? "idle"}
              />
            </IconTile>
            <div class="min-w-0 flex-auto">
              <span class="block type-label text-pretty wrap-anywhere text-tx"
                >{sessionLabel(frame.asked.instanceId)}</span
              >
              {@render fact(words.asksFrom(project))}
            </div>
          </div>
          <p class="m-0 type-body text-pretty wrap-anywhere text-tx">
            {frame.asked.reason}
          </p>
        </div>
      {/if}
    </div>

    <QrCode
      class="self-center short-room:col-start-1 short-room:row-span-full short-room:row-start-1 short-room:w-56 short-room:self-start short-narrow-room:w-48"
      label={passkeyWords.qrCode}
      size="lg"
      {taken}
      value={frame.fidoUri}
    />

    {#if next}
      <div
        class="flex flex-none items-center gap-items short-room:col-start-2 short-narrow-room:flex-col short-narrow-room:items-start short-narrow-room:self-center"
        role="status"
      >
        <IconTile size="lg">
          {#if taken}
            <Spinner aria-hidden="true" role="presentation" />
          {:else}
            <NextIcon class="size-icon-20 text-tx-2" />
          {/if}
        </IconTile>
        <div class="min-w-0 flex-auto">
          <span class="block type-label text-pretty wrap-anywhere text-tx"
            >{next.name}</span
          >
          {#if next.fact}
            {@render fact(next.fact)}
          {/if}
        </div>
      </div>
    {/if}

    {#if here}
      {const line = $derived(
        here.failure ??
          (here.step === "adding" ? passkeyHereWords.adding : undefined)
      )}
      <div
        class="flex flex-none flex-col short-room:col-start-2 short-narrow-room:col-span-full"
        data-slot="passkey-here"
      >
        <Button
          icon={here.step === "asking" ? IconWindow : IconKey}
          label={here.step === "asking" ? hereWords.show : hereWords.use}
          onclick={here.press}
        />
        {#if line}
          <Unfold
            ><p
              class="m-0 pt-items text-center type-meta text-pretty wrap-anywhere text-tx-2 data-failed:text-danger"
              data-failed={here.failure ? "" : undefined}
              role={here.failure ? "alert" : "status"}
            >
              {line}
            </p></Unfold
          >
        {/if}
      </div>
    {/if}
  </div>
</div>
