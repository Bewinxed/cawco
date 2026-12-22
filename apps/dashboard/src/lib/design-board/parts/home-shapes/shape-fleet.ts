/**
 * The parts page's fleet (fleet.ts) as Home's shapes are fed it
 * (cawco/home/shapes/home-shape.ts), as pieces of work: what was asked,
 * what came of it or what it is doing in one plain sentence, and where it
 * ran as small print. Seven things wait on the person, each in the fields
 * tsk-676 gives an ask (what it wants, what is going on, why now, what it
 * went ahead with, and each option's line, cost, builds and picture), each
 * answered where it stands on Home: a finished task to review with its
 * diff, a decision page's card, a question about where a video cut ends
 * with each ending's frame (hero-cut-*.svg), the migration check's Bash ask
 * and its delegate's, a design's three directions to pick between, drawn
 * (PricingHeroStandIn), and a question of several answers. Two pieces are
 * moving, Caw is at a third that failed (the ledger export, which ran out
 * of memory), one is held by a machine that went away, and two came back.
 * `waiting` sets how many of the seven stand.
 */

import type { ParkedCard, ParkedPick } from "@cawco/core/parked";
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
import heroCutBoard from "./hero-cut-board.svg";
import heroCutLogo from "./hero-cut-logo.svg";

/** The fleet's projects (sidebar-fixture's), as Home names them. */
const PROJECTS = {
  cockpit: { id: "p-cockpit", name: "cockpit", hue: "orange" },
  landing: { id: "p-landing", name: "caw-landing", hue: "green" },
  northwind: {
    id: "p-northwind",
    name: "Northwind onboarding and billing migration",
    hue: "blue",
  },
  evals: { id: "p-evals", name: "agent-evals", hue: "purple" },
} as const;

/** How many things wait on the person: the dial's stops. */
export type Waiting = "all" | "asks" | "ahead" | "one" | "none";

