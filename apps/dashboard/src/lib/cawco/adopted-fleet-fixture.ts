/**
 * A fleet with one session directing others, for the sidebar's states file:
 * a release session over four sessions the person started and it took charge
 * of (one with two delegates of its own, one waiting on the person, one in
 * another project) and three delegates it started; two sessions beside it
 * that nobody directs. `folded`: its rows stay in.
 * The filter shows delegates, as the reader sets it to see them.
 */
import type { InstanceRow } from "@cawco/core/protocol";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { grouping, runningPath } from "./home/grouping.svelte";
import { sessionFilter } from "./home/session-filter.svelte";
import { openTrees, type TreeList } from "./open-trees.svelte";
import {
  idOf,
  projectRows,
  rowOf,
  type Seed,
  standFleet,
} from "./sidebar-fixture";

/** A session of the fleet, and which one started it or took charge of it. */
type Held = Seed & { startedBy?: number; takenBy?: number };

const LEAD = 1;
const WITH_DELEGATES = 3;
const LISTS: TreeList[] = ["rail-recent", "home-recent", "rail-projects"];

const SESSIONS: Held[] = [
  {
    n: LEAD,
    harness: "claude",
    title: "Get 0.1.18 ready to release",
    project: "p-cockpit",
    doing: "working",
    ago: 4 * MINUTE_MS,
  },
  {
    n: 2,
    harness: "claude",
    title: "Why does the hub's migration check refuse a nightly branch",
    project: "p-cockpit",
    doing: "needs",
    ago: 12 * MINUTE_MS,
    takenBy: LEAD,
  },
  {
    n: WITH_DELEGATES,
    harness: "codex",
    title: "Rebuild the installer for macOS",
    project: "p-cockpit",
    doing: "working",
    ago: 40 * MINUTE_MS,
    takenBy: LEAD,
  },
  {
    n: 4,
    harness: "opencode",
    title: "Write the release page for 0.1.18",
    project: "p-landing",
    doing: "thinking",
    ago: HOUR_MS,
    takenBy: LEAD,
  },
  {
    n: 5,
    harness: "claude",
    title: "Usage tracker cleanup",
    project: "p-cockpit",
    doing: "read",
    ago: 2 * HOUR_MS,
    takenBy: LEAD,
  },
  {
    n: 6,
    harness: "claude",
    title: "Collect the notes from every merged change",
    project: "p-cockpit",
    doing: "working",
    ago: 3 * MINUTE_MS,
    startedBy: LEAD,
  },
  {
    n: 7,
    harness: "pi",
    title: "Check the update path from 0.1.14",
    project: "p-cockpit",
    doing: "read",
    ago: 9 * MINUTE_MS,
    startedBy: LEAD,
  },
  {
    n: 8,
    harness: "codex",
    title: "Install the build on Ubuntu 24.04",
    project: "p-cockpit",
    doing: "failed",
    ago: 15 * MINUTE_MS,
    startedBy: LEAD,
  },
  {
    n: 9,
    harness: "codex",
    title: "Sign and notarize the app",
    project: "p-cockpit",
    doing: "working",
    ago: 6 * MINUTE_MS,
    startedBy: WITH_DELEGATES,
  },
  {
    n: 10,
    harness: "claude",
    title: "Read what bash 3.2 does with UTF-8 names",
    project: "p-cockpit",
    doing: "read",
    ago: 22 * MINUTE_MS,
    startedBy: WITH_DELEGATES,
  },
  {
    n: 11,
    harness: "opencode",
    title: "Checkout returns 404 after payment",
    project: "p-northwind",
    doing: "yours",
    ago: 38 * MINUTE_MS,
  },
  {
    n: 12,
    harness: "claude",
    title: "Pricing page copy pass",
    project: "p-landing",
    doing: "working",
    ago: 50 * MINUTE_MS,
  },
];

/** A session's row, with what started it or took charge of it. */
const heldRow = (seed: Held, now: number): InstanceRow => ({
  ...rowOf(seed, now),
  controlledBy: seed.takenBy ? idOf(seed.takenBy) : null,
  ...(seed.startedBy && {
    origin: "delegate" as const,
    parentInstanceId: idOf(seed.startedBy),
    workItemId: `item-${seed.n}`,
    wroteAt: null,
  }),
});

/** Stands the fleet in the stores, its directing session's rows out unless `folded`. */
export function standAdoptedFleet({ folded = false } = {}): void {
  const now = Date.now();
  standFleet(
    {
      areas: [],
      older: [],
      projects: projectRows(now),
      sessions: SESSIONS.map((seed) => ({
        doing: seed.doing,
        row: heldRow(seed, now),
      })),
    },
    now
  );
  sessionFilter.set("delegates", true);
  for (const list of LISTS) {
    for (const n of [LEAD, WITH_DELEGATES]) {
      openTrees.set(idOf(n), !folded, list);
    }
  }
  if (grouping.folded(runningPath("p-cockpit"))) {
    grouping.toggle(runningPath("p-cockpit"));
  }
}
