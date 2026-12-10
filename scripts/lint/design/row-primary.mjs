// house/row-primary-yields: a claim on a surface's primary that stands in
// each row of an `{#each}` yields (`claimPrimary({ yields: true })`).
//
// A surface holds one primary (ui/button primary-seat.svelte.ts), and in
// development a second primary standing on one seat throws, naming both. A
// row of an `{#each}` stands once per item: a `seat={…}` there holding a
// claim that does not yield stands two primaries on its surface as soon as
// two rows show it, which no type can see and a page with one row never
// shows (AccountSetup's machines' sign-ins threw so, 4a0624b29d). The
// seat's recipe for "a list whose rows each carry the same act" is a claim
// that yields: the first row standing draws the primary, the others the
// neutral, and a claim on the surface that does not yield steps them all
// down.
//
// What the rule reads, in a `.svelte` file: each `seat={…}` whose value can
// be a claim that does not yield (`claimPrimary()` with no `yields: true`,
// written there or through the file's `const`s, a `$derived`, a `? :` or an
// `&&`/`||`), standing in an `{#each}`'s rows, or in a `{#snippet}` named
// there (rendered, or handed on as a prop), however many snippets deep.
//
// A seat that stands in one row alone is left: one under an `{#if}` (or the
// `? :` of the seat itself) whose test picks the row by the each's index or
// its key against a value no row binds (`index === open`, `one.id ===
// next`, `specimen.id === "send"`). Svelte holds a keyed each's keys
// distinct (`each_key_duplicate`), so such a test holds in one row at most.
import { bindingAt, eachNode, parentOf } from "./model.mjs";

const CLAIM = "claimPrimary";
/** The kit's button, where `claimPrimary` is exported: its index or the seat's own module. */
const SEAT_MODULE =
  /(?:\/ui\/button(?:\/index(?:\.js)?)?|(?:^|\/)primary-seat\.svelte(?:\.js)?)$/u;
const EQUALS = new Set(["===", "=="]);

const MESSAGE =
  'This seat stands in each row of an {#each}, and its claim does not yield, so two rows stand two primaries on one surface (in development, a throw). Claim it with `claimPrimary({ yields: true })`: the first row standing draws the primary and the others the neutral (ui/button primary-seat.svelte.ts, "a list whose rows each carry the same act"; scripts/lint/design/row-primary.mjs).';

