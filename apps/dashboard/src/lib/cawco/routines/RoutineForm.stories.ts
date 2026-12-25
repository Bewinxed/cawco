/**
 * The routine form (Component Story Format 3, live components): a routine
 * made by hand on a project's Routines view, each state at 1440 and at 390.
 * It stands on one hub (routine-form-fixture.ts): the project's two
 * delegate types; a schedule read back as the hub reads it, the week's runs
 * of a common schedule on the reader's clock; a custom schedule it can't
 * read, refused as the hub refuses one; and a create that never ends
 * (Saving). A story whose hub answers otherwise names a project of its own
 * there. The fleet has three machines, one of them offline. The meta's args
 * are every story's; a story's own args are what it changes.
 */

import type { CanvasQueries, UserEvent } from "@cawco/core/stage-play";
import { routinesWords } from "@cawco/core/words/routines";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import RoutineForm from "./RoutineForm.svelte";
import {
  CREATE_DOWN,
  FORM_PROJECT,
  ROUTINE_FORM_HUB,
  SYNCED,
  TWICE_WEEKDAYS,
  TYPES_DOWN,
  typesBack,
} from "./routine-form-fixture";

/** What a flow's `play` is handed on the canvas (core stage-play.ts). */
interface Play {
  canvas: CanvasQueries;
  update: (next: Record<string, unknown>) => Promise<void>;
  userEvent: UserEvent;
}

const CREATE = new RegExp(`^${routinesWords.createRoutine}`, "u");

/** Create pressed on the filled form. */
const pressCreate = async ({ canvas, userEvent }: Play) => {
  await userEvent.click(canvas.getByRole("button", { name: CREATE }));
};

/** A prompt three times the usual length, in one paragraph, for the narrow frames. */
const LONG_PROMPT =
  "Read every issue opened or reopened in the northwind-logistics/customer-onboarding-portal repository since the last run, including the ones filed by the support bot from the shared inbox, label each one with its area (billing, onboarding, notifications, admin, infrastructure) and its severity, close the exact duplicates with a link to the issue they repeat, and end with a short list of the ones that need me today, each with one sentence on why and a link: https://github.com/northwind-logistics/customer-onboarding-portal/issues?q=is%3Aopen+label%3Aneeds-triage+sort%3Acreated-desc";

/** The longest name the hub takes (its `SESSION_TITLE_MAX`, 64), as a person writes one. */
const LONGEST_NAME = "Weekly triage of each onboarding portal's issues";

const filled = {
  name: "Triage new onboarding issues",
  prompt: LONG_PROMPT,
  cron: "0 9 * * 1-5",
  delegateType: "medium",
};

/** A scanner on two machines, its findings filed. */
const scans = {
  name: "Vulnerable packages on the homelab",
  target: "tasks" as const,
  check: "~/bin/grype-findings --json-lines --min-severity high",
  checkOn: ["build-box", "cloud-runner"],
  cron: "0 7 * * *",
};

const unreadable = { ...filled, cron: "every weekday at 9" };

/** The hub didn't answer: try again. */
const unanswered = routinesWords.createFailed(
  "The hub didn't answer (502).",
  routinesWords.fixTryAgain
);

/** The hub knows no such type: choose another. */
const noType = routinesWords.createFailed(
  "No delegate type “research”. Available: medium.",
  routinesWords.fixType
);

export default {
  title: "Routines/Routine form",
  component: RoutineForm,
  args: {
    projectId: FORM_PROJECT,
    focus: false,
    oncreated: () => undefined,
    oncancel: () => undefined,
  },
  async beforeEach() {
    await standHub({ http: ROUTINE_FORM_HUB });
    const { holdMachines } = await import("#lib/cawco/stores/board.svelte.js");
    const { machine } = await import("#lib/cawco/sidebar-fixture.js");
    const now = Date.now();
    holdMachines([
      machine("m-build-box", "build-box", "linux", "online", now),
      machine("m-studio", "studio-mac", "darwin", "online", now),
      machine("m-cloud", "cloud-runner", "linux", "offline", now),
    ]);
  },
};

/** Nothing typed yet. When starts at Every day, 09:00. */
export const JustOpened = { parameters: { viewport: 1440 } };

/** Everything filled in, with a long prompt. */
export const FilledIn = {
  args: { draft: filled },
  parameters: { viewport: 1440 },
};

