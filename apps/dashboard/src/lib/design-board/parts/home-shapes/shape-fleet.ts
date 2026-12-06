/**
 * The parts page's fleet (fleet.ts) as Home's shapes are fed it
 * (cawco/home/shapes/home-shape.ts): the same sessions, machines and asks,
 * each with the one plain sentence of what it is doing, as the build will
 * derive it. Six things wait on the person, each answered where it
 * stands on Home: the migration check's Bash ask and its delegate's, a
 * question of one answer and one of several, a decision page's card, and
 * a finished task to review. `waiting` sets how many of them stand.
 */

import type { ParkedCard } from "@cawco/core/parked";
import { presentPermission } from "@cawco/core/permission-presentation";
import { MINUTE_MS } from "@cawco/core/time";
import type {
  ShapeFleet,
  ShapeNeed,
  ShapeSession,
} from "#lib/cawco/home/shapes/home-shape.js";
import { idOf } from "#lib/cawco/sidebar-fixture.js";
import type { PendingPermission } from "#lib/cawco/stores/sessions.svelte.js";
import { DELEGATES, SESSIONS } from "../fleet";

/** How many things wait on the person: the dial's stops. */
export type Waiting = "all" | "asks" | "one" | "none";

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

/** Where a session asks from, as the hub presents its asks. */
const context = (project: string) => ({
  asker: "Claude",
  project,
  current: () => undefined,
  memory: () => undefined,
  projectName: () => undefined,
});

/** An ask a session parked for the person, as the client holds it (its PendingPermission). */
const parked = (
  instanceId: string,
  requestId: string,
  toolName: string,
  input: Record<string, unknown>,
  project: string,
  minutes: number
): PendingPermission => ({
  heard: 0,
  input,
  instanceId,
  presentation: presentPermission(toolName, input, context(project)),
  raisedAt: Date.now() - minutes * MINUTE_MS,
  requestId,
  toolName,
});

/** The pricing page's headline card, as its decision page holds it parked. */
const HEADLINE: ParkedCard = {
  kind: "card",
  key: "card:headline",
  artifact: {
    id: "7d1e4b20-5c3a-4e8f-9a61-2b0c3d4e5f60",
    name: "pricing-headline",
    title: "The pricing page's headline",
  },
  askedAt: new Date(Date.now() - 25 * MINUTE_MS).toISOString(),
  askedBy: idOf(8),
  state: "open",
  dismissed: null,
  words: null,
  answer: null,
  card: {
    id: "headline",
    question: "Which headline leads the pricing page?",
    why: "Visitors land on pricing from the comparison post, so the headline answers what the post left open: what a seat costs.",
    kind: "look",
    mockup: null,
    multiple: false,
    section: null,
    after: [],
    options: [
      {
        id: "seat",
        keycap: 1,
        label: "One price a seat, every agent included",
        line: "Says the price model before the table does.",
        cost: "Longest of the four; wraps to two lines on a phone.",
        recommended: true,
      },
      {
        id: "machines",
        keycap: 2,
        label: "Your machines, our board",
        line: "Leads with self-hosting, the comparison post's point.",
        cost: "Says nothing about the price on a pricing page.",
        recommended: false,
      },
      {
        id: "free",
        keycap: 3,
        label: "Free for one machine",
        line: "The free tier first, the paid tiers under it.",
        cost: "Reads as a free tool to teams it is priced for.",
        recommended: false,
      },
    ],
  },
};

