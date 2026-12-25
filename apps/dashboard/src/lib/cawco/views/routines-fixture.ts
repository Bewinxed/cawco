/**
 * Cawco-Dev's Routines page as the hub answers it, for the states file of
 * the live page (ViewRoutines.stories.ts): its own routines, the unused
 * skills and servers routine before and after it is turned on, and the
 * hub's routes the page reads, answered at the network's edge
 * (hub/hub-fixture.ts `http`). Each state is a Cawco-Dev of its own on the
 * one hub, by its project id, so every frame of the states file reads the
 * same hub.
 */

import type { ProjectSuggestion } from "@cawco/core/project-suggestions";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { routinesWords } from "@cawco/core/words/routines";
import { hubPath } from "@cawco/hub/client";
import { HttpResponse, http, type RequestHandler } from "msw";
import type { Routine, RoutineRun } from "#lib/cawco/routines/routines-api.js";
import { hub } from "#lib/platform/hub.js";

/** The project every routine below is made in; each state's own is {@link PROJECTS}'s. */
const PROJECT = { id: "70ac3d41", name: "Cawco-Dev" };

const now = Date.now();

/** A schedule's runs over the next week, at `hour` on the weekdays `days` names (0 Sunday). */
function weekOf(hour: number, days: number[]): number[] {
  const runs: number[] = [];
  for (let day = 0; day <= 7; day += 1) {
    const when = new Date(now + day * DAY_MS);
    when.setHours(hour, 0, 0, 0);
    if (when.getTime() > now && days.includes(when.getDay())) {
      runs.push(when.getTime());
    }
  }
  return runs;
}

const run = (
  id: string,
  ago: number,
  minutes: number,
  outcome: RoutineRun["outcome"],
  output: string | null
): RoutineRun => {
  const startedAt = now - ago;
  return {
    attempt: 1,
    endedAt: startedAt + minutes * MINUTE_MS,
    filed: null,
    id,
    instanceId: null,
    outcome,
    output,
    place: null,
    reason: null,
    slot: String(startedAt),
    startedAt,
    state: "ended",
    usd: 0.42,
    verdict: null,
    workItemId: null,
  };
};

const base = {
  budget: null,
  check: null,
  condition: null,
  createdAt: now - 30 * DAY_MS,
  createdBy: "owner",
  dailyCapUsd: null,
  delegateType: null,
  disabledReason: null,
  expiresAt: null,
  keep: true,
  lands: "main",
  lastSlot: null,
  madeIn: null,
  madeWhy: null,
  mode: null,
  projectId: PROJECT.id,
  timeZone: "Europe/London",
} as const;

/** Weekly on Mondays at 09:00, its runs ahead and its words. */
const MONDAYS_AT_NINE = {
  cron: "0 9 * * 1",
  nextRuns: weekOf(9, [1]),
  nextRunsCut: false,
  nextSlot: weekOf(9, [1])[0] ?? now,
  schedule: {
    cron: "0 9 * * 1",
    nextAt: weekOf(9, [1])[0] ?? now,
    timeZone: base.timeZone,
    words: "At 09:00, only on Monday (Europe/London)",
  },
} as const;