/** The work nothing waits on him for, newest first: what is moving, then what came back. */
const WORK: ShapeWork[] = [
  {
    id: SESSIONS.working,
    asked: "Move the sidebar onto the kit's row grid and glyphs",
    said: "Editing SessionRow.svelte so each row's time lines up in the right-hand column",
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
    said: "Stopped on shard 5 of 8 when nimbus-build-02 went offline. It picks up there when the machine is back.",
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
    said: "Removed the old usage poller and its tests. The usage strip now uses only the forecast.",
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
      line: "Opens with the price per seat, with the three plans below it.",
      story: "Live",
    },
    {
      file: "apps/landing/src/lib/pricing/HeroMachines.stories.ts",
      key: "apps/landing/src/lib/pricing/HeroMachines.stories.ts",
      name: "Machines first",
      line: "Opens with running it on your own machines, like the comparison post.",
      story: "Live",
    },
    {
      file: "apps/landing/src/lib/pricing/HeroFree.stories.ts",
      key: "apps/landing/src/lib/pricing/HeroFree.stories.ts",
      name: "Free tier first",
      line: "Opens with the free plan, with the paid plans in one line below it.",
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

/** The nightly channel's rollout, as its decision page parks the card he decides. */
const ROLLOUT: ParkedCard = {
  kind: "card",
  pick: "quick",
  shared: [],
  shows: {},
  key: "card:nightly-install",
  artifact: {
    id: "3b9c0f12-8d4e-4a71-b2c6-5e7f8a9b0c1d",
    name: "nightly-rollout",
    title: "How nightly builds reach the fleet",
  },
  askedAt: new Date(Date.now() - 40 * MINUTE_MS).toISOString(),
  askedBy: SESSIONS.working,
  state: "open",
  dismissed: null,
  words: null,
  answer: null,
  card: {
    id: "nightly-install",
    after: [],
    kind: "behaviour",
    mockup: null,
    multiple: false,
    section: null,
    question: "How should machines on the nightly channel take a new build?",
    why: "The updater ships next and needs to know whether to install by itself.",
    options: [
      {
        id: "idle",
        keycap: 1,
        label: "Install when idle",
        line: "Each machine installs once no session has run on it for ten minutes.",
        cost: "A busy machine can stay a build behind for a day.",
        builds: "Adds an idle check to the updater.",
        recommended: true,
      },
      {
        id: "ask",
        keycap: 2,
        label: "Ask me first",
        line: "Each new build waits on Home until you approve it.",
        cost: "About two more cards a day in Needs you.",
        builds: "Adds an update card to Needs you.",
        recommended: false,
      },
      {
        id: "now",
        keycap: 3,
        label: "Install at once",
        line: "Each machine restarts its daemon the moment a build lands.",
        cost: "Running sessions pause for about 20 seconds while it restarts.",
        builds: "Nothing new; the stable channel works this way today.",
        recommended: false,
      },
    ],
  },
};

/**
 * The seven things waiting, in the hub's order (tsk-676): the work stopped
 * until he answers, longest-waiting first (a task to review, a decision
 * page's card, a question about a look, two permissions), then the work
 * that went ahead, longest-waiting first (a design's directions, a
 * question of several answers).
 */
function allNeeds(): ShapeNeed[] {
  return [
    {
      key: "review-tsk-142",
      kind: "review",
      want: "Approve running the migration check on a copy of the hub's database",
      context:
        "The check now runs every pending migration on a copy of the hub's database in /tmp.",
      reason: "Nightly and main both pass with it.",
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
      key: "card-nightly-install",
      kind: "decision",
      want: ROLLOUT.card.question,
      context:
        "Four of your machines follow nightly, which lands about two builds a day.",
      reason: ROLLOUT.card.why,
      wait: "40m",
      project: PROJECTS.cockpit,
      sessionId: SESSIONS.working,
      card: ROLLOUT,
      stale: false,
    },
    {
      key: "ask-hero-cut",
      kind: "question",
      want: "Where should the six-second cut end?",
      context: "The landing page's hero video runs 6.4 seconds.",
      reason:
        "The captions in all four languages are timed to its last frame, so they wait on this cut.",
      wait: "6m",
      project: PROJECTS.landing,
      sessionId: SESSIONS.long,
      asks: [
        {
          question: "Where should the six-second cut end?",
          multiSelect: false,
          options: [
            {
              label: "On the logo",
              line: "Ends at 6.0s as the logo settles, losing the last 0.4s of its bounce.",
              builds: "The video closes on the brand, as the old hero did.",
              recommended: true,
              shows: {
                src: heroCutLogo,
                alt: "The video's last frame at 6.0 seconds. The Caw&Co logo sits in the middle of a dark background.",
              },
            },
            {
              label: "Before the logo",
              line: "Ends at 5.6s on the board, and the logo shows in the page header instead.",
              builds: "The last thing a visitor sees is the product itself.",
              shows: {
                src: heroCutBoard,
                alt: "The video's last frame at 5.6 seconds. The board shows three cards of work and no logo.",
              },
            },
          ],
        },
      ],
      stale: false,
    },
    {
      key: "ask-fleet-versions",
      kind: "permission",
      want: "Read the schema version of the hub on nimbus-build-02 over SSH",
      context: "Three of the fleet's four hubs stand at migration 0142.",
      reason: "It cannot read the fourth, on nimbus-build-02, from here.",
      wait: "3m",
      project: PROJECTS.cockpit,
      sessionId: SESSIONS.asking,
      request: parked(
        DELEGATES.asking,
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
      want: "Run the migration check against a copy of the hub's database",
      context:
        "The migration check refuses nightly, which carries a migration main lacks.",
      reason:
        "A run on a copy shows which one is wrong without touching the real database.",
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
    {
      key: "pick-pricing",
      kind: "preview",
      want: HERO.ask,
      context: "The copy pass wrote the pricing page's hero three ways.",
      reason: "The rest of the page's copy follows the one you pick.",
      meanwhile: "It is writing the plan comparison while you choose.",
      wait: "25m",
      project: PROJECTS.landing,
      sessionId: idOf(8),
      pick: HERO,
      stale: false,
    },
    {
      key: "ask-checkout-tests",
      kind: "question",
      want: "Which payment paths should the regression tests cover?",
      context: "The fix for the 404 after payment is in.",
      reason: "Each path you pick gets a test that would have caught this bug.",
      meanwhile:
        "It is writing the card test meanwhile, since card is the path that broke.",
      wait: "12m",
      project: PROJECTS.northwind,
      sessionId: SESSIONS.unread,
      asks: [
        {
          question: "Which payment paths should the regression tests cover?",
          multiSelect: true,
          options: [
            {
              label: "Card",
              line: "Stripe's card checkout, the path that returned the 404.",
              cost: "Adds about 40 seconds to every CI run.",
              builds: "One end-to-end test against Stripe's test mode.",
              recommended: true,
            },
            {
              label: "Apple Pay",
              line: "The same redirect as card, through its own return URL.",
              cost: "Adds about 30 seconds to every CI run.",
              builds: "A second test that reuses the card test's setup.",
            },
            {
              label: "Invoice",
              line: "Business accounts that pay by invoice never leave for a payment page.",
              builds:
                "A test that the invoice page still loads after checkout.",
            },
            {
              label: "Refund return",
              line: "Buyers coming back from a refund in the billing portal.",
              cost: "Needs a refunded order seeded in the test database.",
              builds: "A test of the portal's return URL.",
            },
          ],
        },
      ],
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
    if (waiting === "ahead") {
      return need.meanwhile !== undefined;
    }
    if (waiting === "asks") {
      return need.kind === "permission" || need.kind === "question";
    }
    return true;
  });
  return { needs, work: WORK };
}
