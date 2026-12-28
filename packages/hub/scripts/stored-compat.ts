/**
 * Every row a hub wrote under an earlier build still reads at this one.
 *
 * Each stored column (hub stored-json.ts: `storedJson`'s JSON,
 * `storedEnum`'s closed sets of text) is parsed against its zod schema on
 * every read, and the hub stops at boot on the
 * first row that fails (`StoredShapeError`). So a change that makes a
 * column's shape narrower than it was (a value the old shape took that the
 * new one does not) must rewrite that column's rows in a migration added in
 * the same change.
 *
 * `bun stored-compat.ts` writes {@link RECORD}: every stored column's shape
 * as JSON Schema, by `table.column`, made by `z.toJSONSchema` from the
 * schema the column was declared with. The record at a commit is what a hub
 * built there reads.
 *
 * `bun stored-compat.ts --check [--base <ref>]` fails when the record is not
 * what the code makes, when a {@link REWRITES} entry names no column or no
 * journal tag, or when a column is narrower than it was at a base and no
 * entry covers it. Two bases: the merge-base with origin/main (or
 * `--base`), which gates a change, and the newest published nightly, which
 * gates a release. A base older than the record compares nothing and says
 * so. Each base's shape is the writer and the head's the reader: every
 * difference fails unless a rule in {@link narrowings} proves it wider.
 *
 * It is held the other way too. A rolled-back update leaves its rows to the
 * build before, which takes over each it can read (hub db/undone-trial.ts):
 * so what this build writes is compared with what each build a rollback can
 * go to reads (shipped.ts `rollbackReaders`). A column such a build can't
 * read is written with what it needs (db/rollback-keeps.ts), or its loss is
 * named in {@link LOST}; an entry of either that no such build needs any more
 * fails, and goes. A column dropped from a table fails when that build can't
 * put a row in without it: it is part of the key, or not null with no default.
 *
 * What this does not see, left to migrations:check on real rows:
 * - the code inside a refine, custom type, transform or coerce: the record
 *   marks where one is (`x-code`), and one added fails, but a change inside
 *   one changes nothing here;
 * - a key a row holds that its type never declared, or declared once with
 *   another type (stored-rows.ts reports these as `undeclared`);
 * - a plain text column that becomes a stored one (JSON, or a closed set
 *   of text): it reads as new, and its rows are read by migrations:check;
 * - a union whose first option reads a row as the wrong member.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gitShort } from "@cawco/core/git-short";
import { z } from "zod";
import { baseRefOf } from "./openapi-inputs";
import { newestNightly, nightliesAhead, rollbackReaders } from "./shipped";
import { storedColumns } from "./stored-rows";
import {
  extraKinds,
  git,
  isObject,
  kindsOf,
  quoted,
  valuesOf,
} from "./wire-compat";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["packages/hub/"];

const HUB = resolve(import.meta.dir, "..");
const ROOT = resolve(HUB, "../..");
const RECORD = "packages/hub/stored/columns.json";
const JOURNAL = "packages/hub/drizzle/meta/_journal.json";
const SNAPSHOTS = "packages/hub/drizzle/meta";
const SCRIPT = "packages/hub/scripts/stored-compat.ts";

/**
 * A stored column narrowed on purpose: the migration that rewrites its rows
 * to the narrower shape, by its tag in drizzle's journal (its own SQL, or the
 * db/migrate.ts step `before` it), and what it does to them. An entry covers
 * its column against a base whose journal lacks the tag; it stays after its
 * change lands, inert against every later base.
 */
interface Rewrite {
  /** `table.column`, a key of the record. */
  column: string;
  /** A tag in packages/hub/drizzle/meta/_journal.json. */
  migration: string;
  why: string;
}