/** Each run starts an orchestrator instead of a delegate. */
export const RunsAnOrchestrator = {
  args: { draft: { ...filled, target: "orchestrator" as const } },
  parameters: { viewport: 1440 },
};

/** Each run files what a command prints, on two machines, with no session. */
export const FilesTasks = {
  args: { draft: scans },
  parameters: { viewport: 1440 },
};

/** The same in a project whose tasks sync both ways with GitHub Issues: its findings stay here. */
export const FilesTasksSynced = {
  name: "File tasks, project synced",
  args: { draft: scans, projectId: SYNCED },
  parameters: { viewport: 1440 },
};

/** Create routine pressed with no command written and no machine chosen. */
export const FilesTasksMissing = {
  name: "File tasks, nothing given",
  args: {
    attempted: true,
    draft: { name: scans.name, target: "tasks" as const },
  },
  parameters: { viewport: 1440 },
};

/** Every week, on Mondays at 07:30. */
export const EveryWeek = {
  args: { draft: { ...filled, cron: "30 7 * * 1" } },
  parameters: { viewport: 1440 },
};

/** Every hour, so no day or time to choose. */
export const EveryHour = {
  args: { draft: { ...filled, cron: "0 * * * *" } },
  parameters: { viewport: 1440 },
};

/** A custom schedule the hub could read: twice a day on weekdays. */
export const CustomSchedule = {
  args: { draft: { ...filled, cron: TWICE_WEEKDAYS } },
  parameters: { viewport: 1440 },
};

/** A schedule written in words, “every weekday at 9”, which can't be read. */
export const InvalidSchedule = {
  name: "Schedule can't be read",
  tags: ["failure"],
  args: { draft: unreadable },
  parameters: { viewport: 1440 },
};

export const InvalidSchedulePhone = {
  args: { draft: unreadable },
  parameters: { viewport: 390 },
};

/** Create routine pressed; the hub is still making it. */
export const Creating = {
  args: { draft: filled, saving: true },
  parameters: { viewport: 1440 },
  from: "FilledIn",
  play: pressCreate,
};

export const CreatingPhone = {
  args: { draft: filled, saving: true },
  parameters: { viewport: 390 },
};

/** Create routine pressed, and the hub didn't answer (502). */
export const FailedSave = {
  name: "Hub didn't answer",
  args: { draft: filled, failure: unanswered },
  parameters: { viewport: 1440 },
  tags: ["failure"],
  from: "FilledIn",
  play: async (context: Play) => {
    // This project's hub refuses the create a moment after it is asked.
    await context.update({ projectId: CREATE_DOWN });
    await pressCreate(context);
    await context.userEvent.wait(800);
  },
};

export const FailedSavePhone = {
  args: { draft: filled, failure: unanswered },
  parameters: { viewport: 390 },
};

/** The hub knows no delegate type “research”. */
export const DelegateTypeRefused = {
  tags: ["failure"],
  args: { draft: filled, failure: noType },
  parameters: { viewport: 1440 },
};

/** The project's delegate types couldn't be read (502), so each run takes the hub's pick. */
export const TypesUnread = {
  name: "Types couldn't be read",
  tags: ["failure"],
  args: { draft: filled, projectId: TYPES_DOWN },
  parameters: { viewport: 1440 },
};

/** The hub answering again: Retry under the types it couldn't read reads them, and medium's line comes back. */
export const TypesReadAgain = {
  name: "Types read again",
  args: { draft: filled },
  parameters: { viewport: 1440 },
  from: "TypesUnread",
  play: async ({ canvas, update, userEvent }: Play) => {
    // A project whose hub refuses its types once more, then reads them.
    await update({ projectId: typesBack() });
    await userEvent.wait(300);
    await userEvent.click(
      canvas.getByRole("button", { name: routinesWords.retry })
    );
  },
};

/** The longest name the hub takes (48 characters), with the long prompt. */
export const LongestName = {
  args: { draft: { ...filled, name: LONGEST_NAME } },
  parameters: { viewport: 1440 },
};

/** The shortest a routine is written: a word for its name, a sentence for what it does. */
export const ShortestText = {
  args: {
    draft: { ...filled, name: "Triage", prompt: "Triage new issues." },
  },
  parameters: { viewport: 1440 },
};
