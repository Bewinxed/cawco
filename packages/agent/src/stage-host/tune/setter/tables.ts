/**
 * The two tables of published API (plan 3.4), matched by resolved import:
 * a package as its own package.json names it, the export subpath, the
 * export's name; never by the local name a file gives it.
 *
 * Read from the packages themselves on 2026-12-14 (C8): tailwind-merge 3
 * (`src/index.ts`), tailwind-variants 4.1, and 4.2's `/merge` and `/config`
 * entries on 2026-12-29 (`dist/index.js`, `dist/lite.js`,
 * `chunk-SRPN2IPX.js` `defaultConfig`), cn 0.5 (`dist/index.d.ts`,
 * `dist/config.d.ts`), class-variance-authority 0.7, clsx 2, classnames 2.
 */

/** A package's export: the package as it names itself, the subpath, the export's name. */
export interface PackageExport {
  /** The file of the installed package an import of it loads, absolute. */
  file: string;
  /** Its name; of a member of one, the way to it from there (`Slot.Root` of `radix-ui`). */
  name: string;
  package: string;
  /** `.` for the package's main entry, else `./lite`, `./config`. */
  subpath: string;
}

/**
 * When a recipe or a configured function merges:
 * - `always`, `never`;
 * - `unless-false`: tailwind-variants' main entry, whose `defaultConfig` is
 *   `twMerge: true`, merges unless the config says `twMerge: false`;
 * - `if-function`: tailwind-variants' `/lite` entry ships no merger and
 *   merges only when the config's `twMerge` is a function
 *   (`typeof config.twMerge === "function"`, `dist/lite.js`).
 */
export type MergeRule = "always" | "never" | "unless-false" | "if-function";

/** What calling a package's export does to the classes passed in. */
export type CallKind =
  /** Joins its arguments as clsx does (strings, arrays, object keys): nothing is dropped. */
  | { kind: "join" }
  /** Joins and merges: a later class of a group drops an earlier one. */
  | { kind: "merge" }
  /** Returns a merging function (`extendTailwindMerge(…)`). */
  | { kind: "makes-merge" }
  /** Returns a joining or a merging function by its config (`createCN(config)` of tailwind-variants/lite). */
  | { kind: "makes-joiner"; merges: MergeRule }
  /** A recipe maker: `tv(config, options?)`, `cva(base, config)`. */
  | { kind: "recipe"; merges: MergeRule; shape: "tv" | "cva" }
  /** Returns a recipe maker configured by its argument (`createTV(options)`). */
  | { kind: "makes-recipe"; merges: MergeRule; shape: "tv" }
  /** Joins its arguments and returns a function that merges them by the config it is called with (`cn(…)(config)`). */
  | { kind: "curried"; merges: MergeRule }
  /** Puts several props objects in one: a class of each is joined, and of any other key the last one's stands. */
  | { kind: "joins-props" };

const keyOf = (pkg: string, subpath: string, name: string): string =>
  `${pkg}|${subpath}|${name}`;

const JOIN: CallKind = { kind: "join" };
const MERGE: CallKind = { kind: "merge" };
const MAKES_MERGE: CallKind = { kind: "makes-merge" };
const JOINS_PROPS: CallKind = { kind: "joins-props" };

