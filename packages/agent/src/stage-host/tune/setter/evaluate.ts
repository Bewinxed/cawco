/**
 * What an expression of the project's source is, as a value: the config a
 * project gives its class merger (`extendTailwindMerge({ extend: … })`),
 * so the host calls the merger as the project configures it (merger.ts).
 *
 * The expression alone is read, never the module it stands in: that one is
 * the app's (it may open a socket, or need a browser), and running it here
 * would run the app a second time. A literal is itself, a name is what the
 * walk resolves it to, a package's export is the installed package's own. A
 * function in it (a validator, `(value) => isLength(value)`) is made from
 * its text in a context that holds the names it reads and nothing else: no
 * `process`, no `require`. Anything past that isn't told ({@link UNREAD}).
 */

import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { Effect } from "effect";
import { fromPromise } from "../../../rejected";
import { childrenOf, type Node, nameOf, nodeAt, textOf } from "../source";
import type { TuneProject } from "./project";
import { isFunction } from "./scope";
import type { PackageExport } from "./tables";
import { listAt } from "./tags";
import type { Ctx, Value } from "./values";

/** An expression whose value can't be told from the source. */
export const UNREAD = Symbol("unread");

type Told = Effect.Effect<unknown, never, TuneProject>;
/** What an expression can evaluate to, as the walk follows it (walk.ts `Walk.valuesOf`). */
export type Follow = (
  node: Node,
  ctx: Ctx
) => Effect.Effect<Value[], never, TuneProject>;

/** What a wrapper holds: TypeScript's own (`as const`, `satisfies`), parentheses. */
const WRAPPERS = new Set([
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
]);
/** What only TypeScript reads, cut from a function's text before it runs. */
const TYPES = /^TSType(?:Annotation|Parameter)/u;
/** The globals every context has. */
const GLOBALS = new Set(
  Object.getOwnPropertyNames(runInNewContext("globalThis"))
);

/** What `key` of `value` is; {@link UNREAD} where it has none. */
const memberOf = (value: unknown, key: string): unknown =>
  value !== null &&
  (typeof value === "object" || typeof value === "function") &&
  key in value
    ? (value as Record<string, unknown>)[key]
    : UNREAD;

/** A package's export, or a member of one, as the installed package gives it; {@link UNREAD} where it doesn't load, or has none of that name. */
export const packageValue = ({ file, name }: PackageExport): Told =>
  fromPromise(
    () => import(pathToFileURL(file).href) as Promise<Record<string, unknown>>
  ).pipe(
    Effect.map((module) => {
      if (name === "*") {
        return module;
      }
      const [first = "", ...rest] = name.split(".");
      return rest.reduce(
        memberOf,
        memberOf(first in module ? module : module.default, first)
      );
    }),
    Effect.orElseSucceed(() => UNREAD)
  );

/** The names a function binds itself: its own, its parameters, and what it declares. */
function boundIn(fn: Node): Set<string> {
  const names = new Set<string>();
  const take = (node: Node | null): void => {
    const name = nameOf(node);
    if (name !== null) {
      names.add(name);
    }
    for (const child of node ? childrenOf(node) : []) {
      if (!TYPES.test(child.type)) {
        take(child);
      }
    }
  };
  const read = (node: Node): void => {
    if (isFunction(node)) {
      take(nodeAt(node, "id"));
      for (const param of listAt(node, "params")) {
        take(param);
      }
    }
    if (node.type === "VariableDeclarator") {
      take(nodeAt(node, "id"));
    }
    for (const child of childrenOf(node)) {
      read(child);
    }
  };
  read(fn);
  return names;
}

/** The names a function reads that it doesn't bind, each where it first stands; what of its text is TypeScript's. */
function readsOf(fn: Node): { free: Map<string, Node>; types: Node[] } {
  const bound = boundIn(fn);
  const free = new Map<string, Node>();
  const types: Node[] = [];
  const read = (node: Node): void => {
    if (TYPES.test(node.type)) {
      types.push(node);
      return;
    }
    const name = node.type === "Identifier" ? nameOf(node) : null;
    if (name !== null && !(bound.has(name) || GLOBALS.has(name))) {
      free.set(name, free.get(name) ?? node);
    }
    const isNamed =
      !node.computed &&
      (node.type === "MemberExpression" || node.type === "Property");
    for (const child of childrenOf(node)) {
      // A member's name and a key are no name read.
      if (!(isNamed && child === (node.property ?? node.key))) {
        read(child);
      }
    }
  };
  read(fn);
  return { free, types };
}

/** Reads values out of one walk's source. */
class Evaluation {
  readonly #follow: Follow;

  constructor(follow: Follow) {
    this.#follow = follow;
  }

  value(value: Value): Told {
    if ("node" in value) {
      return this.node(value.node, value.ctx);
    }
    return "pkg" in value ? packageValue(value.pkg) : Effect.succeed(UNREAD);
  }

