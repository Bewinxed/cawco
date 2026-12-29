/**
 * The project's own class merger, called as the project calls it: which
 * classes a list keeps is what its installed tailwind-merge (or
 * tailwind-variants, or `cn`) says, at its version and with its config
 * (evaluate.ts). A merger is a function of a string that keeps nothing but
 * its own cache, so the host runs it as it runs the project's Tailwind.
 */

import { Effect } from "effect";
import { evaluated, type Follow, packageValue, UNREAD } from "./evaluate";
import type { Merge } from "./merged";
import type { PackageExport } from "./modules";
import { TuneProject } from "./project";
import type { Value } from "./walk";

/** How a list goes through a merging export: passed to it; to what it makes of its configs; as a recipe's base, made by it or by the maker it makes; or first, its config after. */
type How = "call" | "curried" | "made" | "tv" | "tv-made";

/** A merging call as the project's source makes it. */
export interface MergerSource {
  /** What it is configured with, in the order it takes them; null for one left out. */
  configs: readonly (Value | null)[];
  how: How;
  of: PackageExport;
}

type Fn = (...args: unknown[]) => unknown;
/** Calls `made` where it is a function. */
const called = (made: unknown, ...args: unknown[]): unknown =>
  (made as Fn)(...args);

/** A list put through a merging export, by how it takes one. */
const THROUGH: Record<
  How,
  (merger: Fn, configs: readonly unknown[], list: string) => unknown
> = {
  call: (merger, _, list) => merger(list),
  curried: (merger, configs, list) => called(merger(list), ...configs),
  made: (merger, configs, list) => called(merger(...configs), list),
  tv: (merger, configs, list) => called(merger({ base: list }, ...configs)),
  "tv-made": (merger, [options, own], list) =>
    called(called(merger(options), { base: list }, own)),
};

/** The mergers read so far, by what makes each: a plan names the one its class goes through. */
const known = new Map<string, Merge>();
export const mergeNamed = (key: string): Merge | null => known.get(key) ?? null;

/** What tells a merger from another: its export, and where its configs are written. */
const keyOf = ({ configs, how, of }: MergerSource): string =>
  JSON.stringify([
    of.file,
    of.name,
    how,
    ...configs.map((one) =>
      one && "node" in one
        ? [one.ctx.scope.code.file, one.node.start]
        : one !== null
    ),
  ]);

/** A list no merger drops from. */
const PROBE = "flex cawco-probe";

/** What calling merger `source` with a list gives; null for one that can't be called ({@link mergerOf}). */
const callOf = Effect.fnUntraced(function* (
  source: MergerSource,
  follow: Follow
): Effect.fn.Return<Merge["of"] | null, never, TuneProject> {
  const merger = yield* packageValue(source.of);
  const configs = yield* Effect.forEach(source.configs, (one) =>
    one ? evaluated(one, follow) : Effect.succeed(undefined)
  );
  if (typeof merger !== "function" || configs.includes(UNREAD)) {
    return null;
  }
  const through = THROUGH[source.how];
  const of = (list: string): string | null => {
    try {
      const kept = through(merger as Fn, configs, list);
      return typeof kept === "string" ? kept : null;
    } catch {
      // A validator of the project's that fails on a class it never meets.
      return null;
    }
  };
  // Asked once of what every merger keeps: one that takes a list some other way isn't called so.
  return of(PROBE) === PROBE ? of : null;
});

/** The merger `source` names, ready to call, read once a trace; null where its config can't be told from the source, or it takes no list so. */
export const mergerOf = Effect.fnUntraced(function* (
  source: MergerSource,
  follow: Follow
): Effect.fn.Return<Merge | null, never, TuneProject> {
  const { mergers } = yield* TuneProject;
  const key = keyOf(source);
  const had = mergers.get(key);
  if (had !== undefined) {
    return had;
  }
  const of = yield* callOf(source, follow);
  const merge = of && { key, of };
  mergers.set(key, merge);
  if (merge) {
    known.set(key, merge);
  }
  return merge;
});
