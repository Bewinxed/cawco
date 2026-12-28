/**
 * A JSON column whose shape is checked both ways: on every write and on every
 * read, against the zod schema that is the column's type. The column holds
 * `z.output` of its schema, so there is no second hand-written interface to
 * drift from what the rows hold.
 *
 * Drizzle's `text(name, { mode: "json" }).$type<T>()` is a compile-time label
 * only: its read is `JSON.parse` and nothing else, so a row written before a
 * type changed came back typed as the new shape and failed far from the read
 * ("e.trim is not a function" on every send after a plan-step field was
 * renamed, 2026-10-26). Here the read is Drizzle's own `customType`
 * `fromDriver`, "Transform data returned by driver to desired column's output
 * format" (orm.drizzle.team/docs/custom-types), with the schema's parse in
 * it. drizzle-zod (drizzle-orm/zod) derives schemas from tables for checking
 * a request; for a JSON column it takes the content schema from the caller
 * and runs nothing on a read, so it is not this.
 *
 * A row that fails its schema throws {@link StoredShapeError}, naming its
 * table, column, row and the zod issue. A stored row that fails means a
 * migration is missing: the fix is the migration, never a looser schema.
 * A change that narrows a stored JSON column's shape is now caught before it
 * lands, by `scripts/stored-compat.ts --check` in `bun run check`, unless a
 * migration that rewrites the column is listed in its REWRITES. It also holds
 * what a column writes to what the build before reads, which a rollback leaves
 * the rows to ({@link storedJsonKept}).
 *
 * A text column of a closed set of values (a state, a mode, a kind) is held
 * the same way by {@link storedEnum}: the text is the value itself, checked
 * against its set on every write and every read. `text(...).$type<T>()` is
 * a label as `mode: "json"` is: a value outside T, written by another build
 * or by hand, read back as T and sent code down a branch it thought
 * impossible (an unknown landing mode landed nowhere).
 */

import { typeAt } from "@cawco/core/stored-types";
import { getTableName, is } from "drizzle-orm";
import {
  customType,
  getTableConfig,
  SQLiteColumn,
  SQLiteCustomColumn,
  type SQLiteTable,
} from "drizzle-orm/sqlite-core";
import { z } from "zod";

/** Which way a value failed its schema: read back from a row, or on its way into one. */
export type StoredDirection = "read" | "write";

/** A stored value that is not the shape its column's schema says. */
export class StoredShapeError extends Error {
  readonly table: string;
  readonly column: string;
  /** The row's primary key, `/`-joined when it has several; undefined on a write or when no row could be named. */
  readonly row: string | undefined;
  readonly direction: StoredDirection;
  /** What is wrong, as zod says it, or the JSON parser's message. */
  readonly issue: string;
  constructor(
    place: { table: string; column: string; row?: string },
    direction: StoredDirection,
    issue: string,
    options?: { cause?: unknown }
  ) {
    const at = `${place.table}.${place.column}`;
    super(
      direction === "read"
        ? `${at} in row ${place.row ?? "(not found)"} is not its stored shape, so a migration is missing: ${issue}`
        : `${at} was written a value that is not its stored shape: ${issue}`,
      options
    );
    this.name = "StoredShapeError";
    this.table = place.table;
    this.column = place.column;
    this.row = place.row;
    this.direction = direction;
    this.issue = issue;
  }
}

export const isStoredShapeError = (error: unknown): error is StoredShapeError =>
  error instanceof StoredShapeError;

/**
 * Names the row a failing read came from: its primary key, found by the
 * column's raw text. Drizzle hands a column's `fromDriver` the value alone,
 * so the database that holds the row says which it is
 * ({@link nameStoredRowsFrom}).
 */
export type StoredRowNamer = (
  table: SQLiteTable,
  keys: readonly SQLiteColumn[],
  column: SQLiteColumn,
  raw: string
) => string | undefined;

let rowNamer: StoredRowNamer | undefined;

/** The database a failing read names its row from (the hub's, as it opens). */
export const nameStoredRowsFrom = (namer: StoredRowNamer): void => {
  rowNamer = namer;
};

/** A table's primary key columns: a column marked primary, or the table's composite key. */
export const primaryKeyOf = (table: SQLiteTable): SQLiteColumn[] => {
  const config = getTableConfig(table);
  const own = config.columns.filter((column) => column.primary);
  return own.length > 0 ? own : (config.primaryKeys[0]?.columns ?? []);
};

