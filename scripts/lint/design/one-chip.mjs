// house/one-chip: the kit's one chip (the decisions ledger, P1 "The kit's
// one chip"; the design line, e48b1928f8: every chip lays out its lead, its
// name and its trail in one order, ui/chip). A chip in feature code is that
// chip, never one drawn beside it:
//
// - a component that calls itself a chip (`*Chip.svelte`, `*Chips.svelte`)
//   draws the kit's chip, read from its imports and its markup: it imports
//   from ui/chip (the `Chip` part, its recipe `chipVariants` on the element
//   its caller has, `chipParts`), gives a kit trigger one of its chip looks
//   (popover-trigger.svelte's looks drawn by `chipVariants`, read from the
//   kit itself), or renders a component of its own that does, followed
//   through its imports. A component that is no chip is named for what it
//   is;
// - the chip's own pieces are ui/chip's alone: a class of its recipe
//   (`chip-lead`, `chip-trail`, `chip-inline-room`, `rounded-chip-inline`)
//   or its mark (`data-chip`) written in feature code is a chip drawn by
//   hand.
//
// "Feature code" is every file under src/ outside the kit, the token sheets
// and the board's foundations (house-classes.mjs `isFeature`).
import fs from "node:fs";
import path from "node:path";
import { sitesOf, svelteFile } from "./classes.mjs";
import { isFeature } from "./house-classes.mjs";
import { DASHBOARD, eachNode, listedAs, modelOf } from "./model.mjs";
import { splitVariants } from "./tailwind.mjs";

/** The kit's chip module, whatever it is imported as. */
const CHIP_MODULE = /^[#$]lib\/components\/ui\/chip(?:\/|$)/u;
/** A component named a chip. */
const CHIP_FILE = /Chips?\.svelte$/u;
/** The kit's own parts: a chip there is the kit's by definition. */
const KIT = "src/lib/components/ui/";
/** The kit trigger whose looks may be the chip's recipe. */
const TRIGGER = path.join(
  DASHBOARD,
  "src/lib/components/ui/popover/popover-trigger.svelte"
);
/** A look of the trigger's drawn by the chip's recipe (`chip: chipVariants(…)`). */
const CHIP_LOOK = /^\s*"?([\w-]+)"?:\s*chipVariants\(/gmu;
/** The chip recipe's own pieces, which only ui/chip writes. */
const PIECES = new Set([
  "chip-lead",
  "chip-trail",
  "chip-inline-room",
  "rounded-chip-inline",
]);

let looks;
/** The trigger's looks that are the chip's recipe, read from the kit. */
const chipLooks = () => {
  looks ??= new Set(
    [...fs.readFileSync(TRIGGER, "utf8").matchAll(CHIP_LOOK)].map(
      ([, look]) => look
    )
  );
  return looks;
};

/** The program nodes of a file's scripts. */
const programsOf = (model) =>
  model.kind === "svelte"
    ? [model.ast.module?.content, model.ast.instance?.content].filter(Boolean)
    : [model.ast];

/** The modules a file imports. */
const sourcesOf = (model) =>
  programsOf(model).flatMap((program) =>
    (program.body ?? [])
      .filter((statement) => statement.type === "ImportDeclaration")
      .map((statement) => statement.source.value)
  );

/** An element's static attribute value, or null. */
const staticValue = (node, name) => {
  const attribute = node.attributes?.find(
    (a) => a.type === "Attribute" && a.name === name
  );
  const value = Array.isArray(attribute?.value) ? attribute.value : [];
  return value.length === 1 && value[0].type === "Text" ? value[0].data : null;
};

/** Whether the markup gives an element one of the trigger's chip looks. */
const givesChipLook = (model) => {
  let found = false;
  eachNode(model, (node) => {
    if (!found && Array.isArray(node.attributes)) {
      const look = staticValue(node, "look");
      found = look !== null && chipLooks().has(look);
    }
  });
  return found;
};

const drawn = new Map();
/**
 * Whether a component draws the kit's chip: from ui/chip, through a chip
 * look of the kit's trigger, or through a component of its own that does.
 */
function drawsKitChip(file, seen = new Set()) {
  if (drawn.has(file)) {
    return drawn.get(file);
  }
  if (seen.has(file)) {
    return false;
  }
  seen.add(file);
  const model = modelOf(file);
  const sources = sourcesOf(model);
  const draws =
    sources.some((source) => CHIP_MODULE.test(source)) ||
    givesChipLook(model) ||
    sources.some((source) => {
      const own = svelteFile(source, file);
      return (
        own !== null &&
        !listedAs(own).startsWith(KIT) &&
        drawsKitChip(own, seen)
      );
    });
  drawn.set(file, draws);
  return draws;
}

const NAMED =
  'A component named a chip that draws no kit chip. A chip is the kit\'s one chip (ui/chip): the `Chip` part, its recipe on the element its caller has (`chipVariants`), or a kit trigger\'s chip look (`look="chip"`, `look="state"`); a component that is no chip is named for what it is.';
const piece = (name) =>
  `"${name}" is a piece of the kit's chip drawn by hand. A chip's lead, name and trail are ui/chip's (\`Chip\`, or \`chipParts\` and \`chipSections\` for a chip a field builds in script).`;
const MARK =
  "`data-chip` is the kit chip's own mark. A chip is ui/chip's `Chip`, which writes it.";

/** The first element of a component's markup, where a finding on the component stands. */
const firstElement = (model) =>
  model.ast.fragment?.nodes?.find(
    (node) => node.type !== "Text" && node.type !== "Comment"
  ) ?? null;

export function chipsByHand(model, { file = "" } = {}) {
  if (!isFeature(file)) {
    return [];
  }
  const findings = [];
  if (
    model.kind === "svelte" &&
    CHIP_FILE.test(path.basename(model.file)) &&
    !drawsKitChip(model.file)
  ) {
    const at = firstElement(model);
    const start = at?.start ?? 0;
    findings.push({
      start,
      end: start + 1 + (at?.name?.length ?? 0),
      message: NAMED,
    });
  }
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      const { base } = splitVariants(entry.name);
      if (PIECES.has(base)) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: piece(base),
        });
      }
    }
  }
  if (model.kind === "svelte") {
    eachNode(model, (node) => {
      const mark = node.attributes?.find(
        (a) => a.type === "Attribute" && a.name === "data-chip"
      );
      if (mark) {
        findings.push({
          start: mark.start,
          end: mark.start + "data-chip".length,
          message: MARK,
        });
      }
    });
  }
  return findings;
}