/** The six things waiting, longest-waiting first: two permissions, a question, a question of several answers, a decision card and a task to review. */
function allNeeds(): ShapeNeed[] {
  const none = { request: null, card: null, review: null };
  return [
    {
      ...none,
      key: "review-tsk-142",
      kind: "review",
      title: "Copy the hub's database before every migration check",
      want: "The check now copies the hub's database to /tmp first and runs every pending migration against the copy. Nightly passes; main still passes.",
      wait: "1h",
      project: "cockpit",
      machine: "build-box",
      sessionId: null,
      review: { approveTo: "Done", backTo: "Doing" },
      stale: false,
    },
    {
      ...none,
      key: "pick-pricing",
      kind: "pick",
      title: "Pricing page copy pass",
      want: "Which headline leads the pricing page?",
      wait: "25m",
      project: "caw-landing",
      machine: "studio-mac",
      sessionId: idOf(8),
      card: HEADLINE,
      stale: false,
    },
    {
      ...none,
      key: "ask-checkout-tests",
      kind: "question",
      title: "Checkout returns 404 after payment",
      want: "Which payment paths should the regression tests cover?",
      wait: "12m",
      project: "Northwind onboarding and billing migration",
      machine: "build-box",
      sessionId: SESSIONS.unread,
      request: parked(
        SESSIONS.unread,
        "home-ask-checkout",
        "AskUserQuestion",
        {
          questions: [
            {
              question:
                "Which payment paths should the regression tests cover?",
              header: "Tests",
              options: [
                {
                  label: "Card",
                  description: "Stripe card checkout, the path that 404'd",
                },
                {
                  label: "Apple Pay",
                  description: "Same redirect, a different return URL",
                },
                {
                  label: "Invoice",
                  description: "B2B accounts paying by invoice",
                },
                {
                  label: "Refund return",
                  description: "Coming back from a refund in the portal",
                },
              ],
              multiSelect: true,
            },
          ],
        },
        "Northwind onboarding and billing migration",
        12
      ),
      stale: false,
    },
    {
      ...none,
      key: "ask-hero-cut",
      kind: "question",
      title:
        "Cut the hero video to six seconds and caption it in four languages",
      want: "Where should the six-second cut end?",
      wait: "6m",
      project: "caw-landing",
      machine: "studio-mac",
      sessionId: SESSIONS.long,
      request: parked(
        SESSIONS.long,
        "home-ask-hero",
        "AskUserQuestion",
        {
          questions: [
            {
              question: "Where should the six-second cut end?",
              header: "Cut",
              options: [
                {
                  label: "On the logo (Recommended)",
                  description:
                    "Ends at 6.0s as the logo settles; the last 0.4s of its bounce goes.",
                },
                {
                  label: "Before the logo",
                  description:
                    "Ends at 5.6s on the board; the logo comes in the page's own header.",
                },
              ],
              multiSelect: false,
            },
          ],
        },
        "caw-landing",
        6
      ),
      stale: false,
    },
    {
      ...none,
      key: "ask-fleet-versions",
      kind: "permission",
      title: "Check which hubs in the fleet still stand at 0141",
      want: "Read the schema version of the hub on nimbus-build-02 over SSH",
      wait: "3m",
      project: "cockpit",
      machine: "build-box",
      sessionId: SESSIONS.asking,
      request: parked(
        DELEGATES.needs,
        "home-ask-fleet",
        "Bash",
        {
          command:
            "ssh nimbus-build-02 sqlite3 ~/.cawco/hub.db 'select version from schema_version'",
          description: "Read the schema version of the hub on nimbus-build-02",
        },
        "cockpit",
        3
      ),
      stale: false,
    },
    {
      ...none,
      key: "ask-migration-check",
      kind: "permission",
      title: "Why does the hub's migration check refuse a nightly branch",
      want: "Run the migration check against a copy of the hub's database",
      wait: "2m",
      project: "cockpit",
      machine: "build-box",
      sessionId: SESSIONS.asking,
      request: parked(
        SESSIONS.asking,
        "home-ask-migration",
        "Bash",
        {
          command:
            "cp ~/.cawco/hub.db /tmp/hub-copy.db && bun run check:migrations --branch nightly --db /tmp/hub-copy.db",
          description:
            "Run the migration check against a copy of the hub's database",
        },
        "cockpit",
        2
      ),
      stale: false,
    },
  ];
}

const MACHINES: ShapeFleet["machines"] = [
  {
    id: "m-studio-mac",
    name: "studio-mac",
    os: "darwin",
    online: true,
    since: "",
  },
  {
    id: "m-build-box",
    name: "build-box",
    os: "linux",
    online: true,
    since: "",
  },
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
  const needs = standing.filter((need) => {
    if (waiting === "none") {
      return false;
    }
    if (waiting === "one") {
      return need.key === "ask-migration-check";
    }
    if (waiting === "asks") {
      return need.request !== null;
    }
    return true;
  });
  const asking = needs.some((need) => need.sessionId === SESSIONS.asking);
  const sessions = SESSION_ROWS.map((one): ShapeSession => {
    if (one.id === SESSIONS.asking && !asking) {
      return {
        ...one,
        state: "working",
        doing:
          "Running the migration check against a copy of the hub's database",
        age: "now",
      };
    }
    const waits = needs.find((need) => need.sessionId === one.id);
    if (waits && one.state !== "needs") {
      return { ...one, state: "needs", doing: waits.want, age: waits.wait };
    }
    return one;
  });
  return { needs, sessions, machines: MACHINES };
}