/** The local names the file imports `claimPrimary` under, from the kit's button. */
function claimNames(model) {
  const names = new Set();
  for (const script of [model.ast.module, model.ast.instance]) {
    for (const statement of script?.content?.body ?? []) {
      if (
        statement.type !== "ImportDeclaration" ||
        !SEAT_MODULE.test(statement.source.value)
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

/** Whether a `claimPrimary(…)` call is the yielding form: `{ yields: true }`. */
function yields(call) {
  const [options] = call.arguments;
  return (
    options?.type === "ObjectExpression" &&
    options.properties.some(
      (p) =>
        p.type === "Property" &&
        !p.computed &&
        (p.key.name ?? p.key.value) === "yields" &&
        p.value.type === "Literal" &&
        p.value.value === true
    )
  );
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

const textOf = (model, node) => model.text.slice(node.start, node.end);

/**
 * Whether `test` holds in one row of `each` at most: an `===` of the each's
 * index or key against a value that no name bound in the rows reaches, or
 * an `&&` with one such side.
 */
function picksOneRow(model, test, each) {
  if (test.type === "LogicalExpression" && test.operator === "&&") {
    return (
      picksOneRow(model, test.left, each) ||
      picksOneRow(model, test.right, each)
    );
  }
  if (test.type !== "BinaryExpression" || !EQUALS.has(test.operator)) {
    return false;
  }
  const rowOwn = (side) =>
    (side.type === "Identifier" &&
      each.index !== undefined &&
      each.index !== null &&
      side.name === each.index) ||
    (each.key !== undefined &&
      each.key !== null &&
      textOf(model, side) === textOf(model, each.key));
  const outsideRows = (side) =>
    identifiersIn(side).every((id) => {
      const binding = bindingAt(model, id.name, id.start);
      return !binding || binding.start < each.start || binding.end > each.end;
    });
  return (
    (rowOwn(test.left) && outsideRows(test.right)) ||
    (rowOwn(test.right) && outsideRows(test.left))
  );
}

/** The `{#each}` whose rows hold `node` nearest, in the file's own nesting. */
function eachAround(model, node) {
  for (let child = node, up = parentOf(model, node); up;) {
    if (up.type === "EachBlock" && up.body === child) {
      return up;
    }
    child = up;
    up = parentOf(model, up);
  }
  return null;
}

/**
 * Whether `expression` can be a claim that does not yield, through the
 * file's own `const`s; a `? :` that picks one row (`single`) is read by its
 * other branch alone.
 */
function holdsFixedClaim(model, claims, expression, single, seen = new Set()) {
  if (!expression || seen.has(expression)) {
    return false;
  }
  seen.add(expression);
  const again = (node) => holdsFixedClaim(model, claims, node, single, seen);
  switch (expression.type) {
    case "Identifier": {
      const binding = bindingAt(model, expression.name, expression.start);
      return binding?.kind === "const" && again(binding.init);
    }
    case "CallExpression": {
      const { callee } = expression;
      if (callee.type === "Identifier" && claims.has(callee.name)) {
        return !yields(expression);
      }
      // `$derived(x)`: what it holds is `x`.
      return (
        callee.type === "Identifier" &&
        callee.name === "$derived" &&
        again(expression.arguments[0])
      );
    }
    case "ConditionalExpression":
      return (
        (!single(expression.test) && again(expression.consequent)) ||
        again(expression.alternate)
      );
    case "LogicalExpression":
      return again(expression.left) || again(expression.right);
    case "TSAsExpression":
    case "TSNonNullExpression":
    case "TSSatisfiesExpression":
    case "ParenthesizedExpression":
      return again(expression.expression);
    default:
      return false;
  }
}

/**
 * Whether `node` stands in each row of an `{#each}` (its body, never its
 * `{:else}`), or in a snippet named there: no `{#if}` between them picks
 * one row.
 */
function inRows(model, node, rowSnippets) {
  const tests = [];
  for (let child = node, up = parentOf(model, node); up;) {
    if (up.type === "IfBlock" && up.consequent === child) {
      tests.push(up.test);
    }
    if (
      up.type === "EachBlock" &&
      up.body === child &&
      !tests.some((test) => picksOneRow(model, test, up))
    ) {
      return true;
    }
    if (up.type === "SnippetBlock" && rowSnippets.has(up)) {
      return true;
    }
    child = up;
    up = parentOf(model, up);
  }
  return false;
}

/** The snippets named in an each's rows, or in a snippet that is, however deep. */
function snippetsInRows(model) {
  const named = [];
  eachNode(model, (node, parent) => {
    if (
      node.type !== "Identifier" ||
      (parent?.type === "SnippetBlock" && parent.expression === node)
    ) {
      return;
    }
    const snippet = bindingAt(model, node.name, node.start)?.snippet;
    if (snippet) {
      named.push({ node, snippet });
    }
  });
  const rows = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    for (const { node, snippet } of named) {
      if (!rows.has(snippet) && inRows(model, node, rows)) {
        rows.add(snippet);
        grew = true;
      }
    }
  }
  return rows;
}

export function rowPrimaries(model) {
  if (model.kind !== "svelte") {
    return [];
  }
  const claims = claimNames(model);
  if (claims.size === 0) {
    return [];
  }
  const seats = [];
  eachNode(model, (node) => {
    if (node.type !== "Attribute" || node.name !== "seat") {
      return;
    }
    const { value } = node;
    if (value?.type !== "ExpressionTag") {
      return;
    }
    const each = eachAround(model, node);
    const single = (test) => each !== null && picksOneRow(model, test, each);
    if (holdsFixedClaim(model, claims, value.expression, single)) {
      seats.push(node);
    }
  });
  if (seats.length === 0) {
    return [];
  }
  const rows = snippetsInRows(model);
  return seats
    .filter((seat) => inRows(model, seat, rows))
    .map((seat) => ({ start: seat.start, end: seat.end, message: MESSAGE }));
}
