<script lang="ts">
  import type { ConnectAnswer } from "@cawco/core/frames";
  import { unhandled } from "@cawco/core/unhandled";
  import { askWords } from "@cawco/core/words/asks";
  import { configureWords } from "@cawco/core/words/configure";
  /**
   * A connect ask (hub connect-asks.ts) as a card in the conversation, at the
   * point the agent asked it, that becomes the record of it where it stands
   * (Cofounder's card in the conversation; Tines's two marks at its head).
   * The composer stays free: an ask never grows it.
   *
   * It is the house's ask in the page (DESIGN.md, Asking in the page:
   * hairline, `radius-md`, the raised shadow, 12px in), hung at the text
   * column as the tool rows are: who connects to what (Caw&Co, the
   * transfer glyph, the service's mark), what the sign-in reads and can't
   * do (the access the agent asked for, or a reconnect's held one), the
   * whole sign-in address, who keeps it and for how long, then Connect at
   * the start and a worded Not now at the end. Words for the agent go in
   * the composer, so there is no Other line.
   *
   * Connect is the hub's sign-in (connect-sign-ins): the card waits in
   * place while the provider's page is open, its button Sign in again (a
   * fresh sign-in in a new tab), a sign-in that did not come
   * back takes the card's centre in the error formula with Try again and
   * Show details, and while the session's machine is offline both wait.
   * The hub's landing answers the call: Connect holds "Connected as …" for
   * a beat, then the card becomes the record (ConnectRow), the row's box
   * tweening to the record's height as one gives way to the other. Not now
   * answers the call too, and the record says so.
   *
   * The row is the call's (rows.ts): `message` is null while the card
   * stands at the tail ahead of the call's message, and a call with no ask
   * behind it (the hub that held it restarted) is the plain tool row it is.
   */
  import { accessLabel } from "@cawco/core/words/connect-lines";
  import { shellWords } from "@cawco/core/words/shell";
  import { untrack } from "svelte";
  import ProviderLogo, {
    type MarkedProvider,
  } from "#lib/components/features/ProviderLogo.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import {
    above,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";
  import { IconKey, IconRefresh, IconTick, IconTransfer } from "#lib/icons.js";
  import {
    crossIn,
    crossOut,
    dur,
  } from "#lib/platform/motion/curves.svelte.js";
  import { unfold } from "#lib/platform/motion/fold.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import CawFace from "../home/CawFace.svelte";
  import { hubSeam } from "../hub-live";
  import { reviewCalls } from "../review-calls.svelte";
  import { boardStore, isStale } from "../stores/board.svelte";
  import { submitCommand } from "../stores/commands.svelte";
  import { commandRecord } from "../stores/ledger.svelte";
  import { mcpServersStore } from "../stores/mcp-servers.svelte";
  import {
    type PendingPermission,
    sessionsStore,
  } from "../stores/sessions.svelte";
  import type { Message } from "../types";
  import ConnectAddress from "./ConnectAddress.svelte";
  import ConnectRow from "./ConnectRow.svelte";
  import { type ConnectFault, connectSignIns } from "./connect-sign-ins.svelte";
  import ToolGroup from "./ToolGroup.svelte";

  let {
    instanceId,
    message,
    answer,
    asker,
  }: {
    /** The session the ask is parked on. */
    instanceId: string;
    /** The `connect_ask` call; null while its card stands ahead of it. */
    message: Message | null;
    /** The call's answer, read back: the record. */
    answer: ConnectAnswer | null;
    /** Who asks, as the conversation names its agent. */
    asker: string;
  } = $props();

  /**
   * The ask parked for this call: one connect ask a session at a time. A
   * call already answered parks none: the session's next ask is the next
   * call's (a harness that names no call, OpenCode, parks it unnamed).
   */
  const ask = $derived(
    answer
      ? null
      : ((sessionsStore.session(instanceId)?.pending ?? []).find(
          (request) =>
            request.connectAsk &&
            (!(request.toolUseId && message?.toolCallId) ||
              request.toolUseId === message.toolCallId)
        ) ?? null)
  );
  /**
   * The ask as last parked: it leaves the hub's ledger a moment before the
   * call's answer lands, and the card stands until then.
   */
  let held = $state<PendingPermission | null>(null);
  $effect.pre(() => {
    if (ask) {
      held = ask;
    }
  });
  const signIn = $derived(connectSignIns.of(held?.requestId ?? ""));
  /**
   * The hub signed in from this card, by whichever of its two words reached
   * this tab first: the server read signed in (the fleet's MCP list), or the
   * call answered connected (the transcript). Each comes by its own road, and
   * waiting on the first alone lost the beat whenever the answer won.
   */
  const done = $derived(
    signIn.stage === "done" ||
      (signIn.stage === "waiting" && answer?.outcome === "connected")
  );
  /** The sign-in still out: Connect pressed, no word from the hub yet. */
  const signingIn = $derived(signIn.stage === "waiting" && !done);
  /** The hub signed in from this card: its beat holds before the record. */
  const landing = $derived(!!(answer && held && done));
  /** The card that stands now, if any: the record takes its place after. */
  const card = $derived(ask ?? (landing || (message && !answer) ? held : null));
  const connect = $derived(card?.connectAsk ?? null);

  // The beat, then the record; an answer from anywhere else forgets the
  // sign-in this tab kept for it at once.
  $effect(() => {
    const id = held?.requestId;
    if (!(answer && id)) {
      return;
    }
    if (!landing) {
      untrack(() => connectSignIns.forget(id));
      return;
    }
    // Landed by the call's answer: the sign-in is done here too.
    if (signIn.stage === "waiting") {
      untrack(() => connectSignIns.landed(id));
    }
    const hold = setTimeout(
      () => connectSignIns.forget(id),
      dur("--duration-loop")
    );
    return () => clearTimeout(hold);
  });

  /** The server as the fleet reads it now: signed in, and as whom. */
  const server = $derived(
    connect
      ? ((mcpServersStore.fleetMcp ?? []).find(
          (one) => one.name === connect.server
        ) ?? null)
      : null
  );
  // The hub's word that it signed in, while this card waited on it.
  $effect(() => {
    const id = card?.requestId;
    if (
      id &&
      signIn.stage === "waiting" &&
      server?.auth?.state === "signed-in"
    ) {
      untrack(() => connectSignIns.landed(id));
    }
  });

  const hub = hubSeam();
  const row = $derived(boardStore.instanceIndex.byId.get(instanceId));
  /** The session's machine is offline (a stand-in's word, else its row's). */
  const offline = $derived(hub.machineOffline ?? (row ? isStale(row) : false));
  /** An answer can reach the daemon that asked: the hub is live, and its machine. */
  const reachable = $derived(hub.state === "connected" && !offline);

  /** Not now, as the command it went out as. */
  let declined = $state<string | null>(null);
  const declineRecord = $derived(declined ? commandRecord(declined) : null);
  /** What the hub refused Not now with. */
  const declineRefused = $derived(
    declineRecord?.stage === "failed"
      ? [askWords.cantSendAnswer, declineRecord.reason]
          .filter(Boolean)
          .join(" ")
      : null
  );
  const declining = $derived(declined !== null && declineRefused === null);

  /** The hub is asked to start a sign-in: the press's own work. */
  let starting = $state(false);

  /**
   * Connect, or while a sign-in is under way Sign in again: a fresh one in
   * a new tab, whose start replaces the one under way at the hub.
   */
  async function pressConnect(): Promise<void> {
    if (!(card && connect && reachable) || declining || done) {
      return;
    }
    starting = true;
    try {
      await connectSignIns.connect(
        card.requestId,
        connect.server,
        connect.access
      );
    } finally {
      starting = false;
    }
  }

  function notNow(): void {
    if (!(card && reachable) || declining || done) {
      return;
    }
    connectSignIns.forget(card.requestId);
    declined = submitCommand(
      instanceId,
      sessionsStore.session(instanceId)?.machineId ?? "",
      {
        kind: "permission.answer",
        intent: {
          requestId: card.requestId,
          result: { behavior: "deny", message: "" },
        },
      }
    );
  }

  /** What a sign-in that did not come back says: what happened, then what is safe and the way on. */
  function faultWords(
    fault: ConnectFault,
    name: string
  ): { happened: string; next: string; details: string | null } {
    switch (fault.kind) {
      case "expired":
        return {
          happened: askWords.connectPageExpired(name),
          next: askWords.connectFailedNext(asker),
          details: null,
        };
      case "refused":
        return {
          happened: askWords.connectRefused(name),
          next: askWords.connectRefusedNext(asker),
          details: fault.reason,
        };
      default:
        unhandled("fault", fault);
    }
  }
  const failed = $derived(
    connect && signIn.stage === "failed" && signIn.fault
      ? faultWords(signIn.fault, connect.server)
      : null
  );
  let detailsShown = $state(false);
  const detailsId = $props.id();

  /** What the sign-in reads and can't do: the access asked, or held from before. */
  const reach = $derived.by(() => {
    if (!connect?.access) {
      return null;
    }
    if (connect.again) {
      return askWords.asBefore(accessLabel(connect.access));
    }
    return connect.access === "read" ? askWords.readReach : askWords.writeReach;
  });

  /**
   * The service's own mark (ProviderLogo, which inks a one-colour mark from
   * the theme so it reads in both schemes), by the provider its server's
   * name holds; else the key glyph.
   */
  const SERVICES: readonly MarkedProvider[] = [
    "figma",
    "github",
    "gmail",
    "drive",
    "linear",
    "slack",
  ];
  const service = $derived(
    SERVICES.find((name) => connect?.server.toLowerCase().includes(name)) ??
      null
  );

  const connectLabel = $derived.by(() => {
    if (!connect) {
      return "";
    }
    if (done) {
      // As whom: the call's answer says it when it came first.
      const as =
        (answer?.outcome === "connected" ? answer.as : null) ??
        server?.auth?.as;
      return as ? askWords.connectedAs(as) : askWords.connected;
    }
    if (failed) {
      return configureWords.tryAgain;
    }
    if (signingIn) {
      return askWords.connectAgain;
    }
    return connect.again
      ? askWords.reconnect(connect.server)
      : askWords.connect(connect.server);
  });
  const connectIcon = $derived.by(() => {
    if (done) {
      return IconTick;
    }
    return failed ? IconRefresh : IconKey;
  });

  /** Its step on the surface ladder (ui/elevated). */
  const panelLevel = above("panel");