const TABLE = new Map<string, CallKind>([
  // tailwind-merge: twMerge merges, twJoin joins, the factories return a merge.
  [keyOf("tailwind-merge", ".", "twMerge"), MERGE],
  [keyOf("tailwind-merge", ".", "twJoin"), JOIN],
  [keyOf("tailwind-merge", ".", "extendTailwindMerge"), MAKES_MERGE],
  [keyOf("tailwind-merge", ".", "createTailwindMerge"), MAKES_MERGE],
  // tailwind-variants, main entry and its configured one: its own merge engine, on by default.
  ...[".", "./config"].flatMap((entry): [string, CallKind][] => [
    [
      keyOf("tailwind-variants", entry, "tv"),
      { kind: "recipe", shape: "tv", merges: "unless-false" },
    ],
    [
      keyOf("tailwind-variants", entry, "createTV"),
      { kind: "makes-recipe", shape: "tv", merges: "unless-false" },
    ],
    [
      keyOf("tailwind-variants", entry, "cnMerge"),
      { kind: "curried", merges: "unless-false" },
    ],
  ]),
  ...[".", "./config", "./merge"].flatMap((entry): [string, CallKind][] => [
    [keyOf("tailwind-variants", entry, "cn"), MERGE],
    [keyOf("tailwind-variants", entry, "twMerge"), MERGE],
    [keyOf("tailwind-variants", entry, "twJoin"), JOIN],
    [keyOf("tailwind-variants", entry, "cx"), JOIN],
    [keyOf("tailwind-variants", entry, "clsx"), JOIN],
    [keyOf("tailwind-variants", entry, "default"), JOIN],
  ]),
  ...["createTailwindMerge", "createTwMerge", "extendTailwindMerge"].map(
    (name): [string, CallKind] => [
      keyOf("tailwind-variants", "./config", name),
      MAKES_MERGE,
    ]
  ),
  // tailwind-variants/lite: no merger of its own; merges only with a function given.
  [
    keyOf("tailwind-variants", "./lite", "tv"),
    { kind: "recipe", shape: "tv", merges: "if-function" },
  ],
  [
    keyOf("tailwind-variants", "./lite", "createTV"),
    { kind: "makes-recipe", shape: "tv", merges: "if-function" },
  ],
  [
    keyOf("tailwind-variants", "./lite", "cn"),
    { kind: "curried", merges: "if-function" },
  ],
  [
    keyOf("tailwind-variants", "./lite", "createCN"),
    { kind: "makes-joiner", merges: "if-function" },
  ],
  [keyOf("tailwind-variants", "./lite", "cx"), JOIN],
  [keyOf("tailwind-variants", "./lite", "clsx"), JOIN],
  [keyOf("tailwind-variants", "./lite", "default"), JOIN],
  // class-variance-authority: recipes and cx join; nothing merges.
  [
    keyOf("class-variance-authority", ".", "cva"),
    { kind: "recipe", shape: "cva", merges: "never" },
  ],
  [keyOf("class-variance-authority", ".", "cx"), JOIN],
  // clsx and classnames join.
  [keyOf("clsx", ".", "clsx"), JOIN],
  [keyOf("clsx", ".", "default"), JOIN],
  [keyOf("clsx", "./lite", "clsx"), JOIN],
  [keyOf("clsx", "./lite", "default"), JOIN],
  [keyOf("classnames", ".", "default"), JOIN],
  // cn (shadcn-ui/cn), what a stock shadcn/ui project imports: cn and twMerge merge.
  [keyOf("cn", ".", "cn"), MERGE],
  [keyOf("cn", ".", "twMerge"), MERGE],
  [keyOf("cn", ".", "clsx"), JOIN],
  [keyOf("cn", ".", "twJoin"), JOIN],
  [keyOf("cn", "./config", "createCn"), MAKES_MERGE],
  [keyOf("cn", "./config", "createTwMerge"), MAKES_MERGE],
  [keyOf("cn", "./config", "extendTailwindMerge"), MAKES_MERGE],
  [keyOf("cn", "./lite", "clsx"), JOIN],
  [keyOf("cn", "./lite", "default"), JOIN],
  // svelte-toolbelt's (`dist/utils/merge-props.js`), which bits-ui exports as its own, and Vue's (`runtime-core`).
  [keyOf("svelte-toolbelt", ".", "mergeProps"), JOINS_PROPS],
  [keyOf("bits-ui", ".", "mergeProps"), JOINS_PROPS],
  [keyOf("vue", ".", "mergeProps"), JOINS_PROPS],
]);

/** What calling `of` does to classes; null for an export neither table holds. */
export const callKindOf = (of: Omit<PackageExport, "file">): CallKind | null =>
  TABLE.get(keyOf(of.package, of.subpath, of.name)) ?? null;

/** A package export as one line: `tailwind-variants/lite#createTV`. */
export const describeExport = (of: PackageExport): string =>
  `${of.package}${of.subpath === "." ? "" : of.subpath.slice(1)}#${of.name}`;

/**
 * Where class strings stand in a recipe's config (the recipe-shapes
 * table). Every other key (`defaultVariants`, a compound entry's
 * conditions, a call's own variant picks) holds variant names, never
 * classes: the walk reads those for which option a call takes alone.
 *
 * tailwind-variants `tv({ base, slots, variants, compoundVariants,
 * compoundSlots, extend }, options)`: `base` is the base slot's class; a
 * variant option's value is a class (the base slot's) or an object of
 * slots; a compound entry's `class`/`className` likewise; a compound
 * slot's `class`/`className` goes to each slot it lists. A call passes its
 * own class as `class` or `className`.
 *
 * class-variance-authority `cva(base, { variants, compoundVariants })`:
 * the same, with no slots.
 */
export const CLASS_KEYS = ["class", "className"] as const;
