/**
 * The parts page's fleet (fleet.ts) as Home's shapes are fed it
 * (cawco/home/shapes/home-shape.ts): the same sessions, machines and asks,
 * each with the one plain sentence of what it is doing, as the build will
 * derive it. Four things wait on the person: the migration check's Bash
 * ask and its delegate's, a page of headline drafts to pick from, and a
 * finished task to review. `waiting` sets how many of them stand.
 */

import type {
  ShapeFleet,
  ShapeNeed,
  ShapeSession,
} from "#lib/cawco/home/shapes/home-shape.js";
import { idOf } from "#lib/cawco/sidebar-fixture.js";
import { session } from "#lib/cawco/stores/sessions.svelte.js";
import { DELEGATES, SESSIONS } from "../fleet";

/** How many things wait on the person: the dial's stops. */
export type Waiting = "four" | "one" | "none";

const COCKPIT = "/srv/cockpit";
const LANDING = "/srv/caw-landing";
const NORTHWIND = "/srv/Northwind onboarding and billing migration";
const EVALS = "/srv/agent-evals";

const SESSION_ROWS: ShapeSession[] = [
  {
    id: SESSIONS.working,
    title: "Move the sidebar onto the kit's row grid and glyphs",
    doing:
      "Editing SessionRow.svelte so each age stands in the row grid's trailing column",
    state: "working",
    age: "now",
    project: "cockpit",
    machine: "build-box",
    place: COCKPIT,
  },
  {
    id: SESSIONS.asking,
    title: "Why does the hub's migration check refuse a nightly branch",
    doing: "Waiting for your go to run the migration check on build-box",
    state: "needs",
    age: "2m",
    project: "cockpit",
    machine: "build-box",
    place: COCKPIT,
  },
  {
    id: SESSIONS.long,
    title: "Cut the hero video to six seconds and caption it in four languages",
    doing: "Finding where to cut: the logo lands at 6.4 seconds",
    state: "thinking",
    age: "1m",
    project: "caw-landing",
    machine: "studio-mac",
    place: LANDING,
  },
  {
    id: SESSIONS.unread,
    title: "Checkout returns 404 after payment",
    doing:
      "Fixed: the redirect still pointed at /checkout/success after the route moved. Tests pass.",
    state: "yours",
    age: "34m",
    project: "Northwind onboarding and billing migration",
    machine: "build-box",
    place: NORTHWIND,
  },
  {
    id: SESSIONS.failed,
    title: "Reconcile the ledger export",
    doing: "The export ran out of memory at 2.1 GB, on row 418,204",
    state: "failed",
    age: "2h",
    project: "Northwind onboarding and billing migration",
    machine: "build-box",
    place: NORTHWIND,
  },
  {
    id: SESSIONS.away,
    title: "Nightly eval run on the long-context suite",
    doing: "Was on shard 5 of 8 when nimbus-build-02 stopped answering",
    state: "away",
    age: "5h",
    project: "agent-evals",
    machine: "nimbus-build-02",
    place: EVALS,
  },
  {
    id: SESSIONS.idle,
    title: "Usage tracker cleanup",
    doing: "Removed the old usage poller and its tests",
    state: "idle",
    age: "1d",
    project: "cockpit",
    machine: "build-box",
    place: COCKPIT,
  },
  {
    id: idOf(8),
    title: "Pricing page copy pass",
    doing: "Wrote four headline drafts for you to pick from",
    state: "idle",
    age: "1d",
    project: "caw-landing",
    machine: "studio-mac",
    place: LANDING,
  },
];

/** The four things waiting, longest-waiting first. */
function allNeeds(): ShapeNeed[] {
  const asking = session(SESSIONS.asking).pending[0] ?? null;
  const delegate = session(DELEGATES.needs).pending[0] ?? null;
  return [
    {
      key: "review-tsk-142",
      kind: "review",
      title: "Copy the hub's database before every migration check",
      want: "Finished and waiting for your review before it moves to Done",
      wait: "1h",
      project: "cockpit",
      machine: "build-box",
      sessionId: null,
      request: null,
      stale: false,
    },
    {
      key: "pick-pricing",
      kind: "pick",
      title: "Pricing page copy pass",
      want: "Pick the pricing page's headline from four drafts",
      wait: "25m",
      project: "caw-landing",
      machine: "studio-mac",
      sessionId: idOf(8),
      request: null,
      stale: false,
    },
    {
      key: "ask-fleet-versions",
      kind: "permission",
      title: "Check which hubs in the fleet still stand at 0141",
      want: "Read the schema version of the hub on nimbus-build-02 over SSH",
      wait: "3m",
      project: "cockpit",
      machine: "build-box",
      sessionId: SESSIONS.asking,
      request: delegate,
      stale: false,
    },
    {
      key: "ask-migration-check",
      kind: "permission",
      title: "Why does the hub's migration check refuse a nightly branch",
      want: "Run the migration check against the nightly branch",
      wait: "2m",
      project: "cockpit",
      machine: "build-box",
      sessionId: SESSIONS.asking,
      request: asking,
      stale: false,
    },
  ];
}

const MACHINES: ShapeFleet["machines"] = [
  { id: "m-studio-mac", name: "studio-mac", os: "darwin", online: true, since: "" },
  { id: "m-build-box", name: "build-box", os: "linux", online: true, since: "" },
  {
    id: "m-nimbus-build-02",
    name: "nimbus-build-02",
    os: "linux",
    online: false,
    since: "2h",
  },
];

/** The fleet with `waiting` things on the person, less those answered. */
export function shapeFleet(
  waiting: Waiting,
  answered: ReadonlySet<string>
): ShapeFleet {
  const standing = allNeeds().filter((need) => !answered.has(need.key));
  const needs =
    waiting === "none"
      ? []
      : waiting === "one"
        ? standing.filter((need) => need.key === "ask-migration-check")
        : standing;
  const asking = needs.some((need) => need.sessionId === SESSIONS.asking);
  const sessions = SESSION_ROWS.map((one): ShapeSession => {
    if (one.id === SESSIONS.asking && !asking) {
      return {
        ...one,
        state: "working",
        doing: "Running the migration check against a copy of the hub's database",
        age: "now",
      };
    }
    if (one.id === idOf(8) && needs.some((need) => need.key === "pick-pricing")) {
      return { ...one, state: "needs", doing: "Waiting for you to pick a headline" };
    }
    return one;
  });
  return { needs, sessions, machines: MACHINES };
}