const REWRITES: readonly Rewrite[] = [
  {
    column: "project_blocks.page",
    migration: "0587_shipped_app_fields",
    why: "the rows of the page `pipeline`, which no project has, are deleted: a view placed there is its own tab, as the dashboard already showed it",
  },
  {
    column: "view_proposals.page",
    migration: "0587_shipped_app_fields",
    why: "the proposals on the page `pipeline`, which no project has, are deleted: the draft each named is a tab",
  },
  {
    column: "sent_messages.hold",
    migration: "0588_send_hold_stopping",
    why: "a send kept for `stopping` is kept for `behind`, the hold it is stored under since; nothing else of it changes and no row is deleted",
  },
  {
    column: "session_lines.kind",
    migration: "0534_away_notes",
    why: "the recaps the hub built from its own records, kept as transcript lines of kind `recap`, are deleted: the card on the person's return is the note its session wrote (away_notes)",
  },
  {
    column: "agents.binary_update",
    migration: "0524_step_waits",
    why: "a restart hold of the reasons `wake-up` or `wake-ups-unknown` (Claude's and agy's own wake-ups, which no session sets any more) is taken out of its update's `waitingOn` and `cut`, the rest of each kept; no row is deleted",
  },
  {
    column: "session_pulls.via",
    migration: "0521_session_pulls_via_git_post",
    why: "a request recorded as opened by `forge_post` is recorded as opened by `git_post`, the tool's new name; no row is deleted",
  },
  {
    column: "queued_work_items.request",
    migration: "0405_queued_request_schemas",
    why: "a kept call that does not read whole as a QueuedRequest moves, as stored, to request_unread with request null; the delegate is held, never started, and no row is deleted",
  },
  {
    column: "queued_task_starts.asked",
    migration: "0405_queued_request_schemas",
    why: "a kept ask that does not read whole as an AttemptAsk moves, as stored, to asked_unread with asked null; the attempt is held, never started, and no row is deleted",
  },
  {
    column: "limit_compactions.move",
    migration: "0410_limit_line_kinds",
    why: "a plan's move loses its kind to move_kind, the rest of the line kept; one whose kind does not read moves, as stored, to move_unread with move null, and the plan reads as none",
  },
  {
    column: "limit_compactions.move",
    migration: "0429_compaction_plan_columns",
    why: "a plan's move is a moved line whose to's id, compactFirst, asked and a refused because move to their own columns, the rest of the line kept; one that is not a moved line reading whole moves, as stored with its kind, to move_unread with move null, and the plan reads as none",
  },
  {
    column: "sent_message_bodies.body",
    migration: "0436_peer_origin_from",
    why: "a peer origin with no from is given its fromSession as from; one that names no session becomes unclassified; nothing else of the send changes and no row is deleted",
  },
  {
    column: "sent_messages.envelope",
    migration: "0436_peer_origin_from",
    why: "the kept envelope's message origin is rewritten as the body's is: from its fromSession, else unclassified",
  },
  {
    column: "continuations.request",
    migration: "0437_picture_types",
    why: "a picture whose media type no provider takes is dropped from the request's images, every other picture and field kept; no row is deleted",
  },
  {
    column: "moves.request",
    migration: "0437_picture_types",
    why: "a picture whose media type no provider takes is dropped from the request's images, every other picture and field kept; no row is deleted",
  },
  {
    column: "fleet_hooks.handler",
    migration: "0438_hook_mcp_tool_fields",
    why: "an MCP tool handler's mcp_server_name and tool_name are renamed server and tool, and an agent handler's agent, which Claude Code never read, is dropped; every other field and handler kept, no row deleted",
  },
  {
    column: "fleet_hook_history.handler",
    migration: "0438_hook_mcp_tool_fields",
    why: "the same rename and drop in each kept version of a handler",
  },
  {
    column: "work_items.landing_phase",
    migration: "0443_landing_gate_goes",
    why: "the landing gate is gone, so no landing is gating: a row in that phase is set to null, and its landing runs again from its first step",
  },
  {
    column: "agents.fleet",
    migration: "0445_fleet_report_causes",
    why: "no machine links a marketplace, so the hub-only and marketplace-unlinked causes are gone: a machine's last report naming either is set to null, and the machine's next sync reports again",
  },
  {
    column: "task_triggers.target",
    migration: "0470_routine_checks",
    why: "a routine's target is never command, since a check gates any routine's runs: a trigger whose target is command is set to null with its problem saying why, so it fires nothing until its task file is rewritten, and its task index writes it again",
  },
  {
    column: "project_notes.note",
    migration: "0476_board_statuses_on_the_tie",
    why: "the hub no longer notes Status options it added in the project's conversation: those notes are deleted, the options last added now kept on the binding and shown under its row in Settings",
  },
  {
    column: "project_notes.note",
    migration: "0477_offers_in_needs_you",
    why: "the hub no longer notes a routine, a task's wait, a design offer or a made repository in the project's conversation: those notes are deleted, the lines now on the routine's or task's comments and the offers in Needs you",
  },
  {
    column: "task_triggers.target",
    migration: "0497_memory_cut",
    why: "the nightly memory run is gone: every trigger whose target is curator is deleted with its runs, checks and event routes, and its task file is cut from the project's folder as the hub starts (memory-cut.ts)",
  },
  {
    column: "instances.role",
    migration: "0497_memory_cut",
    why: "the curator role is gone: a session whose role is curator is set to null, which roles.ts reads as the delegate it was",
  },
  {
    column: "instances.owed_spawn",
    migration: "0497_memory_cut",
    why: "the curator role is gone: a spawn owed to a curator run loses its role, and the session spawns as the delegate it reads as",
  },
  {
    column: "presence_clients.room",
    migration: "0510_reading_room_widths",
    why: "a room said one width per chat (transcriptPx, the list's, past a reply's column on a wide monitor) and reads into neither measurePx nor fullPx: every stored room is dropped, and each tab says its room again on its next beat",
  },
  {
    column: "session_pulls.via",
    migration: "0519_session_pulls_person_gone",
    why: "a request recorded by a person's hand is no session's own: each such row is deleted, and the requests sessions opened before ownership was recorded are recorded again from the hub's own backfill",
  },
  {
    column: "session_pulls.via",
    migration: "0520_session_pulls_ledger_gone",
    why: "a request the write ledger named owned is no session's own unless the call that opened it is read: each such row is deleted, and the transcript backfill records each request again by its opening call",
  },
];

