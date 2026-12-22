/**
 * Which session the New Session form is continuing, when it is. Set by the
 * session menus, read by the one form mount in the Shell: the menus live in
 * rows all over the app, and the form must not be mounted once per row. Kept
 * in the tab's own storage, so a reload opens the form on it again (DESIGN.md,
 * The Work Outlives Its Surface Rule).
 *
 * A continuation the form starts is the hub's job; the form hands it to this
 * tab's parked starts (spawn/parked), which follow it to its end whatever
 * happens to the form.
 */

import type { ContinuationJob } from "@cawco/core/protocol";
import { startedInOf } from "@cawco/core/protocol";
import { ContinueSourceSchema } from "#lib/cawco/stored-shapes.js";
import { hub } from "#lib/platform/hub.js";
import { hubData, hubDone } from "#lib/platform/hub-read.js";
import { readJson, writeJson } from "#lib/platform/storage.js";
import { spawning } from "./spawn/new-session.svelte";
import type { ContinueSource } from "./spawn/ns-types";
import { leftStart } from "./spawn/parked-list.svelte";
import { boardStore } from "./stores/board.svelte";
import { sessionsStore } from "./stores/sessions.svelte";
import { contextOf } from "./workspace/workspace.svelte";

/** Where this tab keeps the session its form continues. */
const KEY = "cawco:continuing";

export const continuing = $state<{ source: ContinueSource | null }>({
  source: readJson(KEY, ContinueSourceSchema.nullable(), null, "session"),
});

/**
 * The session the form continues, written to the tab's storage as it
 * changes from now on. The app starts it once (start.ts `startApp`);
 * importing this module only reads what the tab kept. Returns its stop.
 */
export const startContinue = (): (() => void) =>
  $effect.root(() => {
    $effect(() => {
      writeJson(KEY, $state.snapshot(continuing.source), "session");
    });
  });

/** Opens the New Session form continuing `source`, on the continuation of it left running or failed where one stands; none opens nothing. */
export function continueInNewSession(source: ContinueSource | null): void {
  spawning.shown = (source && leftStart(source)?.id) ?? null;
  spawning.anchor = null;
  spawning.opening += 1;
  continuing.source = source;
}

/**
 * Starts a continuation of `source`: the hub answers with the job's id at
 * once and runs it from there. `body` is the request as the form builds it.
 */
export async function startContinuation(
  source: ContinueSource,
  body: Parameters<ReturnType<typeof hub.api.instances>["continue"]["post"]>[0]
): Promise<string> {
  const { continuationId } = await hubData(
    hub.api.instances({ id: source.instanceId }).continue.post(body)
  );
  return continuationId;
}

/** A continuation's running stages, as the form's Start and its parked row say them. */
export const continuationStageWords = {
  waiting: "Waiting for its work in flight…",
  filing: "Filing its open items…",
  summarising: "Summarising…",
  starting: "Starting…",
} as const;

/** A continuation still on its way, by its stage. */
export const continuationRunning = (
  stage: ContinuationJob["stage"] | undefined
): stage is keyof typeof continuationStageWords =>
  stage === "waiting" ||
  stage === "filing" ||
  stage === "summarising" ||
  stage === "starting";

/** Cancel, in any stage before the new session has started: nothing starts. Throws the hub's refusal. */
export async function cancelContinuation(id: string): Promise<void> {
  await hubDone(hub.api.continuations({ id }).delete());
}

/**
 * A dashboard session as a continuation source, found the way the session
 * details card finds it: the live view, then the instance row, then the
 * workspace's remembered context. Its harness is its row's, else its stored
 * address's. Null when nothing says where it lives or what runs it.
 */
export function continueSourceOf(
  sessionId: string,
  title: string
): ContinueSource | null {
  const session = sessionsStore.session(sessionId);
  const row = boardStore.instanceIndex.byId.get(sessionId);
  const context = contextOf(sessionId);
  const machineId = session?.machineId || row?.machineId || context?.machine;
  const harness = row?.harness ?? context?.harness ?? session?.harness;
  if (!(machineId && harness)) {
    return null;
  }
  return {
    instanceId: sessionId,
    machineId,
    cwd: (row && startedInOf(row)) || session?.cwd || context?.cwd || "",
    harness,
    model: session?.model ?? undefined,
    title,
  };
}
