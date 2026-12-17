// The house's element rules: an element the kit draws, refused where
// feature code draws it itself (the decisions ledger,
// design/ledger/lint-rules.md). "Feature code" is every file under src/
// outside the kit, the token sheets and the board's foundations
// (house-classes.mjs `isFeature`).
//
// - house/kbd-from-kit: a key's symbol draws through the kit's Kbd
//   (ui/kbd), in the house face (`key-face`; keys.ts names each key's cap
//   and how it is read out), never a bare `<kbd>`.
// - house/no-native-pick: every on/off pick is the kit's key (`pick-key`,
//   the owner's pick ask_e614e7f6, 2026-12-10): a Checkbox, a Switch, an
//   OptionGroup, never an `<input type="checkbox">` or `type="radio"`.
// - house/bar-item-from-kit: a control standing on a bar (the top bar, its
//   corner, the tab strip's end, the phone sheet's brand row, a side card's
//   head) is the kit's BarItem (ui/bar-glass), which holds its box, hit
//   area, hover, press, tooltip and count; never a Button or a `<button>`
//   with a box of its own (the owner's pin 44, 2026-12-17: "look at the
//   search/caw/sidebar, each of them has a completely different container").
import { isFeature } from "./house-classes.mjs";
import { eachNode, walk } from "./model.mjs";

/** Each element of a feature file `refuse` names, with its message. */
const elementsWhere =
  (refuse) =>
  (model, { file = "" } = {}) => {
    if (model.kind !== "svelte" || !isFeature(file)) {
      return [];
    }
    const findings = [];
    eachNode(model, (node) => {
      if (node.type !== "RegularElement") {
        return;
      }
      const message = refuse(node);
      if (message) {
        findings.push({
          start: node.start,
          end: node.start + 1 + node.name.length,
          message,
        });
      }
    });
    return findings;
  };

/** An element's static attribute value, or null. */
const staticValue = (node, name) => {
  const attribute = node.attributes.find(
    (a) => a.type === "Attribute" && a.name === name
  );
  const value = Array.isArray(attribute?.value) ? attribute.value : [];
  return value.length === 1 && value[0].type === "Text" ? value[0].data : null;
};

/** house/kbd-from-kit: a bare `<kbd>` in feature code. */
export const kbdByHand = elementsWhere((node) =>
  node.name === "kbd"
    ? "A key drawn by hand. A key's symbol draws through the kit's Kbd (`<Kbd name=\"Esc\" />`, ui/kbd), in the house face, read out by its name."
    : null
);

const PICKS = new Set(["checkbox", "radio"]);

/** house/no-native-pick: a native checkbox or radio in feature code. */
export const nativePicks = elementsWhere((node) =>
  node.name === "input" && PICKS.has(staticValue(node, "type"))
    ? "A native on/off pick. Every on/off pick is the kit's key (`pick-key`): a Checkbox or a Switch for one, an OptionGroup for one of several."
    : null
);

/** The app's bars, by the `data-slot` each one's box says. */
const BARS = new Set([
  "rail-toggle",
  "side-head",
  "sidebar-brand-row",
  "strip-new",
  "top-bar",
]);

/**
 * house/bar-item-from-kit: a Button or a `<button>` inside a bar's box, or
 * inside a snippet of the same file rendered there. What another file draws
 * into a bar is held where that file names its own.
 */
export const barButtons = (model, { file = "" } = {}) => {
  if (model.kind !== "svelte" || !isFeature(file)) {
    return [];
  }
  const bars = [];
  const snippets = new Map();
  eachNode(model, (node) => {
    if (node.type === "SnippetBlock") {
      snippets.set(node.expression.name, node);
    } else if (
      node.type === "RegularElement" &&
      BARS.has(staticValue(node, "data-slot"))
    ) {
      bars.push(node);
    }
  });
  const findings = new Map();
  const seen = new Set();
  const read = (root) => {
    if (seen.has(root)) {
      return;
    }
    seen.add(root);
    walk(root, (node) => {
      if (node.type === "RenderTag") {
        const call =
          node.expression.type === "ChainExpression"
            ? node.expression.expression
            : node.expression;
        const drawn = snippets.get(call.callee?.name);
        if (drawn) {
          read(drawn);
        }
      } else if (
        (node.type === "Component" && node.name === "Button") ||
        (node.type === "RegularElement" && node.name === "button")
      ) {
        findings.set(node.start, {
          start: node.start,
          end: node.start + 1 + node.name.length,
          message:
            "A bar's control with a box of its own. Every control on a bar is the kit's BarItem (ui/bar-glass): one box, hit area, hover, press, tooltip and count.",
        });
      }
    });
  };
  for (const bar of bars) {
    read(bar);
  }
  return [...findings.values()];
};
