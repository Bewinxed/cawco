/**
 * What finished work made, as the stand-in hub answers it (fleet.ts
 * `answerHub`): the result chip's graph (result-chip-part.svelte) and the
 * parts page's inline chips read these, each work item's made things
 * (`GET /api/work-items/:id/made`), its landed diff, and the item itself.
 *
 * - The nightly copy (fleet.ts `CHANGED_IN`): a change landed on main.
 * - The ledger cursor: landed as a pull request, its commit pushed and the
 *   pull request open on GitHub.
 * - The release post: a post sent on X.
 * - The dashboard deploy: a production deploy that failed.
 * - The tray chip: a design result, the changed part drawn in place, and
 *   its commit on main.
 */
import type { LinkedView, MadeView } from "@cawco/core/linked";
import { referenceHref } from "@cawco/core/references";
import { MINUTE_MS } from "@cawco/core/time";
import { hubPath } from "@cawco/hub/client";
import { hub } from "#lib/platform/hub.js";
import { answerHub, CHANGED_IN, DELEGATES } from "./fleet";

/** The work items the graph's cards report. */
export const RESULT_ITEMS = {
  main: CHANGED_IN,
  pull: "wi-ledger-cursor",
  post: "wi-release-post",
  deploy: "wi-dashboard-deploy",
  design: "wi-tray-chip",
} as const;

const REPO = "https://github.com/robinvale/cockpit";
const MAIN_SHA = "4f2a9c1e7b03d58a6f1c2e9d4b7a8c0f3e5d6b21";
const PULL_SHA = "9b1d7e4c2a0f6e38d5c4b7a1f2e9d8c6b3a50e47";
const DESIGN_SHA = "c27e0a5d9f41b8e6a3d2c1f0e9b8a7d6c5b4a391";
const PULL_URL = `${REPO}/pull/482`;

/** The parts' fixed fields of a linked result. */
const BLANK: Pick<
  LinkedView,
  | "at"
  | "author"
  | "base"
  | "checks"
  | "files"
  | "forge"
  | "place"
  | "problem"
  | "pullUrl"
  | "ref"
  | "reviewUrl"
  | "reviewers"
  | "sha"
  | "stateName"
  | "tag"
> = {
  at: null,
  author: null,
  checks: null,
  files: [],
  place: null,
  ref: null,
  reviewers: [],
  base: null,
  forge: null,
  problem: null,
  pullUrl: null,
  reviewUrl: null,
  sha: null,
  stateName: null,
  tag: null,
};

/** The nightly copy's change, file by file (its diff below). */
const FILES = [
  { path: "scripts/migration-check.ts", added: 13, removed: 5 },
  { path: "packages/hub/src/db/migrate.ts", added: 4, removed: 1 },
];

const commit = (
  item: string,
  sha: string,
  title: string,
  state: "pushed" | "base",
  pullUrl: string | null = null
): LinkedView => ({
  ...BLANK,
  author: "Robin Vale",
  at: Date.now() - 42 * MINUTE_MS,
  files: FILES,
  place: "github",
  href: referenceHref("commit", `${item}/${sha}`),
  kind: "commit",
  title,
  state,
  url: `${REPO}/commit/${sha}`,
  forge: "github",
  sha,
  base: "main",
  pullUrl,
  acts: [
    "open",
    "copy",
    ...(pullUrl ? (["pull"] as const) : []),
    "revert",
    "checkout",
  ],
});

const MADE: Record<string, MadeView> = {
  [RESULT_ITEMS.main]: {
    artifacts: [],
    diff: true,
    links: [
      commit(
        RESULT_ITEMS.main,
        MAIN_SHA,
        "Copy the hub's database before every migration check",
        "base"
      ),
    ],
  },
  [RESULT_ITEMS.pull]: {
    artifacts: [],
    diff: true,
    links: [
      commit(
        RESULT_ITEMS.pull,
        PULL_SHA,
        "Keep the ledger cursor across a hub restart",
        "pushed",
        PULL_URL
      ),
      {
        ...BLANK,
        href: referenceHref(
          "change-request",
          `${RESULT_ITEMS.pull}/${PULL_URL}`
        ),
        kind: "change-request",
        title: "Keep the ledger cursor across a hub restart",
        state: "open",
        ref: "#482",
        author: "robinvale",
        at: Date.now() - 12 * MINUTE_MS,
        checks: "running",
        reviewers: ["mara-okafor", "jun-tanaka"],
        place: "github",
        url: PULL_URL,
        forge: "github",
        reviewUrl: `${PULL_URL}/files`,
        acts: ["open", "merge", "changes"],
      },
    ],
  },
  [RESULT_ITEMS.post]: {
    artifacts: [],
    diff: false,
    links: [
      {
        ...BLANK,
        href: referenceHref(
          "message",
          `${RESULT_ITEMS.post}/https://x.com/cawco/status/1997301146829310311`
        ),
        kind: "message",
        title: "Nightly now checks every migration on a copy of the hub first",
        state: "sent",
        at: Date.now() - 3 * MINUTE_MS,
        place: "x",
        url: "https://x.com/cawco/status/1997301146829310311",
        acts: ["open", "undo"],
      },
    ],
  },
  [RESULT_ITEMS.deploy]: {
    artifacts: [],
    diff: false,
    links: [
      {
        ...BLANK,
        href: referenceHref(
          "release",
          `${RESULT_ITEMS.deploy}/https://vercel.com/robinvale/cockpit-dashboard/8KJ2mQ`
        ),
        kind: "release",
        title: "cockpit-dashboard production deploy",
        state: "failed",
        place: "vercel",
        url: "https://vercel.com/robinvale/cockpit-dashboard/8KJ2mQ",
        problem: null,
        acts: ["open", "rollback"],
      },
    ],
  },
  [RESULT_ITEMS.design]: {
    artifacts: ["art-tray-chip"],
    diff: false,
    links: [
      commit(
        RESULT_ITEMS.design,
        DESIGN_SHA,
        "The tray's done chip holds its headline on one line",
        "base"
      ),
    ],
  },
};

