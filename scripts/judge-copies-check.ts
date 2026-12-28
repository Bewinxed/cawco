/**
 * `bun scripts/judge-copies-check.ts` (part of `bun run check`): the binary
 * embeds core workspace-judge.ts and runs it alone, so it holds its own copy
 * of two things the harness descriptors say. This names each that differs
 * and exits 1:
 *
 * - the prefix each harness puts on CawCo's tools (`CAWCO_PREFIX`), which is
 *   core cawco-tools.ts `cawcoToolPrefix`;
 * - the project files and folders a harness loads by itself
 *   (`LOADED_PATHS`), each of which is one a clone protects, or lies in one
 *   (core clone-denies.ts `HARNESS_CONFIG`);
 * - each harness's instruction files (`INSTRUCTION_NAMES`), which are its
 *   descriptor's `instructions.files`.
 */
import { cawcoToolPrefix } from "../packages/core/src/cawco-tools";
import { HARNESS_CONFIG } from "../packages/core/src/clone-denies";
import { descriptorOf, HARNESSES } from "../packages/core/src/harness/kinds";
import {
  CAWCO_PREFIX,
  INSTRUCTION_NAMES,
  LOADED_PATHS,
} from "../packages/core/src/workspace-judge";

/** `names` as one line, in a fixed order. */
const listed = (names: readonly string[]): string =>
  JSON.stringify([...names].sort());

const wrong = [
  ...HARNESSES.filter(
    (harness) => cawcoToolPrefix(harness) !== CAWCO_PREFIX[harness]
  ).map(
    (harness) =>
      `${harness}: core cawco-tools.ts says ${JSON.stringify(cawcoToolPrefix(harness))}, workspace-judge.ts says ${JSON.stringify(CAWCO_PREFIX[harness])}`
  ),
  ...HARNESSES.filter(
    (harness) =>
      listed(descriptorOf(harness).instructions.files) !==
      listed(INSTRUCTION_NAMES[harness])
  ).map(
    (harness) =>
      `${harness}: its descriptor's instructions.files is ${listed(descriptorOf(harness).instructions.files)}, workspace-judge.ts INSTRUCTIONS names ${listed(INSTRUCTION_NAMES[harness])}`
  ),
  ...LOADED_PATHS.filter(
    (path) =>
      !HARNESS_CONFIG.some(
        (held) => path === held || path.startsWith(`${held}/`)
      )
  ).map(
    (path) =>
      `${path}: workspace-judge.ts says a harness loads it, and no harness's cloneConfig (core harness/*.ts) protects it`
  ),
];
for (const line of wrong) {
  console.error(`judge-copies-check: ${line}`);
}
if (wrong.length > 0) {
  process.exit(1);
}
console.log(
  `judge-copies-check: ${HARNESSES.length} harnesses' CawCo tool prefixes and instruction files and ${LOADED_PATHS.length} loaded paths are as the descriptors say`
);