</script>

<!-- The row's box tweens to what stands in it: the card, then its record. -->
<div class="relative flex flex-col" data-slot="connect" {@attach morph()}>
  {#if card && connect}
    <div
      data-slot="connect-card"
      data-connect-stage={signIn.stage}
      data-tx-rail
      class="rail-row"
      in:crossIn
      out:crossOut
    >
      <!-- mark-line: the marks stand on a row of their own, over the words -->
      <section
        data-level={panelLevel}
        class={elevatedVariants({
          look: "panel",
          class:
            "rail-hang mt-space-1 mb-space-2 flex flex-col gap-space-2 min-w-0 scroll-my-space-4",
        })}
        id="connect-{card.requestId}"
        aria-label={connect.again
          ? askWords.reconnectAskFrom(asker)
          : askWords.connectAskFrom(asker)}
      >
        <!-- Who connects to what: Caw&Co, the arrow between, the service. -->
        <div
          data-slot="marks"
          class="flex items-center gap-space-2"
          aria-hidden="true"
        >
          <CawFace size={20} status="idle" />
          <IconTransfer class="size-icon-16 flex-none text-tx-2" />
          {#if service}
            <ProviderLogo provider={service} size="nav" class="flex-none" />
          {:else}
            <IconKey class="size-icon-20 flex-none text-tx-2" />
          {/if}
        </div>
        <h3
          class="m-0 type-label font-medium text-tx text-balance wrap-anywhere"
        >
          {connect.again
            ? askWords.reconnectTitle(connect.server)
            : askWords.connectTitle(connect.server)}
        </h3>
        {#if failed}
          <!-- The failure takes the card's centre: what happened, what is
               safe and the way on, and the hub's own words under Show
               details. Try again is the coral control below. -->
          <div
            data-slot="connect-fault"
            data-connect-fault={signIn.fault?.kind}
            class="flex flex-col items-center gap-space-1 py-space-2 text-center"
            role="alert"
          >
            <p
              class="m-0 max-w-measure type-label text-tx text-balance wrap-anywhere"
            >
              {failed.happened}
            </p>
            <p
              class="m-0 max-w-measure type-body text-tx-2 text-pretty wrap-anywhere"
            >
              {failed.next}
            </p>
            {#if failed.details}
              <Button
                aria-controls={detailsId}
                aria-expanded={detailsShown}
                label={detailsShown
                  ? shellWords.hideDetails
                  : shellWords.showDetails}
                onclick={() => {
                  detailsShown = !detailsShown;
                }}
                size="xs"
                variant="ghost"
              />
              {#if detailsShown}
                <p
                  id={detailsId}
                  data-slot="details"
                  class="m-0 self-stretch text-start type-code whitespace-pre-wrap wrap-anywhere text-tx-2"
                  transition:unfold
                >
                  {failed.details}
                </p>
              {/if}
            {/if}
          </div>
        {:else}
          {#if reach}
            <p
              data-slot="connect-reach"
              class="m-0 max-w-measure type-body text-tx text-pretty wrap-anywhere"
            >
              {reach}
            </p>
          {/if}
          <p class="m-0 min-w-0 type-meta">
            <ConnectAddress url={connect.url} />
          </p>
          <p class="m-0 max-w-measure type-body text-tx-2 text-pretty">
            {askWords.connectReach(connect.server)}{reviewCalls.passwordLine ===
            "keep"
              ? ` ${askWords.noPassword}`
              : ""}
          </p>
        {/if}
        {#if signingIn}
          <p
            data-slot="wait"
            class="m-0 type-meta text-tx-2"
            role="status"
            transition:unfold
          >
            {askWords.connectWaiting(connect.server)}
          </p>
        {:else if !(reachable || done)}
          <p
            data-slot="wait"
            class="m-0 type-meta text-tx-2"
            role="status"
            transition:unfold
          >
            {askWords.connectOffline}
          </p>
        {:else if declineRefused}
          <p
            data-slot="wait"
            class="m-0 type-meta text-danger wrap-anywhere"
            role="alert"
            transition:unfold
          >
            {declineRefused}
          </p>
        {/if}
        <!-- Connect at the start, a worded Not now at the end, in the kit's
             button roles as a permission's answers are (Prompt): Connect is
             the card's primary, Not now the neutral beside it. A parked call
             must be answered, so the refusal is a word, not a cross.
             Connect pends while the hub starts the sign-in, reads Sign in
             again while the provider's page is open (a fresh sign-in), and
             ends in the kit's done morph once the hub signed in. Not now
             stays live while that page is open. -->
        <div
          data-slot="choice"
          class="flex flex-wrap justify-between gap-x-space-8 gap-y-space-2 mt-space-1"
        >
          <Button
            class="flex-none"
            fit="prompt"
            width="shrink"
            data-connect
            disabled={!reachable || declining}
            failed={!!failed}
            icon={connectIcon}
            label={connectLabel}
            onclick={pressConnect}
            pending={starting}
            pendingLabel={askWords.signingIn(connect.server)}
            size="sm"
            variant="primary"
          />
          <Button
            class="flex-none"
            fit="prompt"
            width="shrink"
            data-connect-decline
            disabled={!reachable || done}
            label={askWords.notNow}
            onclick={notNow}
            pending={declining}
            pendingLabel={askWords.declining}
            size="sm"
            variant="neutral"
          />
        </div>
      </section>
    </div>
  {:else if answer}
    <div data-slot="connect-record" in:crossIn out:crossOut>
      <ConnectRow {answer} />
    </div>
  {:else if message}
    <ToolGroup messages={[message]} />
  {/if}
</div>
