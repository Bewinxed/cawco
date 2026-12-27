// house/lone-frame: the dashboard frames a page through one component.
//
// A pick on a page counts only from the person's own press, and that rests on
// nobody but the dashboard holding the window the page loads in (core
// page-writes.ts): a plain `<iframe>` is listed in `window.frames`, found by
// its name, and kept from one page to the next, and through any of those a
// window left over on that port reaches the next page before its overlay
// (measured on plain http and on localhost). So a frame stands as
// LoneFrame.svelte, or by `loneFrame` (platform/lone-frame.svelte.ts), which
// keeps it from every other window, and asks the hub for its page saying so.
//
// What the rule reads, in feature code: an `<iframe>` in markup, and
// `createElement("iframe")`. A frame that brings no page the person answers
// is one of FRAMES below, each with why.
import { eachNode } from "./model.mjs";

/** The files that make a frame of their own, and why each may. */
const FRAMES = new Map([
  ["src/lib/platform/lone-frame.svelte.ts", "the one that stands alone"],
  [
    "src/lib/cawco/preview/tab-ahead.ts",
    "the same frame, made from the tab's HTML before any module loads",
  ],
  [
    "src/lib/cawco/preview/unsent-words.ts",
    "reads what an old origin kept, and shows nothing",
  ],
  [
    "src/lib/cawco/canvas/CanvasStages.svelte",
    "a canvas, which runs CawCo's script alone and takes no pick",
  ],
  [
    "src/lib/cawco/preview/passkey-here.svelte.ts",
    "CawCo's extension's own page, hidden, which says who it answers and shows nothing",
  ],
  // A decision page's own pieces, framed inside it and only shown there.
  ["src/lib/cawco/decisions/host/Canvas.svelte", "only shown in its page"],
  ["src/lib/cawco/decisions/host/Preview.svelte", "only shown in its page"],
  ["src/lib/cawco/decisions/host/StoryFrame.svelte", "only shown in its page"],
]);

const MESSAGE =
  "A frame any other window can reach: a page in it could be answered by a script in the person's place. Frame a page with LoneFrame (cawco/preview/LoneFrame.svelte); a frame that brings no page the person answers is listed, with why, in scripts/lint/design/lone-frame.mjs.";

/** Whether `node` is `….createElement("iframe")`. */
const makesFrame = (node) =>
  node.type === "CallExpression" &&
  node.callee.type === "MemberExpression" &&
  node.callee.property.name === "createElement" &&
  node.arguments[0]?.value === "iframe";

export function framesByHand(model, { feature = true, file = "" } = {}) {
  // The product's frames, and the planted ones; a states file's page is a fixture nobody answers.
  if (
    !(file.includes("scripts/lint/fixtures/") || feature) ||
    FRAMES.has(file)
  ) {
    return [];
  }
  const findings = [];
  eachNode(model, (node) => {
    if (node.type === "RegularElement" && node.name === "iframe") {
      findings.push({
        start: node.start,
        end: node.start + "<iframe".length,
        message: MESSAGE,
      });
    } else if (makesFrame(node)) {
      findings.push({ start: node.start, end: node.end, message: MESSAGE });
    }
  });
  return findings;
}
