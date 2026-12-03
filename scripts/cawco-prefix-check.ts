/**
 * `bun scripts/cawco-prefix-check.ts` (part of `bun run check`): the prefix
 * each harness puts on CawCo's tools is read in two places, core
 * cawco-tools.ts `cawcoToolPrefix` (from the harness descriptors) and core
 * workspace-judge.ts `CAWCO_PREFIX`, its own copy because the binary embeds
 * that file and runs it alone. The two say the same for every harness, or
 * this names each harness they differ on and exits 1.
 */
import { cawcoToolPrefix } from "../packages/core/src/cawco-tools";
import { HARNESSES } from "../packages/core/src/harness/kinds";
import { CAWCO_PREFIX } from "../packages/core/src/workspace-judge";

const apart = HARNESSES.filter(
  (harness) => cawcoToolPrefix(harness) !== CAWCO_PREFIX[harness]
);
for (const harness of apart) {
  console.error(
    `cawco-prefix-check: ${harness}: core cawco-tools.ts says ${JSON.stringify(cawcoToolPrefix(harness))}, workspace-judge.ts says ${JSON.stringify(CAWCO_PREFIX[harness])}`
  );
}
if (apart.length > 0) {
  process.exit(1);
}
console.log(
  `cawco-prefix-check: ${HARNESSES.length} harnesses, one CawCo tool prefix each in both tables`
);
