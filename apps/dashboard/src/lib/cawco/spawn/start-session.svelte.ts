/**
 * Start, as the form presses it: parked as it begins (spawn/parked) and run
 * there on the picks as they stood at the press, whatever becomes of the
 * form. What the hub refuses comes back as the start's failure.
 */

import { detach } from "@cawco/core/detach";
import { spawnWords } from "@cawco/core/words/spawn";
import { failureWords } from "#lib/platform/hub-read.js";
import { newId } from "#lib/platform/id.js";
import type { ContinueSource, SessionDraft } from "../continue.svelte";
import { continuationStageWords, startContinuation } from "../continue.svelte";
import { answeredOr } from "../hub/control";
import { startMove } from "../move.svelte";
import { placedOn } from "../projects";
import { rememberMachine, rememberSpawn } from "../spawnPrefs.svelte";
import { projectsStore } from "../stores/projects.svelte";
import type { ForkSource } from "../stores/session-start.svelte";
import { forkSession, spawnSession } from "../stores/session-start.svelte";
import { folderRefusal, machineOf, readFolder } from "./folder-read";
import { recordModelUse } from "./modelUse.svelte";
import { placeOf } from "./new-session.svelte";
import type { NewSessionDraft } from "./new-session-draft.svelte";
import {
  askedFor,
  beginStart,
  failStart,
  followJob,
  planAsks,
  sentTo,
  stageStart,
  startedStart,
} from "./parked.svelte";

const STARTING = continuationStageWords.starting;

/** The run a start names, each part only when there is one. */
const runOf = ({
  permissionMode,
  usedModel,
  effort,
  account,
}: SessionDraft) => ({
  permissionMode: permissionMode ?? undefined,
  model: usedModel === "default" ? undefined : usedModel || undefined,
  effort: effort ?? undefined,
  account,
});
const bootstrapOf = ({ repo, baseCwd }: SessionDraft) =>
  repo === undefined ? undefined : { repo, baseDir: baseCwd };
/** A project a start on `machineId` belongs to: one with a place there. */
const attachable = ({ projectId }: SessionDraft, machineId: string) => {
  const project = projectId ? projectsStore.project(projectId) : null;
  return project && placedOn(project, machineId) ? project.id : undefined;
};
/** Why `machineId` refuses the folder; one away is the hub's to judge. */
const folderHeld = async (machineId: string, path: string) =>
  machineOf(machineId)?.status === "online"
    ? folderRefusal(machineId, path, await readFolder(machineId, path))
    : "";

function remember(picks: SessionDraft): void {
  const { harness, permissionMode, effort } = picks;
  recordModelUse(harness, picks.usedModel);
  rememberSpawn({
    harness,
    model: runOf(picks).model ?? "",
    permissionMode,
    effort,
  });
  rememberMachine(picks.machineIds);
}

async function spawnAll(id: string, picks: SessionDraft): Promise<void> {
  // Each session's id is minted before it is asked for: a reload while the
  // hub answers finds it on the board (spawn/parked).
  const asks = picks.machineIds.map((machineId) => ({
    instanceId: newId(),
    machineId,
    asked: false,
    sent: false,
  }));
  planAsks(id, asks);
  let first = "";
  for (const { instanceId, machineId } of asks) {
    stageStart(id, spawnWords.form.checkingFolder);
    const refused = await folderHeld(machineId, picks.baseCwd);
    if (refused) {
      failStart(id, refused);
      return;
    }
    stageStart(id, STARTING);
    askedFor(id, instanceId);
    const started = await spawnSession({
      ...picks,
      ...runOf(picks),
      instanceId,
      machineId,
      bootstrap: bootstrapOf(picks),
      projectId: attachable(picks, machineId),
    });
    const spawned = answeredOr(
      machineId,
      started,
      spawnWords.form.startUnknown
    );
    sentTo(id, spawned);
    first ||= spawned;
  }
  remember(picks);
  startedStart(id, first);
}

async function forkIt(id: string, source: ForkSource, picks: SessionDraft) {
  askedFor(id);
  const { prompt, extras } = picks;
  const forked = await forkSession({
    ...source,
    ...runOf(picks),
    prompt,
    extras,
  });
  if (forked.kind === "unchosen") {
    throw new Error(spawnWords.form.forkNeedsMode);
  }
  const started = answeredOr(
    source.machineId,
    forked,
    spawnWords.form.forkUnknown
  );
  remember(picks);
  startedStart(id, started);
}

/** The hub summarises the source and starts the new session, as its job. */
async function continueIt(
  id: string,
  source: ContinueSource,
  picks: SessionDraft
) {
  const [target = source.machineId] = picks.machineIds;
  const refused = await folderHeld(target, picks.baseCwd);
  if (refused) {
    failStart(id, refused);
    return;
  }
  askedFor(id);
  const { harness, model } = picks.summarizer;
  const job = await startContinuation(source, {
    asksOnly: picks.asks || undefined,
    summarizer: picks.asks ? undefined : { harness, model: model || undefined },
    target: {
      ...runOf(picks),
      machineId: target,
      cwd: picks.cwd,
      harness: picks.harness,
      scratch: picks.scratch,
      bootstrap: bootstrapOf(picks),
      projectId: attachable(picks, target),
    },
    note: picks.prompt.trim() || undefined,
    // They ride the new session's opening message; the summariser reads the
    // note's words alone.
    ...picks.extras,
  });
  followJob(id, job);
  if (!picks.asks) {
    recordModelUse(harness, model);
  }
  remember(picks);
}

/**
 * Parks the form's start in place of `replacing` (the failed start it
 * showed) and runs it there. Returns the parked start's id.
 */
export function startSession(
  draft: NewSessionDraft,
  replacing: string | null
): string {
  const id = newId();
  const { continueFrom, fork, move } = draft;
  const { text: prompt } = draft.prompt;
  const picks = { ...draft.picks, prompt, extras: draft.prompt.extras() };
  // The folder there is already the project's: the session starts in it.
  if (move.already && move.estimate) {
    picks.baseCwd = move.estimate.path;
    picks.cwd = move.estimate.path;
  }
  // Move it: the hub moves the project and starts the session there, with
  // the yes said in step 2, as read at the press.
  const moving = move.moving &&
    move.to &&
    move.from &&
    draft.projectId && {
      project: draft.projectId,
      from: move.from.id,
      machineId: move.to,
      path: move.at,
      approved: move.estimate?.ask?.key,
    };
  beginStart({
    id,
    draft: picks,
    content: $state.snapshot(draft.prompt.keep),
    continueFrom,
    prefill: placeOf(draft.prefill),
    replacing,
    stage:
      continueFrom && !picks.asks
        ? continuationStageWords.summarising
        : spawnWords.form.checkingFolder,
  });
  let run: Promise<unknown>;
  if (continueFrom) {
    run = continueIt(id, continueFrom, picks);
  } else if (fork) {
    run = forkIt(id, fork, picks);
  } else if (moving) {
    const { project, ...asked } = moving;
    stageStart(id, STARTING);
    askedFor(id);
    run = startMove(project, {
      ...asked,
      spawn: { harness: picks.harness, ...runOf(picks) },
      prompt: prompt.trim() ? prompt : undefined,
      ...picks.extras,
    }).then(
      (started) => {
        remember(picks);
        startedStart(id, started.targetInstanceId);
      },
      (cause: unknown) => {
        // What a yes covers changed since it was read: read it again.
        move.again();
        throw cause;
      }
    );
  } else {
    run = spawnAll(id, picks);
  }
  detach(
    run.catch((cause: unknown) => failStart(id, failureWords(cause))),
    "start"
  );
  return id;
}
