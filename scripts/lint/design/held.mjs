// Writes held.json: each held rule's findings in each file of the dashboard
// (index.mjs `heldCounts`), the count a file is held to by the hand-rolled
// value rules (index.mjs `heldTo`). It only lowers: a count above the one
// held.json holds is refused, so a new finding is taken out, never held.
// `--seed` writes every count as it stands, once, when a rule comes.
//
//   bun run lint:held [-- --seed]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { HELD_RULES, heldCounts } from "./index.mjs";
import { DASHBOARD } from "./model.mjs";

const HELD = new URL("./held.json", import.meta.url);
const seed = process.argv.includes("--seed");
const files = execFileSync(
  "git",
  ["ls-files", "src/**/*.svelte", "src/**/*.ts"],
  { cwd: DASHBOARD, encoding: "utf8" }
)
  .split("\n")
  .filter(Boolean)
  .map((file) => path.join(DASHBOARD, file));
const now = heldCounts(files);
const before = JSON.parse(fs.readFileSync(HELD, "utf8"));
const raised = seed
  ? []
  : HELD_RULES.flatMap((rule) =>
      Object.entries(now[rule]).flatMap(([file, count]) =>
        count > (before[rule]?.[file] ?? 0)
          ? [`${file}: ${rule} ${before[rule]?.[file] ?? 0} → ${count}`]
          : []
      )
    );
if (raised.length > 0) {
  console.error(
    `held.mjs: these would raise a held count; take the new findings out:\n${raised.join("\n")}`
  );
  process.exit(1);
}
fs.writeFileSync(HELD, `${JSON.stringify(now, null, 2)}\n`);
for (const rule of HELD_RULES) {
  const counts = Object.values(now[rule]);
  console.log(
    `${rule}: ${counts.reduce((a, b) => a + b, 0)} in ${counts.length} file(s)`
  );
}