/**
 * A column whose newest values the build before can't read, the loss taken: a
 * rollback leaves out each row an update's trial wrote with one. It goes once
 * every build a rollback goes to reads them.
 */
interface Lost {
  /** `table.column`, a key of the record. */
  column: string;
  why: string;
}

const LOST: readonly Lost[] = [
  {
    column: "session_pulls.via",
    why: "a request or an issue a session took over during an update's trial is no session's after a rollback, as the build before knows only the ways one is opened; the session takes it over again once updated",
  },
];

type Schema = Record<string, unknown>;

/** The zod kinds whose rule is code: the record marks where one is. */
const codeMarks = (def: {
  checks?: { _zod: { def: { check: string } } }[];
  coerce?: boolean;
  in?: z.ZodType;
  out?: z.ZodType;
  transform?: unknown;
  type: string;
}): string[] => [
  ...(def.checks?.some((check) => check._zod.def.check === "custom")
    ? ["refine"]
    : []),
  ...(def.coerce === true ? ["coerce"] : []),
  ...((def.type === "pipe" &&
    [def.in, def.out].some((side) => side?._zod.def.type === "transform")) ||
  typeof def.transform === "function"
    ? ["transform"]
    : []),
];
const marksOf = (schema: Schema): string[] =>
  typeof schema["x-code"] === "string" ? schema["x-code"].split(",") : [];

/** The closed sets of text among the stored columns (`storedEnum`), by `table.column`. */
const sets: string[] = [];

/** A stored column's schema as JSON Schema. */
const jsonOf = (schema: z.ZodType): Schema => {
  const { $schema: _, ...json }: Schema = z.toJSONSchema(schema, {
    // What a read accepts: a row is anything the base's read took.
    io: "input",
    // JSON holds no undefined: a schema of it admits no stored value. Any
    // other kind JSON Schema cannot say (a custom type, a date) is marked
    // by its zod kind, a rule that is code.
    unrepresentable: ({ zodSchema }) =>
      zodSchema._zod.def.type === "undefined"
        ? { not: {} }
        : { "x-code": zodSchema._zod.def.type },
    override: ({ zodSchema, jsonSchema }) => {
      const marks = [
        ...marksOf(jsonSchema),
        ...codeMarks(zodSchema._zod.def as Parameters<typeof codeMarks>[0]),
      ];
      if (marks.length > 0) {
        jsonSchema["x-code"] = [...new Set(marks)].join(",");
      }
    },
  });
  return json;
};

/** What each column with a keep (db/rollback-keeps.ts) writes, by `table.column`. */
const keeps: Record<string, Schema> = {};

/** Every stored column's shape as JSON Schema, by `table.column`, keys sorted. */
const columnShapes = async (): Promise<Record<string, Schema>> => {
  const shapes: Record<string, Schema> = {};
  for (const { table, column, shape } of await storedColumns()) {
    const at = `${table}.${column}`;
    if (shape.text) {
      sets.push(at);
    }
    if (shape.keep) {
      keeps[at] = jsonOf(shape.keep.schema);
    }
    shapes[at] = jsonOf(shape.schema);
  }
  return Object.fromEntries(
    Object.entries(shapes).sort(([a], [b]) => a.localeCompare(b))
  );
};