/** Where a column is, by its table's and its own SQL names. */
const placeOf = (column: unknown): { table: string; column: string } =>
  is(column, SQLiteColumn)
    ? { table: getTableName(column.table), column: column.name }
    : { table: "(unknown table)", column: "(unknown column)" };

/** What zod says is wrong; with `held`, a closed set's text, the value it holds first, which zod's words for a set leave out. */
const issueOf = (error: z.ZodError, held?: unknown): string =>
  typeof held === "string"
    ? `it holds ${JSON.stringify(held)}. ${z.prettifyError(error)}`
    : z.prettifyError(error);

/** Where a key is in a stored value, from its column's root: each key or index on the way, the key itself last. */
type KeyPath = readonly (string | number)[];

/** A JSON object as code builds one: a plain object, not a Date, a Map or a class's. */
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Each key `value` holds that `parsed`, its schema's output, does not hold
 * at all: a key the schema does not declare, which an object schema drops
 * without a word (zod's object strips the keys it does not name). A key
 * whose value is undefined is none: JSON writes no such key.
 */
const droppedKeys = (
  value: unknown,
  parsed: unknown,
  at: KeyPath = []
): KeyPath[] => {
  if (Array.isArray(value)) {
    return Array.isArray(parsed)
      ? value.flatMap((one, index) =>
          droppedKeys(one, parsed[index], [...at, index])
        )
      : [];
  }
  if (!(isPlainObject(value) && isPlainObject(parsed))) {
    return [];
  }
  return Object.entries(value).flatMap(([key, one]) => {
    if (one === undefined) {
      return [];
    }
    return Object.hasOwn(parsed, key)
      ? droppedKeys(one, parsed[key], [...at, key])
      : [[...at, key]];
  });
};

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/u;

/** A key's path as code reads it: `notice`, `steps[2].input`, `files["a.b"]`. */
const pathText = (path: KeyPath): string =>
  path
    .map((key, at) => {
      if (typeof key === "number") {
        return `[${key}]`;
      }
      if (IDENTIFIER.test(key)) {
        return at === 0 ? key : `.${key}`;
      }
      return `[${JSON.stringify(key)}]`;
    })
    .join("");

/** A key a stored value holds that its type does not declare. */
export interface UndeclaredKey {
  /** Its path from the column's root, as code reads it ({@link pathText}). */
  key: string;
  /** The declared type that reads the object holding it, where it is to be declared: `X (its file)`. */
  type: string;
}

/**
 * The keys `value` holds that `parsed`, `schema`'s output of it, dropped
 * ({@link droppedKeys}), each with the declared type that reads the object
 * holding it (stored-types.ts `typeAt`). What a write is refused for; what
 * an old row holds that its read strips (hub scripts/stored-rows.ts).
 */
export const undeclaredKeys = (
  schema: z.ZodType,
  value: unknown,
  parsed: unknown
): UndeclaredKey[] =>
  droppedKeys(value, parsed).map((path) => {
    const type = typeAt(schema, value, path.slice(0, -1));
    return {
      key: pathText(path),
      type: type ? `${type.type} (${type.declaredIn})` : "the column's type",
    };
  });

/** An array's every index read as one: `steps[3].input` is `steps[].input`. */
const INDEX = /\[\d+\]/gu;

/** What a write holding `undeclared` keys is told: each key, an array's indices as one, and the type to declare it in. */
const undeclaredIssue = (undeclared: readonly UndeclaredKey[]): string => {
  const byType = new Map<string, Set<string>>();
  for (const { key, type } of undeclared) {
    const keys = byType.get(type) ?? new Set<string>();
    keys.add(`\`${key.replace(INDEX, "[]")}\``);
    byType.set(type, keys);
  }
  const held = [...byType]
    .map(
      ([type, keys]) =>
        `${[...keys].join(", ")}, which ${type} does not declare`
    )
    .join("; ");
  const one = [...byType.values()].reduce((n, keys) => n + keys.size, 0) === 1;
  return `it holds ${held}, so the write would drop ${one ? "it" : "them"}. Declare ${one ? "it in its type" : "each in its type"}, then run \`bun run stored-shapes\` in packages/hub.`;
};

/** Each key {@link received} has said it left out, by where from, its type and its path: said once a process. */
const leftOut = new Set<string>();

/**
 * What {@link received} made of a value another program sent: its type's
 * value, or, when it is not that type at all, the value as it came (`raw`,
 * typed as the caller held it) and what is wrong with it (`issue`, as zod
 * says it).
 */
export type Received<T, R> =
  { ok: true; value: T } | { ok: false; raw: R; issue: string };

/**
 * `value`, which another program sent (an agent's frame or answer, a
 * harness's own report carried in one), as `schema`'s type, to be stored:
 * the keys its type declares, each other one left out here and said once
 * in the log, naming `from` and the type to declare it in. A stored write
 * refuses a key its type does not declare ({@link checkStored}): CawCo's
 * own code never builds one. What another program sends may carry one
 * that is no fault of CawCo's, a field Claude Code added (its model list's
 * `supportsThinkingOff`, 2026-11-04), or one an older agent still sends
 * after it left the type, so it is taken into the type where it arrives.
 * A value that is not its type at all is said as not parsed, with the value
 * as it came: a caller that holds it typed (a frame's field) hands it to its
 * write, which refuses it with the column's name; one that holds it unknown
 * (a machine's answer) fails there.
 */
export const received = <S extends z.ZodType, R>(
  schema: S,
  value: R,
  from: string
): Received<z.output<S>, R> => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, raw: value, issue: issueOf(parsed.error) };
  }
  for (const { key, type } of undeclaredKeys(schema, value, parsed.data)) {
    const path = key.replace(INDEX, "[]");
    const said = `${from}\n${type}\n${path}`;
    if (!leftOut.has(said)) {
      leftOut.add(said);
      console.log(
        `[stored] ${from} sent \`${path}\`, which ${type} does not declare: left out of what CawCo keeps`
      );
    }
  }
  return { ok: true, value: parsed.data };
};

