// house/one-primary: a component's template holds one primary claim at a
// time on each surface it draws (DESIGN.md, Colour, focus and type: "one
// `primary` button per surface, on the act the surface is for"; the
// decisions ledger, C5).
//
// A Button draws the coral only while it holds a branded claim from
// `claimPrimary()` (ui/button primary-claim.ts): the type holds that much.
// Which act holds it is written where the Button is, and this rule reads
// the file's template for two claims that can stand at once:
//
// - A claim is a value that can be one: `claimPrimary()`, or a name the
//   file binds to one (a `const`, a `$derived`, a `? :`, an `&&`, an
//   object holding one), handed to any tag's attribute (`primary={…}`,
//   a component's own claim prop) or to a `{@render}`.
// - Two claims stand apart when something in their way to the root, or in
//   their own value, picks one and refuses the other: an `{#if}` and its
//   `{:else}`, a `? :`'s branches, an `&&` and its negation, two values of
//   one discriminant (`step === "open"` against `step === "paste"`), an
//   `{#await}`'s branches.
// - A claim in an `{#each}`'s rows stands once per row: it is reported
//   unless something picks one row, an `===` of the each's index or key
//   against a value no row binds (`index === 0`, `row.id === acting`;
//   Svelte holds a keyed each's keys distinct, `each_key_duplicate`).
// - A snippet stands where it is rendered, each `{@render}` of it in the
//   file, or where it is written when it is a component's child.
// - Each layer the kit opens (a dialog's, a drawer's, a popover's or a
//   sheet's content), and each house part that draws what it is handed on
//   a surface of its own (SURFACES), starts a surface: a claim inside it
//   and one outside never meet.
//
// What a per-file rule cannot see, and so does not hold: a surface drawn by
// more than one file (a page and a child component that each claim, a
// SectionFrame's head and its rows' empty), and a claim a file is handed
// (a snippet's parameter, a prop). Where two files meet on one surface, the
// parent hands the child its claim, or none (`actBelow`, a panel's
// `primary` prop), so the decision stands in one file. An ask's two answers
// (ui/act-row) are a surface of their own: the pair claims its primary
// itself, so each ask in a list has one.
import { bindingAt, eachNode, parentOf } from "./model.mjs";

const CLAIM = "claimPrimary";
/** The kit's button, where `claimPrimary` is exported: its index or the claim's own module. */
const CLAIM_MODULE =
  /(?:\/ui\/button(?:\/index(?:\.js)?)?|(?:^|\/)primary-claim(?:\.js)?)$/u;
/** The kit's layers, whose `Content` stands on a surface of its own. */
const LAYER_MODULE =
  /\/ui\/(?:dialog|drawer|popover|sheet|alert-dialog)(?:\/index(?:\.js)?)?$/u;
/**
 * The house parts that draw what they are handed on a surface of their
 * own, by the file a tag's name is imported from.
 */
const SURFACES = new Set([
  // Each chip popover of New Session's (and an account machine's sign-in).
  "NsPopover",
  "NsPopoverGroup",
  // A side panel beside the page.
  "SideSurface",
  // Caw's panel.
  "CawPanel",
  // The lightbox over the page.
  "Lightbox",
  // A pane of the workspace.
  "PaneLeaf",
]);

const MESSAGE_ROWS =
  "This claim on the primary stands in each row of an {#each}, so two rows draw two primaries on one surface. Hand it to one row: `primary={index === 0 ? claim : undefined}`, or the row whose key is the act's (`row.id === acting`) (scripts/lint/design/one-primary.mjs).";
const messageTwo = (line) =>
  `This claim on the primary can stand at once with the one on line ${line}: one surface draws one primary (DESIGN.md, Colour, focus and type). Decide which act holds it where both are written: an {#if}/{:else}, a \`? :\`, or one discriminant's two values (scripts/lint/design/one-primary.mjs).`;

const textOf = (model, node) => model.text.slice(node.start, node.end);

/** The local names the file imports `claimPrimary` under, from the kit's button. */
function claimNames(model) {
  const names = new Set();
  for (const script of [model.ast.module, model.ast.instance]) {
    for (const statement of script?.content?.body ?? []) {
      if (
        statement.type !== "ImportDeclaration" ||
        !CLAIM_MODULE.test(statement.source.value)
      ) {
        continue;
      }
      for (const specifier of statement.specifiers) {
        if (
          specifier.type === "ImportSpecifier" &&
          (specifier.imported.name ?? specifier.imported.value) === CLAIM
        ) {
          names.add(specifier.local.name);
        }
      }
    }
  }
  return names;
}

