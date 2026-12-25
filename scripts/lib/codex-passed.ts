/**
 * What the scripted-model check of Codex (scripts/codex-check.ts) last passed
 * on, kept beside it: the Codex release each scenario passed on, written by
 * the check as it ends and never by hand. scripts/codex-passed-check.ts holds
 * it to the release CawCo pins, so a new one can't land unchecked.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

/** Every scenario a Codex release passes before CawCo runs it. */
export const CODEX_SCENARIOS = [
  "config",
  "ask and restart",
  "hook",
  "boundary",
] as const;
export type CodexScenario = (typeof CODEX_SCENARIOS)[number];

/** The record, from the repository's root. */
export const CODEX_PASSED = "scripts/codex-check.passed.json";
const FILE = join(import.meta.dir, "../..", CODEX_PASSED);

/** The release each scenario last passed on; null for one with no pass. */
const Passed = z.record(z.enum(CODEX_SCENARIOS), z.string().nullable());

export const readPassed = (): z.infer<typeof Passed> =>
  Passed.parse(JSON.parse(readFileSync(FILE, "utf8")));

/** Records how each scenario that ran on `version` ended; one that didn't run keeps what it had. */
export const recordPassed = (
  version: string,
  ran: readonly { name: CodexScenario; ok: boolean }[]
): void => {
  const passed = readPassed();
  for (const { name, ok } of ran) {
    passed[name] = ok ? version : null;
  }
  writeFileSync(FILE, `${JSON.stringify(passed, null, 2)}\n`);
};
