/**
 * A project's suggestions as the hub keeps them (core project-suggestions.ts):
 * its folder's suggestions.md, read with its stages, refused at a
 * `folder_write` that does not read, and one sent taken out of it.
 *
 * - **Read** with the stages view (tasks.ts) and on every commit that
 *   changes the file ({@link createProjectSuggestions}'s `folderCommitted`),
 *   which every open dashboard hears (`suggestions.changed`). A file that
 *   does not read offers nothing, and the hub's log says why.
 * - **Written** by the setup that sets the project up (the project-setup
 *   skill, step 6), by a session review its person sent (the project-review
 *   skill), and, for a project whose template was applied with no file yet,
 *   by the template's own list in the same commit (tasks.ts
 *   `templateApplied`). No model is asked for them.
 * - **Sent**: the person's send of one pressed into Caw's composer, its
 *   words as they stood or changed, takes it out of the file in one commit
 *   (`POST /api/projects/:id/suggestions/sent`).
 */

import {
  NO_SUGGESTIONS,
  type ProjectSuggestions,
  readSuggestions,
  SUGGESTIONS_FILE,
  type SuggestionsChangedFrame,
  suggestionsText,
} from "@cawco/core/project-suggestions";
import { Elysia, ElysiaStatus, problem, t } from "elysia";
import type { DbShape } from "./db";
import {
  changeFolderInTurn,
  type FolderChangeAsked,
  readFolderFile,
} from "./project-folder";
import { isProblem } from "./refusal";

/** The project's set as its folder holds it now; none when it holds no file, or one that does not read. */
export const readProjectSuggestions = async (
  projectId: string
): Promise<ProjectSuggestions> => {
  const file = await readFolderFile(projectId, SUGGESTIONS_FILE);
  if (file instanceof ElysiaStatus) {
    if (file.status !== 404) {
      console.warn(
        `[suggestions] ${projectId}: ${SUGGESTIONS_FILE} was not read: ${file.response.detail}`
      );
    }
    return NO_SUGGESTIONS;
  }
  const read = readSuggestions(file.content);
  if (!read.ok) {
    console.warn(
      `[suggestions] ${projectId}: ${SUGGESTIONS_FILE} offers nothing until it reads: ${read.problems.join(" ")}`
    );
    return NO_SUGGESTIONS;
  }
  return read.set;
};

/** A `folder_write` of suggestions.md refused with what does not read; undefined when it reads. */
export const suggestionsUnfit = (body: string | Uint8Array) => {
  const read = readSuggestions(
    typeof body === "string" ? body : new TextDecoder().decode(body)
  );
  return read.ok
    ? undefined
    : problem(422, {
        code: "suggestions-unfit",
        detail: `${SUGGESTIONS_FILE} was not written: ${read.problems.join(" ")}`,
      });
};

export interface ProjectSuggestionsDeps {
  /** Every open dashboard hears a project's set as it changes. */
  readonly broadcast: (frame: SuggestionsChangedFrame) => void;
  readonly db: Pick<DbShape, "project">;
}

export const createProjectSuggestions = ({
  broadcast,
  db,
}: ProjectSuggestionsDeps) => {
  /** Every open dashboard told the project's set as it stands. */
  const told = async (projectId: string): Promise<void> => {
    broadcast({
      kind: "suggestions.changed",
      projectId,
      suggestions: await readProjectSuggestions(projectId),
    });
  };

  /**
   * The person sent the suggestion whose words were `text` (as they stood or
   * changed): it goes from the file in one commit. Refused when the project
   * offers none with those words.
   */
  const sent = async (projectId: string, text: string) => {
    if (!db.project(projectId)) {
      return problem(404, {
        code: "suggestions-project-unknown",
        detail: `The hub keeps no project ${projectId}.`,
      });
    }
    const done = await changeFolderInTurn(projectId, async () => {
      const set = await readProjectSuggestions(projectId);
      const left = set.items.filter((item) => item.text !== text);
      if (left.length === set.items.length) {
        return problem(404, {
          code: "suggestion-unknown",
          detail: "That suggestion is not one this project offers now.",
        });
      }
      const change: FolderChangeAsked = {
        writes: [
          {
            path: SUGGESTIONS_FILE,
            content: suggestionsText({ ...set, items: left }),
          },
        ],
        deletes: [],
        message: `suggestions: “${text}” sent`,
      };
      const value: { ok: true } = { ok: true };
      return { change, value };
    });
    return isProblem(done) ? done : done.value;
  };

  return {
    sent,

    /** A commit changed `paths` in `projectId`'s folder: its set is told again when suggestions.md is among them. */
    folderCommitted: async (projectId: string, paths: ReadonlySet<string>) =>
      paths.has(SUGGESTIONS_FILE) ? await told(projectId) : undefined,
  };
};

export type ProjectSuggestionsShape = ReturnType<
  typeof createProjectSuggestions
>;

/** The person sent a suggestion they pressed into Caw's composer: it goes. */
export const suggestionRoutes = (suggestions: ProjectSuggestionsShape) =>
  new Elysia().post(
    "/api/projects/:id/suggestions/sent",
    {
      params: t.Object({ id: t.String() }),
      body: t.Object({ text: t.String({ minLength: 1 }) }),
    },
    ({ params, body }) => suggestions.sent(params.id, body.text)
  );