/** Every identifier read in `node`, a member's property name left out. */
function identifiersIn(node, out = []) {
  if (!node || typeof node !== "object") {
    return out;
  }
  if (node.type === "Identifier") {
    out.push(node);
    return out;
  }
  for (const [key, value] of Object.entries(node)) {
    if (
      key === "metadata" ||
      key === "loc" ||
      (key === "property" && node.type === "MemberExpression" && !node.computed)
    ) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const child of value) {
        identifiersIn(child, out);
      }
    } else if (value && typeof value === "object" && "type" in value) {
      identifiersIn(value, out);
    }
  }
  return out;
}

const unwrap = (node) => {
  let at = node;
  while (
    at &&
    (at.type === "ParenthesizedExpression" ||
      at.type === "TSAsExpression" ||
      at.type === "TSNonNullExpression" ||
      at.type === "TSSatisfiesExpression" ||
      at.type === "ChainExpression")
  ) {
    at = at.expression;
  }
  return at;
};

const EQUAL = new Set(["===", "=="]);
const SVELTE_FILE = /\.svelte$/u;
const UNEQUAL = new Set(["!==", "!="]);

/**
 * The guards a test holding `pol` lays on what it gates: each a test and
 * whether it holds. `!x` is `x` not holding; an `&&` that holds holds each
 * side, an `||` that fails fails each; a comparison is kept as an equality
 * (`a === b`), its sides' text read for a discriminant.
 */
function guardsOf(model, test, pol, out = []) {
  const node = unwrap(test);
  if (!node) {
    return out;
  }
  if (node.type === "UnaryExpression" && node.operator === "!") {
    return guardsOf(model, node.argument, !pol, out);
  }
  if (node.type === "LogicalExpression") {
    if ((node.operator === "&&" && pol) || (node.operator === "||" && !pol)) {
      guardsOf(model, node.left, pol, out);
      guardsOf(model, node.right, pol, out);
    }
    out.push({ node, pol, text: textOf(model, node) });
    return out;
  }
  if (
    node.type === "BinaryExpression" &&
    (EQUAL.has(node.operator) || UNEQUAL.has(node.operator))
  ) {
    const holds = EQUAL.has(node.operator) ? pol : !pol;
    const left = textOf(model, unwrap(node.left));
    const right = textOf(model, unwrap(node.right));
    out.push({
      node,
      pol: holds,
      text: `${left} === ${right}`,
      eq: discriminant(node, left, right),
    });
    return out;
  }
  out.push({ node, pol, text: textOf(model, node) });
  return out;
}

/** A comparison of one side against a literal: the side's text and the literal's. */
function discriminant(node, left, right) {
  if (unwrap(node.right)?.type === "Literal") {
    return { left, lit: right };
  }
  if (unwrap(node.left)?.type === "Literal") {
    return { left: right, lit: left };
  }
  return null;
}

/** Whether two guards cannot hold at once. */
function excludes(a, b) {
  if (a.text === b.text && a.pol !== b.pol) {
    return true;
  }
  return Boolean(
    a.eq &&
    b.eq &&
    a.eq.left === b.eq.left &&
    a.eq.lit !== b.eq.lit &&
    a.pol &&
    b.pol
  );
}

/**
 * The ways `expression` can be a claim, each the guards it is one under:
 * none when it can't be one.
 */
function claimWays(model, claims, expression, guards = [], seen = new Set()) {
  const node = unwrap(expression);
  if (!node || seen.has(node)) {
    return [];
  }
  seen.add(node);
  const again = (next, more = guards) =>
    claimWays(model, claims, next, more, seen);
  switch (node.type) {
    case "Identifier": {
      const binding = bindingAt(model, node.name, node.start);
      return binding?.kind === "const" ? again(binding.init) : [];
    }
    case "CallExpression": {
      const { callee } = node;
      if (callee.type === "Identifier" && claims.has(callee.name)) {
        return [guards];
      }
      return callee.type === "Identifier" &&
        (callee.name === "$derived" || callee.name === "$state")
        ? again(node.arguments[0])
        : [];
    }
    case "ConditionalExpression":
      return [
        ...again(node.consequent, [
          ...guards,
          ...guardsOf(model, node.test, true),
        ]),
        ...again(node.alternate, [
          ...guards,
          ...guardsOf(model, node.test, false),
        ]),
      ];
    case "LogicalExpression":
      return node.operator === "&&"
        ? again(node.right, [...guards, ...guardsOf(model, node.left, true)])
        : [...again(node.left), ...again(node.right)];
    case "ObjectExpression":
      return node.properties.flatMap((p) =>
        p.type === "Property" ? again(p.value) : []
      );
    default:
      return [];
  }
}

