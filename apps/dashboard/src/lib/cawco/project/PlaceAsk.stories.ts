/**
 * Where a project's work runs, as its board asks it while it has no folder:
 * the machine, a new folder or one that is there, and what adding it does.
 */
import PlaceAsk from "./PlaceAsk.svelte";
import { PlaceAskDraft, type PlaceAskHub } from "./place-ask.svelte";

const MACHINES = [
  {
    id: "m-atlas",
    name: "atlas",
    online: true,
    os: "linux-x64",
    home: "/home/mara",
  },
  {
    id: "m-quarry",
    name: "quarry",
    online: true,
    os: "darwin-arm64",
    home: "/Users/mara",
  },
  {
    id: "m-kestrel",
    name: "kestrel",
    online: false,
    os: "linux-x64",
    home: "/home/mara",
  },
];

/** A hub whose machines answer as the story says. */
const answering = (over: Partial<PlaceAskHub>): PlaceAskHub => ({
  connect: () => Promise.resolve(),
  make: () => Promise.resolve(),
  previewExisting: (_machine, path) =>
    Promise.resolve({
      forecast: {
        state: "ready",
        lines: [
          `${path} on atlas becomes one of this project's folders.`,
          "Your folder is never removed by this project.",
        ],
      },
      joins: null,
      tell: "",
    }),
  previewNew: () =>
    Promise.resolve({
      approved: null,
      forecast: { state: "ready", lines: ["A new, empty folder."] },
    }),
  ...over,
});

const opened = (
  over: Partial<PlaceAskHub> = {},
  at: { machineId: string | null; path: string | null } = {
    machineId: "m-atlas",
    path: null,
  }
) => new PlaceAskDraft(answering(over), "Private office", at);

export default {
  title: "Onboarding/Where its work runs",
  component: PlaceAsk,
  args: { card: true, machines: MACHINES, draft: opened() },
  parameters: { viewport: 720 },
};

/** No machine picked yet. */
export const Unanswered = {
  args: { draft: opened({}, { machineId: null, path: null }) },
};

/** A new folder on atlas: nothing to copy, so it is empty. */
export const NewFolder = {};

/** The code is on GitHub and the machine that holds a copy is away: what comes, and what stays. */
export const NewFromGitHub = {
  args: {
    draft: opened({
      previewNew: () =>
        Promise.resolve({
          approved: null,
          forecast: {
            state: "ready",
            lines: [
              "A copy of github.com/mara/lantern, as last pushed.",
              "Changes only on kestrel stay there.",
            ],
          },
        }),
    }),
  },
};

/** The session that made the project named a folder: the person's to add. */
export const Suggested = {
  args: {
    suggested: true,
    draft: opened({}, { machineId: "m-atlas", path: "/home/mara/office" }),
  },
};

/** Its files are only on a machine that is offline. */
export const FilesAway = {
  args: {
    draft: opened({
      previewNew: () =>
        Promise.reject(
          new Error(
            "Private office's files are only on kestrel, which is away. Connect a folder that has them, or wait."
          )
        ),
    }),
  },
};

/** The copy on its way. */
export const Copying = {
  args: {
    oncalloff: () => undefined,
    copy: { machine: "atlas", progress: "120 MB of 1.4 GB", failed: null },
  },
};

/** The copy stopped, with git's own line. */
export const CopyStopped = {
  args: {
    onretry: () => undefined,
    oncalloff: () => undefined,
    copy: {
      machine: "atlas",
      progress: null,
      failed: {
        reason: "Fetching failed",
        details: "fatal: could not read Username for 'https://github.com'",
      },
    },
  },
};