const same = (a: unknown, b: unknown): boolean => Bun.deepEquals(a, b, true);
const NEVER: Schema = { not: {} };
const TEXT_KEYS: Schema = { type: "string" };
/** A schema as an object: `true` admits everything, `false` nothing. */
const schemaOf = (value: unknown): Schema => {
  if (value === false) {
    return NEVER;
  }
  return isObject(value) ? value : {};
};
const isNever = (value: unknown): boolean =>
  value === false ||
  (isObject(value) &&
    isObject(value.not) &&
    Object.keys(value.not).length === 0);

/** Said of a value, never of what it admits. */
const ANNOTATIONS = new Set([
  "default",
  "description",
  "title",
  "readOnly",
  "examples",
  "deprecated",
]);
/** Each may only fall. */
const LOWER = [
  "minLength",
  "minItems",
  "minimum",
  "exclusiveMinimum",
  "minProperties",
];
/** Each may only rise. */
const UPPER = [
  "maxLength",
  "maxItems",
  "maximum",
  "exclusiveMaximum",
  "maxProperties",
];
/** Each may only stay or go. */
const EXACT = ["pattern", "format", "multipleOf"];
const JUDGED = new Set([
  "type",
  "enum",
  "const",
  "not",
  "anyOf",
  "oneOf",
  "properties",
  "required",
  "additionalProperties",
  "propertyNames",
  "items",
  "x-code",
  ...LOWER,
  ...UPPER,
  ...EXACT,
]);

const branchesOf = (schema: Schema): Schema[] | undefined => {
  for (const key of ["anyOf", "oneOf"]) {
    const list = schema[key];
    if (Array.isArray(list)) {
      return list.map(schemaOf);
    }
  }
  return undefined;
};
const propertiesOf = (schema: Schema): Schema =>
  isObject(schema.properties) ? schema.properties : {};
/** A branch by what tells it apart: its first const property, or its values or kinds. */
const shown = (schema: Schema): string => {
  const tag = Object.entries(propertiesOf(schema)).find(
    ([, value]) => isObject(value) && value.const !== undefined
  );
  if (tag) {
    return `{ ${tag[0]}: ${JSON.stringify((tag[1] as Schema).const)} }`;
  }
  const values = valuesOf(schema);
  return values ? quoted(values) : [...kindsOf(schema)].join(" or ");
};
/** Whether a oneOf's branches are told apart by one required property's const: then one branch reads a value, as anyOf. */
const tagged = (branches: Schema[]): boolean =>
  Object.keys(propertiesOf(branches[0] ?? {})).some((key) => {
    const tags = branches.map((branch) => {
      const property = propertiesOf(branch)[key];
      return isObject(property) &&
        Array.isArray(branch.required) &&
        branch.required.includes(key)
        ? JSON.stringify(property.const)
        : undefined;
    });
    return (
      tags.every((tag) => tag !== undefined) &&
      new Set(tags).size === tags.length
    );
  });

/** A shape that lists several values or several kinds, as the shapes each one alone makes. */
const membersOf = (was: Schema): Schema[] | undefined => {
  const values = valuesOf(was);
  if (values && values.length > 1) {
    const { enum: _all, ...rest } = was;
    return values.map((value) => ({ ...rest, const: value }));
  }
  if (Array.isArray(was.type) && was.type.length > 1) {
    return was.type.map((kind) => ({ ...was, type: kind }));
  }
  return undefined;
};

/**
 * A value `was` took against a union `now`: a row holds one value of one
 * kind, so each of `was`'s values and kinds needs one branch that takes it,
 * and anything else one branch that takes all of it.
 */
const unionNarrowings = (
  was: Schema,
  now: Schema,
  branches: Schema[],
  at: string
): string[] => {
  const said = `${at || "(the value)"}: `;
  if (Array.isArray(now.oneOf) && !tagged(branches)) {
    return [
      `${said}is now exactly one of several shapes no key tells apart, which this check does not judge`,
    ];
  }
  const members = membersOf(was);
  if (members) {
    return members.flatMap((member) => narrowings(member, now, at));
  }
  const tries = branches.map((branch) => narrowings(was, branch, at));
  if (tries.some((reasons) => reasons.length === 0)) {
    return [];
  }
  // The branch with `was`'s tag is the one its rows were meant for: say why it fails them.
  const meant = tries.find((_, i) => shown(branches[i] ?? {}) === shown(was));
  const closest = tries.toSorted((a, b) => a.length - b.length)[0] ?? [];
  return [`${said}no longer takes ${shown(was)}`, ...(meant ?? closest)];
};

