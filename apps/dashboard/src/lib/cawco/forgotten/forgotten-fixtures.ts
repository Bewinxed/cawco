/**
 * What this hub's trash held on 2026-11-04, as `GET /api/projects/forgotten`
 * listed it: two projects forgotten with their names and eighteen folders
 * forgotten before the hub kept names; and rows restores held back, as
 * `GET /api/projects/held` lists them. Forgotten projects' stories and its
 * preview (`/dev/project-ends`) draw from it.
 */

import type {
  ForgottenBrings,
  ForgottenFolderHints,
  ForgottenPlace,
  ForgottenProject,
  HeldRows,
  RestoreHeldRow,
} from "@cawco/core/forgotten-project";

/** The clock the dates read against: the evening the list was read. */
export const NOW = Date.parse("2026-11-04T21:00:00Z");

/** Nothing but its folder, as a folder forgotten before names brings. */
const brings = (over: Partial<ForgottenBrings> = {}): ForgottenBrings => ({
  folder: true,
  tasks: 0,
  pages: 0,
  sessions: 0,
  routines: 0,
  places: 0,
  rows: 0,
  settings: false,
  account: null,
  browsers: 0,
  memoryDocs: 0,
  notes: 0,
  rules: 0,
  tasksIn: null,
  ...over,
});

/** Its folder in the hub's trash, which every delete removes. */
const trash = (id: string, at: string): ForgottenPlace => ({
  kind: "hub",
  machineId: "hub",
  machineName: "hub",
  made: true,
  path: `/home/bewinxed/.local/share/cawco/trash/projects/${id}-${Date.parse(at)}`,
  within: [],
});

const named = (
  id: string,
  name: string,
  at: string,
  over: Partial<ForgottenBrings>,
  checkouts: Omit<ForgottenPlace, "kind">[] = []
): ForgottenProject => ({
  id,
  name,
  by: null,
  forgottenAt: Date.parse(at),
  brings: brings({ settings: true, places: 1 + checkouts.length, ...over }),
  hints: null,
  places: [
    trash(id, at),
    ...checkouts.map((one) => ({ ...one, kind: "checkout" as const })),
  ],
});

/** A folder forgotten before names, and what it says of itself. */
const folder = (
  id: string,
  at: string,
  said: Partial<ForgottenFolderHints> = {},
  tasks = 0
): ForgottenProject => ({
  id,
  name: null,
  by: null,
  forgottenAt: Date.parse(at),
  brings: brings({ tasks }),
  hints: {
    heading: null,
    newestTask: null,
    pages: [],
    stages: [],
    changedAt: Date.parse(at) - 60_000,
    ...said,
  },
  places: [trash(id, at)],
});

const SETUP = { pages: ["setup"] };
const STAGES = { stages: ["Backlog", "Doing", "Review", "Done"] };

export const SPRING = named(
  "ad960668-2b87-4c56-af49-b1339d599a96",
  "Spring move",
  "2026-11-04T20:50:38Z",
  { pages: 1, sessions: 1, rows: 18 }
);
export const BALCONY = named(
  "49faef85-c288-40f1-a3b1-1e5c25e035f8",
  "Balcony garden",
  "2026-11-04T20:50:02Z",
  { pages: 1, sessions: 1, rows: 25 },
  [
    {
      machineId: "m1",
      machineName: "build-box",
      // A folder the person named: it stays on disk.
      made: false,
      path: "/home/bewinxed/garden",
      // Its folder sits inside a live project's whole home folder, as on build-box.
      within: [{ id: "hyucksfield", name: "HyucksField" }],
    },
  ]
);

/** Every row this hub's trash held, newest first. */
/**
 * Every row this hub's trash held, newest first. The headings, pages and
 * stages are what the hub read off the folders (cockpit's read on the host,
 * 2026-11-04); the task titles stand in for theirs.
 */
export const ALL: ForgottenProject[] = [
  SPRING,
  BALCONY,
  folder("fc8c6bba-f8da-4492-9a73-1f5fb3434432", "2026-11-04T18:55:50Z", {
    heading: "ds-probe-landing",
    ...SETUP,
  }),
  folder("68d9477f-49a4-4eab-a988-90b3224ae56d", "2026-11-04T18:55:34Z", {
    heading: "ds-probe-offer",
    ...SETUP,
  }),
  folder("f30edca5-1504-46cf-8b00-3f839668b922", "2026-11-04T18:17:36Z", {
    heading: "ds-probe-brand",
    ...SETUP,
  }),
  folder("b0a6d00d-e68d-4574-8677-d045347871a9", "2026-11-04T18:16:59Z", SETUP),
  folder("74d6b2c0-476a-408c-9f19-b091dba116eb", "2026-11-04T18:01:17Z", {
    ...SETUP,
    ...STAGES,
  }),
  folder("ba60a989-51df-4527-86bb-5edca83773b3", "2026-11-02T14:30:05Z", {
    changedAt: null,
  }),
  folder("e04cd486-1bad-4f46-b51e-f83232b7973d", "2026-11-02T13:44:19Z", SETUP),
  folder("eeee727d-63a6-4905-835e-e46356116a57", "2026-11-02T11:49:11Z"),
  folder(
    "abe0b29a-1571-4aa5-8710-09f6db620abd",
    "2026-10-17T23:40:32Z",
    {
      heading: "Sister's June wedding",
      newestTask: { number: 2, title: "Book the photographer" },
      ...STAGES,
    },
    2
  ),
  folder(
    "f8a10c41-03a7-4590-8436-a54453635dcc",
    "2026-10-17T23:39:26Z",
    { newestTask: { number: 1, title: "Measure the hallway" } },
    1
  ),
  folder("fa2dc73e-6ace-4690-80cf-bc1d17a5bb71", "2026-10-17T23:39:19Z"),
  folder(
    "7a75ce63-b3e7-4045-8a1b-f652c6b384fc",
    "2026-10-17T23:39:17Z",
    {
      heading: "Flat hunt",
      newestTask: { number: 2, title: "Shortlist three viewings" },
    },
    2
  ),
  folder(
    "737110bb-d4ad-408a-944b-2841b01cc67f",
    "2026-10-17T23:39:16Z",
    STAGES
  ),
  folder(
    "59af646e-e1fc-4447-97c3-a7bc99e0ec01",
    "2026-10-17T23:39:14Z",
    {
      heading: "Flat hunt",
      newestTask: { number: 2, title: "Ask the agent about the deposit" },
    },
    2
  ),
  folder(
    "4f6094e6-835c-48f2-b0a7-d7db6bbf868b",
    "2026-10-17T23:39:12Z",
    { newestTask: { number: 2, title: "Draft the brief" } },
    2
  ),
  folder("11e2feca-693e-40ae-908f-fb99e1d61862", "2026-10-17T20:34:14Z"),
  folder("2de131b7-1ee4-438e-92c2-9db73a113ebe", "2026-10-17T19:27:14Z", SETUP),
  folder("b36f1b08-d678-407f-b492-02a7b9c16132", "2026-10-09T22:25:07Z", SETUP),
];

