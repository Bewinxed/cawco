/**
 * A fleet with a long past, for the sidebar's states file: seventeen
 * projects on three machines, five sessions of today, yesterday and the two days before, and
 * 167 older ones in twelve projects (58 and 57 in the two largest), nineteen
 * of them last active within the week; past the week twelve need the person
 * and three failed. No project sits in an area, or five sit in two
 * (`standOlderFleet`). `foldParts` folds the rail's parts by their names.
 */
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { DAY_MS } from "@cawco/core/time";
import { store, stored, unstore } from "../platform/storage";
import { grouping, sectionPath } from "./home/grouping.svelte";
import {
  type Doing,
  MACHINES,
  project,
  rowOf,
  type Seed,
  type SeedProject,
  standFleet,
} from "./sidebar-fixture";

const [STUDIO, BUILD, NIMBUS] = MACHINES;
/** What its sessions run on, in turn. */
const HARNESSES: HarnessKind[] = [
  "claude",
  "codex",
  "claude",
  "opencode",
  "pi",
];

/** A project with its older sessions: how many, and how many of those stand within the week. */
interface Past {
  held: number;
  id: string;
  machine: string;
  name: string;
  week: number;
}
const PASTS: Past[] = [
  { id: "cockpit", name: "cockpit", machine: BUILD, held: 58, week: 6 },
  { id: "harvest", name: "harvest-field", machine: STUDIO, held: 57, week: 5 },
  {
    id: "northwind",
    name: "Northwind onboarding and billing migration",
    machine: BUILD,
    held: 26,
    week: 3,
  },
  { id: "landing", name: "caw-landing", machine: STUDIO, held: 7, week: 2 },
  { id: "evals", name: "agent-evals", machine: BUILD, held: 6, week: 1 },
  { id: "ledger", name: "ledger-sync", machine: BUILD, held: 3, week: 1 },
  { id: "atlas", name: "atlas-maps", machine: STUDIO, held: 3, week: 0 },
  { id: "reader", name: "paper-reader", machine: STUDIO, held: 3, week: 1 },
  { id: "dotfiles", name: "dotfiles", machine: BUILD, held: 1, week: 0 },
  { id: "podcast", name: "podcast-cuts", machine: STUDIO, held: 1, week: 0 },
  { id: "homelab", name: "homelab", machine: NIMBUS, held: 1, week: 0 },
  { id: "thesis", name: "thesis-figures", machine: STUDIO, held: 1, week: 0 },
];
/** Projects with no session in Recent's Older. */
const QUIET = ["phone-app", "invoice-ocr", "recipe-box", "wedding-site", "ski"];

/** The older sessions' titles: an act on a thing, as a person asks for it. */
const ACTS = [
  "Find out why",
  "Write the migration for",
  "Rebuild",
  "Review the pull request on",
  "Cut the load time of",
  "Explain what broke",
  "Add an export to",
  "Plan the rollout of",
];
const THINGS = [
  "the invoice table once a customer changes plan",
  "the sign-in screen on a phone in landscape",
  "the nightly import of 40,000 field readings",
  "search across archived conversations",
  "the usage chart for teams with two currencies",
  "the push notice when a machine goes offline",
  "the onboarding checklist and its empty state",
  "image uploads over a slow connection",
  "the weekly report email in dark mode",
];

/**
 * The sessions of the days before Older, each `day` days ago at a share of
 * that day: today's of the hours gone by, so the fleet stands the same at
 * any hour.
 */
const LATELY: [
  title: string,
  id: string,
  doing: Doing,
  day: number,
  at: number,
][] = [
  [
    "Rebuild the sidebar's Older list so it stays short",
    "cockpit",
    "working",
    0,
    0.95,
  ],
  [
    "Why does the hub's migration check refuse a nightly branch",
    "cockpit",
    "needs",
    0,
    0.9,
  ],
  ["Usage tracker cleanup", "cockpit", "read", 1, 0.8],
  [
    "Reconcile the field readings with last season's",
    "harvest",
    "read",
    2,
    0.6,
  ],
  ["Checkout returns 404 after payment", "northwind", "yours", 3, 0.5],
];

