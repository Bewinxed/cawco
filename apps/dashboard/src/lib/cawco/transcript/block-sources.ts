/**
 * Where a reply's blocks read their media (tsk-330, views/openui/
 * block-media.ts), for the session `session()` names:
 * - a file by its absolute path from the session's machine, through the
 *   route `show_image` and a tool row's gallery read it by (`GET
 *   /api/agents/:machineId/media`); a relative path from the session's
 *   project's folder (`GET /api/projects/:id/folder/raw`, `folderRawFile`,
 *   as a report's outputs are drawn); anything else none (core
 *   `blockFile`);
 * - a picture full size in the dashboard's Lightbox;
 * - a Preview's page or design among the session's artifacts as Files
 *   reads them: a page loaded from the origin that serves it
 *   (preview/page-source.ts); a design drawn from its build, followed as
 *   it moves (graph/design-drawing.ts), joined live, its pick written as
 *   the graph's head writes it, and opened on its graph in the session's
 *   panel; either's still the picture the hub kept of it as the block's
 *   version was written (core block-stills.ts);
 * - a Pick's question among the session's parked asks (its open one, by
 *   the block and Pick it carries, core asks.ts `block`) and its record
 *   (block-picks.svelte.ts), answered as the composer answers a question
 *   (stores/commands.svelte.ts `permission.answer`).
 */

import { blockStillKey } from "@cawco/core/block-stills";
import { type BlockPickRecord, blockFile } from "@cawco/core/inline-blocks";
import { isRecord } from "@cawco/core/is-record";
import { projectPagePlace } from "@cawco/core/preview/routes";
import { answeredQuestionInput } from "@cawco/core/question";
import { parkedWords } from "@cawco/core/words/parked";
import { transcriptWords } from "@cawco/core/words/transcript";
import { hub } from "#lib/platform/hub.js";
import { hubFile } from "#lib/platform/hub-file.js";
import { failureWords } from "#lib/platform/hub-read.js";
import { blockStillUrl, showArtifact } from "../artifact-api";
import { artifactsOf, readArtifacts } from "../files/files.svelte";
import { followDrawing, tellDrawnShape } from "../graph/design-drawing";
import { lightbox } from "../lightbox/lightbox-state.svelte";
import { type ArtifactDoc, joinArtifact } from "../preview/artifact-doc";
import { pageSource } from "../preview/page-source";
import { folderRawFile } from "../project-tasks";
import { answerFor, submitCommand } from "../stores/commands.svelte";
import { revealPreview } from "../stores/previews.svelte";
import type { PendingPermission } from "../stores/sessions.svelte";
import type { BlockSources } from "../views/openui/block-media";
import { blockPicksOf } from "./block-picks.svelte";

/** The session a reply's blocks stand in: its id, its machine, its project, and the asks parked on it. */
export interface BlockSession {
  instanceId: string;
  machineId: string;
  /** Its parked asks, as its composer holds them: a Pick's open question among them. */
  pending: readonly PendingPermission[];
  projectId?: string | null;
}

/** The block and Pick a parked question stands in (core asks.ts `block`); null for any other ask. */
const pickOf = (
  request: PendingPermission
): { name: string; pick: string } | null => {
  const { block } = request.input;
  return isRecord(block) &&
    typeof block.name === "string" &&
    typeof block.pick === "string"
    ? { name: block.name, pick: block.pick }
    : null;
};

/** The question a parked block question asks, by its text: what its answer is keyed by. */
const questionOf = (
  request: PendingPermission
): { multiple: boolean; text: string } | null => {
  const [first] = Array.isArray(request.input.questions)
    ? request.input.questions
    : [];
  return isRecord(first) && typeof first.question === "string"
    ? { text: first.question, multiple: first.multiSelect === true }
    : null;
};

/** Why the last answer sent to a Pick was not taken, in words; null while none failed. */
const refusedOf = (sent: ReturnType<typeof answerFor>): string | null => {
  if (sent?.stage !== "failed") {
    return null;
  }
  return sent.reason
    ? transcriptWords.blockPickRefusedAnswer(sent.reason)
    : transcriptWords.blockPickNotSent;
};

