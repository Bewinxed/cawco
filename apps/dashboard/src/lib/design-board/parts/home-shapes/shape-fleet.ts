/**
 * The parts page's fleet (fleet.ts) as Home's shapes are fed it
 * (cawco/home/shapes/home-shape.ts), as pieces of work: what was asked,
 * what came of it or what it is doing in one plain sentence, and where it
 * ran as small print. Six things wait on the person, each answered where it
 * stands on Home: a finished task to review with its diff, a design's three directions to pick between, drawn
 * (PricingHeroStandIn), a question of several answers and one of one, and
 * the migration check's Bash ask and its delegate's. Two pieces are moving,
 * Caw is at a third that failed (the ledger export, which ran out of
 * memory), one is held by a machine that went away, and two came back.
 * `waiting` sets how many of the six stand.
 */

import type { ParkedPick } from "@cawco/core/parked";
import { presentPermission } from "@cawco/core/permission-presentation";
import { MINUTE_MS } from "@cawco/core/time";
import type {
  ShapeFleet,
  ShapeNeed,
  ShapeWork,
} from "#lib/cawco/home/shapes/home-shape.js";
import { idOf } from "#lib/cawco/sidebar-fixture.js";
import type { PendingPermission } from "#lib/cawco/stores/sessions.svelte.js";
import { DELEGATES, SESSIONS } from "../fleet";

/** The fleet's projects (sidebar-fixture's), as Home names them. */
const PROJECTS = {
  cockpit: { id: "p-cockpit", name: "cockpit" },
  landing: { id: "p-landing", name: "caw-landing" },
  northwind: {
    id: "p-northwind",
    name: "Northwind onboarding and billing migration",
  },
  evals: { id: "p-evals", name: "agent-evals" },
} as const;

/** How many things wait on the person: the dial's stops. */
export type Waiting = "all" | "asks" | "one" | "none";

