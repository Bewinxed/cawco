/**
 * `bun scripts/codex-passed-check.ts`: the Codex release CawCo pins (core
 * tools.ts `CODEX_VERSION`) is one the scripted-model check passed on, every
 * scenario of it (scripts/codex-check.ts, which records its passes), and the
 * one the adapter's protocol types were generated from
 * (scripts/codex-protocol.ts). In `bun run check`, so a version bump lands
 * only once both were run on it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CODEX_VERSION } from "../packages/core/src/tools";
import { CODEX_PASSED, CODEX_SCENARIOS, readPassed } from "./lib/codex-passed";

const TYPES = "packages/agent/src/harnesses/codex-protocol/v2.gen.ts";

const passed = readPassed();
const wrong = CODEX_SCENARIOS.filter(
  (name) => passed[name] !== CODEX_VERSION
).map(
  (name) =>
    `codex-passed-check: Codex ${CODEX_VERSION} has not passed the ${name} scenario (last passed: ${passed[name] ?? "none"}). Run \`bun scripts/codex-check.ts\`, on a machine that makes namespaces for the boundary scenario, and commit ${CODEX_PASSED}`
);
const [header = ""] = readFileSync(
  join(import.meta.dir, "..", TYPES),
  "utf8"
).split("\n", 1);
if (!header.includes(` Codex ${CODEX_VERSION}'s `)) {
  wrong.push(
    `codex-passed-check: ${TYPES} was not generated from Codex ${CODEX_VERSION}: run \`bun scripts/codex-protocol.ts\``
  );
}
if (wrong.length > 0) {
  console.error(wrong.join("\n"));
  process.exit(1);
}
console.log(
  `codex-passed-check: Codex ${CODEX_VERSION} passed ${CODEX_SCENARIOS.join(", ")}`
);
