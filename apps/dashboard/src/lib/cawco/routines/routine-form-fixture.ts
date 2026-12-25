/**
 * The hub the routine form's states file stands on (RoutineForm.stories.ts,
 * hub/hub-fixture.ts `http`): the routes the form asks, answered as the hub
 * answers them. A project's id says what its hub does: {@link FORM_PROJECT}
 * has two delegate types and a create that never ends (Saving);
 * {@link TYPES_DOWN}'s types are never read (502); {@link CREATE_DOWN}'s
 * create is refused a moment after it was asked (502); a project of
 * {@link typesBack}'s has its types refused on the first read and read on
 * the next. A schedule is read back as the hub reads it: the week's runs of
 * a common schedule on the reader's clock, a custom one it reads, and one
 * that isn't five values refused in the hub's words.
 */
import { DAY_MS, HOUR_MS } from "@cawco/core/time";
import { hubPath } from "@cawco/hub/client";
import { delay, HttpResponse, http, type RequestHandler } from "msw";
import { hub } from "#lib/platform/hub.js";
import { newId } from "#lib/platform/id.js";
import { choiceOf } from "./when";

/** The project the form makes its routine in. */
export const FORM_PROJECT = "northwind";
/** A project whose tasks sync both ways with GitHub Issues. */
export const SYNCED = "northwind-synced";
/** A project whose delegate types the hub never reads. */
export const TYPES_DOWN = "northwind-types-down";
/** A project whose create the hub refuses. */
export const CREATE_DOWN = "northwind-create-down";
/** The start of each project whose types the hub refuses once, then reads. */
const BACK = "northwind-back-";

/** A project whose types the hub refuses on their first read and reads on the next: a fresh one each time. */
export const typesBack = (): string => `${BACK}${newId()}`;

/**
 * A common schedule's runs over the next week, on the reader's clock, as
 * the hub tells them; a custom one runs as weekdays at 09:00 here.
 */
const runsOf = (expression: string): number[] => {
  const when = choiceOf(expression);
  const runs: number[] = [];
  if (when.repeat === "hour") {
    const next = new Date();
    next.setMinutes(60, 0, 0);
    for (let hour = 0; hour < 7 * 24; hour += 1) {
      runs.push(next.getTime() + hour * HOUR_MS);
    }
    return runs;
  }
  const [hour = 9, minute = 0] = when.time.split(":").map(Number);
  const start = new Date();
  start.setHours(hour, minute, 0, 0);
  for (let day = 0; day <= 7; day += 1) {
    const at = start.getTime() + day * DAY_MS;
    const weekday = new Date(at).getDay();
    const runsThatDay =
      when.repeat === "day" ||
      (when.repeat === "week" && weekday === when.day) ||
      ((when.repeat === "weekdays" || when.repeat === "custom") &&
        weekday !== 0 &&
        weekday !== 6);
    if (at > Date.now() && runsThatDay) {
      runs.push(at);
    }
  }
  return runs;
};

/** A custom schedule no choice writes: twice a day on weekdays. */
export const TWICE_WEEKDAYS = "0 8,13 * * 1-5";

/** Its runs over the next week and its words, as the hub's own parser gives them (routines.ts `schedulePreview`). */
const twiceWeekdays = (timeZone: string) => {
  const runs: number[] = [];
  for (const hour of [8, 13]) {
    const start = new Date();
    start.setHours(hour, 0, 0, 0);
    for (let day = 0; day <= 7; day += 1) {
      const at = start.getTime() + day * DAY_MS;
      const weekday = new Date(at).getDay();
      if (at > Date.now() && weekday !== 0 && weekday !== 6) {
        runs.push(at);
      }
    }
  }
  return {
    nextRuns: runs.sort((a, b) => a - b),
    nextRunsCut: false,
    words: `At 08:00 and 13:00, Monday through Friday (${timeZone})`,
  };
};

