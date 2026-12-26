<script lang="ts" module>
  /**
   * What the band says, one state at a time: the only place the dashboard
   * speaks of its hub connection (JOURNEY.md: "a fleet error sits in the
   * connection band that already carries the retry countdown").
   *
   * - `updating`: the hub said it restarts for an update (`hub.restart`),
   *   until the deadline it gave; calm, nothing to press.
   * - `lost`: the socket dropped and the next try is counted down.
   * - `retrying`: a try is out now.
   * - `refused`: this page has never reached the hub; its address shows.
   * - `back`: the hub answered again after the band showed, for --duration-loop.
   * - `older`: the page is on an older wire than the hub's, and hears and
   *   sends nothing more until it updates: `offered` with its Update now,
   *   else the dashboard does not serve the new build yet. It stands until
   *   the page goes, so it takes its room in the page's column.
   */
  type BandState =
    | { kind: "updating"; until: number; version: string | null }
    | { kind: "lost" | "refused" | "retrying" }
    | { kind: "back"; updated: string | null | undefined }
    | { kind: "older"; offered: boolean };
</script>

<script lang="ts">
  /**
   * The connection band: one strip under the top bar, drawn over the page's
   * top, so opening and shutting moves nothing on the page. It slides down
   * from under the bar over --duration-slow on the drawer curve, and goes
   * back up over --duration-base on ease-out (DESIGN.md, The Fast Exit Rule), as CSS
   * transitions on its own `data-open`, so a socket that blips turns it
   * back from where it is drawn (The Interruptible Rule). With less motion
   * it fades in place. While it leaves it keeps the words it had, so it
   * never empties on its way out. Its words change through MorphText (The
   * Steady Swap Rule), and it is one height in every state at a width (one
   * button's height, two lines on a phone), so a state that follows another
   * moves nothing; a longer sentence (a refused address) grows it through
   * the house morph.
   *
   * It stands clear of the bar on every screen (JOURNEY.md: "The connection
   * band persists at the top of the viewport across all mobile surfaces"):
   * where the bar floats over its column, the Shell says how much of the
   * column's top it takes (`--bar-over`), and the band starts under that.
   *
   * The first connection is not a fault: `status` starts `disconnected`, a
   * socket not made yet reads like one that failed, so the band waits for
   * evidence. Disconnected or errored, it shows once an attempt has failed
   * or the grace has run out, and on a page that has never had the hub it
   * holds through every try after; merely connecting on a page that has
   * had the hub, once the grace has run out.
   *
   * Where a conversation's tab is in front, the hub's drop, its retries,
   * its update, its return and a page too old for it are said by the
   * conversation itself (its connection wave and the connection row on its
   * composer, pane-said.svelte.ts), so the band opens for none of them
   * there: it says a page that has never reached the hub on every screen.
   */
  import { connectionWords } from "@cawco/core/words/connection";
  import { paneSaidWords } from "@cawco/core/words/pane-said";
  import { shellWords } from "@cawco/core/words/shell";
  import { onMount, untrack } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { IconRefresh } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { updateNow } from "#lib/platform/reload.svelte.js";
  import { newerBuild } from "#lib/platform/served-build.svelte.js";
  import { browser } from "$app/env";
  import {
    connectionCount,
    connectionStore,
    hubSocketUrl,
    reconnectNow,
  } from "./hub/socket.svelte";
  import { hubBand } from "./hub-band.svelte";

  let {
    conversation,
  }: {
    /** A conversation's tab is in front: it says the hub's drops itself. */
    conversation: boolean;
  } = $props();

  /**
   * Whether this page has ever had the hub, by the socket's own count
   * (`connectionCount`, which moves as the status does): a drop retries, a
   * first miss is a wrong address. Noted here instead, a band drawn while
   * the hub was away took the drop for an address never reached.
   */
  const everConnected = $derived(
    connectionStore.status === "connected" || connectionCount() > 0
  );

  /**
   * How long a page's first connection may be under way before the band
   * says so, ms; a reconnect is said from the outage's deadline
   * (`connectionStore.hub`). A try that fails says so at once
   * (`connectFailed`), whatever the grace. The band is drawn over the
   * page's top, so saying so moves nothing.
   */
  const CONNECT_GRACE = 4000;
  let graceOver = $state(false);
  onMount(() => {
    const timer = setTimeout(() => {
      graceOver = true;
    }, CONNECT_GRACE);
    return () => clearTimeout(timer);
  });

  /** The socket's fault, once there is evidence of one; null while none. */
  const fault = $derived.by((): "lost" | "refused" | "retrying" | null => {
    const s = connectionStore.status;
    if (s === "connected") {
      return null;
    }
    // A page that has never had the hub reads every state the same way, so
    // its band stays open through each try (`connectFailed` holds until the
    // hub answers) instead of shutting each time a try goes out. One that
    // had it says so once a try failed or the outage's deadline passed: a
    // reconnect under way (a connection lost, hub/socket.svelte.ts
    // `socketClosed`) is no fault until then.
    const shown = everConnected
      ? connectionStore.connectFailed || connectionStore.hub === "unreachable"
      : connectionStore.connectFailed || graceOver;
    if (!shown) {
      return null;
    }
    if (!everConnected) {
      return "refused";
    }
    return s === "connecting" ? "retrying" : "lost";
  });

  /**
   * The hub answered after the band had something to say: "back" stands for
   * --duration-loop. `updated` is the build an announced update went to (null
   * when unnamed); undefined after any other outage.
   */
  let back = $state<{ updated: string | null | undefined } | null>(null);
  let wasDown: { updated: string | null | undefined } | null = null;
  let backTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const connected = connectionStore.status === "connected";
    const { restart } = connectionStore;
    const down = !connected && (fault !== null || restart !== null);
    untrack(() => {
      if (down) {
        wasDown = { updated: restart ? restart.version : undefined };
        clearTimeout(backTimer);
        back = null;
      } else if (connected && wasDown) {
        back = wasDown;
        wasDown = null;
        clearTimeout(backTimer);
        backTimer = setTimeout(() => {
          back = null;
        }, dur("--duration-loop"));
      }
    });
  });
  onMount(() => () => clearTimeout(backTimer));

  const band = $derived.by((): BandState | null => {
    if (!browser) {
      return null;
    }
    if (fault === "refused") {
      return { kind: fault };
    }
    // The conversation in front says the rest (pane-said.svelte.ts).
    if (conversation) {
      return null;
    }
    if (connectionStore.olderWire) {
      return { kind: "older", offered: newerBuild() !== null };
    }
    const { restart } = connectionStore;
    if (restart) {
      return { kind: "updating", ...restart };
    }
    if (fault) {
      return { kind: fault };
    }
    return back ? { kind: "back", updated: back.updated } : null;
  });

  /** The band's foot at rest, px from the window's top: as laid out, whatever its slide has it drawn at. */
  let foot = $state(0);
  /** How tall the band stands in its slot at rest, the air over it with it, px. */
  let tall = $state(0);
  let slot = $state<HTMLElement>();
  const measureFoot = frameSize(
    (node: HTMLElement) => ({
      tall: node.offsetTop + node.offsetHeight,
      top: slot?.getBoundingClientRect().top ?? 0,
    }),
    (read) => {
      foot = read.top + read.tall;
      ({ tall } = read);
    }
  );
  // What scrolls under it keeps that much clear (hub-band.svelte.ts).
  $effect(() => {
    const stays = band?.kind === "older";
    hubBand.foot = band && !stays ? foot : null;
    hubBand.takes = stays ? tall : 0;
    return () => {
      hubBand.foot = null;
      hubBand.takes = 0;
    };
  });

  /** The last state shown: the band keeps its words while it leaves. */
  let held = $state<BandState | null>(null);
  /**
   * Each time the band opens from closed: its words start fresh, never
   * morphing from the last time's (a reopened band once showed "Hub
   * reconnected." crossing into the update's words).
   */
  let episode = $state(0);
  let wasOpen = false;
  // Before the DOM is updated, so the frame the band opens on already
  // draws its new words.
  $effect.pre(() => {
    if (band) {
      held = band;
    }
    if (band && !wasOpen) {
      episode += 1;
    }
    wasOpen = band !== null;
  });
  /** What the band draws: its state now, or while it leaves, the last one. */
  const shown = $derived(band ?? held);

  // The countdowns are a clock, not a frame: a quarter second is never seen stuck.
  let now = $state(Date.now());
  $effect(() => {
    if (!band || band.kind === "back" || band.kind === "older") {
      return;
    }
    const timer = setInterval(() => {
      now = Date.now();
    }, 250);
    return () => clearInterval(timer);
  });
  const retryIn = $derived(
    connectionStore.retryAt
      ? Math.max(0, Math.ceil((connectionStore.retryAt - now) / 1000))
      : 0
  );

  /** The retry, as the countdown or the try that is out now. */
  const retry = $derived(
    connectionStore.status === "connecting" || retryIn === 0
      ? "Retrying now"
      : `Retrying in ${retryIn}s`
  );

  /**
   * A build's name kept on one line: a word joiner (U+2060, zero width and
   * read as nothing) after each hyphen, where a line may otherwise break
   * ("9.9.9-" / "probe"), while the sentence around it still balances.
   */
  const unbroken = (version: string): string =>
    version.replaceAll("-", "-\u2060");

  /** The words a refused page leads with, before the hub's address. */
  const REFUSED = "Can't reach the hub at";

  const words = $derived.by((): string => {
    switch (shown?.kind) {
      case "updating":
        return connectionWords.updating(
          shown.version ? unbroken(shown.version) : null
        );
      case "lost":
      case "retrying":
        return `${connectionWords.unreachable}. ${retry}.`;
      case "refused":
        return `${retry}.`;
      case "back":
        return shown.updated === undefined
          ? "Hub reconnected."
          : connectionWords.updated(
              shown.updated ? unbroken(shown.updated) : null
            );
      case "older":
        return shown.offered
          ? shellWords.staleLead
          : `${shellWords.staleLead} ${paneSaidWords.newVersion}.`;
      case undefined:
        break;
    }
    return "";
  });

  /** What the band says, plain: its visible words and its live region's. */
  const said = $derived(
    shown?.kind === "refused" ? `${REFUSED} ${hubSocketUrl()}. ${words}` : words
  );

  /** Its tint: a fault in the fail or attention pair, the update live, the return done. */
  const tone = $derived.by(() => {
    switch (shown?.kind) {
      case "refused":
        return "fail";
      case "updating":
        return "live";
      case "back":
        return "done";
      case "lost":
      case "older":
      case "retrying":
      case undefined:
        break;
    }
    return "attn";
  });
  /** Each tint's ink, as the house alert wears its status (ui/alert). */
  const INK = {
    attn: "ink-caution",
    done: "ink-success",
    fail: "ink-danger",
    live: "ink-live",
  } as const;

  const pressable = $derived(
    shown?.kind === "lost" ||
      shown?.kind === "retrying" ||
      shown?.kind === "refused"
  );
