/**
 * What CawCo put back in a folder workspace without being asked, as it is
 * told to its delegate: after a put-away that was cut short (cut-short.ts),
 * and of an earlier carry an older CawCo had gone on without
 * (earlier-work.ts). The delegate may have dropped some of it before, and
 * does so again as it reads this, so each path is kept with how it was left
 * ({@link stampAt}): said later, the words name only what still is as it was
 * put back ({@link standing}).
 */
import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { everyName, NAMED_AT_MOST } from "@cawco/core/path-words";
import { workspaceScratchDir } from "@cawco/core/paths/workspace";
import { carryWords } from "@cawco/core/words/carry";
import { Effect } from "effect";
import { z } from "zod";
import { runPromise } from "./daemon-runtime";
import { contentAt, type Layer, shownFile } from "./layer";
import { fromPromise } from "./rejected";
import { diskName } from "./text-names";

/** A path that was put back, and what was there then; without that it is taken for as it was while anything is there. */
const ItemSchema = z.object({ path: z.string(), was: z.string().optional() });
type Item = z.infer<typeof ItemSchema>;

/** Paths of which the content was put back, a deletion too; those of which only the permissions, or the attributes, were. */
const KINDS = ["entries", "modes", "attributes"] as const;
const itemsShape = {
  attributes: z.array(ItemSchema),
  entries: z.array(ItemSchema),
  modes: z.array(ItemSchema),
};

export const PutBackSchema = z.discriminatedUnion("after", [
  z.object({
    ...itemsShape,
    after: z.literal("cut-short"),
    /** The carry it came from. */
    carry: z.string().nullable(),
    /** Of the delegate's files, those whose earlier version is in the carry. */
    earlier: z.array(z.string()),
    /** Whether the carry says of some entries that they were never saved. */
    unsaved: z.boolean(),
    unsure: z.array(z.string()),
  }),
  z.object({
    ...itemsShape,
    after: z.literal("older"),
    carry: z.string(),
    /** The carries with what the delegate changed after that. */
    loose: z.array(z.string()),
  }),
]);
export type PutBack = z.infer<typeof PutBackSchema>;

/** `paths` as {@link PutBack} has them, before they are stamped. */
export const itemsOf = (paths: readonly string[]): Item[] =>
  paths.map((path) => ({ path }));

/** Every path `back` names. */
export const pathsBack = (back: PutBack): string[] => [
  ...new Set(KINDS.flatMap((kind) => back[kind].map(({ path }) => path))),
];

const NOTHING = "gone";

/** Whether `back` asks nothing of its delegate: no path of it is there as it was put, nor one it may have to delete again. It says where other versions lie, which its parent may read too. */
export const isNews = (back: PutBack): boolean =>
  pathsBack(back).length === 0 &&
  !(back.after === "cut-short" && back.unsure.length > 0);

/** What a workspace shows at `path`: what a file or link says, a folder, or nothing; undefined for what can't be read. */
const stampAt = async (
  layer: Layer,
  path: string
): Promise<string | undefined> => {
  const at = await shownFile(layer, path);
  if (at === undefined) {
    return NOTHING;
  }
  const info = await lstat(diskName(at));
  if (info.isDirectory()) {
    return "folder";
  }
  const says = await contentAt(at);
  const kind = info.isSymbolicLink() ? "link" : "file";
  return says === undefined ? undefined : `${kind} ${says}`;
};

/** The permissions a workspace shows at `path`. */
const modeAt = async (layer: Layer, path: string): Promise<string> => {
  const at = await shownFile(layer, path);
  return at === undefined
    ? NOTHING
    : `mode ${((await lstat(diskName(at))).mode % 0o1_0000).toString(8)}`;
};

/** How many paths are read at once. Ours. */
const READ_AT_ONCE = 8;

/** How each of `items` of `kind` is now: undefined where that can't be told, as of an attribute, or of a file that is being written. */
const nowOf = (
  layer: Layer,
  kind: (typeof KINDS)[number],
  items: readonly Item[]
): Promise<(string | undefined)[]> => {
  const readAt = kind === "entries" ? stampAt : modeAt;
  return runPromise(
    Effect.forEach(
      items,
      ({ path }) =>
        fromPromise(() => readAt(layer, path)).pipe(
          Effect.orElseSucceed(() => undefined)
        ),
      { concurrency: READ_AT_ONCE }
    )
  );
};

/** `back` with how each path of it is now: as it has just been put. */
export const stamped = async (
  layer: Layer,
  back: PutBack
): Promise<PutBack> => {
  const all = { ...back };
  for (const kind of ["entries", "modes"] as const) {
    const now = await nowOf(layer, kind, back[kind]);
    all[kind] = back[kind].map(({ path }, at) => {
      const was = now[at];
      return was === undefined ? { path } : { path, was };
    });
  }
  return all;
};

/** `back` with only the paths that still are as they were put back: its delegate has seen to the others. */
export const standing = async (
  layer: Layer,
  back: PutBack
): Promise<PutBack> => {
  const still = { ...back };
  for (const kind of KINDS) {
    const now = await nowOf(layer, kind, back[kind]);
    still[kind] = back[kind].filter(({ was }, at) =>
      was === undefined || now[at] === undefined
        ? now[at] !== NOTHING
        : now[at] === was
    );
  }
  return still;
};

/** Where workspace `id`'s delegate finds all of `paths`, a line each, when they are more than words name (core path-words.ts `everyName`); undefined when those name them all. The same paths are in the same file, so words said again name it still. */
export const listOf = (
  id: string,
  paths: readonly string[]
): string | undefined => {
  if (paths.length <= NAMED_AT_MOST) {
    return;
  }
  const of = createHash("sha256").update(paths.join("\0")).digest("hex");
  return join(workspaceScratchDir(id), `back-${of.slice(0, 8)}.txt`);
};

/** What workspace `id`'s delegate reads of `back`; empty when there is nothing to say. */
export const backLine = (id: string, back: PutBack): string => {
  const list = listOf(id, pathsBack(back));
  const names = (kind: (typeof KINDS)[number]) =>
    everyName(back[kind].map(({ path }) => path));
  if (back.after === "cut-short") {
    const missing = back.entries.map(({ path }) => path);
    return carryWords.cutShortBack({
      ...back,
      list,
      missing,
      named: names("entries"),
    });
  }
  const named = [
    ...(back.entries.length > 0 ? [names("entries")] : []),
    ...(back.modes.length > 0 ? [carryWords.permissions(names("modes"))] : []),
    ...(back.attributes.length > 0
      ? [carryWords.tags(names("attributes"))]
      : []),
  ].join(", and ");
  return carryWords.earlierBack(back.carry, named, back.loose, list);
};