const requiredOf = (schema: Schema): string[] =>
  Array.isArray(schema.required) ? schema.required.map(String) : [];
const strict = (at: string): string =>
  `${at || "(the value)"}: other keys are no longer read (a strict object)`;

/** An object's named keys: each one a row could hold is still read as wide. */
const keyNarrowings = (was: Schema, now: Schema, at: string): string[] => {
  const wasProperties = propertiesOf(was);
  const nowProperties = propertiesOf(now);
  const nowRest = now.additionalProperties;
  const wasRequired = new Set(requiredOf(was));
  return [
    ...requiredOf(now)
      .filter((key) => !wasRequired.has(key))
      .map((key) => `${at}.${key}: is now required`),
    ...Object.entries(wasProperties).flatMap(([key, schema]) => {
      if (key in nowProperties) {
        return narrowings(schema, nowProperties[key], `${at}.${key}`);
      }
      if (isNever(nowRest)) {
        return [`${at}.${key}: the key is no longer read (a strict object)`];
      }
      return nowRest === undefined
        ? []
        : narrowings(schema, nowRest, `${at}.${key}`);
    }),
  ];
};

/** An object's other keys and a record's keys and values: any a row held is still read as wide. */
const restNarrowings = (was: Schema, now: Schema, at: string): string[] => {
  const wasProperties = propertiesOf(was);
  const wasRest = was.additionalProperties;
  const nowRest = now.additionalProperties;
  const out: string[] = [];
  if (isNever(nowRest) && !isNever(wasRest)) {
    out.push(strict(at));
  }
  if (wasRest !== undefined && !isNever(wasRest)) {
    // Any other key a row holds had this shape: each key now named, and the rest, must read it.
    for (const [key, schema] of Object.entries(propertiesOf(now))) {
      if (!(key in wasProperties)) {
        out.push(...narrowings(wasRest, schema, `${at}.${key}`));
      }
    }
    if (nowRest !== undefined && !isNever(nowRest)) {
      out.push(...narrowings(wasRest, nowRest, `${at}{}`));
    }
  }
  if (now.propertyNames !== undefined) {
    out.push(
      ...narrowings(
        was.propertyNames ?? TEXT_KEYS,
        now.propertyNames,
        `${at}{key}`
      )
    );
  }
  return out;
};

/** An enum or const: every value `was` took is still taken. */
const valueNarrowings = (was: Schema, now: Schema, said: string): string[] => {
  const nowValues = valuesOf(now);
  if (!nowValues) {
    return [];
  }
  const wasValues = valuesOf(was);
  if (!wasValues) {
    return [`${said}now takes only ${quoted(nowValues)}`];
  }
  const removed = wasValues.filter(
    (value) => !nowValues.some((kept) => same(kept, value))
  );
  return removed.length > 0
    ? [`${said}no longer takes ${quoted(removed)}`]
    : [];
};

/** What `now` asks of a value beyond what `was` did, on its bounds, patterns and code. */
const keywordNarrowings = (
  was: Schema,
  now: Schema,
  said: string
): string[] => {
  const bound = (
    key: string,
    holds: (old: number, next: number) => boolean
  ) => {
    const [old, next] = [was[key], now[key]];
    return (
      typeof next === "number" && !(typeof old === "number" && holds(old, next))
    );
  };
  const added = marksOf(now).filter((mark) => !marksOf(was).includes(mark));
  return [
    ...LOWER.filter((key) => bound(key, (old, next) => old >= next)).map(
      (key) => `${said}\`${key}\` rose to ${now[key]}`
    ),
    ...UPPER.filter((key) => bound(key, (old, next) => old <= next)).map(
      (key) => `${said}\`${key}\` fell to ${now[key]}`
    ),
    ...EXACT.filter(
      (key) => now[key] !== undefined && !same(was[key], now[key])
    ).map(
      (key) => `${said}must now match \`${key}\` ${JSON.stringify(now[key])}`
    ),
    ...(added.length > 0
      ? [
          `${said}now passes a ${added.join(" and a ")} too, whose rule is code this check cannot read`,
        ]
      : []),
  ];
};