/**
 * `value`, which CawCo holds as its own type `R` (a frame's field) though
 * another program sent it, kept as `schema`'s type ({@link received}): its
 * keys the type declares; or, when it is not that type at all, as it came,
 * for its write to refuse with the column's name.
 */
export const keptAs = <S extends z.ZodType, R>(
  schema: S,
  value: R,
  from: string
): z.output<S> | R => {
  const read = received(schema, value, from);
  return read.ok ? read.value : read.raw;
};

/**
 * `value`, parsed by `schema`: the checked value, or {@link StoredShapeError}
 * naming `place`. The one check a stored JSON value passes, by a column
 * ({@link storedJson}, {@link storedEnum}). A write is refused a key its schema would
 * drop ({@link droppedKeys}), as it is a value of the wrong shape: on
 * 2026-11-04 a report's `notice` had been dropped from every write for
 * nine days, the type it was stored by never declaring it. A read keeps
 * stripping: a row written before a key was taken out of its type still
 * reads.
 */
const checkStored = <S extends z.ZodType>(
  { schema, text }: StoredShape<S>,
  value: unknown,
  place: { table: string; column: string; row?: string },
  direction: StoredDirection
): z.output<S> => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new StoredShapeError(
      place,
      direction,
      issueOf(parsed.error, text ? value : undefined)
    );
  }
  if (direction === "write") {
    const undeclared = undeclaredKeys(schema, value, parsed.data);
    if (undeclared.length > 0) {
      throw new StoredShapeError(place, direction, undeclaredIssue(undeclared));
    }
  }
  return parsed.data;
};

/** The value a column's text holds: the text itself for a closed set's ({@link storedEnum}), else its JSON parsed. */
export const storedValueOf = (shape: StoredShape, text: string): unknown =>
  shape.text ? text : JSON.parse(text);

/** `text` read as `shape`'s column holds it and parsed by its schema: the value, or what is wrong with it. */
const parseStored = <S extends z.ZodType>(
  shape: StoredShape<S>,
  text: string
):
  | { ok: true; value: z.output<S> }
  | { ok: false; issue: string; cause?: unknown } => {
  let value: unknown;
  try {
    value = storedValueOf(shape, text);
  } catch (error) {
    return {
      ok: false,
      issue: error instanceof Error ? error.message : String(error),
      cause: error,
    };
  }
  const parsed = shape.schema.safeParse(value);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : {
        ok: false,
        issue: issueOf(parsed.error, shape.text ? value : undefined),
        cause: parsed.error,
      };
};

