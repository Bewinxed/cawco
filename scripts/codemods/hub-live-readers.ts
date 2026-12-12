// biome-ignore-all lint/performance/useTopLevelRegex: a codemod run by hand, never on a hot path.
// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: a one-shot codemod that walks each file's tree in one pass per step; run by hand.
/**
 * `bun scripts/codemods/hub-live-readers.ts [--dry]`: every reader of the
 * hub goes straight to the live client. The hub seam (`hub-seam.ts`,
 * `hub-live.ts` `hubSeam`) let a states file's decorator swap in a fake
 * connection and fake REST answers; stories now stand the page on the MSW
 * hub fixture (hub/hub-fixture.ts) instead, so the readers read
 * `connectionStore.hub` and the platform's `hub` themselves.
 *
 * Over the dashboard's `.svelte` and `.ts` sources, as the design lint
 * parses them (scripts/lint/design model.mjs):
 *
 * 1. A parameter `client: HubClient = hub`, there only for the seam, goes;
 *    `client` in its function's body reads `hub`.
 * 2. Each call of such a function, in its own module or any module that
 *    imports it, drops the argument at that place (and the `undefined`s
 *    left trailing before it). An argument that is not the seam's client
 *    (`hub.client`, `this.#client`, `client`, `hub`) is left, and named.
 * 3. A reader of `hubSeam()`: its import and its `const x = hubSeam()` go
 *    (with the line of comment right above it); `x.state` reads
 *    `connectionStore.hub`, `x.client` reads `hub`, `x.machineOffline ??
 *    y` reads `y`, and `x` passed to a call is dropped. Any other read of
 *    `x` is left, and named. The imports it now needs are added where the
 *    seam's import stood.
 *
 * What it leaves is said at the end; the seam's own modules, the settings
 * view's source (`seam:`), the composer's `fleet.hubSeam` and the two
 * functions that took a seam (`fleetMcpServers`, `loadSuggestSetting`) are
 * edited by hand. Safe to run twice: a second run finds nothing.
 */
import { join } from "node:path";
import {
  dashboardFiles,
  dry,
  Edits,
  lineAt,
  model,
  modelOf,
  read,
  Tally,
} from "./lib/lint-sites";

// biome-ignore lint/suspicious/noExplicitAny: the lint's ESTree, untyped.
type Node = any;

const { walk } = model;

const edits = new Edits();
const tally = new Tally();

/** The roots of a file's model: a `.svelte` file's two scripts and markup, or a `.ts` file's program. */
const rootsOf = (m: Node): Node[] =>
  m.kind === "svelte"
    ? [m.ast.module, m.ast.instance, m.ast.fragment].filter(Boolean)
    : [m.ast];

const each = (m: Node, visit: (node: Node, parent: Node) => void) => {
  for (const root of rootsOf(m)) {
    walk(root, visit);
  }
};

/** A repository path for an import specifier written in `file` (from apps/dashboard), or null. */
function moduleOf(file: string, specifier: string): string | null {
  let at: string;
  if (specifier.startsWith("#lib/") || specifier.startsWith("$lib/")) {
    at = `src/lib/${specifier.slice(5)}`;
  } else if (specifier.startsWith(".")) {
    at = join(file, "..", specifier);
  } else {
    return null;
  }
  return at.replace(/\.(?:js|ts)$/u, "");
}

/** A file's module key: its path without `.ts` (`x.svelte.ts` is `x.svelte`, `x.svelte` stays). */
const keyOf = (file: string) => file.replace(/\.ts$/u, "");

/** Each name a file imports, by its local name: the module key and the name it is exported as. */
function importsOf(
  file: string,
  m: Node
): Map<string, { from: string; name: string; decl: Node; spec: Node }> {
  const out = new Map();
  each(m, (node) => {
    if (node.type !== "ImportDeclaration") {
      return;
    }
    const from = moduleOf(file, node.source.value);
    if (!from) {
      return;
    }
    for (const spec of node.specifiers) {
      if (spec.type === "ImportSpecifier") {
        out.set(spec.local.name, {
          from,
          name: spec.imported.name ?? spec.imported.value,
          decl: node,
          spec,
        });
      }
    }
  });
  return out;
}

/** The range of argument `i` of `call`, its comma with it. */
function argumentRange(call: Node, i: number): [number, number] {
  const args = call.arguments;
  const arg = args[i];
  if (i > 0) {
    return [args[i - 1].end, arg.end];
  }
  if (args.length > 1) {
    return [arg.start, args[1].start];
  }
  return [arg.start, arg.end];
}

/** The range of a whole line-statement, its indent and newline with it, and the comment right above it. */
function statementLines(text: string, node: Node): [number, number] {
  let start = text.lastIndexOf("\n", node.start - 1) + 1;
  let end = text.indexOf("\n", node.end);
  end = end === -1 ? text.length : end + 1;
  const above = text.slice(0, start);
  const comment = /\n[ \t]*\/\*\*[^\n]*\*\/[ \t]*\n$/u.exec(above);
  if (comment) {
    start = above.length - comment[0].length + 1;
  }
  return [start, end];
}

