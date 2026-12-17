/**
 * A CONVERSATION'S CONNECTION, SAID BY A WAVE OVER IT.
 *
 * The hub's connection (dropped, restarting for an update, back) and the
 * conversation's machine (reconnecting, offline) are one state a
 * conversation is in (`paneSaid`). The owner, 2026-12-04: "It is
 * unacceptable for a disconnection or reconnection notice to obscure or
 * shift the layout"; 2026-12-06: "something like distortion waves … where it
 * makes stuff below it a bit grayscale saying 'connection lost,
 * reconnecting' … or the wave from the bottom below composer".
 *
 * While the conversation cannot reach its agent (`lost`), a distortion wave
 * rises from under the composer and leaves the latest turns grey and dimmed
 * (ConnectionWave.svelte), the composer grows a row of its own that says
 * the state beside the dot grid's connecting glyph, and the composer's hint
 * says what is sent waits; the hub back plays the wave out again.
 *
 * Every screen says a dropped hub once. Where a conversation's tab is in
 * front, the hub's drop, its retries, its update and its return are the
 * wave's and the composer's row's, and the connection band under the bar
 * (HubBand.svelte) stays silent for them; on every other screen (Home, a
 * task, a decision page, settings) the band says them. The band alone says
 * a hub this page has never reached and a page on an older wire, on every
 * screen.
 */
import { paneSaidWords } from "@cawco/core/words/pane-said";
import { createSubscriber } from "svelte/reactivity";
import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
import { dur } from "#lib/platform/motion/curves.svelte.js";
import { connectionStore } from "./hub/socket.svelte";
import { machineName } from "./stores/board.svelte";
import type { SessionState } from "./stores/sessions.svelte";
import { reconnectingNow } from "./stores/transcript-reads.svelte";

/** What a conversation says of its connection, and its glyph. */
export interface PaneSaid {
  /** The conversation cannot reach its agent now: what is sent waits. */
  lost: boolean;
  /** The glyph beside them (LiveDot), the words carrying its meaning. */
  status: GlyphStatus;
  /** The words, a few: they stand in one line or a field's hint. */
  words: string;
}

/**
 * The hub answered after it was down: `updated` names whether the outage
 * was an announced update. Stands for --duration-loop, as the band's "back"
 * did, then the title (or the hint) is the reader's again.
 */
let backUpdated = $state(false);
let backShown = $state(false);
let wasDown: { updated: boolean } | null = null;
let backTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * The hub is down as a conversation says it: an attempt to reach it failed,
 * or it is still out of reach at the outage's deadline. A connection lost
 * (a socket the hub answered on, ended: hub/socket.svelte.ts `socketClosed`)
 * failed nothing: the page reaches the hub again behind it, and only a hub
 * still away by the deadline is said lost.
 */
const hubDown = (): boolean =>
  connectionStore.status !== "connected" &&
  (connectionStore.connectFailed || connectionStore.hub === "unreachable");

/** The hub as a conversation says it: down, updating, or just back. */
function hubSaid(): PaneSaid | null {
  const { restart } = connectionStore;
  const connected = connectionStore.status === "connected";
  if (restart) {
    return { words: paneSaidWords.updating, status: "loading", lost: true };
  }
  if (hubDown()) {
    return {
      words: paneSaidWords.reconnecting,
      status: "connecting",
      lost: true,
    };
  }
  if (connected && backShown) {
    return {
      words: backUpdated ? paneSaidWords.updated : paneSaidWords.connected,
      status: "done",
      lost: false,
    };
  }
  return null;
}

/**
 * Keeps `back` as the hub comes and goes, while a conversation reads what is
 * said ({@link paneSaid}): the last one gone, the watch ends with what it
 * noted. Kept for the page's life instead, it held the first conversation
 * it was made under, and its whole screen, after it had gone.
 */
const watchHub = createSubscriber(() => {
  const stop = $effect.root(() => {
    $effect(() => {
      const connected = connectionStore.status === "connected";
      const { restart } = connectionStore;
      const down = hubDown();
      if (!connected && (restart || down)) {
        wasDown = { updated: restart !== null };
        clearTimeout(backTimer);
        backShown = false;
      } else if (connected && wasDown) {
        backUpdated = wasDown.updated;
        wasDown = null;
        backShown = true;
        clearTimeout(backTimer);
        backTimer = setTimeout(() => {
          backShown = false;
        }, dur("--duration-loop"));
      }
    });
  });
  return () => {
    stop();
    clearTimeout(backTimer);
    wasDown = null;
    backShown = false;
  };
});

/**
 * What the conversation says of its connection now: the hub first (no turn
 * can come while it is away), then its machine. Nothing while all is well.
 */
export function paneSaid(session: SessionState | undefined): PaneSaid | null {
  watchHub();
  const hub = hubSaid();
  if (hub) {
    return hub;
  }
  const fault = session?.behind ?? null;
  if (fault?.reason !== "offline") {
    return null;
  }
  const machine = machineName(fault.machineId);
  return reconnectingNow(fault)
    ? {
        words: paneSaidWords.machineBack(machine),
        status: "connecting",
        lost: true,
      }
    : {
        words: paneSaidWords.machineOffline(machine),
        status: "away",
        lost: true,
      };
}