/** Whether the binding a name reads is one an each's rows bind (its item, its index, a `{@const}` in it). */
function rowBound(model, eaches, id) {
  const binding = bindingAt(model, id.name, id.start);
  return Boolean(
    binding &&
    eaches.some(
      (each) =>
        binding.start >= each.start &&
        binding.end <= each.end &&
        !(binding.start === 0 && binding.end === model.text.length)
    )
  );
}

/** Whether `guard` holds in one row of `each` at most: its index or key against a value no row binds. */
function picksOneRow(model, guard, each) {
  if (!guard.pol || guard.node.type !== "BinaryExpression") {
    return false;
  }
  const { left, right } = guard.node;
  const rowOwn = (side) => {
    const at = unwrap(side);
    return (
      (at.type === "Identifier" && each.index && at.name === each.index) ||
      (each.key && textOf(model, at) === textOf(model, unwrap(each.key)))
    );
  };
  const outside = (side) =>
    identifiersIn(side).every((id) => {
      const binding = bindingAt(model, id.name, id.start);
      return !binding || binding.start < each.start || binding.end > each.end;
    });
  return (rowOwn(left) && outside(right)) || (rowOwn(right) && outside(left));
}

/** Whether a tag stands its children on a surface of their own. */
function opensSurface(model, node) {
  if (node.type !== "Component") {
    return false;
  }
  const [head, member] = node.name.split(".");
  const binding = bindingAt(model, head, node.start);
  if (binding?.kind !== "import") {
    return false;
  }
  const layer = LAYER_MODULE.test(binding.source);
  if (member !== undefined) {
    return member === "Content" && layer;
  }
  if (layer) {
    return binding.imported === "Content";
  }
  const file = binding.source.slice(binding.source.lastIndexOf("/") + 1);
  return SURFACES.has(file.replace(SVELTE_FILE, ""));
}

/** The guard a branch of an `{#if}` or an `{#await}` lays on what it holds, as `child` stands in it. */
function branchGuards(model, up, child) {
  if (up.type === "IfBlock") {
    if (up.consequent === child) {
      return guardsOf(model, up.test, true);
    }
    return up.alternate === child ? guardsOf(model, up.test, false) : [];
  }
  if (up.type === "AwaitBlock") {
    const branch = AWAIT_BRANCHES.find((k) => up[k] === child);
    const left = `await@${up.start}`;
    return branch
      ? [
          {
            node: up,
            pol: true,
            text: `${left} === ${branch}`,
            eq: { left, lit: branch },
          },
        ]
      : [];
  }
  return [];
}

const AWAIT_BRANCHES = ["pending", "then", "catch"];

/**
 * Where a snippet's body stands, each way it is drawn: at each reference
 * the file makes to it, and where it is written when it is a component's
 * child, or referenced nowhere.
 */
function snippetPlaces(model, snippet, references, seen) {
  const parent = parentOf(model, snippet);
  const inPlace =
    parent?.type === "Fragment" &&
    parentOf(model, parent)?.type === "Component";
  const sites = references.get(snippet) ?? [];
  const deeper = new Set([...seen, snippet]);
  const ways = sites.flatMap((site) =>
    placesOf(model, site, references, deeper)
  );
  return sites.length > 0 && !inPlace
    ? ways
    : [...ways, ...placesOf(model, snippet, references, deeper)];
}

/**
 * Where `node` stands, each way it is drawn: the guards on its way to the
 * root, the eaches whose rows hold it, and the surface it stands on.
 */