/** The project's own routines. */
const OWN: Routine[] = [
  {
    ...base,
    ...MONDAYS_AT_NINE,
    id: "trim",
    name: "Unused skills and servers",
    enabled: true,
    createdBy: "hub",
    target: "trim",
    prompt:
      "Each Monday, proposes unlisting the skills and servers no session called in 30 days; nothing changes until you approve.",
    runs: [
      run(
        "t1",
        5 * HOUR_MS,
        9,
        "delivered",
        "Proposed unlisting two skills no session called in 30 days."
      ),
    ],
    runsTotal: 1,
  },
  {
    ...base,
    id: "check-all",
    name: "Nightly check --all on main",
    cron: "0 2 * * 1-5",
    enabled: true,
    target: "delegate",
    prompt: "Run `bun run check --all` on main and file what fails as tasks.",
    nextRuns: weekOf(2, [1, 2, 3, 4, 5]),
    nextRunsCut: false,
    nextSlot: weekOf(2, [1, 2, 3, 4, 5])[0] ?? now,
    schedule: {
      cron: "0 2 * * 1-5",
      nextAt: weekOf(2, [1, 2, 3, 4, 5])[0] ?? now,
      timeZone: base.timeZone,
      words: "At 02:00, Monday through Friday (Europe/London)",
    },
    runs: [run("n1", 9 * HOUR_MS, 14, "silent", null)],
    runsTotal: 1,
  },
  {
    ...base,
    id: "github",
    name: "File GitHub items as tasks",
    cron: "*/30 * * * *",
    enabled: false,
    target: "delegate",
    prompt: "File each new GitHub issue on Bewinxed/cawco as a task.",
    nextRuns: [],
    nextRunsCut: false,
    nextSlot: now + HOUR_MS,
    schedule: {
      cron: "*/30 * * * *",
      nextAt: null,
      timeZone: base.timeZone,
      words: "Every 30 minutes (Europe/London)",
    },
    runs: [run("g1", 16 * DAY_MS, 3, "delivered", "Filed #412.")],
    runsTotal: 1,
  },
];

const TRIM = {
  ...base,
  id: "unused",
  name: routinesWords.trimName,
  createdBy: "hub",
  target: "trim",
  enabled: true,
  prompt:
    "You run the unused skills and servers routine. The hub has compared what sessions called over the last 30 days with each starting set; its findings follow.",
  ...MONDAYS_AT_NINE,
} as const;

/** The routine turned on: no run yet. */
const TRIM_ON: Routine = { ...TRIM, runs: [], runsTotal: 0 };

/** The routine after Monday's run proposed a trim, and the Monday before found nothing. */
export const TRIM_RAN: Routine = {
  ...TRIM,
  runs: [
    run(
      "u1",
      2 * DAY_MS,
      4,
      "delivered",
      "Proposed unlisting 43 items from Cawco-Dev's starting set and 3 items from the build type's starting set. Each waits on you in Needs you."
    ),
    run(
      "u0",
      9 * DAY_MS,
      1,
      "delivered",
      "Found nothing to unlist: every item in this project's starting sets was called in the last 30 days, kept by you, or already waits on you."
    ),
  ],
  runsTotal: 2,
};

/** A check run's answer, its words where the hub keeps them: the evidence when met, why not yet when unmet. */
const checked = (
  id: string,
  ago: number,
  verdict: "stop" | "keep",
  said: string
): RoutineRun => ({
  ...run(id, ago, 3, verdict === "stop" ? "delivered" : "silent", null),
  usd: 0.18,
  verdict,
  ...(verdict === "stop" ? { output: said } : { reason: said }),
});

const EVENT_STREAMS =
  "GitHub Event Streams is generally available, out of public preview";

/** Its condition, not met yet. */
const NOT_YET: NonNullable<Routine["condition"]> = {
  statement: EVENT_STREAMS,
  state: "not-yet",
  handle: "routine:6f1c2a90-4d3e-4b7a-9c1e-2f8a7b6d5e43",
  checkedAt: now - 3 * DAY_MS,
  nextAt: weekOf(9, [1])[0] ?? now,
  deadline: now + 60 * DAY_MS,
  reason:
    "The changelog of 17 Nov still lists Event Streams as public preview, with GA planned for early 2027.",
  metAt: null,
  markedMet: false,
  evidence: null,
  waitedBy: ["tsk-409"],
  steps: 1,
};

/** A weekly check tsk-409 waits on: not met yet, checking until a day it stops. */
export const CONDITION_NOT_YET: Routine = {
  ...base,
  id: "6f1c2a90-4d3e-4b7a-9c1e-2f8a7b6d5e43",
  name: "Watch GitHub Event Streams GA",
  enabled: true,
  createdBy: "session",
  target: "delegate",
  prompt:
    "Read GitHub's changelog and the Event Streams docs page, and say whether Event Streams is generally available.",
  ...MONDAYS_AT_NINE,
  condition: NOT_YET,
  runs: [
    checked(
      "e2",
      3 * DAY_MS,
      "keep",
      "The changelog of 17 Nov still lists Event Streams as public preview, with GA planned for early 2027."
    ),
    checked(
      "e1",
      10 * DAY_MS,
      "keep",
      "The docs page carries the public preview banner."
    ),
  ],
  runsTotal: 2,
};