/** The nightly copy's landed change: two files, as `git diff` prints them. */
const PATCH = `diff --git a/scripts/migration-check.ts b/scripts/migration-check.ts
index 3c1d2e4..8a9b0c1 100644
--- a/scripts/migration-check.ts
+++ b/scripts/migration-check.ts
@@ -12,14 +12,22 @@ import { openDatabase } from "../packages/hub/src/db";
 import { pendingMigrations } from "../packages/hub/src/db/migrate";

-/** Refuses a branch whose migrations have not all run. */
-export async function checkMigrations(path: string): Promise<void> {
-  const pending = await pendingMigrations(openDatabase(path));
-  if (pending.length > 0) {
-    throw new Error(\`\${pending.length} migrations have not run\`);
-  }
+/**
+ * Runs every pending migration on a copy of the hub's database, and
+ * refuses the branch only when one of them fails there.
+ */
+export async function checkMigrations(path: string): Promise<void> {
+  const copy = await copyDatabase(path);
+  try {
+    for (const migration of await pendingMigrations(openDatabase(copy))) {
+      await migration.run();
+    }
+  } finally {
+    await rm(copy, { force: true });
+  }
 }
diff --git a/packages/hub/src/db/migrate.ts b/packages/hub/src/db/migrate.ts
index 1f2e3d4..5a6b7c8 100644
--- a/packages/hub/src/db/migrate.ts
+++ b/packages/hub/src/db/migrate.ts
@@ -40,6 +40,9 @@ export const pendingMigrations = async (db: Database) => {
   const ran = new Set(db.ranMigrations());
-  return MIGRATIONS.filter((one) => !ran.has(one.tag));
+  return MIGRATIONS.filter((one) => !ran.has(one.tag)).map((one) => ({
+    ...one,
+    run: () => db.migrate(one),
+  }));
 };
`;

const DIFF = {
  unread: null,
  range: `0e41c2a..${MAIN_SHA}`,
  files: FILES,
  patch: PATCH,
  cut: false,
};

const TITLES: Record<string, string> = {
  [RESULT_ITEMS.main]:
    "Run the nightly migrations on a copy of the hub's database",
  [RESULT_ITEMS.pull]: "Keep the ledger cursor across a hub restart",
  [RESULT_ITEMS.post]: "Post the nightly migration check on X",
  [RESULT_ITEMS.deploy]: "Deploy the dashboard to production",
  [RESULT_ITEMS.design]: "Hold the tray's done chip on one line",
};

let answered = false;

/** The stand-in hub answers each item's made things, its diff and the item itself. Once a page. */
export function answerResults(): void {
  if (answered) {
    return;
  }
  answered = true;
  const answers: Record<string, () => unknown> = {};
  for (const [id, made] of Object.entries(MADE)) {
    answers[hubPath(hub.api["work-items"]({ id }).made)] = () => made;
    answers[hubPath(hub.api["work-items"]({ id }).diff)] = () => DIFF;
    if (id !== CHANGED_IN) {
      answers[hubPath(hub.api["work-items"]({ id }))] = () => ({
        id,
        title: TITLES[id],
        instanceId: DELEGATES.done,
      });
    }
  }
  answerHub(answers);
}

/** The outcome each card heads with, as its delegate's headline said it. */
export const HEADLINES: Record<keyof typeof RESULT_ITEMS, string> = {
  main: "The migration check runs pending migrations on a copy of the hub's database and refuses only a failing one.",
  pull: "The ledger cursor is kept in the hub's database, so a restart picks up where it stopped. Opened as a pull request.",
  post: "The nightly migration check is announced on X.",
  deploy: "The dashboard's production deploy failed at its build step.",
  design: "The tray's done chip holds its headline on one line at every width.",
};

/** A result's linked thing by its kind, for a card drawn alone (result-card-part.svelte). */
export const linkedOf = (
  card: keyof typeof RESULT_ITEMS,
  kind: LinkedView["kind"]
): LinkedView | undefined =>
  MADE[RESULT_ITEMS[card]]?.links.find((one) => one.kind === kind);
