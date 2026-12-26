// house/late-module: a component awaits as it draws in one place, LateModule
// (platform/LateModule.svelte).
//
// An `await` a component runs as it draws (in its markup, a `$derived` or at
// the top of its script) holds every later change of the page until it
// settles, unless the boundary round it is pending (Svelte
// reactivity/batch.js `is_blocked_by`). A pane whose module was still on the
// network kept each conversation clicked meanwhile off the screen, the tabs
// and the rail with it. LateModule stands that boundary, and has the server
// draw the part in its HTML all the same.
//
// What the rule reads, in a feature component: an `await` in no function.
import { eachNode, parentOf } from "./model.mjs";

/** The components that await for themselves, and why each may. */
const AWAITS = new Map([
  ["src/lib/platform/LateModule.svelte", "the one that waits in its own place"],
  [
    "src/lib/platform/served-root/ServedRoot.svelte",
    "awaits on the server alone: a browser has no `serverRender`",
  ],
  [
    "src/lib/components/features/DiffView.svelte",
    "a diff keeps no room before its library is in: a card opened with it would open empty, then jump",
  ],
  [
    "src/lib/components/features/DiffModal.svelte",
    "opened from a diff already drawn, so its library is in",
  ],
  [
    "src/lib/components/features/FileDiffs.svelte",
    "draws DiffView, which waits for the same library",
  ],
]);

const FUNCTION = /Function/u;

const MESSAGE =
  "An `await` as the component draws holds every later change of the page until it settles: a click on another conversation is not answered. Load the part with LateModule (platform/LateModule.svelte), which waits in its own place (scripts/lint/design/late-module.mjs).";

/** Whether `node` stands in a function's body, which runs when it is called. */
function inFunction(model, node) {
  for (let up = parentOf(model, node); up; up = parentOf(model, up)) {
    if (FUNCTION.test(up.type)) {
      return true;
    }
  }
  return false;
}

export function awaitsAsDrawn(model, { feature = true, file = "" } = {}) {
  if (
    !(
      file.endsWith(".svelte") &&
      (file.includes("scripts/lint/fixtures/") || feature)
    ) ||
    AWAITS.has(file)
  ) {
    return [];
  }
  const findings = [];
  eachNode(model, (node) => {
    if (node.type === "AwaitExpression" && !inFunction(model, node)) {
      findings.push({
        start: node.start,
        end: node.start + "await".length,
        message: MESSAGE,
      });
    }
  });
  return findings;
}