/** The older sessions past the week that call for the person, by project: how many need them, and how many failed. */
const CALLS: Record<string, { failed: number; needs: number }> = {
  cockpit: { needs: 5, failed: 1 },
  harvest: { needs: 4, failed: 1 },
  northwind: { needs: 2, failed: 0 },
  atlas: { needs: 1, failed: 0 },
  evals: { needs: 0, failed: 1 },
};

/** A project's older sessions, newest first: its week's, then back over the months before. */
function pastOf(
  { held, id, machine, week }: Past,
  from: number,
  sinceMidnight: number
): Seed[] {
  const calls = CALLS[id] ?? { needs: 0, failed: 0 };
  return Array.from({ length: held }, (_, at): Seed => {
    const past = at - week;
    const days =
      at < week ? 3.1 + (at * 3.6) / Math.max(1, week) : 8.5 + past * 2.4;
    // Every third one past the week calls, until its project has no more.
    const call = past >= 0 && past % 3 === 1 ? (past - 1) / 3 : -1;
    let doing: Doing = "stopped";
    if (call >= 0 && call < calls.needs) {
      doing = "needs";
    } else if (call >= calls.needs && call < calls.needs + calls.failed) {
      doing = "failed";
    }
    const n = from + at;
    return {
      n,
      ago: sinceMidnight + days * DAY_MS,
      doing,
      harness: HARNESSES[n % HARNESSES.length] ?? "claude",
      machine: at % 5 === 3 ? otherThan(machine) : machine,
      project: `p-${id}`,
      title: `${ACTS[n % ACTS.length]} ${THINGS[n % THINGS.length]}`,
    };
  });
}

/** The second machine a project ran some of its sessions on. */
const otherThan = (machine: string): string =>
  machine === BUILD ? STUDIO : BUILD;

const AREAS = [
  { id: "area-product", name: "Product", position: 0 },
  { id: "area-clients", name: "Clients", position: 1 },
];
const AREA_OF: Record<string, string> = {
  cockpit: "area-product",
  landing: "area-product",
  evals: "area-product",
  northwind: "area-clients",
  harvest: "area-clients",
};

/** Stands the fleet in the stores; `areas`, five of its projects in two areas. */
export function standOlderFleet({ areas = false } = {}): void {
  const now = Date.now();
  const today = new Date(now).setHours(0, 0, 0, 0);
  const seeds: Seed[] = LATELY.map(([title, id, doing, day, share], at) => ({
    n: at + 1,
    ago:
      day === 0
        ? (now - today) * (1 - share)
        : now - today + DAY_MS * (day - share),
    doing,
    harness: HARNESSES[at % HARNESSES.length] ?? "claude",
    project: `p-${id}`,
    title,
  }));
  for (const past of PASTS) {
    seeds.push(...pastOf(past, seeds.length + 1, now - today));
  }
  const areaOf = (id: string) => (areas ? (AREA_OF[id] ?? null) : null);
  const projects: SeedProject[] = [
    ...PASTS.map(({ id, name, machine }): SeedProject => [
      `p-${id}`,
      name,
      areaOf(id),
      machine,
    ]),
    ...QUIET.map((name): SeedProject => [`p-${name}`, name, null, STUDIO]),
  ];
  standFleet(
    {
      areas: areas ? AREAS : [],
      older: [],
      projects: projects.map((one) => project(one, now)),
      sessions: seeds.map((seed) => ({
        doing: seed.doing,
        row: rowOf(seed, now, projects),
      })),
    },
    now
  );
}

type Part = Parameters<typeof sectionPath>[0];
const FOLDS_KEY = "cawco-recent-folds";
const PARTS: Part[] = ["recent", "projects", "machines"];

/**
 * Folds these of the rail's parts, and Older; the rest stand open. For this
 * frame alone: what the browser keeps, which every frame of the page reads,
 * is put back as it was.
 */
export function foldParts(...folded: Part[]): void {
  const kept = stored("local", FOLDS_KEY);
  for (const part of PARTS) {
    if (grouping.folded(sectionPath(part)) !== folded.includes(part)) {
      grouping.toggle(sectionPath(part));
    }
  }
  if (!grouping.folded("day:older")) {
    grouping.toggle("day:older");
  }
  if (kept === null) {
    unstore("local", FOLDS_KEY);
  } else {
    store("local", FOLDS_KEY, kept);
  }
}
