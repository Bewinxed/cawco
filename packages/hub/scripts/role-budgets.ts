/**
 * `bun run roles:check`: prints each role's listed tools and token count
 * (src/role-budgets.ts), checks every tool a group lists against the names the
 * hub routes to it and every such name against the tools listed
 * (delegation-mcp.ts `unroutedTools`, `unlistedTools`), every pattern a
 * tool's schema publishes against RE2's syntax (src/tool-patterns.ts), and
 * the decision-page skill's refusal table (src/skill-refusals.ts). Exits 1
 * when a listed tool routes nowhere, a routed one is never listed, RE2 does
 * not compile a pattern, or the table lacks a refusal. `--tools <role>` lists that
 * role's tools by their own tokens too, largest first.
 */

import { unlistedTools, unroutedTools } from "../src/delegation-mcp";
import { measureRoles } from "../src/role-budgets";
import { missingRefusals, REFUSALS } from "../src/skill-refusals";
import { patternsOutsideRe2 } from "../src/tool-patterns";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["packages/"];

const asked = process.argv.indexOf("--tools");
const listed = asked === -1 ? undefined : process.argv[asked + 1];
const sizes = measureRoles();
for (const { role, tools, tokens, byTool } of sizes) {
  console.log(
    `${role.padEnd(11)} ${String(tools).padStart(3)} tools  ${String(tokens).padStart(6)} tokens`
  );
  if (role === listed) {
    for (const tool of byTool) {
      console.log(`  ${String(tool.tokens).padStart(6)}  ${tool.name}`);
    }
  }
}
const unrouted = unroutedTools();
console.log(
  unrouted.length === 0
    ? "every listed tool routes to the group that lists it"
    : `listed but routed nowhere: ${unrouted.join(", ")}`
);
const unlisted = unlistedTools();
console.log(
  unlisted.length === 0
    ? "every tool the hub routes is listed"
    : `routed but listed nowhere: ${unlisted.join(", ")}`
);
const outside = patternsOutsideRe2();
console.log(
  outside.length === 0
    ? "every pattern in a tool's schema compiles under RE2"
    : `patterns RE2 does not compile: ${outside.length}`
);
const missing = await missingRefusals();
console.log(
  `decision-page refuses ${REFUSALS.length - missing.length} of ${REFUSALS.length} in Before you show it`
);
if (unrouted.length > 0) {
  console.error(
    `Listed and refused at the call: ${unrouted.join(", ")}. Add each to the names its group routes (caw.ts's to roles.ts CAW_PROJECT_TOOLS).`
  );
}
if (unlisted.length > 0) {
  console.error(
    `Routed and never listed, so no session can call it: ${unlisted.join(", ")}. Add each one's definition to its group's list (hub-tools.ts HUB_DEFINITIONS and its like).`
  );
}
if (outside.length > 0) {
  console.error(
    `Antigravity compiles a tool's patterns with Go's RE2, and one it can't compile stops every Antigravity session. Write each without lookaround or a backreference, or check it in the tool (a refinement):\n${outside.join("\n")}`
  );
}
if (missing.length > 0) {
  console.error(
    `decision-page's Before you show it table lacks: ${missing.join("; ")}.`
  );
}
if ([unrouted, unlisted, outside, missing].some((found) => found.length > 0)) {
  process.exit(1);
}
