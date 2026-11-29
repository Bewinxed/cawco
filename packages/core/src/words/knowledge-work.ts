/**
 * What a project's Home says (dashboard project/knowledge/): what needs the
 * person, what is working and what finished lately, each workstream by its
 * task, a decision page by its title; and the rail's view of the project's folder,
 * the files the work reads and makes. A file's name, a path or a task's
 * title is set as it is written; the words around it are composed prose.
 */
import { commonWords } from "./common";

export const knowledgeWorkWords = {
  /** The project's view of its workstreams, first in its views. */
  homeTab: "Home",
  /** Home's groups, in the order they stand. */
  needsYou: commonWords.needsYou,
  working: "Working",
  finished: "Recently finished",
  /** A row waiting on an ask Home cannot answer in place: it opens where it is answered. */
  answer: "Answer",
  /** A decision page with cards still to pick: it opens on the Decisions tab. */
  review: "Review",
  /** A question of Caw’s own, by who asks it. */
  cawAsks: "Caw",
  /** A finished workstream whose task was dropped, with why when it said. */
  dropped: (reason: string | null) =>
    reason ? `Dropped: ${reason}` : "Dropped",
  /** A finished workstream that left two copies of a file to pick between. */
  clash: (name: string) => `Two copies of ${name} kept`,
  /** Run again’s button, and the sheet it opens. */
  runAgain: "Run again",
  runAgainFor: (title: string) => `Run “${title}” again`,
  runNow: "Run now",
  makeRoutine: "Make it a routine",
  /** Run it now, while the hub starts its session again. */
  runningAgain: "Starting…",
  /** Run it now refused, said under its row with the hub’s reason. */
  runAgainRefused: (title: string, why: string) =>
    `“${title}” didn’t start. ${why}.`,
  /** The words Caw’s composer opens with for each, editable before they go. */
  runNowAsk: (title: string) =>
    `Run “${title}” again on the folder’s current files.`,
  routineAsk: (title: string) =>
    `Make “${title}” a routine that runs on a schedule.`,
  /** A decision page’s cards still to pick, on its row. */
  pageWaits: (open: number) => `${open} open`,

  // --- the rail's files -----------------------------------------------------

  /** The rail's switch between the fleet and the project's folder. */
  railSwitch: "Sidebar shows",
  fleet: "Fleet",
  projectFiles: (project: string) => `${project} files`,
  /** The filter over the folder's files. */
  filterLabel: (project: string) => `Filter ${project} files`,
  filterPlaceholder: "Filter files",
  clearFilter: "Clear filter",
  /** Add a file from this device into the folder. */
  addLabel: (project: string) => `Add files to ${project}`,
  adding: "Adding…",
  addFailed: (name: string, why: string) => `Couldn’t add ${name}. ${why}`,
  /** What a file is to the work now, on its row. */
  marks: {
    live: "Live",
    new: "New",
    edited: "Edited",
    clash: "2 copies",
  },
  /** Said whole for a screen reader and a pointer resting on the mark. */
  markTitles: {
    live: "Being written now",
    new: "Not opened yet",
    edited: "Changed since you opened it",
    clash: "Pick one or keep both",
  },
  /** The folder holds no file. */
  emptyFolder: "No files yet. Add one, or ask Caw to make one.",
  /** The filter matches nothing. */
  noMatch: (words: string) => `No files match “${words}”.`,
  /** The folder could not be listed. */
  unread: (why: string) => `Couldn’t list files. ${why}`,
  retry: "Retry",
  /** The listing stopped at the hub’s cap. */
  truncated: (shown: number) =>
    `Showing the first ${shown.toLocaleString("en")} files.`,
  /** The rows under the files: the project’s rules and its connections. */
  styleRules: "Style & rules",
  connectApps: "Connect apps",
  /** The phone’s bar: the folder, in the rail’s sheet. */
  filesSheet: "Project files",
};