/** `text`, a stored column's text, read and checked, or {@link StoredShapeError} naming `place`. */
export const readStoredText = <S extends z.ZodType>(
  shape: StoredShape<S>,
  text: string,
  place: { table: string; column: string; row?: string }
): z.output<S> => {
  const parsed = parseStored(shape, text);
  if (!parsed.ok) {
    throw new StoredShapeError(place, "read", parsed.issue, {
      cause: parsed.cause,
    });
  }
  return parsed.value;
};

/** How a column's text is sealed at rest: `close` on write, `open` on read (null when it does not open). */
export interface StoredSeal {
  close: (text: string) => string;
  open: (raw: string) => string | null;
}

/** The row `raw` was read from, named by the registered namer. */
const rowOf = (column: unknown, raw: string): string | undefined => {
  if (!(rowNamer && is(column, SQLiteColumn))) {
    return;
  }
  const { table } = column;
  try {
    return rowNamer(table, primaryKeyOf(table), column, raw);
  } catch (error) {
    // Naming the row is for the message; the shape error is what is thrown.
    return `(not named: ${error instanceof Error ? error.message : String(error)})`;
  }
};

/**
 * What a column writes beside its value for the release before this one, which
 * a rollback has read it (db/rollback-keeps.ts): `write` adds it, and `schema`
 * is the whole of what is written, checked on every write.
 */
export interface StoredKeep<S extends z.ZodType = z.ZodType> {
  schema: z.ZodType;
  write: (value: z.output<S>) => unknown;
}

/** What a stored column is checked against, kept on the column (its custom type's config). */
export interface StoredShape<S extends z.ZodType = z.ZodType> {
  keep?: StoredKeep<S>;
  schema: S;
  seal?: StoredSeal;
  /** The column's text is the value itself, one of a closed set ({@link storedEnum}); absent, it is the value's JSON. */
  text?: true;
}

/** The {@link StoredShape} a column was declared with by {@link storedJson} or {@link storedEnum}; undefined for any other column. */
export const storedShapeOf = (column: unknown): StoredShape | undefined => {
  if (!is(column, SQLiteCustomColumn)) {
    return;
  }
  // `config` is protected in Drizzle's types and public at runtime (column.js `this.config = config`).
  const config: unknown = Reflect.get(column, "config");
  const shape =
    typeof config === "object" && config !== null && "fieldConfig" in config
      ? config.fieldConfig
      : undefined;
  return isStoredShape(shape) ? shape : undefined;
};

const isStoredShape = (value: unknown): value is StoredShape =>
  typeof value === "object" &&
  value !== null &&
  "schema" in value &&
  value.schema instanceof z.ZodType;

/** The {@link StoredShape} of the column a custom type's `toDriver`/`fromDriver` runs on (`this`). */
const shapeOf = (column: unknown): StoredShape => {
  const shape = storedShapeOf(column);
  if (!shape) {
    throw new Error("a stored column without its shape");
  }
  return shape;
};

/** What a stored column writes for `value`, checked: the value, or what its keep writes for it. */
const written = (
  shape: StoredShape,
  value: unknown,
  place: ReturnType<typeof placeOf>
): unknown => {
  const stored = checkStored(shape, value, place, "write");
  return shape.keep
    ? checkStored(
        { schema: shape.keep.schema },
        shape.keep.write(stored),
        place,
        "write"
      )
    : stored;
};

/**
 * One custom type for every stored JSON column; each column's schema and
 * seal ride in its config ({@link StoredShape}), read back through `this`,
 * the column Drizzle calls `toDriver` and `fromDriver` on
 * (`mapFromDriverValue(value) { return this.mapFrom(value) }`).
 */
const storedJsonType = customType<{
  data: unknown;
  driverData: string;
  config: StoredShape;
  configRequired: true;
}>({
  dataType: () => "text",
  // Drizzle writes null as SQL NULL without calling this
  // (sql.js: `chunk.value === null ? null : chunk.encoder.mapToDriverValue(chunk.value)`).
  toDriver(this: unknown, value) {
    const shape = shapeOf(this);
    const text = JSON.stringify(written(shape, value, placeOf(this)));
    return shape.seal ? shape.seal.close(text) : text;
  },
  fromDriver(this: unknown, raw) {
    const shape = shapeOf(this);
    const text = shape.seal ? shape.seal.open(raw) : raw;
    return text === null ? null : readColumnText(this, shape, raw, text);
  },
});