</script>

<!-- Its slot stands in the page's column under the bar at no height but
     for a band that stands for good (`--band-takes`, Shell), so
     the band opening and shutting moves nothing on the page: the band is
     drawn over the page's top, in a row clipped at the bar's foot, so it is
     uncovered from under the bar and closes back into it. The band slides
     by its own height and the air over it, so it starts wholly behind the
     bar's foot, which is the column's top where the bar stands in flow over
     it, and `--bar-over` down it where the bar floats (Shell). -->
<div
  bind:this={slot}
  data-slot="hub-band-slot"
  class="pointer-events-none relative top-bar-over band-takes z-(--layer-band) flex-none @container/hub-band motion-safe:transition-[height] motion-safe:duration-(--duration-slow) motion-safe:ease-drawer"
>
  <!-- The live region stands from the first markup, so assistive tech has
       it registered before its words change; it says the band's words
       plain, without MorphText's letters (MDN, ARIA live regions: "Establish
       the live region before updating its content"; `status` with a
       redundant `aria-live="polite"`). The band's own words are hidden
       from it, so they are read once. -->
  <p class="sr-only" aria-live="polite" data-hub-band-said role="status">
    {band ? said : ""}
  </p>
  {#if browser}
    <!-- The row's one item: it shuts to nothing, the band drawn whole inside
         it, held up under the bar. Its foot keeps room for the band's edge
         and shadow, which stand outside the band's box. -->
    <div
      data-slot="hub-band-row"
      class="absolute inset-x-0 top-0 overflow-y-clip fold-room-0 pe-content-end max-desk:ps-content-start"
    >
      <!-- The sentence and its button on one row, the row at least the
           button's height whether a state has one or not, and two lines tall
           where a phone wraps the sentence: every state is one height at a
           width. The house alert (ui/alert): one step above the page
           (`lift`), its status in its ink (`ink-<status>`), its corner and padding,
           standing on the page's own insets (the composer's 11px margins
           under the drawer's line). -->
      <div
        data-slot="hub-band"
        class={[
          elevatedVariants({
            look: "tint",
            class:
              "pointer-events-auto invisible mx-items mt-items grid auto-rows-band grid-cols-fluid-auto items-center gap-x-items rounded-sm px-inset py-items type-body tabular-nums opacity-0 desk:ms-inset desk:me-inset @max-phone/hub-band:auto-rows-band-phone data-open:visible data-open:opacity-100 motion-reduce:not-data-open:transition-band-hide motion-reduce:data-open:transition-band-show motion-safe:not-data-open:translate-band-shut motion-safe:not-data-open:transition-band-slide-hide motion-safe:data-open:translate-y-0 motion-safe:data-open:transition-band-slide-show",
          }),
          INK[tone],
        ]}
        aria-hidden={band ? undefined : "true"}
        data-open={band ? "" : undefined}
        data-tone={tone}
        inert={!band}
        style:--band-air="var(--spacing-items)"
        {@attach morph()}
        {@attach measureFoot}
      >
        <!-- The sentence morphs as a paragraph (`wrap`): its countdown ticks
             each second, and a morph on one line would fold a phone's two
             lines into one clipped line for every tick. The refused address
             stands inline before it, so that one morphs on its line. The
             sentence takes the room, so the countdown ticking in it never
             moves the button at its end; with no button it takes the row. It
             wraps balanced, never leaving a word or two on a line of their
             own, and a long address breaks rather than spilling. -->
        <p
          data-slot="sentence"
          class="m-0 min-w-0 wrap-anywhere text-balance last:col-span-full"
          aria-hidden="true"
        >
          {#if shown?.kind === "refused"}
            {REFUSED}
            <code class="type-code">{hubSocketUrl()}</code>.{" "}
          {/if}{#key episode}<MorphText
              text={words}
              wrap={shown?.kind !== "refused"}
            />{/key}
        </p>
        {#if shown?.kind === "older" && shown.offered}
          <Button onclick={updateNow} size="sm" variant="neutral"
            >{shellWords.updateNow}</Button
          >
        {/if}
        {#if pressable}
          <!-- Pending in place while an attempt is out, whoever started it: its
               rest glyph's slot takes the spinner and its words turn to
               "Reconnecting…" (DESIGN.md, Pending), never a bare spinner. -->
          <Button
            failed={connectionStore.status !== "connecting"}
            icon={IconRefresh}
            label="Reconnect now"
            onclick={reconnectNow}
            pending={connectionStore.status === "connecting"}
            pendingLabel="Reconnecting…"
            size="sm"
            variant="neutral"
          />
        {/if}
      </div>
    </div>
  {/if}
</div>