/** A folder whose tasks may live on in Cawco, folded in before the trash kept records. */
export const FOLDED: ForgottenProject = {
  ...folder(
    "7a75ce63-b3e7-4045-8a1b-f652c6b384fc",
    "2026-10-17T23:39:17Z",
    {
      heading: "Flat hunt",
      newestTask: { number: 2, title: "Shortlist three viewings" },
    },
    2
  ),
  brings: brings({
    tasks: 2,
    tasksIn: { id: "4d2f1968", name: "Cawco", tasks: 2 },
  }),
};

/** A row held back because a migration kept a column of it as not read. */
const unreadRow = (
  table: string,
  id: string,
  column: string,
  title: string | null = null
): RestoreHeldRow => ({
  table,
  title,
  id,
  why: { kind: "unread", columns: [column] },
});

/**
 * Private office, brought back on the morning of 2026-11-04 with five rows
 * held back, as the restore across migrations held the lists project's: a
 * server whose platforms did not read, two tracker links whose baselines
 * did not, the label hanging off one, and a task whose number a task made
 * since holds.
 */
export const HELD_OFFICE: HeldRows = {
  id: "4d2f1968-0c0e-4b7e-9a51-73f2a8e0c1d4",
  name: "Private office",
  live: true,
  forgottenAt: Date.parse("2026-11-03T16:12:40Z"),
  heldAt: Date.parse("2026-11-04T09:02:11Z"),
  rows: [
    unreadRow("mcp_servers", "linear", "platforms_unread", "linear"),
    unreadRow("tracker_links", "4d2f1968/tsk-14", "synced_unread"),
    unreadRow("tracker_links", "4d2f1968/tsk-15", "synced_unread"),
    {
      table: "tracker_link_synced_labels",
      title: null,
      id: "4d2f1968/tsk-15/needs-quote",
      why: {
        kind: "depends",
        table: "tracker_links",
        title: null,
        id: "4d2f1968/tsk-15",
      },
    },
    {
      table: "project_tasks",
      title:
        "Order the standing desk from Fully before the November price change",
      id: "4d2f1968/tsk-22",
      why: { kind: "taken" },
    },
  ],
};

/** The same entry after a Try again that put the server and one link back: three still held back. */
export const HELD_OFFICE_AFTER: HeldRows = {
  ...HELD_OFFICE,
  heldAt: Date.parse("2026-11-04T20:41:05Z"),
  rows: HELD_OFFICE.rows.slice(2),
};

/**
 * Balcony garden's rows held back by an earlier restore, while it is
 * forgotten again: nothing goes back into it until it is brought back.
 */
export const HELD_GONE: HeldRows = {
  id: BALCONY.id,
  name: "Balcony garden",
  live: false,
  forgottenAt: Date.parse("2026-11-01T11:20:09Z"),
  heldAt: Date.parse("2026-11-02T08:15:44Z"),
  rows: [
    {
      table: "routines",
      title: "Water the tomatoes when the soil sensor reads below 30%",
      id: "rtn-3",
      why: {
        kind: "shape",
        column: "schedule",
        issue: "every: expected one of hourly, daily, weekly; got fortnightly",
      },
    },
    {
      table: "project_notes",
      title: "Seed order",
      id: "note-9",
      why: { kind: "orphan", parent: "instances" },
    },
  ],
};

/** A restore that held twenty-four rows back: the list under its entry scrolls in its place. */
export const HELD_MANY: HeldRows = {
  ...HELD_OFFICE,
  rows: Array.from({ length: 24 }, (_, at) =>
    at % 3 === 2
      ? {
          table: "project_task_outputs",
          title: null,
          id: `4d2f1968/tsk-${30 + at}/report-${at}`,
          why: {
            kind: "constraint",
            detail: "CHECK constraint failed: project_task_outputs_kind",
          },
        }
      : unreadRow("tracker_links", `4d2f1968/tsk-${30 + at}`, "synced_unread")
  ),
};
