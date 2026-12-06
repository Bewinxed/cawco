/**
 * ONE THING SAID OF A CONVERSATION'S CONNECTION, IN ROOM THAT IS ALREADY
 * THERE.
 *
 * The hub's connection (dropped, restarting for an update, back), the
 * conversation's machine (reconnecting, offline), its newest turns (not
 * caught up, catching up): each used to have its own place, and each place
 * opened room for itself or stood over what was there (the band under the
 * bar pushing the page, a line over the composer covering the newest row, a
 * second line growing the ask). The owner, 2026-12-04: "It is unacceptable
 * for a disconnection or reconnection notice to obscure or shift the layout".
 *
 * Here it is one state a conversation is in (`paneSaid`), said where the
 * design direction on show puts it (`saidPlace`): in the conversation tab's
 * title, or in the composer the reader acts in. Each place is a box that is
 * already drawn and keeps its size whatever it says, so nothing on screen
 * moves or is covered.
 *
 * A design run on the transcript-states graph: `saidPlace` is set by the
 * directions' states files alone. Once the owner picks, the pick becomes how
 * the app says it, the places not picked and this switch go, and the band,
 * the dock's lines and the ask's wait line give way to it.
 */
import { detach } from "@cawco/core/detach";
import { paneSaidWords } from "@cawco/core/words/pane-said";
import { SvelteMap } from "svelte/reactivity";
import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
import { dur } from "#lib/platform/motion/curves.svelte.js";
import { connectionStore } from "./hub/socket.svelte";
import { machineName } from "./stores/board.svelte";
import type { SessionState } from "./stores/sessions.svelte";
import {
  readTranscript,
  reconnectingNow,
} from "./stores/transcript-reads.svelte";

/** Where a direction says it: the tab's title, or the composer. Null: as the app says it today. */
export type SaidPlace = "title" | "composer";

export const saidPlace = $state<{ current: SaidPlace | null }>({
  current: null,
});

/** What a conversation says, its glyph, and what a press on it does. */
export interface PaneSaid {
  /** What a press on it does: the reader's way out, where there is one. */
  press: (() => void) | null;
  /** The glyph beside them (LiveDot), the words carrying its meaning. */
  status: GlyphStatus;
  /** The words, a few: they stand where a title or a hint stands. */
  words: string;
}

/** Each conversation catching up after a switch (Transcript's row build), by its id. */
export const catchingUp = new SvelteMap<string, boolean>();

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
    return { words: paneSaidWords.updating, status: "loading", press: null };
  }
  if (!connected && connectionStore.connectFailed) {
    return {
      words: paneSaidWords.reconnecting,
      status: "connecting",
      press: null,
    };
  }
  if (connected && backShown) {
    return {
      words: backUpdated ? paneSaidWords.updated : paneSaidWords.connected,
      status: "done",
      press: null,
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
 * What the conversation says now, one thing at a time: the hub first (no
 * turn can come while it is away), then its machine or the read of its
 * newest turns, then its catch-up. Nothing while all is well.
 */
export function paneSaid(session: SessionState | undefined): PaneSaid | null {
  watchHub();
  const hub = hubSaid();
  if (hub) {
    return hub;
  }
  if (!session) {
    return null;
  }
  const fault = session.behind ?? null;
  if (fault?.reason === "offline") {
    const machine = machineName(fault.machineId);
    return reconnectingNow(fault)
      ? {
          words: paneSaidWords.machineBack(machine),
          status: "connecting",
          press: null,
        }
      : {
          words: paneSaidWords.machineOffline(machine),
          status: "away",
          press: null,
        };
  }
  if (fault) {
    const id = session.instanceId;
    return {
      words: paneSaidWords.behind,
      status: "failed",
      press: () => {
        detach(readTranscript(id, "retry"), "readTranscript");
      },
    };
  }
  if (catchingUp.get(session.instanceId)) {
    return { words: paneSaidWords.catchingUp, status: "loading", press: null };
  }
  return null;
}