/**
 * Each way a value `was` accepted may fail `now`; none when `now` accepts
 * all of it. Whatever differs and no rule proves wider is said: nothing
 * passes by not being looked at. `at` is the path inside the column's
 * value: `.key`, `[]` an array's element, `{}` a record's value, `{key}` a
 * record's key.
 */
const narrowings = (
  wasValue: unknown,
  nowValue: unknown,
  at = ""
): string[] => {
  const was = schemaOf(wasValue);
  const now = schemaOf(nowValue);
  if (same(was, now) || isNever(was)) {
    return [];
  }
  const said = `${at || "(the value)"}: `;
  // Every branch a row could be is still read.
  const wasBranches = branchesOf(was);
  if (wasBranches) {
    return wasBranches.flatMap((branch) => narrowings(branch, now, at));
  }
  const nowBranches = branchesOf(now);
  if (nowBranches) {
    return unionNarrowings(was, now, nowBranches, at);
  }
  const out: string[] = [];
  for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (!(
      JUDGED.has(key) ||
      ANNOTATIONS.has(key) ||
      same(was[key], now[key])
    )) {
      out.push(
        `${said}its \`${key}\` changed, which this check does not judge`
      );
    }
  }
  if (isNever(now)) {
    return [...out, `${said}now takes no value`];
  }
  if (now.not !== undefined && !same(was.not, now.not)) {
    out.push(`${said}its \`not\` changed, which this check does not judge`);
  }
  const lost = extraKinds(kindsOf(was), kindsOf(now));
  if (lost.length > 0) {
    out.push(
      lost.includes("any")
        ? `${said}was any value, now only ${[...kindsOf(now)].join(" or ")}`
        : `${said}no longer takes ${lost.join(" or ")}`
    );
    return out;
  }
  out.push(
    ...valueNarrowings(was, now, said),
    ...keywordNarrowings(was, now, said),
    ...keyNarrowings(was, now, at),
    ...restNarrowings(was, now, at)
  );
  if (now.items !== undefined) {
    out.push(...narrowings(was.items ?? {}, now.items, `${at}[]`));
  }
  return out;
};

const journalTags = (text: string): string[] =>
  z
    .object({ entries: z.array(z.object({ tag: z.string() })) })
    .parse(JSON.parse(text))
    .entries.map((entry) => entry.tag);

