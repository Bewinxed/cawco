<script lang="ts">
  import { detach } from "@cawco/core/detach";
  /**
   * What a browser the hub does not know sees, in place of the app, while
   * the hub requires paired devices (hub-auth.svelte.ts). In the shape of
   * the empty fleet (MachinesEmpty): Caw at 80px over a title and one line,
   * then the code, set large in a well, for the person to match on a paired
   * device (RFC 8628 §5.4: the code on both screens is what
   * tells this browser's ask apart from anyone else's).
   *
   * It asks for a code as it opens, unless this tab already holds one still
   * valid (a reload): that code is shown again and polled, never replaced
   * (hub-auth.svelte.ts `resumePairing`). Approved, the page reloads as this
   * device; denied or expired, it says so, through a reload too, and offers
   * to start again.
   *
   * Opened by a one-time link (`cawco open`, cli open.ts, and the
   * installer's), it hands the hub the link instead and the app opens; a link
   * used or lapsed says so. On `localhost` that command is the first way in it
   * names, since whoever reads it there is most likely at the computer CawCo
   * is on, in a browser that lost its cookie or never had one: no other
   * device is needed. Anywhere else it is the way out with no paired device
   * left.
   */
  import { onMount } from "svelte";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { crossIn, crossOut } from "#lib/platform/arrives.js";
  import { page } from "$app/state";
  import MonoWell from "./connect/MonoWell.svelte";
  import ErrorText from "./ErrorText.svelte";
  import Caw from "./home/Caw.svelte";
  import { clock } from "./home/home-state.svelte";
  import {
    enterByLink,
    hubAuth,
    resumePairing,
    startPairing,
    takeWayIn,
  } from "./hub-auth.svelte";

  const primary = claimPrimary();

  /** Caw's side, as on the empty fleet. */
  const CAW_SIZE = 80;

  onMount(() => {
    const token = takeWayIn();
    if (token !== null) {
      detach(enterByLink(token), "enterByLink");
      return;
    }
    if (hubAuth.pairing.kind === "idle" && !resumePairing()) {
      detach(startPairing(), "startPairing");
    }
  });

  const stage = $derived(hubAuth.pairing);
  /** This computer's own address, on the hub's computer and any that carries it (agent hub-loopback.ts). */
  const local = $derived(page.url.hostname === "localhost");
  /** Rounded where it is said: the clock ticks every 15 s, so what it reads can be that far behind. */
  const left = $derived(
    stage.kind === "waiting" ? Math.max(0, stage.expiresAt - clock.now) : 0
  );
</script>

{#snippet noneLeft()}
  <p class="m-0 max-w-104 type-meta text-center text-pretty text-tx-2">
    No paired device left? Run <code class="type-code text-tx">cawco open</code>
    on the computer CawCo is on, and approve this one there.
  </p>
{/snippet}

{#snippet openHere()}
  <p class="m-0 max-w-104 type-body text-center text-pretty text-tx-2">
    On the computer CawCo is on, run this in a terminal:
  </p>
  <div class="w-full max-w-xs">
    <MonoWell
      copy="cawco open"
      copyLabel="Copy cawco open"
      label="The command that opens CawCo"
      lines={["cawco open"]}
    />
  </div>
{/snippet}

<main
  data-slot="pairing"
  class="flex min-h-dvh flex-col items-center justify-center gap-groups ground-here p-inset"
>
  <div data-slot="caw-80" class="grid min-h-20 place-items-center">
    <Caw next={["ready", "idle"]} size={CAW_SIZE} status="idle" />
  </div>
  <div data-slot="body" class="relative w-full max-w-136">
    {#key stage.kind}
      <div
        data-slot="words"
        class="flex flex-col items-center gap-groups"
        in:crossIn
        out:crossOut
      >
        {#if stage.kind === "waiting"}
          <h1
            data-slot="title"
            class="m-0 type-title text-center text-balance text-tx"
          >
            Pair this browser
          </h1>
          {#if local}
            {@render openHere()}
          {/if}
          <p class="m-0 max-w-104 type-body text-center text-pretty text-tx-2">
            {local ? "Or approve this code" : "Approve this code"} on a paired device,
            in Needs you or Configure › Devices.
          </p>
          <p
            class={wellVariants({
              look: "code",
              class: "num type-kpi font-mono select-all",
            })}
            data-num
            data-slot="code"
          >
            <span class="sr-only">Pairing code </span>{stage.userCode}
          </p>
          <p
            data-num
            data-slot="meta"
            class="num mark-line m-0 flex items-start justify-center gap-items type-meta text-center text-pretty text-tx-2"
          >
            <span class="mark-cell"><LiveDot /></span><span
              >Waiting for approval… The code expires {left < 60_000
                ? "in under a minute"
                : `in ${Math.round(left / 60_000)} min`}.</span
            >
          </p>
          {#if !local}
            {@render noneLeft()}
          {/if}
        {:else if stage.kind === "spent"}
          <h1
            data-slot="title"
            class="m-0 type-title text-center text-balance text-tx"
          >
            That link was used or has expired
          </h1>
          <p class="m-0 max-w-104 type-body text-center text-pretty text-tx-2">
            Each one lets in one browser. If it wasn't yours that used it, look
            in Configure › Devices and remove it.
          </p>
          {@render openHere()}
          <Button onclick={startPairing} variant="neutral"
            >Pair with a code</Button
          >
        {:else if stage.kind === "denied"}
          <h1
            data-slot="title"
            class="m-0 type-title text-center text-balance text-tx"
          >
            Pairing was denied
          </h1>
          <p class="m-0 max-w-104 type-body text-center text-pretty text-tx-2">
            A paired device denied this browser. If that was a mistake, start
            again and approve the new code.
          </p>
          <Button {primary} onclick={startPairing}>Start pairing</Button>
        {:else if stage.kind === "expired"}
          <h1
            data-slot="title"
            class="m-0 type-title text-center text-balance text-tx"
          >
            The code expired
          </h1>
          <p class="m-0 max-w-104 type-body text-center text-pretty text-tx-2">
            Nobody approved it within 10 minutes. Start again for a new code.
          </p>
          <Button {primary} onclick={startPairing}>Start pairing</Button>
          {#if !local}
            {@render noneLeft()}
          {/if}
        {:else if stage.kind === "failed"}
          <h1
            data-slot="title"
            class="m-0 type-title text-center text-balance text-tx"
          >
            Pairing didn't start
          </h1>
          <ErrorText
            message={stage.message}
            title="The hub refused to start pairing"
          />
          <Button {primary} onclick={startPairing}>Start pairing</Button>
        {:else}
          <h1
            data-slot="title"
            class="m-0 type-title text-center text-balance text-tx"
          >
            Pair this browser
          </h1>
          <p
            aria-live="polite"
            class="mark-line m-0 flex max-w-104 items-start justify-center gap-items type-body text-center text-pretty text-tx-2"
          >
            <span class="mark-cell"><LiveDot /></span><span
              >{stage.kind === "entering"
                ? "Letting this browser in…"
                : "Asking the hub for a code…"}</span
            >
          </p>
        {/if}
      </div>
    {/key}
  </div>
</main>