export const transcriptSources = (
  session: () => BlockSession
): BlockSources => {
  let asked = false;
  /** Names a Preview found no artifact under, each read for once. */
  const sought = new Set<string>();
  /** A Pick's parked question, by the block and Pick it stands in. */
  const parkedPick = (block: string, pick: string) =>
    session().pending.find((request) => {
      const at = pickOf(request);
      return at?.name === block && at.pick === pick;
    }) ?? null;
  /** Every parked block question of the session, as one key: a change reads the records again. */
  const parkedKey = () =>
    session()
      .pending.filter((request) => pickOf(request) !== null)
      .map((request) => request.requestId)
      .join("\n");
  return {
    src: (file) => {
      const named = blockFile(file);
      if (!named) {
        return null;
      }
      const { machineId, projectId } = session();
      if (named.on === "folder") {
        return projectId ? folderRawFile(projectId, named.path) : null;
      }
      return hubFile(hub.api.agents({ machineId }).media, {
        path: named.path,
      });
    },
    open: (shots, index) => {
      lightbox.open({ kind: "image", shots, index });
    },
    pages: {
      list: () => {
        const { instanceId } = session();
        const read = artifactsOf(instanceId);
        if (!(read || asked)) {
          asked = true;
          queueMicrotask(() => readArtifacts(instanceId));
        }
        return read?.list ?? undefined;
      },
      frame: (page) =>
        pageSource({ artifact: page.id }, projectPagePlace(page.id)),
      follow: (design, heard) =>
        followDrawing(session().instanceId, design.id, heard),
      tell: (design, told) =>
        tellDrawnShape(session().instanceId, design.id, told),
      still: (artifact, block, source, file) => {
        const key = blockStillKey(block, source, file);
        return {
          light: blockStillUrl(artifact.id, key, "light"),
          dark: blockStillUrl(artifact.id, key, "dark"),
        };
      },
      seek: (name) => {
        if (sought.has(name)) {
          return;
        }
        sought.add(name);
        queueMicrotask(() => readArtifacts(session().instanceId));
      },
      open: async (artifact) => {
        const { instanceId } = session();
        try {
          await showArtifact(instanceId, artifact.id);
          revealPreview(instanceId);
          return null;
        } catch (error) {
          return failureWords(error);
        }
      },
      join: (design, onChoices) => {
        let held = false;
        const doc: ArtifactDoc = joinArtifact(
          session().instanceId,
          design.id,
          (view) => {
            held = true;
            onChoices(view.choices);
          },
          () => undefined,
          () => undefined
        );
        return {
          keep: (key, file) =>
            held ? doc.keep(key, file) : parkedWords.joining,
          destroy: () => doc.destroy(),
        };
      },
    },
    picks: {
      of: (block, pick) => {
        const { instanceId } = session();
        const open = parkedPick(block, pick);
        const read = blockPicksOf(instanceId, parkedKey());
        const record: BlockPickRecord | null =
          read?.picks.findLast(
            (one) => one.block === block && one.pick === pick
          ) ?? null;
        const sent = open ? answerFor(open.requestId) : null;
        return {
          open: open !== null,
          record:
            open && record?.askId !== open.requestId
              ? {
                  askId: open.requestId,
                  block,
                  pick,
                  state: "open",
                  outcome: null,
                  answers: [],
                  by: null,
                }
              : record,
          refused: refusedOf(sent),
        };
      },
      answer: (block, pick, labels) => {
        const open = parkedPick(block, pick);
        const question = open && questionOf(open);
        if (!(open && question)) {
          return transcriptWords.blockPickClosed;
        }
        const { instanceId, machineId } = session();
        submitCommand(instanceId, machineId, {
          kind: "permission.answer",
          intent: {
            requestId: open.requestId,
            result: {
              behavior: "allow",
              updatedInput: answeredQuestionInput(open.input, {
                [question.text]: question.multiple ? labels : (labels[0] ?? ""),
              }),
            },
          },
        });
        return null;
      },
    },
  };
};
