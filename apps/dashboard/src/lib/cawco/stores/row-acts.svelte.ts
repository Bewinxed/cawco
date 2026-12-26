/**
 * The acts on a session's row: stop, discard, keep a spin-off, rename, move
 * to another account; and what the session is resumed under.
 */

import type { Bounded } from "@cawco/core/bounded";
import { detach } from "@cawco/core/detach";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { accountsWords } from "@cawco/core/words/accounts";
import { controlWords } from "@cawco/core/words/control";
import { sidebarWords } from "@cawco/core/words/sidebar";
import { hub } from "#lib/platform/hub.js";
import { hubDone, hubRefusal, hubStatus } from "#lib/platform/hub-read.js";
import { connectionStore, rereadHub } from "../hub/socket.svelte";
import { stoppedNote } from "../transcript/local";
import { heldOf, instanceIndex, takeRest } from "./board.svelte";
import { machineControl } from "./machines";
import {
  clearTurnPhase,
  session,
  sessionsState,
  trackWorking,
} from "./sessions.svelte";
import { addNote } from "./transcripts.svelte";

/**
 * The harness key a spawn resumes an instance under. The hub row is the one
 * authority: it holds what the daemon recorded when the session named itself,
 * and a view id — a CawCo instance id — is never a key, whatever shape it
 * has. A row without a key has nothing to resume by, and this says so rather
 * than guessing: two opencode sessions were lost to a resume that sent the
 * instance id in the key's place. Only an id the hub does not hold at all — a
 * stored transcript browsed under its own key — answers from the store, which
 * by then carries what the transcript read's header or the catalog entry named.
 */
export function resumeKeyFor(instanceId: string): string | null {
  const row = instanceIndex.byId.get(instanceId);
  if (row) {
    return row.sessionId ?? null;
  }
  return sessionsState.sessions[instanceId]?.sessionId ?? null;
}

/** The harness a session's conversation is one of: its row's, else its view's; a throw while neither has said. */
export function harnessOfSession(instanceId: string): HarnessKind {
  const harness =
    instanceIndex.byId.get(instanceId)?.harness ??
    sessionsState.sessions[instanceId]?.harness;
  if (!harness) {
    throw new Error(
      "This session has not said what runs it yet. Try again in a moment."
    );
  }
  return harness;
}

/**
 * Asks the hub to stop a session, or with `discard` to throw it away
 * (`POST /api/instances/:id/stop`): a request answered on itself, so a page
 * built for an older wire stops a session too, and is told what came of it.
 * Nothing about it changes here until its machine answers: then it is ended
 * (its turn and tool settle, its row says so), and a refusal, or no answer in
 * time, is thrown in the hub's words for whoever asked to say.
 */
async function endSession(instanceId: string, discard: boolean): Promise<void> {
  const held = heldOf(instanceId);
  const status = await hubStatus(
    hub.api.instances({ id: instanceId }).stop.post({ discard }),
    (refused) => hubRefusal(refused, sidebarWords.notKnownStoppedThen)
  );
  settleStopped(instanceId);
  // 202: recorded, and ending once the sessions it started have.
  const ended = discard ? "discarded" : "stopped";
  takeRest(instanceId, held, status === 202 ? "stopping" : ended);
  if (!discard && connectionStore.olderWire) {
    // The hub's line comes on the socket, which such a page reads nothing from.
    addNote(session(instanceId), stoppedNote(instanceId));
  }
}

/** Stops a running session ({@link endSession}). */
export async function stopSession(instanceId: string): Promise<void> {
  try {
    await endSession(instanceId, false);
  } finally {
    detach(rereadHub(), "rereadHub");
  }
}

/**
 * Throws a spin-off away: the session stops, its transcript goes, and its
 * folder with it while nothing in that would be lost. Resolves once the agent
 * confirms it: a refused discard, or one nobody answered, leaves the session
 * as it was.
 */
export async function discardSession(instanceId: string): Promise<void> {
  try {
    await endSession(instanceId, true);
    delete sessionsState.sessions[instanceId];
  } finally {
    await rereadHub();
  }
}

/**
 * Moves a session whole to another account of its provider
 * (`POST /api/instances/:id/account`): now when it is at rest, else at its
 * next turn boundary. A refusal is thrown in the hub's own sentence; an
 * answer that is not a sentence (a route's JSON) is named by its status,
 * and that the session stayed on `stays`.
 */
export async function moveInstanceAccount(
  instanceId: string,
  accountId: string,
  /** The account it runs on now, by name: where a refusal says it stayed. */
  stays: string
): Promise<void> {
  await hubDone(
    hub.api.instances({ id: instanceId }).account.post({ accountId }),
    (refused) => hubRefusal(refused, accountsWords.notMovedThen(stays))
  );
}

/** Hands a session to another, which directs it from here, or takes it back (null). Its row moves with the board's next word. */
export async function directSession(
  instanceId: string,
  to: string | null
): Promise<void> {
  await hubDone(
    hub.api.control.put({ sessions: [instanceId], to }),
    (refused) => hubRefusal(refused, controlWords.notMovedThen)
  );
}

/**
 * The owner's name for a session the hub keeps. It outranks the name the
 * session gives itself (`set_title`), which the hub refuses from then on;
 * the new name reaches every dashboard through the instance-update frame.
 */
export async function renameInstance(
  instanceId: string,
  title: string
): Promise<void> {
  await hubDone(
    hub.api.instances({ id: instanceId }).patch({ title }),
    (refused) => hubRefusal(refused, sidebarWords.notRenamedThen)
  );
}

/**
 * Promotes a spin-off to mainline work: the UI stops setting it apart, and
 * the tag that kept its transcript out of the machine's catalog comes off, so
 * the session joins the history it was being hidden from. `unanswered` when
 * the hub kept it and its machine did not answer for the tag in time.
 */
export async function keepSession(instanceId: string): Promise<Bounded<void>> {
  const target = session(instanceId);
  await hubDone(
    hub.api.instances({ id: instanceId }).patch({ kind: "mainline" }),
    (refused) => hubRefusal(refused, sidebarWords.notKeptThen)
  );

  target.scratch = false;
  if (target.sessionId && target.machineId) {
    // `null` is how the harness clears a tag; the machine tells the hub its
    // transcript moved, and the stored list follows (hub stored-recent.ts).
    return await machineControl(
      target.machineId,
      "tagSession",
      [target.sessionId, null, { dir: target.cwd || undefined }],
      harnessOfSession(instanceId)
    );
  }
  return { kind: "answered", value: undefined };
}

/** The view state a session leaves behind once it is no longer running. */
export function settleStopped(instanceId: string): void {
  const target = session(instanceId);
  target.busy = false;
  target.currentTool = null;
  clearTurnPhase(target);
  // Its parked asks leave on the hub's word (`permission_settled`): the hub
  // settles a stopped process's asks, and keeps a relaunch's own.
  trackWorking(target);
}
