/**
 * What a call to a forge puts on a branch, as the judge takes it
 * (forge-judge.ts), and how a call's fields are read. Each forge's calls are
 * its own file's: github-calls.ts, gitlab-calls.ts, gitea-calls.ts.
 */
import { posix } from "node:path";
import { Effect, Predicate, Schema } from "effect";
import { pullIsOwn } from "./forges/forge";

/** What a call puts on a branch can't be told, `why` in words: nothing that turns on it goes. */
export class Untold extends Schema.TaggedError<Untold>()("Untold", {
  why: Schema.String,
}) {}

/** A call that writes, and that no forge's table has: it may put commits anywhere. */
export class Unrecognized extends Schema.TaggedError<Unrecognized>()(
  "Unrecognized",
  {}
) {}

/** A pull request merged later than now, by itself, that isn't known to be the repository's own: what another repository's owner pushes to it until then is judged by nobody. `now` is the call that merges it at once. */
export class MergesLater extends Schema.TaggedError<MergesLater>()(
  "MergesLater",
  { now: Schema.String }
) {}

/** A pull request merged by a call that can't name the commit it merges, and that isn't known to be the repository's own: what is judged may not be what is merged. */
class MergesUnheld extends Schema.TaggedError<MergesUnheld>()(
  "MergesUnheld",
  {}
) {}

export type Fields = Record<string, unknown>;

/** A file a call writes into the commit it makes, its content in Base64; one with none is taken away. */
export interface Edit {
  content?: string;
  /** Its mode where the call sets it; else it keeps the one it has. */
  mode?: string;
  path: string;
}

/** The `content` of a file the call changes without giving it whole: what it then holds is nobody's to say, so it is like no other. */
export const UNGIVEN = "?";

/** Commits a call puts on a branch of `repo`. */
export interface Put {
  /** The commit, by its id, a branch's name or a whole ref; the default branch's where the call names none. */
  at?: string;
  /** What the call changes on top of it. */
  edits?: readonly Edit[];
  /** The field that holds the call to the commit that was judged, where it left it out. */
  heldBy?: string;
  /** As its forge's address has it, `<owner>/<name>`; of GitHub's, its path in the API. */
  repo: string;
}

/** What a call puts on branches; none, or why it can't be told. */
export type Puts = Effect.Effect<
  readonly Put[],
  MergesLater | MergesUnheld | Unrecognized | Untold
>;

/** A call that may put commits on a branch. */
export interface Call {
  /** Sets the call's field `field`, which it left out or empty. */
  hold: (field: string, commit: string) => void;
  /** What a refusal names it by. */
  name: string;
  puts: Puts;
}

/** What a connection's tool puts on branches, by its arguments: of the forge at `origin`, where the tool `takes` these fields, as its server lists it. */
export type ToolPuts = (
  fields: Fields,
  origin: string,
  takes: ReadonlySet<string>
) => Puts;

/** Field `name` of a call as the text it must be. */
export const textIn = (
  fields: Fields,
  name: string
): Effect.Effect<string, Untold> => {
  const value = fields[name];
  return typeof value === "string" && value !== ""
    ? Effect.succeed(value)
    : Effect.fail(new Untold({ why: `it names no ${name}` }));
};

/** Field `name` of a call where it has one; an empty one is none, as every forge here reads it. */
export const maybeTextIn = (
  fields: Fields,
  name: string
): Effect.Effect<string | undefined, Untold> =>
  fields[name] === undefined || fields[name] === null || fields[name] === ""
    ? Effect.succeed(undefined)
    : textIn(fields, name);

/** Field `name` of a call as the whole number it must be. */
export const numberIn = (
  fields: Fields,
  name: string
): Effect.Effect<number, Untold> => {
  const value = Number(fields[name] ?? Number.NaN);
  return Number.isInteger(value)
    ? Effect.succeed(value)
    : Effect.fail(new Untold({ why: `it names no ${name}` }));
};

/** `value` as the fields of an object; none for anything else. */
export const fieldsIn = (value: unknown): Fields =>
  Predicate.isObject(value) ? { ...value } : {};

/** `value` as a list of objects; GraphQL takes one for a list of one. */
export const listIn = (value: unknown): Fields[] =>
  (Array.isArray(value) ? value : [value ?? []].flat()).map(fieldsIn);

/** The values that `fields` has under any of `names`, a field's own in one server or another's: each once, and none that is empty. */
export const valuesIn = (
  fields: Fields,
  names: readonly string[]
): unknown[] => [
  ...new Set(
    names
      .map((name) => fields[name])
      .filter((value) => value !== undefined && value !== null && value !== "")
  ),
];

