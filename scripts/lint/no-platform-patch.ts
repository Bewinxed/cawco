/**
 * No code a page runs patches a platform object, so every browser primitive
 * it calls behaves as the platform documents it. A patch hides state behind
 * a name every reader takes for the browser's own: `globalThis.fetch`
 * replaced by a Proxy that held reads while the page left (12a3cb0302), and
 * `Storage.prototype.getItem` replaced for one story (8e5b9745c9). What the
 * code needs beyond the platform is a function of its own, called by name;
 * a story answers the page's reads through `standHub`
 * (apps/dashboard/src/lib/cawco/hub/hub-fixture.ts).
 *
 * A finding is:
 * - a write to a property of any `X.prototype` (`X.prototype.a = …`, `??=`),
 *   or `Object.assign(X.prototype, …)`;
 * - a write of a platform object's own method, function or constructor onto
 *   it (`el.focus = …`, `history[method] = …`, `globalThis.fetch = …`,
 *   `window.ResizeObserver = …`), through a cast of it too;
 * - `Object.defineProperty`, `Object.defineProperties` or
 *   `Reflect.defineProperty` on an `X.prototype` or a platform object,
 *   by that name alone too (`const { defineProperty } = Object`). On the
 *   page's global, only a name the platform declares there, or one the
 *   types can't say: a name of our own published on it changes nothing of
 *   the platform's.
 *
 * The types say which objects are the platform's: the page's global, and a
 * value whose type TypeScript's own libraries declare (lib.dom.d.ts,
 * lib.es*.d.ts). So no list of names is kept, an event handler slot
 * (`el.onclick = …`) and a plain property (`el.id = …`) stand, and so does
 * an object, a record or a class of ours, whatever its members are called.
 *
 * golar.config.ts runs it over the dashboard's, core's and the preview
 * overlay's source; scripts/lint/fixtures/platform-patch.ts and
 * platform-patch.svelte hold what it must report and what it must let stand.
 * A patch that works around a named engine limitation or upstream issue is
 * named in {@link ALLOWED}; no suppression comment lets one through.
 */
import { relative } from "node:path";
import { defineRule, type Program } from "golar/unstable";
import {
  type ElementAccessExpression,
  isAsExpression,
  isBinaryExpression,
  isCallExpression,
  isElementAccessExpression,
  isIdentifier,
  isNonNullExpression,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSatisfiesExpression,
  isStringLiteral,
  type Node,
  type PropertyAccessExpression,
  type SourceFile,
  SymbolFlags,
  SyntaxKind,
  type Type,
} from "golar/unstable-tsgo";
import { besideOf } from "../lib/ui-mocks.ts";
import { constrained } from "./switch-exhaustiveness.ts";

/**
 * What may stand, by the file (from the repository's root) and the
 * finding's own text, each with why.
 */
const ALLOWED: { file: string; text: string; why: string }[] = [
  {
    file: "apps/dashboard/src/lib/platform/frame-observer.ts",
    text: "window.ResizeObserver =",
    why: "A library's own observer (virtua's) runs after our sites' writes and lays the page out again: the longest frame as a live turn arrives goes from 200 to 250ms on the desk and from 183 to 250ms on the phone (Chromium at 4x CPU throttle, medians of 15). No ResizeObserver option orders one observer's callback before another's writes.",
  },
  {
    file: "apps/dashboard/src/routes/dev/browser-panel/+page.svelte",
    text: "window.RTCPeerConnection =",
    why: "dev bench stand-in; no fixture for peer connections exists",
  },
  ...[
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "setTimeout",
    "setInterval",
    "clearTimeout",
    "clearInterval",
    "requestIdleCallback",
    "cancelIdleCallback",
  ].map((name) => ({
    file: "packages/preview/src/overlay/hold.ts",
    text: `window.${name} =`,
    why: "A preview in a tab off screen is paused, and its page's code is not ours to call another function: no platform call pauses another document's timers.",
  })),
  ...[
    "proto.addEventListener =",
    "proto.removeEventListener =",
    "element.setAttribute =",
    "element.toggleAttribute =",
    "element.removeAttribute =",
  ].map((text) => ({
    file: "packages/preview/src/overlay/listener-debts.ts",
    text,
    why: "WebKit keeps a framed element's listener-region types stale when a touch, pointer or gesture listener comes after it was styled (Document::didAddTouchEventHandler returns before it invalidates the element in a document with a parent; StyleAdjuster.cpp computeEventListenerRegionTypes), and its next restyle resolves its whole subtree: no platform call says which elements hold that, so Tune hears each listener of those kinds as it comes, in WebKit frames alone.",
  })),
  {
    file: "packages/preview/src/overlay/boot.ts",
    text: "window.matchMedia =",
    why: "The widths a previewed page asks for only by script are read from its queries: no platform call lists a page's media queries.",
  },
  {
    file: "packages/preview/src/overlay/boot.ts",
    text: "history[method] =",
    why: "pushState and replaceState: Safari 26.0–26.1 lack Navigation API currententrychange (MDN: Safari 26.2); swap to the event when PRODUCT.md's floor reaches 26.2. back, forward and go, on a decision page: HTML's traverseCanBeCanceled is true in a top-level traversable alone, so in the panel's frame a component's Back button moves the dashboard and no event refuses it",
  },
];

