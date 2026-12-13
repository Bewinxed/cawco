/**
 * What a conversation is called, the one way — the tab, the group header
 * and the pane's bar all read this, so none of them names a different
 * session than the others, and none of them flashes through the id, the
 * folder and a mid-transcript message on the way to the real title.
 */

import { resolveSessionTitle } from "@cawco/core/title";
import type { HubRead } from "#lib/platform/hub-read.js";
import { cawTitleOf } from "./caw-title.svelte";
import { sessionAnswer, sessionTitle } from "./session-names.svelte";
import { boardStore } from "./stores/board.svelte";
import { sessionsStore } from "./stores/sessions.svelte";
import { workingSet } from "./working-set.svelte";
import { contextOf } from "./workspace/workspace.svelte";

export interface SessionName {
  label: string;
  /** Whether the fleet or the transcript has named it, rather than a stand-in. */
  named: boolean;
}

/**
 * `served` is what the layout server resolved for every open tab before the
 * first paint, so the very first render already carries the right name and a
 * reload morphs nothing. The transcript names a session only once its start is
 * in hand (no page older than what the view holds): it is read newest-first, a
 * page at a time as its reader scrolls up, so the first user message a
 * part-read transcript holds is one from the middle of the conversation. And the
 * transcript's name is only taken once the fleet has answered: the hub's own
 * title arrives with the socket snapshot, later than a short transcript
 * settles, and a name derived in that window is exactly the flash the served
 * name exists to prevent.
 */
export function sessionName(
  id: string,
  served: Record<string, HubRead<string>>,
  cwdFallback?: string
): SessionName {
  const row = boardStore.instanceIndex.byId.get(id);
  // A project's Caw is named by what it is on now (caw-title.svelte.ts).
  const caw = row ? cawTitleOf(row) : null;
  if (caw) {
    return { label: caw, named: true };
  }
  const view = sessionsStore.session(id);
  const ctx = contextOf(id);
  // A session the board does not hold is named as the hub's names have it
  // (session-names.svelte.ts): its answer is the fleet's.
  const answer = row ? undefined : sessionAnswer(id);
  const title = row ? row.title : answer?.title;
  const settled =
    !!view && !view.loading && view.cursor === null && view.messages.length > 0;
  const firstMessage = settled
    ? view.messages.find((m) => m.type === "user" && m.content.trim())?.content
    : undefined;
  const named = !!title?.trim() || !!firstMessage?.trim();
  const answered = (!!row || !!answer) && (!!title?.trim() || settled);
  const resolved = resolveSessionTitle({
    title,
    firstMessage,
    cwd: view?.cwd || row?.cwd || ctx?.cwd || cwdFallback,
    id,
  });
  return {
    // A conversation this browser has named before keeps that name, and the
    // server's answer comes after it — the name it resolved, or that the hub
    // refused the read — until the fleet and the transcript have both
    // answered; falling back to the folder for that moment is the flash the
    // remembered title removes.
    label: answered
      ? resolved
      : (workingSet.titleOf(id) ?? servedLabel(served[id]) ?? resolved),
    named,
  };
}

/** What the server's answer for a tab says: its name, or that the read failed. */
function servedLabel(read: HubRead<string> | undefined): string | undefined {
  if (!read) {
    return;
  }
  return read.ok ? read.value : `Name unreadable (${read.status})`;
}

/**
 * What `/session/<id>` is called, in the bar and the document title alike,
 * and wherever words name a session (a chip, a thread's agent): the
 * session's title, wherever it lives (session-names.svelte.ts); one the hub
 * names nothing by (a stored session, a deleted one) as its tab names it.
 * The board (no id) is Fleet.
 */
export function sessionLabel(id: string | undefined): string {
  if (!id) {
    return "Fleet";
  }
  return sessionTitle(id) ?? sessionName(id, {}).label;
}
