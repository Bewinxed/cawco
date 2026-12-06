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
 * passes over it and leaves what it crossed grey and dimmed
 * (ConnectionWave.svelte); the hub back plays the wave out again. Where the
 * design direction on show puts it (`saidPlace`), the wave crosses the whole
 * conversation and a quiet line at its top says the state, or it rises from
 * under the composer, whose hint says it.
 *
 * A design run on the transcript-states graph: `saidPlace` is set by the
 * directions' states file alone. Once the owner picks, the pick becomes how
 * the app says it, the direction not picked and this switch go, and the band
 * under the bar and the ask's wait line give way to it.
 */
import { paneSaidWords } from "@cawco/core/words/pane-said";
import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
import { dur } from "#lib/platform/motion/curves.svelte.js";
import { connectionStore } from "./hub/socket.svelte";
import { machineName } from "./stores/board.svelte";
import type { SessionState } from "./stores/sessions.svelte";
import { reconnectingNow } from "./stores/transcript-reads.svelte";

/** Where a direction puts the wave: over the whole conversation, or rising from under the composer. Null: as the app says it today. */
export type SaidPlace = "over" | "below";

export const saidPlace = $state<{ current: SaidPlace | null }>({
  current: null,
});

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

/** The hub as a conversation says it: down, updating, or just back. */
function hubSaid(): PaneSaid | null {
  const { restart } = connectionStore;
  const connected = connectionStore.status === "connected";
  if (restart) {
    return { words: paneSaidWords.updating, status: "loading", lost: true };
  }
  if (!connected && connectionStore.connectFailed) {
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

/** Keeps `back` as the hub comes and goes; once a page. */
let watching = false;
function watchHub(): void {
  if (watching || typeof window === "undefined") {
    return;
  }
  watching = true;
  $effect.root(() => {
    $effect(() => {
      const connected = connectionStore.status === "connected";
      const { restart } = connectionStore;
      const failed = connectionStore.connectFailed;
      if (!connected && (restart || failed)) {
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
}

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