/** A column's `text`, read from the driver as `raw`, checked against `shape`, or {@link StoredShapeError} naming its row. */
const readColumnText = (
  column: unknown,
  shape: StoredShape,
  raw: string,
  text: string
): unknown => {
  const parsed = parseStored(shape, text);
  if (!parsed.ok) {
    throw new StoredShapeError(
      { ...placeOf(column), row: rowOf(column, raw) },
      "read",
      parsed.issue,
      { cause: parsed.cause }
    );
  }
  return parsed.value;
};

/**
 * The custom type of every closed set's column ({@link storedEnum}): its
 * text is its value, checked against the column's schema both ways, as a
 * stored JSON column's is. The SQL type stays `text`, so a column moved to
 * it changes no table.
 */
const storedEnumType = customType<{
  data: unknown;
  driverData: string;
  config: StoredShape;
  configRequired: true;
}>({
  dataType: () => "text",
  // Null is SQL NULL without a call, as for storedJsonType.
  toDriver(this: unknown, value) {
    return String(written(shapeOf(this), value, placeOf(this)));
  },
  fromDriver(this: unknown, raw) {
    return readColumnText(this, shapeOf(this), raw, raw);
  },
});

/** A stored JSON column's builder, typed as its schema's output. */
type StoredJsonBuilder<Data> = ReturnType<
  ReturnType<typeof customType<{ data: Data; driverData: string }>>
>;

/**
 * A JSON column checked against `schema` on every write and every read:
 * `storedJson(PlanStep.array())("steps")`. Its TypeScript type is
 * `z.output` of the schema. With `seal`, the JSON is sealed at rest (hub
 * secret-box) and checked once it is opened; a value that does not open
 * reads as null.
 */
export function storedJson<S extends z.ZodType>(
  schema: S
): (name: string) => StoredJsonBuilder<z.output<S>>;
export function storedJson<S extends z.ZodType>(
  schema: S,
  seal: StoredSeal
): (name: string) => StoredJsonBuilder<z.output<S> | null>;
export function storedJson<S extends z.ZodType>(schema: S, seal?: StoredSeal) {
  return (name: string) =>
    storedJsonType(name, seal ? { schema, seal } : { schema });
}

/** {@link storedJson}, written with what the release before this one still requires (db/rollback-keeps.ts), and read without it. */
export const storedJsonKept =
  <S extends z.ZodType>(schema: S, keep: StoredKeep<S>) =>
  (name: string): StoredJsonBuilder<z.output<S>> =>
    storedJsonType(name, { schema, keep }) as StoredJsonBuilder<z.output<S>>;

/** A schema of text from a closed set: an enum, or a union of enums and literals. `z.string()` is none: every text is its value. */
type ClosedText<S extends z.ZodType<string>> =
  string extends z.output<S> ? never : unknown;

/**
 * A text column holding one of a closed set of values, checked against
 * `schema` on every write and every read, as {@link storedJson} checks its
 * JSON: `storedEnum(z.enum(LANDS_MODES))("lands")`. Its TypeScript type is
 * `z.output` of the schema. A value outside the set throws
 * {@link StoredShapeError} naming its table, column, row and the value;
 * none reads as a default. The set is recorded with the stored JSON columns'
 * shapes (hub stored/columns.json), so a set made narrower needs a migration
 * that rewrites its rows, and one made wider needs nothing.
 */
export function storedEnum<S extends z.ZodType<string>>(
  schema: S & ClosedText<S>
): (name: string) => StoredJsonBuilder<z.output<S>>;
export function storedEnum(schema: z.ZodType<string>) {
  return (name: string) => storedEnumType(name, { schema, text: true });
}

/**
 * {@link storedEnum}, written as a value the release before this one reads
 * (db/rollback-keeps.ts): a value it doesn't know is written as one it does,
 * and what it stood for is kept in a column beside it.
 */
export const storedEnumKept =
  <S extends z.ZodType<string>>(
    schema: S & ClosedText<S>,
    keep: StoredKeep<S>
  ) =>
  (name: string): StoredJsonBuilder<z.output<S>> =>
    storedEnumType(name, { schema, keep, text: true }) as StoredJsonBuilder<
      z.output<S>
    >;