/** The hub's refusal of a schedule that isn't five values (routines.ts `cronOf`); the form says its own sentence. */
const UNREADABLE =
  "“every weekday at 9” is not a cron schedule: Invalid number of segments in cron expression. Give five fields (minute hour day month weekday), or six with seconds first.";

const VALUES = /\s+/u;

/** The project's delegate types: what a run's type is picked from. */
const TYPES = {
  types: [
    {
      name: "medium",
      description: "Everyday code work: a fix, a small feature, a refactor.",
    },
    {
      name: "research",
      description: "Reads sources and answers a question with quotes.",
    },
  ],
};

/** The hub's refusal of what it could not do, in its own words. */
const refused = (status: number, detail: string) =>
  HttpResponse.json(
    { type: "about:blank", title: detail, status, detail },
    { status, headers: { "content-type": "application/problem+json" } }
  );

/** The hub didn't answer, as its 502 with nothing said. */
const unanswered = () => new HttpResponse(null, { status: 502 });

/** A route's address on the page's origin, as MSW matches it. */
const routeOn = (route: { "~path": string }) => `*${hubPath(route)}`;

/** A project's delegate types route, either side of the project's id. */
const [TYPES_BEFORE = "", TYPES_AFTER = ""] = hubPath(
  hub.api.projects({ id: "~" })["delegate-types"]
).split("~");

/** A project's tracker route, either side of the project's id. */
const [TRACKER_BEFORE = "", TRACKER_AFTER = ""] = hubPath(
  hub.api.projects({ id: "~" }).tracker
).split("~");

/** Each project of {@link typesBack}'s whose types were asked once. */
const askedOnce = new Set<string>();

/** The project a delegate types read names, or null for another route. */
const typesOf = (request: Request): string | null => {
  const { pathname } = new URL(request.url);
  return pathname.startsWith(TYPES_BEFORE) && pathname.endsWith(TYPES_AFTER)
    ? decodeURIComponent(
        pathname.slice(TYPES_BEFORE.length, -TYPES_AFTER.length)
      )
    : null;
};

/** The routes the routine form asks, answered for each project above. */
export const ROUTINE_FORM_HUB: RequestHandler[] = [
  http.get(
    ({ request }) => {
      const { pathname } = new URL(request.url);
      return (
        pathname.startsWith(TRACKER_BEFORE) && pathname.endsWith(TRACKER_AFTER)
      );
    },
    ({ request }) =>
      HttpResponse.json(
        new URL(request.url).pathname ===
          `${TRACKER_BEFORE}${SYNCED}${TRACKER_AFTER}`
          ? { tracker: "github", binding: { direction: "both" } }
          : { tracker: "cawco", binding: null }
      )
  ),
  http.get(routeOn(hub.api.routines.schedule), ({ request }) => {
    const query = new URL(request.url).searchParams;
    const cron = (query.get("cron") ?? "").trim();
    const timeZone = query.get("timeZone") ?? "";
    if (cron === TWICE_WEEKDAYS) {
      return HttpResponse.json(twiceWeekdays(timeZone));
    }
    return cron.split(VALUES).length === 5
      ? HttpResponse.json({
          nextRuns: runsOf(cron),
          nextRunsCut: false,
          words: `At 09:00, Monday through Friday (${timeZone})`,
        })
      : refused(400, UNREADABLE);
  }),
  http.get(
    ({ request }) => typesOf(request) !== null,
    ({ request }) => {
      const project = typesOf(request) ?? "";
      if (project === TYPES_DOWN) {
        return unanswered();
      }
      if (project.startsWith(BACK) && !askedOnce.has(project)) {
        askedOnce.add(project);
        return unanswered();
      }
      return HttpResponse.json(TYPES);
    }
  ),
  http.post(routeOn(hub.api.routines), async ({ request }) => {
    const { projectId } = (await request.json()) as { projectId?: string };
    if (projectId === CREATE_DOWN) {
      await delay(600);
      return unanswered();
    }
    // Made, as the hub makes one, at a pace no frame outlasts: Saving.
    await delay("infinite");
    return unanswered();
  }),
];
