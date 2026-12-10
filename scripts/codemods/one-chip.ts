/**
 * `bun scripts/codemods/one-chip.ts [--dry]`: a component named a chip
 * draws the kit's one chip, or is named for what it is (house/one-chip;
 * the decisions ledger, P1 "The kit's one chip", the design line,
 * e48b1928f8).
 *
 * It reads the rule's findings and applies the reading each one was given
 * (design/ledger/person-reads.md, "Chips drawn outside the kit's one chip"):
 * a component that is no chip takes the name of what it is, its file moved
 * (`git mv`) and every place that names it (its importers, the lint's lists
 * of it, the notes that cite it) renamed with it, and the chip marks it set
 * on its own markup with it. A finding with no reading goes to the dry
 * run's leftovers: a chip that needs the kit's chip is moved onto it by
 * hand, in the kit. Safe to run twice.
 */
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, repoFiles } from "../lib/repo-files";
import {
  DASHBOARD,
  dashboardFiles,
  dry,
  lineAt,
  modelOf,
  Tally,
} from "./lib/lint-sites";

const { chipsByHand } = await import(
  pathToFileURL(join(ROOT, "scripts/lint/design/one-chip.mjs")).href
);

/** What each component that is no chip is, and the names it takes. */
const READINGS: Record<
  string,
  { to: string; why: string; names: [string, string][] }
> = {
  "src/lib/cawco/project/NeedsYouChip.svelte": {
    to: "src/lib/cawco/project/NeedsYouFilter.svelte",
    why: "the project page's Needs you filter: a ghost toggle in the view bar, and Needs you is a mark, never a chip (DESIGN.md, Needs you)",
    names: [["NeedsYouChip", "NeedsYouFilter"]],
  },
  "src/lib/cawco/usage/SessionsChip.svelte": {
    to: "src/lib/cawco/usage/SessionsCount.svelte",
    why: "an account's session count, drawn on the kit's Badge (`badge`, `look=\"count\"`, The Earned Count Rule), that opens its list",
    names: [
      ["SessionsChip", "SessionsCount"],
      ["data-sessions-chip", "data-sessions-count"],
      ["sessions-chip-card", "sessions-count-card"],
    ],
  },
};

/** Text files that may name a component: sources, scripts, notes. */
const NAMING = /\.(?:svelte|ts|mjs|css|swift|html|md)$/u;
/** The ledger keeps its readings as they were found; the held app (apps/apple/PAUSED) is left as it is. */
const KEPT = /^(?:design\/ledger|apps\/apple)\//u;

const tally = new Tally();
const moves: { from: string; to: string; names: [string, string][] }[] = [];

for (const file of dashboardFiles()) {
  const model = modelOf(file);
  for (const finding of chipsByHand(model, { file })) {
    if (!finding.message.startsWith("A component named a chip")) {
      tally.leave(
        `${file}:${lineAt(model.text, finding.start)}`,
        "a chip piece drawn by hand: onto ui/chip by hand"
      );
      continue;
    }
    const reading = READINGS[file];
    if (!reading) {
      tally.leave(
        file,
        "no reading: a chip the kit's chip must draw, moved onto it by hand"
      );
      continue;
    }
    tally.count(file, `${reading.to} (${reading.why})`);
    moves.push({ from: file, to: reading.to, names: reading.names });
  }
}

tally.print("one-chip");
if (dry) {
  process.exit(0);
}

/** A name standing whole: no word character or hyphen either side (names are words and hyphens). */
const words = (name: string) =>
  new RegExp(`(?<![\\w-])${name}(?![\\w-])`, "gu");
let renamed = 0;
for (const { from, to, names } of moves) {
  const moved = Bun.spawnSync(
    ["git", "mv", join(DASHBOARD, from), join(DASHBOARD, to)],
    { cwd: ROOT, env: process.env, stdout: "pipe", stderr: "pipe" }
  );
  if (moved.exitCode !== 0) {
    throw new Error(`git mv ${from}: ${moved.stderr.toString().trim()}`);
  }
  for (const path of repoFiles()) {
    if (
      !NAMING.test(path) ||
      KEPT.test(path) ||
      path.startsWith("scripts/codemods/one-chip")
    ) {
      continue;
    }
    const abs = join(ROOT, path);
    if (!statSync(abs, { throwIfNoEntry: false })?.isFile()) {
      continue;
    }
    const text = readFileSync(abs, "utf8");
    let next = text;
    for (const [old, now] of names) {
      next = next.replace(words(old), now);
    }
    if (next !== text) {
      writeFileSync(abs, next);
      renamed += 1;
    }
  }
}
console.log(
  `\nmoved ${moves.length} component(s), renamed them in ${renamed} file(s)`
);