function placesOf(model, node, references, seen = new Set()) {
  const guards = [];
  const eaches = [];
  for (let child = node, up = parentOf(model, node); up;) {
    guards.push(...branchGuards(model, up, child));
    if (up.type === "EachBlock" && up.body === child) {
      eaches.push(up);
    } else if (opensSurface(model, up)) {
      return [{ guards, eaches, surface: up }];
    } else if (up.type === "SnippetBlock" && up.body === child) {
      return seen.has(up)
        ? []
        : snippetPlaces(model, up, references, seen).map((place) => ({
            guards: [...guards, ...place.guards],
            eaches: [...eaches, ...place.eaches],
            surface: place.surface,
          }));
    }
    child = up;
    up = parentOf(model, up);
  }
  return [{ guards, eaches, surface: null }];
}

/** Each snippet's references in the file: where it is rendered or handed on. */
function snippetReferences(model) {
  const references = new Map();
  eachNode(model, (node, parent) => {
    if (
      node.type !== "Identifier" ||
      (parent?.type === "SnippetBlock" && parent.expression === node)
    ) {
      return;
    }
    const snippet = bindingAt(model, node.name, node.start)?.snippet;
    if (snippet) {
      const list = references.get(snippet) ?? [];
      list.push(node);
      references.set(snippet, list);
    }
  });
  return references;
}

/** The claims the template hands on: each attribute and `{@render}` argument that can be one. */
function claimUses(model, claims) {
  const uses = [];
  eachNode(model, (node) => {
    if (node.type === "Attribute" && node.value?.type === "ExpressionTag") {
      const ways = claimWays(model, claims, node.value.expression);
      if (ways.length > 0) {
        uses.push({ node, ways });
      }
    } else if (node.type === "RenderTag") {
      const call = unwrap(node.expression);
      const ways = (call?.arguments ?? []).flatMap((arg) =>
        claimWays(model, claims, arg)
      );
      if (ways.length > 0) {
        uses.push({ node, ways });
      }
    }
  });
  return uses;
}

const lineOf = (model, at) => model.text.slice(0, at).split("\n").length;

export function onePrimary(model) {
  if (model.kind !== "svelte") {
    return [];
  }
  const claims = claimNames(model);
  if (claims.size === 0) {
    return [];
  }
  const uses = claimUses(model, claims);
  if (uses.length === 0) {
    return [];
  }
  const references = snippetReferences(model);
  const standing = uses.flatMap((use) =>
    placesOf(model, use.node, references).map((place) => ({ ...use, place }))
  );
  const findings = new Map();
  const report = (node, message) => {
    if (!findings.has(node)) {
      findings.set(node, { start: node.start, end: node.end, message });
    }
  };
  // In each row of an each, with nothing picking one row.
  for (const one of standing) {
    for (const each of one.place.eaches) {
      const everyRow = one.ways.some(
        (way) =>
          ![...one.place.guards, ...way].some((guard) =>
            picksOneRow(model, guard, each)
          )
      );
      if (everyRow) {
        report(one.node, MESSAGE_ROWS);
      }
    }
  }
  // Two on one surface at once.
  /** The guards two claims may be told apart by: a row's own only when both stand in the same picked row. */
  const usable = (a, b, guards) => {
    const shared = a.place.eaches.filter((each) =>
      b.place.eaches.includes(each)
    );
    const sameRow = shared.every((each) => {
      const picks = (one) =>
        new Set(
          [...one.place.guards, ...one.ways.flat()]
            .filter((guard) => picksOneRow(model, guard, each))
            .map((guard) => guard.text)
        );
      const mine = picks(a);
      return [...picks(b)].some((text) => mine.has(text));
    });
    const eaches = [...a.place.eaches, ...b.place.eaches];
    return sameRow
      ? guards
      : guards.filter(
          (guard) =>
            !identifiersIn(guard.node).some((id) => rowBound(model, eaches, id))
        );
  };
  const apart = (a, b) =>
    a.ways.every((wayA) =>
      b.ways.every((wayB) => {
        const left = usable(a, b, [...a.place.guards, ...wayA]);
        const right = usable(a, b, [...b.place.guards, ...wayB]);
        return left.some((g) => right.some((h) => excludes(g, h)));
      })
    );
  for (let j = 1; j < standing.length; j += 1) {
    for (let i = 0; i < j; i += 1) {
      const a = standing[i];
      const b = standing[j];
      if (a.place.surface === b.place.surface && !apart(a, b)) {
        report(b.node, messageTwo(lineOf(model, a.node.start)));
        break;
      }
    }
  }
  return [...findings.values()];
}