/** The work nothing waits on him for, newest first: what is moving, then what came back. */
const WORK: ShapeWork[] = [
  {
    id: SESSIONS.working,
    asked: "Move the sidebar onto the kit's row grid and glyphs",
    said: "Editing SessionRow.svelte so each age stands in the row grid's trailing column",
    state: "moving",
    age: "now",
    project: PROJECTS.cockpit,
    outcome: [],
  },
  {
    id: DELEGATES.working,
    asked: "Run the nightly migrations on a copy of the hub's database",
    said: "Copying the hub's database to /tmp before it runs the migrations",
    state: "moving",
    age: "1m",
    project: PROJECTS.cockpit,
    outcome: [],
  },
  {
    id: SESSIONS.failed,
    asked: "Reconcile the ledger export",
    said: "Caw is running it again in batches after it ran out of memory on row 418,204",
    state: "moving",
    age: "4m",
    project: PROJECTS.northwind,
    outcome: [],
  },
  {
    id: SESSIONS.away,
    asked: "Nightly eval run on the long-context suite",
    said: "Was on shard 5 of 8 when nimbus-build-02 stopped answering; it holds its place",
    state: "held",
    age: "2h",
    project: PROJECTS.evals,
    outcome: [],
  },
  {
    id: DELEGATES.done,
    asked: "List the migrations nightly adds over main",
    said: "Nightly adds one migration over main: 0142_ledger_cursor.sql, from the ledger export work.",
    state: "done",
    age: "1m",
    project: PROJECTS.cockpit,
    outcome: ["1 migration found"],
  },
  {
    id: SESSIONS.idle,
    asked: "Usage tracker cleanup",
    said: "Removed the old usage poller and its tests; the strip reads the forecast alone now.",
    state: "done",
    age: "1d",
    project: PROJECTS.cockpit,
    outcome: ["3 files changed", "214 lines removed", "Checks pass"],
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

/** The pricing page's hero, as its design graph parks the pick between its three directions. */
const HERO: ParkedPick = {
  kind: "directions",
  key: "judge",
  artifact: {
    id: "7d1e4b20-5c3a-4e8f-9a61-2b0c3d4e5f60",
    name: "pricing-hero",
    title: "The pricing page's hero",
  },
  askedAt: new Date(Date.now() - 25 * MINUTE_MS).toISOString(),
  askedBy: idOf(8),
  state: "open",
  dismissed: null,
  words: null,
  ask: "Which hero leads the pricing page?",
  path: "/__cawco/canvas?file=apps/landing/src/lib/pricing/HeroSeat.stories.ts",
  pick: "quick",
  picked: null,
  pickedAt: null,
  directions: [
    {
      file: "apps/landing/src/lib/pricing/HeroSeat.stories.ts",
      key: "apps/landing/src/lib/pricing/HeroSeat.stories.ts",
      name: "Price first",
      line: "The seat price leads, the three tiers under it.",
      story: "Live",
    },
    {
      file: "apps/landing/src/lib/pricing/HeroMachines.stories.ts",
      key: "apps/landing/src/lib/pricing/HeroMachines.stories.ts",
      name: "Machines first",
      line: "Self-hosting leads, as the comparison post did.",
      story: "Live",
    },
    {
      file: "apps/landing/src/lib/pricing/HeroFree.stories.ts",
      key: "apps/landing/src/lib/pricing/HeroFree.stories.ts",
      name: "Free tier first",
      line: "The free tier leads, the paid tiers a line under it.",
      story: "Live",
    },
  ],
};

/** The migration check's file before and after the task changed it. */
const CHECK_BEFORE = `export async function checkMigrations(branch: string) {
  const db = openHub(HUB_DB);
  const pending = await pendingOn(branch, db);
  for (const migration of pending) {
    await migration.run(db);
  }
  return report(pending);
}
`;
const CHECK_AFTER = `export async function checkMigrations(branch: string) {
  const copy = await copyHub(HUB_DB, tmpPath("hub-copy.db"));
  const db = openHub(copy);
  const pending = await pendingOn(branch, db);
  for (const migration of pending) {
    await migration.run(db);
  }
  await rm(copy);
  return report(pending);
}
`;

/** The six things waiting, longest-waiting first: a task to review, a design's directions, a question of several answers, one of one, and two permissions. */
function allNeeds(): ShapeNeed[] {
  return [
    {
      key: "review-tsk-142",
      kind: "review",
      agent: "claude",
      title: "Copy the hub's database before every migration check",
      want: "Approve the change that runs every migration check on a copy of the hub's database",
      why: "It copies the database to /tmp first and runs every pending migration there. Nightly passes and main still passes.",
      wait: "1h",
      project: PROJECTS.cockpit,
      sessionId: null,
      review: { approveTo: "Done", backTo: "Doing" },
      changes: [
        {
          path: "scripts/check-migrations.ts",
          before: CHECK_BEFORE,
          after: CHECK_AFTER,
        },
        { path: "scripts/hub-copy.ts", before: "", after: "" },
        { path: "docs/migrations.md", before: "", after: "" },
      ],
      stale: false,
    },
    {
      key: "pick-pricing",
      kind: "preview",
      agent: "claude",
      title: "Pricing page copy pass",
      want: HERO.ask,
      why: "The copy pass wrote the hero three ways. The page ships with one of them.",
      wait: "25m",
      project: PROJECTS.landing,
      sessionId: idOf(8),
      pick: HERO,
      stale: false,
    },
    {
      key: "ask-checkout-tests",
      kind: "question",
      agent: "codex",
      title: "Checkout returns 404 after payment",
      want: "Which payment paths should the regression tests cover?",
      why: "The return URL fix is in. The tests pin down every way a buyer comes back from paying.",
      wait: "12m",
      project: PROJECTS.northwind,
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
      key: "ask-hero-cut",
      kind: "question",
      title:
        "Cut the hero video to six seconds and caption it in four languages",
      agent: "claude",
      want: "Where should the six-second cut end?",
      why: "The cut runs 6.4s. The captions are timed to whichever ending you pick.",
      wait: "6m",
      project: PROJECTS.landing,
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
      key: "ask-fleet-versions",
      kind: "permission",
      title: "Check which hubs in the fleet still stand at 0141",
      agent: "claude",
      want: "Read the schema version of the hub on nimbus-build-02 over SSH",
      why: "It is the last hub it cannot read from here. The other three stand at 0142.",
      wait: "3m",
      project: PROJECTS.cockpit,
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
      key: "ask-migration-check",
      kind: "permission",
      title: "Why does the hub's migration check refuse a nightly branch",
      agent: "claude",
      want: "Run the migration check against a copy of the hub's database",
      why: "Nightly carries 0142, which main lacks. A copy shows whether the check refuses it or the migration fails.",
      wait: "2m",
      project: PROJECTS.cockpit,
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
      return need.kind === "permission" || need.kind === "question";
    }
    return true;
  });
  return { needs, work: WORK };
}
