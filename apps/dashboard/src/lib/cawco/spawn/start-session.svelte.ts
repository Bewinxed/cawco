/**
 * Start, as the New Session form presses it: the start is parked as it
 * begins (spawn/parked) and runs there, whatever becomes of the form. It
 * goes with the picks as they stood at the press, read once before anything
 * is awaited. A spawn goes to each machine in turn, each after the folder
 * read the form already holds (folder-read.ts), and the batch stops at the
 * first refusal; a fork, a continuation and a move go as the one ask each
 * is. What the hub refuses comes back as the start's failure, in its words.
 */

import { detach } from "@cawco/core/detach";
import { spawnWords } from "@cawco/core/words/spawn";
import { failureWords } from "#lib/platform/hub-read.js";
import { newId } from "#lib/platform/id.js";
import {
  type ContinueSource,
  continuationStageWords,
  type SessionDraft,
  startContinuation,
} from "../continue.svelte";
import { answeredOr } from "../hub/control";
import { startMove } from "../move.svelte";
import { placedOn } from "../projects";
import { rememberMachine, rememberSpawn } from "../spawnPrefs.svelte";
import { boardStore } from "../stores/board.svelte";
import { projectsStore } from "../stores/projects.svelte";
import {
  type ForkSource,
  forkSession,
  spawnSession,
} from "../stores/session-start.svelte";
import { folderRefusal, readFolder } from "./folder-read";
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

/** A move as Move it says yes to it, read at the press. */
interface MoveAsked {
  at: string | undefined;
  from: string;
  key: string | undefined;
  project: string;
  to: string;
}

/** The run a start names, each only when there is one: its mode, model and effort. */
const runOf = (picks: SessionDraft) => ({
  ...(picks.permissionMode ? { permissionMode: picks.permissionMode } : {}),
  ...(picks.usedModel && picks.usedModel !== "default"
    ? { model: picks.usedModel }
    : {}),
  ...(picks.effort ? { effort: picks.effort } : {}),
});

/** The prompt's images and attachments, each only when there are some. */
const extrasOf = ({ extras }: SessionDraft) => ({
  ...(extras.images ? { images: extras.images } : {}),
  ...(extras.attachments ? { attachments: extras.attachments } : {}),
});

/** A project a start on `machineId` belongs to: one with a place there. */
const attachable = (
  projectId: string | undefined,
  machineId: string
): string | undefined => {
  const project = projectId ? projectsStore.project(projectId) : null;
  return project && placedOn(project, machineId) ? project.id : undefined;
};

/** Why a start on `machineId` in `path` is refused there by its folder; "" when it goes. A machine not online is the hub's to judge. */
async function folderHeld(machineId: string, path: string): Promise<string> {
  const online = boardStore.machines.some(
    (row) => row.machineId === machineId && row.status === "online"
  );
  return online
    ? folderRefusal(machineId, path, await readFolder(machineId, path))
    : "";
}

/** What a start leaves its form with, remembered for the next. */
function remember(picks: SessionDraft): void {
  recordModelUse(picks.harness, picks.usedModel);
  rememberSpawn({
    harness: picks.harness,
    model: runOf(picks).model ?? "",
    permissionMode: picks.permissionMode,
    effort: picks.effort,
  });
  rememberMachine(picks.machineIds);
}

