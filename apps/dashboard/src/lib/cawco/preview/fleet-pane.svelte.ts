/**
 * The pane's reads off the fleet store (pane-fleet.ts): the session panel
 * beside a conversation, where the app's one socket already holds them all.
 * The app's layout sets it for every pane under it.
 */

import { detach } from "@cawco/core/detach";
import { askedOn } from "@cawco/core/element-asks";
import { answeredQuestionInput } from "@cawco/core/question";
import type { NeutralSessionInfo } from "@cawco/core/session-messages";
import type { FolderReader } from "#lib/components/features/DirectoryPicker.svelte";
import { didntAnswer } from "../hub/control";
import { conversationHref } from "../links";
import { openReference } from "../reference-open.svelte";
import { followReference, referenceFace } from "../references";
import { asksStore } from "../stores/asks.svelte";
import { boardStore } from "../stores/board.svelte";
import { browsersStore } from "../stores/browsers.svelte";
import { changingStore, raiseChanging } from "../stores/changing.svelte";
import { submitCommand } from "../stores/commands.svelte";
import { machineFs } from "../stores/machines";
import { closePreview, previewsStore } from "../stores/previews.svelte";
import { sessionsState } from "../stores/sessions.svelte";
import { storedStore } from "../stores/stored.svelte";
import { paneDrafts } from "../transcript/composer-draft.svelte";
import { speakerName } from "../transcript/speaker";
import { TRY_AGAIN } from "../unanswered";
import type { PaneFleet, PaneMachine } from "./pane-fleet";
import { pinQuestions } from "./pin-questions";

/** A machine's folders over the app's socket, opening on where it was working last. */
const fleetFolders: FolderReader = {
  list: (machineId, path) => machineFs(machineId, "list", path),
  unanswered: (machineId, missed) =>
    didntAnswer(machineId, missed, {
      missed: "the folder's listing didn't come back",
      again: TRY_AGAIN,
    }),
  recent: (machineId) =>
    storedStore
      .storedOn(machineId)
      .reduce<NeutralSessionInfo | null>(
        (best, info) =>
          info.cwd && (!best || info.lastModified > best.lastModified)
            ? info
            : best,
        null
      )?.cwd ?? null,
};

const machines = $derived<PaneMachine[]>(
  boardStore.machines.map((machine) => ({
    machineId: machine.machineId,
    hostname: machine.hostname,
    os: machine.os,
    online: machine.status === "online",
  }))
);

export const fleetPane: PaneFleet = {
  // Every ask the person holds is the asks store's; one on an artifact's
  // elements is answered as any of his answers is.
  questions: (artifactId) =>
    asksStore.blocked.flatMap(({ instanceId, request }) =>
      askedOn(request.input.on)?.artifact === artifactId
        ? [
            {
              instanceId,
              requestId: request.requestId,
              input: request.input,
              ...(request.raisedAt === undefined
                ? {}
                : { raisedAt: request.raisedAt }),
            },
          ]
        : []
    ),
  answerQuestion: (question, answers) => {
    const machineId =
      boardStore.instanceIndex.byId.get(question.instanceId)?.machineId ??
      sessionsState.sessions[question.instanceId]?.machineId;
    if (!machineId) {
      return;
    }
    submitCommand(question.instanceId, machineId, {
      kind: "permission.answer",
      intent: {
        requestId: question.requestId,
        result: {
          behavior: "allow",
          updatedInput: answeredQuestionInput(question.input, answers),
        },
      },
    });
  },
  changing: (artifactId) => {
    const questions = changingStore.on(artifactId);
    const of = questions.find((one) => one.state === "working") ?? questions[0];
    if (!of) {
      return null;
    }
    const asked = questions.find((one) => one.of === null);
    return {
      of,
      ...(asked
        ? {
            showQuestion: () =>
              detach(raiseChanging(asked), "bring the design's question up"),
          }
        : {}),
    };
  },
  // A browser artifact's key is its page (core `ArtifactKind`), on the
  // session's machine: the hub's artifact-session frame reads it the same way.
  browser: (instanceId) => {
    const shown = previewsStore.previews[instanceId];
    const key =
      shown?.artifact.kind === "browser" &&
      shown.source &&
      "page" in shown.source
        ? shown.source.page
        : null;
    const machineId = boardStore.instanceIndex.byId.get(instanceId)?.machineId;
    return (
      (key &&
        browsersStore.browsers?.find(
          (one) => one.key === key && one.machineId === machineId
        )) ||
      null
    );
  },
  preview: (instanceId) => previewsStore.previews[instanceId],
  session: (instanceId) => boardStore.instanceIndex.byId.get(instanceId),
  threadQuestions: pinQuestions,
  wakeCaw: () => import("../project/CawWake.svelte"),
  decisionFoot: () => import("../decisions/DecisionFoot.svelte"),
  get machines() {
    return machines;
  },
  working: (instanceId) => asksStore.activityOf(instanceId) === "working",
  sessionHref: (instanceId) =>
    conversationHref(instanceId, boardStore.instanceIndex),
  closePreview,
  // The conversation's composer beside the pane, while it stands.
  composer: (instanceId) => {
    const draft = paneDrafts.get(instanceId);
    return draft
      ? {
          agent: speakerName(
            boardStore.instanceIndex.byId.get(instanceId)?.harness
          ),
          ask: (words) => draft.ask(words),
        }
      : undefined;
  },
  folders: fleetFolders,
  browserView: () => import("./BrowserView.svelte"),
  composers: true,
  // A page's references read and open as their chips do in a conversation.
  links: {
    faces: () => Promise.resolve(referenceFace),
    follow: followReference,
    openArtifact: (artifactId, here) =>
      openReference(artifactId, { top: true }, here),
  },
};