/** The one value of a field that goes by any of `names`, under the first of them; one given two is none this can tell. */
export const oneOf = (
  fields: Fields,
  names: readonly [string, ...string[]]
): Effect.Effect<Fields, Untold> => {
  const [name] = names;
  const [value, ...others] = valuesIn(fields, names);
  return others.length > 0
    ? Effect.fail(new Untold({ why: `it names two of ${name}` }))
    : Effect.succeed({ [name]: value });
};

const LEADING_SLASHES = /^\/+/u;

/** A path of a repository as its tree names it. */
export const treePath = (path: string): string =>
  posix.normalize(path).replace(LEADING_SLASHES, "");

/** Every path a file of a call goes by, whatever its server calls that field; at least one. */
export const pathsIn = (file: Fields): Effect.Effect<string[], Untold> => {
  const named = valuesIn(file, ["path", "filePath", "file_path"]);
  return named.length === 0
    ? Effect.fail(new Untold({ why: "it names no file" }))
    : Effect.forEach(named, (path) =>
        textIn({ path }, "path").pipe(Effect.map(treePath))
      );
};

/** The path a file of a call is moved from, if it is. */
export const pathsLeft = (file: Fields): Effect.Effect<string[], Untold> =>
  Effect.forEach(
    valuesIn(file, ["from_path", "previous_path", "previousPath"]),
    (path) => textIn({ path }, "path").pipe(Effect.map(treePath))
  );

export const inBase64 = (text: string): string =>
  Buffer.from(text).toString("base64");

/** The one put of `at` in `repo`. */
export const putAt = (repo: string, at: Effect.Effect<string, Untold>): Puts =>
  at.pipe(Effect.map((rev) => [{ at: rev, repo }]));

/** Whether pull or merge request `number` of `repo` on `forge` at `origin` brings a branch of that repository itself; not where that can't be known. */
export const isOwnPull = (
  forge: "gitea" | "gitlab",
  origin: string,
  repo: string,
  number: number
): Effect.Effect<boolean> =>
  Effect.promise(async () =>
    Boolean(await pullIsOwn(forge, origin, repo, number).catch(() => false))
  );

/** Fails unless pull or merge request `number` of `repo` on `forge` at `origin` brings a branch of that repository itself, whose every push is judged: only such a one may merge later than `now`, the call that merges it at once. */
export const mergesOwnLater = (
  forge: "gitea" | "gitlab",
  origin: string,
  repo: string,
  number: number,
  now: string
): Effect.Effect<void, MergesLater> =>
  isOwnPull(forge, origin, repo, number).pipe(
    Effect.flatMap((isOwn) =>
      isOwn ? Effect.void : Effect.fail(new MergesLater({ now }))
    )
  );

/** A merge at once of the pull request whose head is `at` in `repo`: held to a commit by the call's field `heldBy`, or, where it has none, only of one that `isOwn`, whose every push is judged. */
export const mergesNow = (
  fields: Fields,
  repo: string,
  at: string,
  heldBy: string | undefined,
  isOwn: Effect.Effect<boolean>
): Puts =>
  heldBy === undefined
    ? isOwn.pipe(
        Effect.flatMap((own) =>
          own ? Effect.succeed([{ at, repo }]) : Effect.fail(new MergesUnheld())
        )
      )
    : maybeTextIn(fields, heldBy).pipe(
        Effect.map((given) => [
          given === undefined ? { at, heldBy, repo } : { at: given, repo },
        ])
      );

/** The put of a commit of `edits` at `at` in `repo`, a file both taken away and written being written: a call that names no file writes none this can tell. */
export const putEdits = (
  repo: string,
  at: string,
  edits: readonly Edit[]
): Puts =>
  edits.length === 0
    ? Effect.fail(new Untold({ why: "it names no file" }))
    : Effect.succeed([
        {
          at,
          edits: [
            ...edits.filter(({ content }) => content === undefined),
            ...edits.filter(({ content }) => content !== undefined),
          ],
          repo,
        },
      ]);

/** Why `input` can't be read as a tool that `takes` these fields reads it, if it can't. */
const unreadable = (
  input: Fields,
  takes: readonly string[]
): string | undefined => {
  const names = Object.keys(input);
  if (new Set(names.map((name) => name.toLowerCase())).size < names.length) {
    return "it names a field twice";
  }
  const other = names.find((name) => !takes.includes(name));
  return other === undefined
    ? undefined
    : `it names \`${other}\`, which the tool doesn't take`;
};

/** The call of `tool` with `input`, which sets the fields that hold it in `held`: one that `takes` other fields than those puts what this can't tell. */
export const toolCall = (
  tool: string,
  input: Fields,
  takes: readonly string[],
  puts: Puts,
  held: Record<string, string>
): Call => {
  const why = unreadable(input, takes);
  return {
    hold: (field, commit) => {
      held[field] = commit;
    },
    name: `\`${tool}\``,
    puts: why === undefined ? puts : Effect.fail(new Untold({ why })),
  };
};