const MESSAGE =
  "A platform object patched: every reader of this name takes it for the browser's own. Write a function of our own and call it by name; a story answers the page's reads through standHub (hub-fixture.ts). A patch round a named engine limitation is listed in ALLOWED with its bug or spec line (scripts/lint/no-platform-patch.ts).";

/**
 * What a file this rule can report on holds: a member written (`x.y =`,
 * `x[y] =`, either in parentheses or cast), or a call that defines or assigns
 * one. Any other is asked no type (golar.config.ts).
 */
export const WRITES_A_MEMBER =
  /(?:\.\s*[\w$#]+|\]|\))[\s!)]*(?:\?\?|\|\||&&)?=(?![=>])|\b(?:defineProperty|defineProperties|assign)\b/u;

/** The operators that write their left side. */
const WRITES = new Set<SyntaxKind>([
  SyntaxKind.EqualsToken,
  SyntaxKind.QuestionQuestionEqualsToken,
  SyntaxKind.BarBarEqualsToken,
  SyntaxKind.AmpersandAmpersandEqualsToken,
]);

/** What written to a member is no function: a method replaced is never one of these. */
const VALUES = new Set<SyntaxKind>([
  SyntaxKind.ArrayLiteralExpression,
  SyntaxKind.FalseKeyword,
  SyntaxKind.NoSubstitutionTemplateLiteral,
  SyntaxKind.NullKeyword,
  SyntaxKind.NumericLiteral,
  SyntaxKind.ObjectLiteralExpression,
  SyntaxKind.PrefixUnaryExpression,
  SyntaxKind.StringLiteral,
  SyntaxKind.TemplateExpression,
  SyntaxKind.TrueKeyword,
]);

/** The functions that define a property on their first argument, by the platform's name. */
const DEFINERS = new Set(["defineProperty", "defineProperties"]);

/** TypeScript's own libraries, as Golar names their files. */
const PLATFORM_FILES = "bundled:///libs/";

type TypeSymbol = NonNullable<Type["symbol"]>;

const has = (symbol: TypeSymbol, flag: SymbolFlags): boolean =>
  // biome-ignore lint/suspicious/noBitwiseOperators: SymbolFlags is a bit set
  (symbol.flags & flag) !== 0;

/** `node` without the parentheses and casts round it. */
const bare = (node: Node): Node => {
  let at = node;
  while (
    isParenthesizedExpression(at) ||
    isAsExpression(at) ||
    isSatisfiesExpression(at) ||
    isNonNullExpression(at)
  ) {
    at = at.expression;
  }
  return at;
};

/**
 * The files `symbol` is declared in, as far as Golar says. The node it
 * gives for a declaration is sound only as to its file: in a file with
 * JSDoc its place in the tree is off, so it may be another node of that
 * file, a list of them, or none.
 */
const filesOf = (symbol: TypeSymbol): string[] =>
  symbol.declarations.flatMap((node: Node | undefined) =>
    node && !Array.isArray(node) ? [node.getSourceFile().fileName] : []
  );

/** What {@link isPlatforms} found of each symbol, by its id, in one program. */
type Known = Map<number, boolean>;

/** Whether TypeScript's own libraries declare `symbol`, by its declarations or, where Golar gives none, its members'. */
const isPlatforms = (symbol: TypeSymbol, known: Known): boolean => {
  const before = known.get(symbol.id);
  if (before !== undefined) {
    return before;
  }
  const theirs = (one: TypeSymbol) =>
    filesOf(one).some((file) => file.startsWith(PLATFORM_FILES));
  const found = theirs(symbol) || [...symbol.members.values()].some(theirs);
  known.set(symbol.id, found);
  return found;
};

/** `type`'s parts: a union's or an intersection's members, or itself. */
const partsOf = (type: Type | undefined): Type[] =>
  type?.types?.flatMap(partsOf) ?? (type ? [type] : []);

/** Whether some file of ours declares `symbol`: a global the code added to the platform's own. */
const isOurs = (symbol: TypeSymbol): boolean =>
  filesOf(symbol).some(
    (file) =>
      !(file.startsWith(PLATFORM_FILES) || file.includes("/node_modules/"))
  );

const isGlobal = (symbol: TypeSymbol): boolean =>
  symbol.name === "globalThis" && has(symbol, SymbolFlags.ValueModule);

/** The symbols of the platform's among what `node`'s value is typed as. */
const platformOf = (program: Program, node: Node, known: Known): TypeSymbol[] =>
  partsOf(constrained(program, program.getTypeAtLocation(node), node)).flatMap(
    ({ symbol }) =>
      symbol &&
      (isGlobal(symbol) ||
        ((has(symbol, SymbolFlags.Interface) ||
          has(symbol, SymbolFlags.Class)) &&
          isPlatforms(symbol, known)))
        ? [symbol]
        : []
  );

type Member = PropertyAccessExpression | ElementAccessExpression;
const isMember = (node: Node): node is Member =>
  isPropertyAccessExpression(node) || isElementAccessExpression(node);

/** Whether `node` reads some `X.prototype`. */
const isPrototype = (node: Node): boolean => {
  const at = bare(node);
  return isPropertyAccessExpression(at) && at.name.text === "prototype";
};

/** The name a member access asks for; null for a computed one. */
const nameOf = (node: Node): string | null => {
  if (isPropertyAccessExpression(node)) {
    return node.name.text;
  }
  return isElementAccessExpression(node) &&
    isStringLiteral(node.argumentExpression)
    ? node.argumentExpression.text
    : null;
};

/**
 * Whether the value a member holds, typed `type`, is a method or a function
 * declared under `name` (any, for a computed one), or a constructor: a
 * global constructor's type holds its `prototype`.
 */
const isCallable = (type: Type, name: string | null): boolean => {
  const { symbol } = type;
  if (!symbol) {
    return false;
  }
  const isFunction =
    has(symbol, SymbolFlags.Method) || has(symbol, SymbolFlags.Function);
  return isFunction
    ? name === null || symbol.name === name
    : symbol.members.has("prototype");
};

/** Whether the platform declares `name` on `receiver` itself as a method, a function or a global constructor. */
const declaresCallable = (receiver: TypeSymbol, name: string): boolean => {
  const own = isGlobal(receiver)
    ? receiver.exports.get(name)
    : receiver.members.get(name);
  return (
    own !== undefined &&
    (has(own, SymbolFlags.Method) ||
      has(own, SymbolFlags.Function) ||
      // A global constructor: an interface and a variable of one name.
      (isGlobal(receiver) &&
        has(own, SymbolFlags.Interface) &&
        has(own, SymbolFlags.Variable)))
  );
};

/**
 * Whether `target`, a member written with `value`, is a platform object's
 * own method, function or constructor. A write the syntax settles is asked
 * no type (a value that is no function, a member of `this`, a class of
 * ours), and the receiver's is asked only where the member could be one:
 * the types asked of a run are held to its end, and asking for every write
 * in the tree took a gigabyte more.
 */
const isPlatformMethod = (
  program: Program,
  target: Member,
  value: Node,
  known: Known
): boolean => {
  if (
    VALUES.has(bare(value).kind) ||
    bare(target.expression).kind === SyntaxKind.ThisKeyword
  ) {
    return false;
  }
  const name = nameOf(target);
  const receiver = bare(target.expression);
  if (
    partsOf(program.getTypeAtLocation(target)).some((type) =>
      isCallable(type, name)
    )
  ) {
    return platformOf(program, receiver, known).length > 0;
  }
  // A cast receiver types the member as the cast says: ask the platform's own.
  return (
    name !== null &&
    receiver !== target.expression &&
    platformOf(program, receiver, known).some((one) =>
      declaresCallable(one, name)
    )
  );
};

/** The name `callee` is called by, its own or a member's. */
const calledOf = (callee: Node): string | null =>
  isIdentifier(callee) ? callee.text : nameOf(callee);

/**
 * The names a definer's call defines: `defineProperty`'s one, or each key
 * of `defineProperties`' literal; null where one can't be read.
 */
const definedNames = (
  program: Program,
  called: string,
  what: Node | undefined
): string[] | null => {
  if (!what) {
    return null;
  }
  if (called === "defineProperty") {
    const value = program.getTypeAtLocation(what)?.value;
    return typeof value === "string" ? [value] : null;
  }
  const names = isObjectLiteralExpression(what)
    ? what.properties.map((one) =>
        isPropertyAssignment(one) &&
        (isIdentifier(one.name) || isStringLiteral(one.name))
          ? one.name.text
          : null
      )
    : [null];
  return names.every((name) => name !== null) ? names : null;
};

/** Whether defining `names` on `target` patches the platform: any name does on an object of its own, and on the page's global one it declares there. */
const definesOnPlatform = (
  target: TypeSymbol[],
  names: () => string[] | null
): boolean => {
  if (target.length === 0) {
    return false;
  }
  if (!target.every((one) => isGlobal(one) || one.name === "Window")) {
    return true;
  }
  return (
    names()?.some((name) =>
      target.some((one) => {
        const declared = (isGlobal(one) ? one.exports : one.members).get(name);
        return declared !== undefined && !isOurs(declared);
      })
    ) ?? true
  );
};

/** Whether `node` patches a platform object. */
const patches = (program: Program, node: Node, known: Known): boolean => {
  if (isBinaryExpression(node) && WRITES.has(node.operatorToken.kind)) {
    const target = bare(node.left);
    return (
      isMember(target) &&
      (isPrototype(target.expression) ||
        isPlatformMethod(program, target, node.right, known))
    );
  }
  if (!isCallExpression(node)) {
    return false;
  }
  const [target, what] = node.arguments;
  if (!target) {
    return false;
  }
  const called = calledOf(bare(node.expression));
  if (called === "assign") {
    return isPrototype(target);
  }
  return (
    called !== null &&
    DEFINERS.has(called) &&
    (isPrototype(target) ||
      definesOnPlatform(platformOf(program, bare(target), known), () =>
        definedNames(program, called, what)
      ))
  );
};

/** What each program's symbols were found to be: a symbol's id is its program's own. */
const knownIn = new WeakMap<Program, Known>();

export const noPlatformPatch = defineRule({
  name: "house/no-platform-patch",
  setup(context) {
    const { program } = context;
    const file: SourceFile = context.sourceFile;
    const path = besideOf(relative(process.cwd(), file.fileName));
    const known: Known = knownIn.get(program) ?? new Map();
    knownIn.set(program, known);
    const visit = (node: Node): void => {
      if (patches(program, node, known)) {
        const begin = node.getStart(file);
        const text = file.text.slice(begin, node.end);
        if (
          !ALLOWED.some((one) => one.file === path && text.startsWith(one.text))
        ) {
          context.report({ message: MESSAGE, range: { begin, end: node.end } });
        }
      }
      node.forEachChild(visit);
    };
    file.forEachChild(visit);
  },
});
