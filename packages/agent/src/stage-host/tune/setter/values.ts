/**
 * What an expression of the project's source is followed to (walk.ts), and
 * where the walk stands as it reads it: the types the walk, the reader of a
 * constant's value (evaluate.ts) and the caller of the project's merger
 * (merger.ts) share.
 */

import type { Code, Node } from "../source";
import type { Scope } from "./scope";
import type { PackageExport } from "./tables";

/** A branch taken at one choice point: the point's id and the branch. */
export interface Choice {
  branch: string;
  /** Of an `a || b`: empty text leaves `a` out too. */
  falsy?: boolean;
  id: string;
  /** How many branches the point has, where the walk lists them all. */
  of?: number;
  /** Whether it is the branch the point takes, where its test is a constant at this use ({@link Walk.taken}); absent where it isn't. */
  taken?: boolean;
  /** What a conditional tests, where that is one name: two on one name take the same branch. */
  test?: string;
  /** Of a prop and what stands where it is left out (its default, the other side of `a ?? b` and `a || b`): whether this is the one that stands in. Absent for any other choice. */
  unpassed?: boolean;
}

/** Where the walk stands: the scope an expression is read in, and the route so far. */
export interface Ctx {
  choices: Choice[];
  depth: number;
  /** By its file, each prop a component the element stands in was given where it is used (setters.ts `SetterElement.given`); no entry for one the page can't tell of. */
  given: ReadonlyMap<string, ReadonlySet<string>>;
  /** Whether each `a && b` on the way holds ({@link Route}). */
  held: boolean | null;
  /** The calls into project functions and recipes on the way, so one function's conditional reached through two calls is two choices. */
  instance: string;
  merges: string[];
  /** Inside an `a && b`'s `b` ({@link Route}). */
  optional: boolean;
  scope: Scope;
  /** Read as a spread's object (`{...triggerData}`): a prop read now passes the object whose keys the tag takes, not a class. */
  spread?: true;
  /** The bindings and functions being followed, so a cycle stops. */
  trail: string[];
}

/** How a list goes through a merging export: passed to it; to what it makes of its configs; as a recipe's base, made by it or by the maker it makes; or first, its config after. */
export type How = "call" | "curried" | "made" | "tv" | "tv-made";

/** A merging call as the project's source makes it. */
export interface MergerSource {
  /** What it is configured with, in the order it takes them; null for one left out. */
  configs: readonly (Value | null)[];
  how: How;
  of: PackageExport;
}

/** A recipe defined by `tv(…)` or `cva(…)`. */
export interface Recipe {
  /** The `tv(…)`/`cva(…)` call. */
  call: Node;
  ctx: Ctx;
  identity: string;
  /** The merger its classes go through; null for one that joins them. */
  merger: MergerSource | null;
  merges: boolean | null;
  shape: "tv" | "cva";
}

/** A recipe called with its props (`styles({ look })`), whose slots are then called. */
export interface Instance {
  call: Node;
  ctx: Ctx;
  recipe: Recipe;
}

/** What an expression can evaluate to, as far as the walk follows it. */
export type Value = (
  | { ctx: Ctx; node: Node }
  /** A Svelte attribute's value: true, an expression tag, or text and expression tags. */
  | { ctx: Ctx; parts: unknown }
  | { ctx: Ctx; pkg: PackageExport }
  /** A component's props as an object, less the keys taken out before it; `component` is its function (JSX), null for a Svelte file. */
  | { component: Node | null; ctx: Ctx; props: string[] }
  /** A rest parameter: the arguments it took. */
  | { ctx: Ctx; list: Node[] }
  /** One slot's function of a `tv` recipe's instance. */
  | { ctx: Ctx; instance: Instance; slot: string }
  /** A Svelte component (its file). */
  | { ctx: Ctx; svelte: Code }
  /** A module's namespace. */
  | { ctx: Ctx; module: Code }
) & {
  /** What a Vue `computed` gives, which a script reads as its `.value` and a template reads as it stands. */
  ref?: true;
  /** The keys a destructuring took out of the object it is the rest of. */
  without?: readonly string[];
};
