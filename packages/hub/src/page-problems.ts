import type { problem } from "elysia";
import type { BuiltProgram, buildProgram } from "./decision-program";
import type { AwayProblem, SilentProblem } from "./machine-answers";
import type { changeFolderFiles, readFolderFile } from "./project-folder";
import type { ProblemsOf } from "./refusal";

/** Why a page's source was not read from, or kept in, its project's folder: the folder's own problems (project-folder.ts). */
export type PageFolderProblem =
  | ProblemsOf<ReturnType<typeof readFolderFile>>
  | ProblemsOf<ReturnType<typeof changeFolderFiles>>;

/** Why a page's source was not found, or not said, where it was asked from (artifact-pages.ts `artifactPageSources`, `programFrom`). */
type PageSourceProblem =
  | ReturnType<
      typeof problem<400, { code: "page-program-missing"; detail: string }>
    >
  | ReturnType<
      typeof problem<400, { code: "page-source-unnamed"; detail: string }>
    >
  | ReturnType<
      typeof problem<404, { code: "page-source-missing"; detail: string }>
    >
  | ReturnType<
      typeof problem<404, { code: "page-unpublished"; detail: string }>
    >
  | AwayProblem
  | SilentProblem;

/** Why a page can't show what its Canvas and Preview pieces name (artifacts/service.ts `mediaHeld`, `mediaBuilt`): one its session may not draw, or a design with no build. */
export type PageMediaProblem =
  | ReturnType<
      typeof problem<422, { code: "artifact-media-unfit"; detail: string }>
    >
  | ReturnType<
      typeof problem<422, { code: "artifact-media-unbuilt"; detail: string }>
    >;

/** A page built, or why not (artifact-pages.ts `buildArtifactPage`): the source's, the folder's, the program's, or the page's own. */
export type PageBuilt =
  | { html: string; program?: BuiltProgram }
  | PageFolderProblem
  | PageSourceProblem
  | ProblemsOf<ReturnType<typeof buildProgram>>
  | ReturnType<typeof problem<422, { code: "page-unbuilt"; detail: string }>>
  | PageMediaProblem;