const within = (ranges: [number, number][], node: Node) =>
  ranges.some(([s, e]) => node.start >= s && node.end <= e);

const files = dashboardFiles();

/* --- 1. The seam's parameter ------------------------------------------- */

/** Each function that took the seam's client: by module key and name, the parameter's place. */
const takers = new Map<string, number>();
const takerKey = (from: string, name: string) => `${from}#${name}`;
/** Each read of a taker's `client` in its body, to read `hub` unless a dropped argument takes it. */
const renames: { end: number; file: string; start: number }[] = [];

const isSeamParam = (param: Node) =>
  param?.type === "AssignmentPattern" &&
  param.left.type === "Identifier" &&
  param.left.name === "client" &&
  param.left.typeAnnotation?.typeAnnotation?.typeName?.name === "HubClient" &&
  param.right.type === "Identifier" &&
  param.right.name === "hub";

for (const file of files.filter((one) => one.endsWith(".ts"))) {
  const text = read(file);
  if (!text.includes("client: HubClient = hub")) {
    continue;
  }
  const m = modelOf(file);
  each(m, (node, parent) => {
    if (!(
      node.type === "FunctionDeclaration" ||
      node.type === "ArrowFunctionExpression" ||
      node.type === "FunctionExpression"
    )) {
      return;
    }
    const at = node.params.findIndex(isSeamParam);
    if (at === -1) {
      return;
    }
    const name =
      node.id?.name ??
      (parent?.type === "VariableDeclarator" ? parent.id.name : null);
    if (!name) {
      tally.leave(`${file}:${lineAt(text, node.start)}`, "a nameless taker");
      return;
    }
    takers.set(takerKey(keyOf(file), name), at);
    const param = node.params[at];
    const [start, end] =
      at > 0
        ? [node.params[at - 1].end, param.end]
        : [param.start, node.params[1]?.start ?? param.end];
    edits.add(file, { start, end, text: "" });
    tally.count("client: HubClient = hub", "gone");
    walk(node.body, (ref: Node, refParent: Node) => {
      if (
        ref.type === "Identifier" &&
        ref.name === "client" &&
        !(
          refParent?.type === "MemberExpression" &&
          refParent.property === ref &&
          !refParent.computed
        ) &&
        !(
          refParent?.type === "Property" &&
          refParent.key === ref &&
          !refParent.shorthand
        )
      ) {
        renames.push({ file, start: ref.start, end: ref.end });
      }
    });
  });
}

/* --- 2. Their calls ----------------------------------------------------- */

const SEAM_ARGUMENTS = new Set(["hub.client", "this.#client", "client", "hub"]);

for (const file of files) {
  const text = read(file);
  const m = modelOf(file);
  const imports = importsOf(file, m);
  each(m, (node) => {
    if (node.type !== "CallExpression" || node.callee.type !== "Identifier") {
      return;
    }
    const local = node.callee.name;
    const from = imports.get(local);
    const key = from
      ? takerKey(from.from, from.name)
      : takerKey(keyOf(file), local);
    const at = takers.get(key);
    if (at === undefined || node.arguments.length <= at) {
      return;
    }
    const arg = node.arguments[at];
    const said = text.slice(arg.start, arg.end);
    if (!SEAM_ARGUMENTS.has(said)) {
      tally.leave(
        `${file}:${lineAt(text, arg.start)} ${local}(…, ${said})`,
        "not the seam's client"
      );
      return;
    }
    // The `undefined`s that stood only to reach the client go with it.
    let first = at;
    while (
      first > 0 &&
      node.arguments[first - 1].type === "Identifier" &&
      node.arguments[first - 1].name === "undefined"
    ) {
      first -= 1;
    }
    const [start] = argumentRange(node, first);
    const [, end] = argumentRange(node, at);
    edits.add(file, { start, end, text: "" });
    tally.count("the seam's client passed", "dropped");
  });
}

for (const one of renames) {
  if (!within(edits.ranges(one.file), one)) {
    edits.add(one.file, { start: one.start, end: one.end, text: "hub" });
  }
}

// A taker's module whose `HubClient` named only the seam's parameters
// imports it no more.
for (const file of new Set(
  [...takers.keys()].map((key) => key.split("#")[0])
)) {
  const ts = `${file}.ts`;
  const text = read(ts);
  const m = modelOf(ts);
  const named = text.match(/\bHubClient\b/gu)?.length ?? 0;
  const inParams = [...text.matchAll(/client: HubClient = hub/gu)].length;
  each(m, (node) => {
    if (
      node.type === "ImportDeclaration" &&
      node.importKind === "type" &&
      node.specifiers.length === 1 &&
      node.specifiers[0].local.name === "HubClient" &&
      named === inParams + 1
    ) {
      const [start, end] = statementLines(text, node);
      edits.add(ts, { start, end, text: "" });
    }
  });
}