const RenamesSchema = z.object({
  _meta: z
    .object({
      tables: z.record(z.string(), z.string()).optional(),
      columns: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
});
/** `"a"."b"` as `a.b`: drizzle-kit's rename keys. */
const unquote = (name: string): string => name.replaceAll('"', "");

/**
 * A base's key under the name it has now: every table and column rename the
 * migrations in `tags` made, in order, as each one's snapshot records it
 * (drizzle-kit's `_meta`). A tag with no snapshot renamed nothing.
 */
const renamed = (key: string, tags: readonly string[]): string => {
  let [table = "", column = ""] = key.split(".");
  for (const tag of tags) {
    // @limit external: format: a migration tag's four-digit number, NNNN_name (drizzle's journal)
    const snapshot = join(ROOT, SNAPSHOTS, `${tag.slice(0, 4)}_snapshot.json`);
    if (!existsSync(snapshot)) {
      continue;
    }
    const meta = RenamesSchema.parse(
      JSON.parse(readFileSync(snapshot, "utf8"))
    )._meta;
    for (const [from, to] of Object.entries(meta?.tables ?? {})) {
      if (unquote(from) === table) {
        table = unquote(to);
      }
    }
    for (const [from, to] of Object.entries(meta?.columns ?? {})) {
      if (unquote(from) === `${table}.${column}`) {
        const [toTable, toColumn] = unquote(to).split(".");
        table = toTable ?? table;
        column = toColumn ?? column;
      }
    }
  }
  return `${table}.${column}`;
};

const exists = (commit: string, path: string): boolean =>
  Bun.spawnSync(["git", "cat-file", "-e", `${commit}:${path}`], {
    cwd: ROOT,
    env: process.env,
  }).exitCode === 0;

const shapes = await columnShapes();
const record = `${JSON.stringify(shapes, null, 2)}\n`;
const recordPath = join(ROOT, RECORD);

if (!process.argv.includes("--check")) {
  writeFileSync(recordPath, record);
  console.log(`stored-compat: wrote ${RECORD}`);
  process.exit(0);
}

const problems: string[] = [];
const current = existsSync(recordPath) ? readFileSync(recordPath, "utf8") : "";
if (current !== record) {
  problems.push(
    `stored-compat: ${RECORD} is not what the stored columns make; run \`bun run stored-shapes\` in packages/hub`
  );
}

const tagsNow = journalTags(readFileSync(join(ROOT, JOURNAL), "utf8"));
for (const entry of REWRITES) {
  if (!(entry.column in shapes)) {
    problems.push(
      `stored-compat: REWRITES names ${entry.column}, which is no stored column (${SCRIPT})`
    );
  }
  if (!tagsNow.includes(entry.migration)) {
    problems.push(
      `stored-compat: REWRITES names the migration ${entry.migration} for ${entry.column}, which ${JOURNAL} does not hold (${SCRIPT})`
    );
  }
}

// A nightly this branch does not descend from is not compared: a shape it
// widened would read as one narrowed here. The branch is refused as behind.
const nightly = newestNightly(HUB);
const ancestry = nightliesAhead(HUB, [nightly]);
if (ancestry.unknown) {
  console.log(ancestry.unknown);
}
if (ancestry.behind) {
  problems.push(ancestry.behind);
}
// One compare per commit: the nightly can be the base itself.
const byCommit = new Map<string, string>();
for (const base of [
  { label: "the base", commit: baseRefOf(process.argv) },
  ...(ancestry.behind ? [] : [nightly]),
]) {
  const commit = git("rev-parse", `${base.commit}^{commit}`).trim();
  if (!byCommit.has(commit)) {
    byCommit.set(
      commit,
      base.label === "the base"
        ? `the base ${gitShort(HUB, commit)}`
        : base.label
    );
  }
}

const compared: string[] = [];
const unrecorded: string[] = [];
const rewritten: string[] = [];
const narrowed: string[] = [];
for (const [commit, label] of byCommit) {
  if (!exists(commit, RECORD)) {
    unrecorded.push(
      `${label} keeps no record of its stored columns (the record begins after it): nothing compared`
    );
    continue;
  }
  compared.push(label);
  const was = z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(git("show", `${commit}:${RECORD}`)));
  const tagsThen = new Set(journalTags(git("show", `${commit}:${JOURNAL}`)));
  const added = tagsNow.filter((tag) => !tagsThen.has(tag));
  const failed: string[] = [];
  for (const [key, shape] of Object.entries(was)) {
    const column = renamed(key, added);
    if (!(column in shapes)) {
      // Dropped, or no longer a stored column: no read parses it.
      continue;
    }
    const reasons = narrowings(shape, shapes[column]);
    if (reasons.length === 0) {
      continue;
    }
    const rewrite = REWRITES.find(
      (entry) => entry.column === column && added.includes(entry.migration)
    );
    if (rewrite) {
      rewritten.push(`${column} (${rewrite.migration})`);
      continue;
    }
    narrowed.push(column);
    failed.push(
      column === key ? column : `${column} (was ${key})`,
      ...reasons.map((reason) => `  ${reason}`)
    );
  }
  if (failed.length > 0) {
    problems.push(
      `stored-compat: rows a hub wrote before this change would no longer read. Against ${label}:`,
      ...failed.map((line) => `  ${line}`)
    );
  }
}

if (narrowed.length > 0) {
  problems.push(
    `The hub stops at boot on the first such row (StoredShapeError, packages/hub/src/stored-json.ts). Keep each shape as wide as it was, or add a migration that rewrites the rows (\`bun run db:generate --custom --name <name>\` in packages/hub makes an empty one for an UPDATE) and list it in REWRITES (${SCRIPT}): { column: "${narrowed[0]}", migration: "<its journal tag>", why: "<what it does to the rows>" }.`
  );
}

// The other way: what this build writes, read by each build a rollback goes to.
const TablesSchema = z.object({
  tables: z.record(
    z.string(),
    z.object({
      columns: z.record(
        z.string(),
        z.object({
          default: z.unknown().optional(),
          notNull: z.boolean(),
          primaryKey: z.boolean(),
        })
      ),
      compositePrimaryKeys: z.record(
        z.string(),
        z.object({ columns: z.array(z.string()) })
      ),
    })
  ),
});
const snapshotAt = (tags: readonly string[]): string =>
  // @limit external: format: a migration tag's four-digit number, NNNN_name (drizzle's journal)
  `${SNAPSHOTS}/${tags.at(-1)?.slice(0, 4)}_snapshot.json`;
const tablesNow = TablesSchema.parse(
  JSON.parse(readFileSync(join(ROOT, snapshotAt(tagsNow)), "utf8"))
).tables;

const readers = rollbackReaders(HUB);
const later = new Set(nightliesAhead(HUB, readers).ahead);
/** Columns some reader needs as they are kept, or loses: the rest of `keeps` and LOST are done with. */
const needed = new Set<string>();
const readBack: string[] = [];
for (const { commit, label } of readers.filter((one) => !later.has(one))) {
  readBack.push(label);
  const reads = z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(git("show", `${commit}:${RECORD}`)));
  const tagsThen = journalTags(git("show", `${commit}:${JOURNAL}`));
  const added = tagsNow.filter((tag) => !tagsThen.includes(tag));
  const failed: string[] = [];
  for (const [key, shape] of Object.entries(reads)) {
    const column = renamed(key, added);
    const written = shapes[column];
    if (!written) {
      continue;
    }
    if (narrowings(written, shape).length > 0) {
      needed.add(column);
    }
    const reasons = narrowings(keeps[column] ?? written, shape);
    if (reasons.length > 0 && !LOST.some((entry) => entry.column === column)) {
      failed.push(column, ...reasons.map((reason) => `  ${reason}`));
    }
  }
  const then = TablesSchema.parse(
    JSON.parse(git("show", `${commit}:${snapshotAt(tagsThen)}`))
  ).tables;
  for (const [table, { columns, compositePrimaryKeys }] of Object.entries(
    then
  )) {
    const keys = Object.values(compositePrimaryKeys).flatMap(
      (one) => one.columns
    );
    for (const [name, column] of Object.entries(columns)) {
      const isKey = column.primaryKey || keys.includes(name);
      if (
        tablesNow[table] &&
        !tablesNow[table].columns[name] &&
        (isKey || (column.notNull && column.default === undefined))
      ) {
        failed.push(
          `${table}.${name}: dropped, and it puts no row in without it (${isKey ? "it is part of the key" : "not null, with no default"})`
        );
      }
    }
  }
  if (failed.length > 0) {
    problems.push(
      `stored-compat: ${label} can't read what this build writes, so a rollback to it loses each such row an update's trial wrote:`,
      ...failed.map((line) => `  ${line}`),
      `Write the column with what it needs beside its value (packages/hub/src/db/rollback-keeps.ts), keep a dropped column one more release, or name the loss in LOST (${SCRIPT}).`
    );
  }
}
if (readBack.length > 0) {
  for (const column of Object.keys(keeps).filter((one) => !needed.has(one))) {
    problems.push(
      `stored-compat: ${readBack.join(" and ")} read${readBack.length === 1 ? "s" : ""} ${column} without what is kept for it: take its keep out of packages/hub/src/db/rollback-keeps.ts and schema.ts`
    );
  }
  for (const { column } of LOST.filter((one) => !needed.has(one.column))) {
    problems.push(
      `stored-compat: LOST names ${column}, whose every value ${readBack.join(" and ")} read${readBack.length === 1 ? "s" : ""}: remove it (${SCRIPT})`
    );
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}

const code = Object.entries(shapes)
  .filter(([, shape]) => JSON.stringify(shape).includes('"x-code"'))
  .map(([column]) => column);
console.log(
  [
    `stored-compat: ${Object.keys(shapes).length} stored columns${compared.length > 0 ? ` read every row ${compared.join(" and ")} could hold` : ""}`,
    `${sets.length} of them closed sets of text: ${sets.toSorted().join(", ")}`,
    ...unrecorded,
    readBack.length > 0
      ? `what they write is read after a rollback by ${readBack.join(" and ")}${LOST.length > 0 ? `, but for ${LOST.map((one) => one.column).join(", ")} (LOST)` : ""}`
      : "no build out yet takes a rolled-back update's rows, so nothing written here is held to one",
    ...(rewritten.length > 0
      ? [`${rewritten.length} narrowed and rewritten: ${rewritten.join(", ")}`]
      : []),
    ...(code.length > 0
      ? [
          `${code.length} pass a rule that is code, unread (migrations:check reads their rows): ${code.join(", ")}`,
        ]
      : []),
  ].join("; ")
);