/** The same check after its day passed unmet: the hub stopped it and told the person once. */
export const CONDITION_TIMED_OUT: Routine = {
  ...CONDITION_NOT_YET,
  enabled: false,
  disabledReason:
    "Its condition was not met by 1 Dec 2026, so it stopped checking.",
  condition: {
    ...NOT_YET,
    state: "timed-out",
    nextAt: null,
    deadline: now - DAY_MS,
  },
};

/**
 * A daily CVE scan gated by a check on two machines: quiet on one this
 * morning, its new findings on the other woke Caw yesterday, and one
 * machine away once.
 */
export const CHECK_GATED: Routine = {
  ...base,
  id: "9b2e4c71-0a5d-4f3e-8c6b-1d7a2e9f4c30",
  name: "New CVEs on the homelab",
  enabled: true,
  target: "conversation",
  prompt:
    "Read the new findings, file a task for each one with a fix, and tell me about the rest.",
  cron: "0 7 * * *",
  nextRuns: weekOf(7, [0, 1, 2, 3, 4, 5, 6]),
  nextRunsCut: false,
  nextSlot: weekOf(7, [0, 1, 2, 3, 4, 5, 6])[0] ?? now,
  schedule: {
    cron: "0 7 * * *",
    nextAt: weekOf(7, [0, 1, 2, 3, 4, 5, 6])[0] ?? now,
    timeZone: base.timeZone,
    words: "At 07:00, every day (Europe/London)",
  },
  check: {
    command: "~/bin/grype-new --since-last-report",
    approved: true,
    machines: [
      {
        machine: "build-box",
        checkedAt: now - 2 * HOUR_MS,
        outcome: "quiet",
        said: null,
        wokeAt: now - 26 * HOUR_MS,
      },
      {
        machine: "cloud-runner",
        checkedAt: now - 2 * HOUR_MS,
        outcome: "failed",
        said: "The command could not be run: cloud-runner stopped answering (timeout).",
        wokeAt: null,
      },
    ],
  },
  runs: [
    run(
      "v1",
      26 * HOUR_MS,
      4,
      "delivered",
      "3 new CVEs on build-box: filed tsk-14 for openssl 3.0.13 (CVE-2024-5535); libexpat and zlib have no fix yet."
    ),
  ],
  runsTotal: 1,
};

/**
 * A CVE scan whose findings are filed as tasks, with no session: three new
 * ones this morning on build-box, one line of what it printed with no
 * title, and its first run, which filed what stood open then.
 */
export const FILES_TASKS: Routine = {
  ...CHECK_GATED,
  id: "3d5f8a20-6c1b-4e7a-9f02-b8c4e1d7a659",
  name: "Vulnerable packages on the homelab",
  target: "tasks",
  prompt: "",
  check: {
    command: "~/bin/grype-findings --json-lines",
    approved: true,
    machines: [
      {
        machine: "build-box",
        checkedAt: now - 2 * HOUR_MS,
        outcome: "woke",
        said: "Line 4 has no title, so it filed nothing.",
        wokeAt: now - 2 * HOUR_MS,
      },
      {
        machine: "cloud-runner",
        checkedAt: now - 2 * HOUR_MS,
        outcome: "quiet",
        said: null,
        wokeAt: now - 3 * DAY_MS,
      },
    ],
  },
  runs: [
    {
      ...run(
        "f2",
        2 * HOUR_MS,
        0,
        "delivered",
        "Filed 3 tasks.\nbuild-box: Line 4 has no title, so it filed nothing."
      ),
      filed: {
        total: 3,
        tasks: [
          {
            id: "tsk-61",
            title:
              "openssl 3.0.13 on build-box: SSL_select_next_proto buffer overread (CVE-2024-5535)",
          },
          { id: "tsk-62", title: "libexpat 2.6.1: CVE-2024-45491" },
          { id: "tsk-63", title: "zlib 1.3: CVE-2023-45853" },
        ],
      },
    },
    {
      ...run("f1", 3 * DAY_MS, 0, "delivered", "Filed 27 tasks."),
      filed: {
        total: 27,
        tasks: Array.from({ length: 20 }, (_, index) => ({
          id: `tsk-${index + 31}`,
          title: `linux-image 6.1.0-${index + 9}: CVE-2024-${36_900 + index * 7}`,
        })),
      },
    },
  ],
  runsTotal: 2,
};

