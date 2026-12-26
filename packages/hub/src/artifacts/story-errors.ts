/**
 * An error a design's story throws where its build is drawn (the design
 * graph in the panel, a decision page's Preview, a reply block's): the page
 * reports it as its fault (preview overlay/faults.ts), and it is told to the design's agent as
 * its stage's own errors are (marks.ts `errorsOwed`): once a build, however
 * many Previews, reloads or viewers meet it, never one the stage has told
 * already, and only while the hub holds the build it was met in, so a frame
 * of an older build wakes nobody about code that has changed since.
 */

import {
  heardAs,
  type PageFault,
  type PageFaultsKept,
} from "@cawco/core/page-faults";
import { type StageError, storyRefOf } from "@cawco/core/stage";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import { heldBuild } from "../stage-builds-kept";

/** A problem of a sheet's that a delivery tells: its stage's, or one its build threw as it was drawn (`previewed`, the key it is heard by). */
export interface OwedError extends StageError {
  previewed?: string;
}

/** What opens the key of a story's error heard, before its build's: `errorsHeard` keeps those of the build held alone. */
const HEARD = "previewed:";

/** The browser's word that a size observer's callbacks were put off a frame: it stops nothing, and no code of the story's threw it. */
const DEFERRED = /^ResizeObserver loop /u;

/** Whether `fault` is an error a story threw, which its design's agent is told. */
export const storyThrew = (
  fault: PageFault
): fault is Extract<PageFault, { kind: "error" }> =>
  fault.kind === "error" && !DEFERRED.test(fault.message);

/** What Previews met in the build the hub holds of design `id`, of what is `kept`; null when that is another build's, or none. */
export const heldFaults = (
  id: string,
  kept: PageFaultsKept | undefined
): PageFaultsKept | null =>
  kept?.build !== undefined && heldBuild(id)?.built.key === kept.build
    ? kept
    : null;

/** Whether the stage has told `message`, standing now (`staged`) or heard before (`heard`, marks.ts `errorKey`), each of its story's throws ending in what it threw. */
const toldByStage = (
  message: string,
  staged: readonly StageError[],
  heard: ReadonlySet<string>
): boolean =>
  staged.some((error) => heardAs(error.message, message)) ||
  [...heard].some((key) => !key.startsWith(HEARD) && heardAs(key, message));

/** Whether a session has heard `error`, a page's on the live stage, already as the build held drew it. */
export const heardFromBuild = (
  error: StageError,
  heard: Iterable<string>
): boolean =>
  error.kind === "page" &&
  [...heard].some(
    (key) =>
      key.startsWith(HEARD) &&
      heardAs(error.message, key.slice(key.indexOf(":", HEARD.length) + 1))
  );

/** The errors Previews met in design `id`'s build held that its agent has not heard: each filed under its story's states file. */
export function storyErrorsOwed(
  id: string,
  kept: PageFaultsKept | undefined,
  staged: readonly StageError[],
  heard: ReadonlySet<string>
): OwedError[] {
  const held = heldFaults(id, kept);
  return (held?.faults ?? []).filter(storyThrew).flatMap((fault) => {
    const drawn = (fault.stories ?? []).map(storyRefOf);
    const file = drawn[0]?.file ?? fault.file ?? "";
    const previewed = `${HEARD}${held?.build}:${fault.message}`;
    return heard.has(previewed) || toldByStage(fault.message, staged, heard)
      ? []
      : [
          {
            column: null,
            file,
            frame: null,
            kind: "page" as const,
            line: null,
            message: stageRenderWords.buildThrew(
              drawn.map(({ story }) => story),
              fault.message
            ),
            previewed,
            sheets: [file],
          },
        ];
  });
}

/** `heard` with a delivery's story errors `told` in it, those of builds before theirs let go. */
export function heardWith(heard: string[], told: string[]): string[] {
  const [one] = told.filter((key) => key.startsWith(HEARD));
  const build = one?.slice(0, one.indexOf(":", HEARD.length) + 1);
  const standing = build
    ? heard.filter((key) => !key.startsWith(HEARD) || key.startsWith(build))
    : heard;
  return [...new Set([...standing, ...told])];
}