/* --- 3. The seam's readers ---------------------------------------------- */

const SEAM = "src/lib/cawco/hub-live";
const HUB_IMPORT = 'import { hub } from "#lib/platform/hub.js";';
const STORE_IMPORT =
  'import { connectionStore } from "#lib/cawco/hub/socket.svelte.js";';

for (const file of files) {
  const text = read(file);
  if (!text.includes("hubSeam")) {
    continue;
  }
  const m = modelOf(file);
  const imports = importsOf(file, m);
  const seam = [...imports.entries()].find(
    ([, one]) => one.from === SEAM && one.name === "hubSeam"
  );
  if (!seam) {
    continue;
  }
  const [seamLocal, { decl }] = seam;
  const removed = edits.ranges(file);
  /** The names `const x = hubSeam()` binds. */
  const readers = new Set<string>();
  each(m, (node) => {
    if (
      node.type === "VariableDeclaration" &&
      node.declarations.length === 1 &&
      node.declarations[0].id.type === "Identifier" &&
      node.declarations[0].init?.type === "CallExpression" &&
      node.declarations[0].init.callee.type === "Identifier" &&
      node.declarations[0].init.callee.name === seamLocal
    ) {
      readers.add(node.declarations[0].id.name);
      const [start, end] = statementLines(text, node);
      edits.add(file, { start, end, text: "" });
    }
  });
  let needsHub = false;
  let needsStore = false;
  each(m, (node, parent) => {
    if (
      node.type !== "Identifier" ||
      !readers.has(node.name) ||
      within(removed, node) ||
      (parent?.type === "VariableDeclarator" && parent.id === node) ||
      (parent?.type === "MemberExpression" &&
        parent.property === node &&
        !parent.computed)
    ) {
      return;
    }
    const line = `${file}:${lineAt(text, node.start)}`;
    if (parent?.type === "MemberExpression" && parent.object === node) {
      const property = parent.property.name;
      const outer = m.parents.get(parent);
      if (property === "state") {
        edits.add(file, {
          start: parent.start,
          end: parent.end,
          text: "connectionStore.hub",
        });
        needsStore = true;
      } else if (property === "client") {
        edits.add(file, { start: parent.start, end: parent.end, text: "hub" });
        needsHub = true;
      } else if (
        property === "machineOffline" &&
        outer?.type === "LogicalExpression" &&
        outer.operator === "??" &&
        outer.left === parent
      ) {
        const right = text
          .slice(outer.right.start, outer.right.end)
          .replace(/^\((.*)\)$/su, "$1");
        // The parentheses a `??` needed round the whole read, where they
        // are not a call's own.
        const call = m.parents.get(outer);
        const own =
          text[outer.start - 1] === "(" &&
          text[outer.end] === ")" &&
          !(call?.type === "CallExpression" && call.arguments.includes(outer));
        const [start, end] = own
          ? [outer.start - 1, outer.end + 1]
          : [outer.start, outer.end];
        edits.add(file, { start, end, text: right });
      } else {
        tally.leave(line, `${node.name}.${property}`);
        return;
      }
      tally.count(`seam.${property}`, "live");
      return;
    }
    if (parent?.type === "CallExpression" && parent.arguments.includes(node)) {
      const i = parent.arguments.indexOf(node);
      const [start, end] = argumentRange(parent, i);
      edits.add(file, { start, end, text: "" });
      tally.count("the seam passed on", "dropped");
      return;
    }
    tally.leave(line, `${node.name} read another way`);
  });
  each(m, (node) => {
    if (
      node.type === "CallExpression" &&
      node.callee.type === "Identifier" &&
      node.callee.name === seamLocal &&
      !within(edits.ranges(file), node)
    ) {
      tally.leave(
        `${file}:${lineAt(text, node.start)}`,
        "hubSeam() read in place"
      );
    }
  });
  const has = (name: string) => imports.has(name);
  const added = [
    needsHub && !has("hub") ? HUB_IMPORT : null,
    needsStore && !has("connectionStore") ? STORE_IMPORT : null,
  ].filter(Boolean);
  const [start, end] = statementLines(text, decl);
  const indent = /^[ \t]*/u.exec(text.slice(start))?.[0] ?? "";
  edits.add(file, {
    start,
    end,
    text: added.map((line) => `${indent}${line}\n`).join(""),
  });
  tally.count("hubSeam import", "live imports");
}

/* --- What became of it -------------------------------------------------- */

for (const file of edits.files) {
  console.log(`  ${file}`);
}
tally.print("Readers of the hub, made live");
if (dry) {
  console.log("(dry run: nothing written)");
} else {
  console.log(`${edits.write()} files written`);
}