async function spawnAll(id: string, picks: SessionDraft): Promise<void> {
  // Each session's id, minted before it is asked for: a reload while the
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
    stageStart(id, continuationStageWords.starting);
    askedFor(id, instanceId);
    const started = await spawnSession({
      instanceId,
      machineId,
      cwd: picks.cwd,
      prompt: picks.prompt,
      extras: picks.extras,
      harness: picks.harness,
      ...runOf(picks),
      scratch: picks.scratch,
      ...(picks.clean ? { clean: true } : {}),
      bootstrap:
        picks.repo === undefined
          ? undefined
          : { repo: picks.repo, baseDir: picks.baseCwd },
      projectId: attachable(picks.projectId, machineId),
      ...(picks.account ? { account: picks.account } : {}),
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

async function forkIt(
  id: string,
  source: ForkSource,
  picks: SessionDraft
): Promise<void> {
  askedFor(id);
  const forked = await forkSession({
    ...source,
    ...runOf(picks),
    prompt: picks.prompt,
    extras: picks.extras,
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

/**
 * The hub summarises the source with the chosen summariser and starts the
 * new session with the form's picks, as a job it owns; the parked start
 * follows the job's stages.
 */
async function continueIt(
  id: string,
  source: ContinueSource,
  picks: SessionDraft
): Promise<void> {
  const [target = source.machineId] = picks.machineIds;
  const refused = await folderHeld(target, picks.baseCwd);
  if (refused) {
    failStart(id, refused);
    return;
  }
  const projectId = attachable(picks.projectId, target);
  askedFor(id);
  const job = await startContinuation(source, {
    ...(picks.asks
      ? { asksOnly: true }
      : {
          summarizer: {
            harness: picks.summarizer.harness,
            ...(picks.summarizer.model
              ? { model: picks.summarizer.model }
              : {}),
          },
        }),
    target: {
      machineId: target,
      cwd: picks.cwd,
      harness: picks.harness,
      ...runOf(picks),
      ...(picks.account ? { account: picks.account } : {}),
      ...(picks.scratch ? { scratch: picks.scratch } : {}),
      ...(picks.repo === undefined
        ? {}
        : { bootstrap: { repo: picks.repo, baseDir: picks.baseCwd } }),
      ...(projectId ? { projectId } : {}),
    },
    ...(picks.prompt.trim() ? { note: picks.prompt.trim() } : {}),
    // They ride the new session's opening message; the summariser reads
    // the note's words alone.
    ...extrasOf(picks),
  });
  followJob(id, job);
  if (!picks.asks) {
    recordModelUse(picks.summarizer.harness, picks.summarizer.model);
  }
  remember(picks);
}

/**
 * Move it: the hub moves the project to the machine and starts the session
 * there, as a job it owns; the yes said in the form goes with it.
 */
async function moveIt(
  id: string,
  move: MoveAsked,
  picks: SessionDraft,
  readAgain: () => void
): Promise<void> {
  stageStart(id, continuationStageWords.starting);
  askedFor(id);
  try {
    const started = await startMove(move.project, {
      from: move.from,
      machineId: move.to,
      ...(move.at ? { path: move.at } : {}),
      ...(move.key ? { approved: move.key } : {}),
      spawn: {
        harness: picks.harness,
        ...runOf(picks),
        ...(picks.account ? { account: picks.account } : {}),
      },
      ...(picks.prompt.trim() ? { prompt: picks.prompt } : {}),
      ...extrasOf(picks),
    });
    remember(picks);
    startedStart(id, started.targetInstanceId);
  } catch (cause) {
    // What moving does changed since it was read: read it again, so the
    // step shows what a yes now covers.
    readAgain();
    throw cause;
  }
}

/**
 * Parks the form's start in place of `replacing` (the failed start it
 * showed) and runs it there. Returns the parked start's id.
 */
export function startSession(
  draft: NewSessionDraft,
  replacing: string | null
): string {
  const picks: SessionDraft = {
    ...draft.picks,
    prompt: draft.prompt.text,
    extras: draft.prompt.extras(),
  };
  const { continueFrom, fork, prefill, estimate, moveTo } = draft;
  // The folder there is already the project's: the session starts in it.
  if (draft.movedAlready && estimate) {
    picks.baseCwd = estimate.path;
    picks.cwd = estimate.path;
  }
  const move: MoveAsked | null =
    draft.moving && moveTo && draft.projectId && draft.moveFrom
      ? {
          project: draft.projectId,
          from: draft.moveFrom.id,
          to: moveTo,
          at: draft.moveAt,
          key: estimate?.ask?.key,
        }
      : null;
  const id = newId();
  beginStart({
    id,
    draft: picks,
    content: $state.snapshot(draft.prompt.keep),
    ...(continueFrom ? { continueFrom } : {}),
    ...(prefill ? { prefill: placeOf(prefill) } : {}),
    replacing,
    stage:
      continueFrom && !picks.asks
        ? continuationStageWords.summarising
        : spawnWords.form.checkingFolder,
  });
  const readAgain = () => draft.readEstimateAgain();
  let run: Promise<void>;
  if (continueFrom) {
    run = continueIt(id, continueFrom, picks);
  } else if (fork) {
    run = forkIt(id, fork, picks);
  } else if (move) {
    run = moveIt(id, move, picks, readAgain);
  } else {
    run = spawnAll(id, picks);
  }
  detach(
    run.catch((cause: unknown) => failStart(id, failureWords(cause))),
    "start"
  );
  return id;
}
