// house/highlight-isolates: a list the kit's highlight lights
// (ui/highlight) isolates itself in its own markup: `isolate` among the
// classes of the element its attachment stands on.
//
// Its pill, trail and ghost are drawn at z-index -1, under the rows and over
// nothing outside the list, which holds only while the list is a stacking
// context of its own. Isolated by the attachment as it ran, the server's
// paint of a list stood without it until the page took over: Recent's tree
// marks (z-index 2) stood over the phone home's Start session for a second
// of every cold launch (Simulator, iOS 27.2). In the markup, the server's
// paint stacks as the page does, and highlight itself adds nothing. A list
// lit from a script (a kit surface's effect, `popoverRows`) carries the
// class in the markup that draws it too.
//
// What the rule reads, on an element or component whose own class list
// names no `isolate`:
// - an attachment (`{@attach …}`) whose expression calls `highlight`, or
//   `popoverRows` (spawn/popover-group), which lights the element it is on;
//   reported on the attachment;
// - a `bind:ref` or `bind:this` to a name the file's script lights: a
//   `highlight(…)(name)` call (a kit surface's effect), or `ref` where it
//   calls `menuSurface` or `submenuSurface` (ui/menu-surface), which light
//   the content's `ref`; reported on the binding.
import { readerFor, tagSites } from "./classes.mjs";
import { eachNode, walk } from "./model.mjs";

const MESSAGE =
  "A list highlight lights isolates itself in its markup: add `isolate` to this element's classes, so the server's paint stacks its rows as the page does (scripts/lint/design/highlight-isolates.mjs).";

/** Calls that light the element their attachment stands on. */
const ATTACHED = new Set(["highlight", "popoverRows"]);
/** Calls that light the component's bound `ref`. */
const SURFACES = new Set(["menuSurface", "submenuSurface"]);

const calleeIs = (call, names) =>
  call.type === "CallExpression" &&
  call.callee.type === "Identifier" &&
  names.has(call.callee.name);

/** Whether `expression` calls one of `ATTACHED`. */
function lightsHere(expression) {
  let found = false;
  walk(expression, (node) => {
    if (calleeIs(node, ATTACHED)) {
      found = true;
    }
  });
  return found;
}

/** The names the file's script lights: `highlight(…)(name)`, and `ref` under a menu surface. */
function litNames(model) {
  const names = new Set();
  walk([model.ast.module, model.ast.instance], (node) => {
    if (
      node.type === "CallExpression" &&
      node.callee.type === "CallExpression" &&
      calleeIs(node.callee, new Set(["highlight"])) &&
      node.arguments[0]?.type === "Identifier"
    ) {
      names.add(node.arguments[0].name);
    }
    if (calleeIs(node, SURFACES)) {
      names.add("ref");
    }
  });
  return names;
}

/** The attribute that lights `tag`, if one does. */
function lightOf(tag, lit) {
  for (const attribute of tag.attributes ?? []) {
    if (attribute.type === "AttachTag" && lightsHere(attribute.expression)) {
      return attribute;
    }
    if (
      attribute.type === "BindDirective" &&
      (attribute.name === "ref" || attribute.name === "this") &&
      attribute.expression?.type === "Identifier" &&
      lit.has(attribute.expression.name)
    ) {
      return attribute;
    }
  }
  return null;
}

export function highlightIsolates(model) {
  if (model.kind !== "svelte") {
    return [];
  }
  const read = readerFor(model);
  const lit = litNames(model);
  const findings = [];
  eachNode(model, (node) => {
    const attach = lightOf(node, lit);
    if (!attach) {
      return;
    }
    const [own] = tagSites(node, read);
    if (!own.entries.some((entry) => entry.name === "isolate")) {
      findings.push({
        start: attach.start,
        end: attach.end,
        message: MESSAGE,
      });
    }
  });
  return findings;
}