  node(node: Node, ctx: Ctx): Told {
    const wrapped = WRAPPERS.has(node.type) ? nodeAt(node, "expression") : null;
    if (wrapped) {
      return this.node(wrapped, ctx);
    }
    if (isFunction(node)) {
      return this.fn(node, ctx);
    }
    switch (node.type) {
      case "Literal":
        return Effect.succeed(literalOf(node));
      case "TemplateLiteral":
        return Effect.succeed(textIn(node));
      case "ArrayExpression":
        return this.list(listAt(node, "elements"), ctx);
      case "ObjectExpression":
        return this.object(node, ctx);
      case "MemberExpression":
        return this.member(node, ctx);
      case "CallExpression":
        return this.call(node, ctx);
      default:
        return this.followed(node, ctx);
    }
  }

  /** A name, or whatever else the walk resolves, where it is one thing. */
  followed(node: Node, ctx: Ctx): Told {
    if (nameOf(node) === "undefined") {
      return Effect.succeed(undefined);
    }
    return this.#follow(node, ctx).pipe(
      Effect.flatMap(([one, ...more]) =>
        // What it resolves to itself again is nothing it can say.
        one && more.length === 0 && !("node" in one && one.node === node)
          ? this.value(one)
          : Effect.succeed(UNREAD)
      )
    );
  }

  /** A list's values, those it spreads in their place. */
  list(items: readonly Node[], ctx: Ctx): Told {
    return Effect.gen({ self: this }, function* () {
      const out: unknown[] = [];
      for (const item of items) {
        const spread =
          item.type === "SpreadElement" ? nodeAt(item, "argument") : null;
        const one = yield* this.node(spread ?? item, ctx);
        if (one === UNREAD || (spread && !Array.isArray(one))) {
          return UNREAD;
        }
        out.push(...(spread ? (one as unknown[]) : [one]));
      }
      return out;
    });
  }

  object(node: Node, ctx: Ctx): Told {
    return Effect.gen({ self: this }, function* () {
      const out: Record<string, unknown> = {};
      for (const each of listAt(node, "properties")) {
        const spread =
          each.type === "SpreadElement" ? nodeAt(each, "argument") : null;
        const held = spread ?? nodeAt(each, "value");
        const one = held ? yield* this.node(held, ctx) : UNREAD;
        const key = spread ? null : yield* this.keyOf(each, ctx);
        if (one === UNREAD || key === UNREAD) {
          return UNREAD;
        }
        Object.assign(out, spread ? one : { [String(key)]: one });
      }
      return out;
    });
  }

  /** What an object's entry is named by. */
  keyOf(entry: Node, ctx: Ctx): Told {
    const name = nodeAt(entry, "key");
    if (!name) {
      return Effect.succeed(UNREAD);
    }
    return entry.computed
      ? this.node(name, ctx)
      : Effect.succeed(nameOf(name) ?? name.value);
  }

  member(node: Node, ctx: Ctx): Told {
    return Effect.gen({ self: this }, function* () {
      const object = yield* this.node(nodeAt(node, "object") as Node, ctx);
      const property = nodeAt(node, "property") as Node;
      const key = node.computed
        ? yield* this.node(property, ctx)
        : nameOf(property);
      return object !== UNREAD &&
        object !== null &&
        (typeof object === "object" || typeof object === "function") &&
        typeof key === "string" &&
        key in object
        ? (object as Record<string, unknown>)[key]
        : UNREAD;
    });
  }

  /** A call of a function the package gives (`fromTheme("spacing")`), or of one read here. */
  call(node: Node, ctx: Ctx): Told {
    return Effect.gen({ self: this }, function* () {
      const callee = yield* this.node(nodeAt(node, "callee") as Node, ctx);
      const args = yield* this.list(listAt(node, "arguments"), ctx);
      if (typeof callee !== "function" || args === UNREAD) {
        return UNREAD;
      }
      return yield* Effect.try({
        try: (): unknown => callee(...(args as unknown[])),
        catch: () => UNREAD,
      }).pipe(Effect.orElseSucceed(() => UNREAD));
    });
  }

  fn(node: Node, ctx: Ctx): Told {
    return Effect.gen({ self: this }, function* () {
      const { free, types } = readsOf(node);
      const names: Record<string, unknown> = {};
      for (const [name, at] of free) {
        const one = yield* this.node(at, ctx);
        if (one === UNREAD) {
          return UNREAD;
        }
        names[name] = one;
      }
      let text = textOf(ctx.scope.code, node);
      for (const type of types.sort((a, b) => b.start - a.start)) {
        text = `${text.slice(0, type.start - node.start)}${text.slice(type.end - node.start)}`;
      }
      return yield* Effect.try({
        try: (): unknown => runInNewContext(`(${text})`, names),
        catch: () => UNREAD,
      }).pipe(Effect.orElseSucceed(() => UNREAD));
    });
  }
}

/** A literal's value: a pattern as the expression it is. */
const literalOf = (node: Node): unknown => {
  const pattern = node.regex as { flags: string; pattern: string } | undefined;
  return pattern ? new RegExp(pattern.pattern, pattern.flags) : node.value;
};

/** A template's text, where nothing is put in it. */
const textIn = (node: Node): unknown => {
  const [text, ...more] = listAt(node, "quasis");
  return text && more.length === 0
    ? (text.value as { cooked?: string }).cooked
    : UNREAD;
};

/** What `value` is; {@link UNREAD} where the source doesn't say. */
export const evaluated = (value: Value, follow: Follow): Told =>
  new Evaluation(follow).value(value);