/** What Cawco-Dev's empty page offers to ask Caw for: the routines a review found it doing by hand. */
export const SUGGESTIONS: ProjectSuggestion[] = [
  {
    glyph: "bug",
    place: "routines",
    text: "Every weekday at 07:00, file last night's failed checks on main as tasks",
    reason:
      "You filed failed checks on main by hand on four mornings this week.",
  },
  {
    glyph: "triage",
    place: "routines",
    text: "When an issue opens on Bewinxed/cawco, sort it into a stage and say why",
    reason:
      "Twelve issues opened this month and waited a day or more to be sorted.",
  },
  {
    glyph: "rocket",
    place: "routines",
    text: "After each release, write its notes from the merged pull requests",
    reason: "You wrote the last three releases' notes by hand.",
  },
];

/** Each state of the page the suggestion meets: its routines, and whether Caw suggests the routine. */
const STATES = {
  /** Caw suggests the routine under the routines the project has. */
  offered: { routines: OWN, offered: true },
  /** A project with no routine yet: the suggestion is the empty state's last chip. */
  empty: { routines: [], offered: true },
  /** Turned on: a routine like the others, the suggestion gone. */
  on: { routines: [TRIM_ON, ...OWN], offered: false },
  /** Monday's run delivered: its row's Last run says so. */
  ran: { routines: [TRIM_RAN, ...OWN], offered: false },
} as const satisfies Record<
  string,
  { offered: boolean; routines: readonly Routine[] }
>;

export type RoutinesState = keyof typeof STATES;

/** Each state's Cawco-Dev on the hub: its own id, the name the page shows. */
export const PROJECTS: Record<RoutinesState, typeof PROJECT> = {
  offered: PROJECT,
  empty: { ...PROJECT, id: "70ac3d42" },
  on: { ...PROJECT, id: "70ac3d43" },
  ran: { ...PROJECT, id: "70ac3d44" },
};

/** The state a project id is, from the query its read names it in. */
const stateAsked = (request: Request): RoutinesState | undefined => {
  const id = new URL(request.url).searchParams.get("projectId");
  return (Object.keys(PROJECTS) as RoutinesState[]).find(
    (state) => PROJECTS[state].id === id
  );
};

/** The project's sources: no connection, poll, route or event. */
const INGRESS = {
  connectorPolls: [],
  github: {
    connection: null,
    polled: false,
    polledAt: null,
    repos: [],
    state: "",
  },
  forges: [],
  routes: [],
  events: [],
  eventsMore: 0,
  eventsNext: 0,
};

/** A route of the hub's, as MSW matches it on the page's origin. */
const at = (route: { "~path": string }) => `*${hubPath(route)}`;

/** The hub's routes the Routines page reads, answered for each state's project. */
export const ROUTINES_HUB: RequestHandler[] = [
  http.get(at(hub.api.routines), ({ request }) => {
    const state = stateAsked(request);
    return HttpResponse.json(state ? STATES[state].routines : []);
  }),
  http.get(at(hub.api.actions), () =>
    HttpResponse.json({ actions: [], more: 0, next: 0 })
  ),
  http.get(at(hub.api.connections), () =>
    HttpResponse.json({ connections: [] })
  ),
  ...(Object.keys(PROJECTS) as RoutinesState[]).flatMap((state) => {
    const project = hub.api.projects({ id: PROJECTS[state].id });
    return [
      http.get(at(project.ingress), () => HttpResponse.json(INGRESS)),
      http.get(at(project.relays), () => HttpResponse.json([])),
      http.get(at(project["trim-routine"]), () =>
        HttpResponse.json({ offered: STATES[state].offered })
      ),
    ];
  }),
];
