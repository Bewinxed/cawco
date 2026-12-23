/**
 * The wire a shipped app was built against, held to by every later hub on
 * the same WIRE_PROTOCOL.
 *
 * The hub ships nightly and the apps through TestFlight later, so a hub
 * newer than its app is the normal case. The app's Swift client is generated
 * from openapi.json; a change to it the old app cannot read cost 0.1.11 its
 * whole board (PreviewFrame's required `path`, dropped with preview ports
 * under the same protocol 6). This compares the wire a reader was built
 * against (an app's copy of openapi.json at its commit, `appWireAt`; the
 * hub's record at a hub's, a tab's or an agent's, `hubWireAt`) with the one
 * generated now, and names each place a shipped app would break. Direction
 * decides what breaks:
 *
 * - what the app receives (responses, frames other than its own): a property
 *   the hub no longer sends at all (optional ones too: a rename leaves the
 *   app's reader of the old name with nothing), one it requires that the hub
 *   may now leave out (made optional or nullable), a type that now admits a
 *   JSON kind it did not (a branch
 *   added to an undiscriminated union among them), a value added to an enum
 *   the app reads closed;
 * - what the app sends (request bodies and parameters, its own socket
 *   messages): a property the hub now requires that it did not, a type that
 *   no longer admits a kind it did, an enum value or union branch removed.
 *
 * A new kind on a discriminated union (a frame, a transcript block) is
 * additive: the app skips what it does not know by its discriminator. So is
 * a new optional property, a new value of an open enum, a new route.
 */

import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { gitShort } from "@cawco/core/git-short";
import ts from "typescript";
import { z } from "zod";

/**
 * The app's copies of the schema and its generator's config, from the
 * repository's root: what an app built at a commit decodes. They change only
 * when the app takes the hub's record (WIRE_RECORD) into its build.
 */
const APP_SCHEMA = "apps/apple/Packages/CawCoKit/Sources/CawCoAPI/openapi.json";
const GENERATOR_CONFIG =
  "apps/apple/Packages/CawCoKit/Sources/CawCoAPI/openapi-generator-config.yaml";
/**
 * The hub's own record of its wire, from the repository's root: what
 * `bun run openapi` writes and openapi:check holds to the code at every
 * commit, so the record at a commit is the wire a hub, a dashboard and an
 * agent built there speak.
 */
export const WIRE_RECORD = "packages/hub/wire/openapi.json";
const WIRE_RECORD_CONFIG = "packages/hub/wire/openapi-generator-config.yaml";
/**
 * The commit from which the app's copies stood as the app last took them
 * while the hub moved on ("apps/apple and apps/mac-helper stand as origin/main
 * has them"). Before it, openapi:check held the app's copy to the code at
 * every commit, so that copy is the record there.
 */
const APP_COPY_STOOD_STILL = "f28ef72f475e7d8a274928ba1004236e5a491439";
const STREAM = "packages/core/src/stream.ts";
const WIRE_PROTOCOL_LINE = /export const WIRE_PROTOCOL = (\d+);/u;

/** The JSDoc tag that marks a core type as one of the dashboard socket's frames. */
const FRAME_TAG = "socketFrame";
/** What a frame's tag says of it: which way it travels. */
const DIRECTIONS = new Set(["fromHub", "toHub"]);
const CORE_SOURCE = "packages/core/src";
const REPO = resolve(import.meta.dir, "../../..");

/** The dashboard socket's frames, as core's sources mark them. */
export interface SocketFrames {
  /** Each frame's declaring file, by its name. */
  declaredIn: Map<string, string>;
  /** The files that declare them, for a program to read. */
  files: string[];
  /** Every frame type's name. */
  frames: string[];
  /** The frames a client sends the hub; the app receives the rest. */
  sent: Set<string>;
}

/**
 * Each type a core file marks as a frame: its name and which way it travels.
 * The tag goes on a top-level interface or type alias; one anywhere else, or
 * the name spelled in another case, fails here naming the file and line.
 */
const framesIn = (
  file: string,
  text: string
): { direction: string; name: string }[] => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const marked: { direction: string; name: string }[] = [];
  const misplaced: string[] = [];
  // A tag the checker reads on a declaration and on its parts is the outer one's.
  const seen = new Set<ts.JSDocTag>();
  const visit = (node: ts.Node): void => {
    for (const tag of ts.getJSDocTags(node)) {
      const said = tag.tagName.text;
      if (seen.has(tag) || said.toLowerCase() !== FRAME_TAG.toLowerCase()) {
        continue;
      }
      seen.add(tag);
      const { line } = source.getLineAndCharacterOfPosition(tag.getStart());
      const at = `${file}:${line + 1}`;
      if (said !== FRAME_TAG) {
        misplaced.push(`${at}: @${said} is not @${FRAME_TAG}`);
      } else if (
        node.parent === source &&
        (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
      ) {
        marked.push({
          name: node.name.text,
          direction: ts.getTextOfJSDocComment(tag.comment)?.trim() ?? "",
        });
      } else {
        misplaced.push(
          `${at}: @${FRAME_TAG} is on \`${node.getText(source).split("\n")[0]}\`; it marks a top-level interface or type alias`
        );
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (misplaced.length) {
    throw new Error(misplaced.join("\n"));
  }
  return marked;
};

/**
 * The dashboard socket's frames: every type in core's sources whose
 * declaration carries `@socketFrame fromHub` (the Ledger Protocol's server
 * messages, the transcript a session's stream carries, the envelope's
 * payloads, the fleet types a machine reports) or `@socketFrame toHub` (what
 * a client sends: the Ledger Protocol's client messages and the verbs'
 * payloads). The fleet types they carry come along as components.
 */
export const socketFrames = (repo = REPO): SocketFrames => {
  const root = join(repo, CORE_SOURCE);
  const declaredIn = new Map<string, string>();
  const sent = new Set<string>();
  const sources = new Bun.Glob("**/*.ts").scanSync({ cwd: root });
  for (const path of [...sources].sort()) {
    const file = join(root, path);
    const text = readFileSync(file, "utf8");
    for (const { name, direction } of framesIn(relative(repo, file), text)) {
      if (!DIRECTIONS.has(direction)) {
        throw new Error(
          `${relative(repo, file)}: ${name}'s @${FRAME_TAG} says ${JSON.stringify(direction)}; it says fromHub or toHub`
        );
      }
      const before = declaredIn.get(name);
      if (before) {
        throw new Error(
          `${name} is marked @${FRAME_TAG} in ${relative(repo, before)} and ${relative(repo, file)}: a frame's name names one type`
        );
      }
      declaredIn.set(name, file);
      if (direction === "toHub") {
        sent.add(name);
      }
    }
  }
  return {
    declaredIn,
    files: [...new Set(declaredIn.values())],
    frames: [...declaredIn.keys()].sort(),
    sent,
  };
};

/**
 * A field the hub still sends only so shipped readers can read it: in every
 * object schema that declares `beside`, the property `property`. Each is
 * time-boxed: openapi.ts takes it out of the document and compares again,
 * and refuses the bridge once no shipped reader breaks without it.
 *
 * With `holds`, the bridge stands in for a new kind of `beside`'s union
 * that a shipped app reads closed: the document declares the kind, so apps
 * built from then on read it, but the hub sends it as `property` beside an
 * empty `beside` instead. Shipped readers are held to what the hub sends
 * (the union without that kind, {@link asSent}), and the bridge is refused
 * once sending the kind in `beside` would break none of them: then the
 * kind goes out where it belongs and `property` goes.
 */
export interface SentBridge {
  beside: string;
  /** The tag (its `kind`) of `beside`'s union the hub holds back, sending `property` in its place. */
  holds?: string;
  property: string;
  /** What it is for and when it goes. */
  until: string;
}

/**
 * A field the hub never sends, declared only because a shipped app declares
 * it: component `in`'s optional `property`. The wire check flags any
 * property a shipped app declares that the document drops, read or not, so
 * the declaration stays while one does; openapi.ts refuses the entry once
 * no served TestFlight build declares it, and then the field goes with it.
 */
export interface DeclaredBridge {
  declaredOnly: true;
  /** The component that declares it. */
  in: string;
  property: string;
  /** What it is for and when it goes. */
  until: string;
}

export type Bridge = SentBridge | DeclaredBridge;

/** Whether `document`'s component `bridge.in` declares `bridge.property`. */
export const declares = (
  document: unknown,
  bridge: DeclaredBridge
): boolean => {
  const components = isObject(document) ? document.components : undefined;
  const schemas = isObject(components) ? components.schemas : undefined;
  const schema = isObject(schemas) ? schemas[bridge.in] : undefined;
  return (
    isObject(schema) &&
    isObject(schema.properties) &&
    bridge.property in schema.properties
  );
};

/** Every bridge the wire keeps for shipped readers: none, since TestFlight ios 20261018 expired (2026-10-26). */
export const BRIDGES: Bridge[] = [];

/**
 * Whether `branch` is the union member tagged `tag` (its `kind` the one
 * value `tag`), inline or a component `schemas` names.
 */
const taggedAs = (
  branch: unknown,
  tag: string,
  schemas: Record<string, unknown>
): boolean => {
  const named =
    isObject(branch) && typeof branch.$ref === "string"
      ? schemas[branch.$ref.slice(COMPONENT.length)]
      : branch;
  if (!(isObject(named) && isObject(named.properties))) {
    return false;
  }
  const { kind } = named.properties;
  return (
    isObject(kind) &&
    Array.isArray(kind.enum) &&
    kind.enum.length === 1 &&
    kind.enum[0] === tag
  );
};

/**
 * The document as the hub sends it while `bridge` holds a kind back: in
 * every object schema that declares both `beside` and `property`, the
 * member of `beside`'s union tagged `holds` gone. The document unchanged for
 * a bridge that holds nothing.
 */
export const asSent = (document: unknown, bridge: SentBridge): unknown => {
  const { holds } = bridge;
  if (holds === undefined || !isObject(document)) {
    return document;
  }
  const components = isObject(document.components)
    ? document.components.schemas
    : undefined;
  const schemas = isObject(components) ? components : {};
  const sent = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(sent);
    }
    if (!isObject(value)) {
      return value;
    }
    const out: Schema = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = sent(item);
    }
    const { properties } = out;
    if (!(
      isObject(properties) &&
      bridge.property in properties &&
      isObject(properties[bridge.beside])
    )) {
      return out;
    }
    const beside = { ...(properties[bridge.beside] as Schema) };
    for (const union of ["anyOf", "oneOf"]) {
      const members = beside[union];
      if (Array.isArray(members)) {
        beside[union] = members.filter(
          (member) => !taggedAs(member, holds, schemas)
        );
      }
    }
    out.properties = { ...properties, [bridge.beside]: beside };
    return out;
  };
  return sent(document);
};

/** The document as it would be without `bridge`: the property gone from every schema that has both. */
export const withoutBridge = (
  document: unknown,
  bridge: SentBridge
): unknown => {
  if (Array.isArray(document)) {
    return document.map((item) => withoutBridge(item, bridge));
  }
  if (!isObject(document)) {
    return document;
  }
  const out: Schema = {};
  for (const [key, value] of Object.entries(document)) {
    out[key] = withoutBridge(value, bridge);
  }
  const { properties } = out;
  if (
    isObject(properties) &&
    bridge.beside in properties &&
    bridge.property in properties
  ) {
    const { [bridge.property]: _gone, ...kept } = properties;
    out.properties = kept;
    if (Array.isArray(out.required)) {
      out.required = out.required.filter((name) => name !== bridge.property);
    }
  }
  return out;
};

/** One reader's wire: the schema it was built against and the enums it reads open. */
export interface Wire {
  openBefore: Set<string>;
  schema: Record<string, unknown>;
}

const gitRun = (args: string[]) =>
  Bun.spawnSync(["git", ...args], {
    env: process.env,
    cwd: REPO,
    stderr: "pipe",
  });
/** git in this repository: its output, or a throw naming the command and git's words. */
export const git = (...args: string[]): string => {
  const run = gitRun(args);
  if (run.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")}: ${run.stderr.toString().trim()}`);
  }
  return run.stdout.toString();
};
const wireFrom = (commit: string, schema: string, config: string): Wire => ({
  schema: z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(git("show", `${commit}:${schema}`))),
  openBefore: openEnumNames(git("show", `${commit}:${config}`)),
});

/** What an app built at `commit` decodes: the app's own copies there. */
export const appWireAt = (commit: string): Wire =>
  wireFrom(commit, APP_SCHEMA, GENERATOR_CONFIG);

/**
 * The wire a hub, a dashboard tab and an agent built at `commit` speak: the
 * hub's record there. A commit made before the hub kept one reads the app's
 * copy, which openapi:check held to the code until APP_COPY_STOOD_STILL.
 * From that commit until the record began, the hub's wire was recorded
 * nowhere; a commit there that any reader is built from (main's tip since
 * then) sits where openapi:check refused every change to what the wire is
 * made from, and the commit that began the record changed none of it, so its
 * wire is the one that commit records.
 */
export const hubWireAt = (commit: string): Wire => {
  if (gitRun(["cat-file", "-e", `${commit}:${WIRE_RECORD}`]).exitCode === 0) {
    return wireFrom(commit, WIRE_RECORD, WIRE_RECORD_CONFIG);
  }
  const after = gitRun([
    "merge-base",
    "--is-ancestor",
    APP_COPY_STOOD_STILL,
    commit,
  ]);
  if (after.exitCode === 1) {
    return wireFrom(commit, APP_SCHEMA, GENERATOR_CONFIG);
  }
  if (after.exitCode !== 0) {
    throw new Error(
      `git merge-base --is-ancestor ${APP_COPY_STOOD_STILL} ${commit}: ${after.stderr.toString().trim()}`
    );
  }
  const began = git(
    "log",
    "--diff-filter=A",
    "--format=%H",
    "HEAD",
    "--",
    WIRE_RECORD
  )
    .trim()
    .split("\n")
    .at(-1);
  if (!began) {
    throw new Error(
      `${gitShort(REPO, commit)} was made after the app's copy stood still and before the hub recorded its wire, which it reads from the commit that began ${WIRE_RECORD}; no commit in HEAD's history adds it yet: commit it first.`
    );
  }
  return wireFrom(began, WIRE_RECORD, WIRE_RECORD_CONFIG);
};

/** The WIRE_PROTOCOL a commit's core declares, read through `show` (a path from the root). */
export const wireProtocolAt = (show: (path: string) => string): number =>
  Number(WIRE_PROTOCOL_LINE.exec(show(STREAM))?.[1]);

type Schema = Record<string, unknown>;
type Content = Record<string, { schema?: Schema }>;
interface Document {
  components?: { schemas?: Record<string, Schema> };
  paths?: Record<string, Record<string, Operation> | undefined>;
}
interface Operation {
  parameters?: Parameter[];
  requestBody?: { content?: Content };
  responses?: Record<string, { content?: Content }>;
}
interface Parameter {
  in: string;
  name: string;
  required?: boolean;
  schema?: Schema;
}

type Direction = "receives" | "sends";

export interface WireRoots {
  /** The socket's frame types by name ({@link socketFrames}). */
  frames: string[];
  /** Enums the base's app reads open (the base's generator typeOverrides). */
  openBefore: Set<string>;
  /** The frames a client sends the hub ({@link socketFrames}). */
  sent: Set<string>;
}

/** A schema with its refs followed, and the component it was reached by. */
interface Side {
  name?: string;
  schema: Schema;
}

/** Where a compare stands: its label, the root it came from, its direction. */
interface Place {
  at: string;
  direction: Direction;
  root: string;
}

const COMPONENT = "#/components/schemas/";
const UNIONS = ["oneOf", "anyOf"] as const;
const OPEN_ENUM = /^ {4}([A-Za-z0-9_]+): OpenEnums\./gmu;

export const isObject = (value: unknown): value is Schema =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const refOf = (schema: Schema): string | undefined =>
  typeof schema.$ref === "string" ? schema.$ref : undefined;

const resolveIn = (
  schema: Schema,
  schemas: Record<string, Schema>
): Side | undefined => {
  let current = schema;
  let name: string | undefined;
  const followed = new Set<string>();
  for (;;) {
    const ref = refOf(current);
    if (ref === undefined) {
      return { schema: current, name };
    }
    if (!ref.startsWith(COMPONENT)) {
      return undefined;
    }
    name = ref.slice(COMPONENT.length);
    const target = schemas[name];
    if (!isObject(target) || followed.has(name)) {
      return undefined;
    }
    followed.add(name);
    current = target;
  }
};

const valueKind = (value: unknown): string => {
  if (value === null) {
    return "null";
  }
  return typeof value;
};

export const valuesOf = (schema: Schema): unknown[] | undefined => {
  if (Array.isArray(schema.enum)) {
    return schema.enum;
  }
  return schema.const === undefined ? undefined : [schema.const];
};

/** The JSON kinds a schema admits ("any" when it names none). */
export const kindsOf = (schema: Schema): Set<string> => {
  const { type } = schema;
  if (Array.isArray(type)) {
    return new Set(type.map(String));
  }
  if (type !== undefined) {
    return new Set([String(type)]);
  }
  if (
    isObject(schema.properties) ||
    schema.additionalProperties !== undefined
  ) {
    return new Set(["object"]);
  }
  if (schema.items !== undefined || schema.prefixItems !== undefined) {
    return new Set(["array"]);
  }
  const values = valuesOf(schema);
  return new Set(values ? values.map(valueKind) : ["any"]);
};

/** Kinds in `wider` that `narrower` does not admit (an integer is a number). */
export const extraKinds = (
  wider: Set<string>,
  narrower: Set<string>
): string[] => {
  if (narrower.has("any")) {
    return [];
  }
  return [...wider].filter(
    (kind) =>
      !(narrower.has(kind) || (kind === "integer" && narrower.has("number")))
  );
};

const branchesOf = (schema: Schema): Schema[] | undefined => {
  for (const key of UNIONS) {
    const list = schema[key];
    if (Array.isArray(list)) {
      return list.filter(isObject);
    }
  }
  return undefined;
};

/** A discriminated union's branches by their tag's value. */
const taggedIn = (
  schema: Schema,
  schemas: Record<string, Schema>
): Map<string, Schema> | undefined => {
  const { discriminator } = schema;
  const list = branchesOf(schema);
  if (
    !(isObject(discriminator) && list) ||
    typeof discriminator.propertyName !== "string"
  ) {
    return undefined;
  }
  const tag = discriminator.propertyName;
  const out = new Map<string, Schema>();
  for (const branch of list) {
    const resolved = resolveIn(branch, schemas)?.schema;
    const property = isObject(resolved?.properties)
      ? resolved.properties[tag]
      : undefined;
    if (!isObject(property)) {
      continue;
    }
    const tagSchema = resolveIn(property, schemas)?.schema ?? property;
    for (const value of valuesOf(tagSchema) ?? []) {
      out.set(String(value), branch);
    }
  }
  return out;
};

export const quoted = (values: unknown[]): string =>
  values.map((value) => JSON.stringify(value)).join(", ");

const contentSchema = (content: Content | undefined): Schema | undefined =>
  content?.["application/json"]?.schema;

/** A set that takes back what was added since a mark, so a trial costs what it adds and no copy. */
class Journal {
  readonly entries = new Set<string>();
  private readonly added: string[] = [];

  add(entry: string): void {
    if (!this.entries.has(entry)) {
      this.entries.add(entry);
      this.added.push(entry);
    }
  }

  get size(): number {
    return this.added.length;
  }

  /** Back to the `size` it had. */
  rewind(size: number): void {
    for (const entry of this.added.splice(size)) {
      this.entries.delete(entry);
    }
  }
}

class Comparer {
  readonly breaks = new Journal();
  private readonly compared = new Journal();
  /** How many breaks stood when the innermost dry run began ({@link fits}). */
  private trialFrom: number | undefined;
  private readonly base: Record<string, Schema>;
  private readonly next: Record<string, Schema>;
  private readonly openBefore: Set<string>;

  constructor(base: Document, next: Document, openBefore: Set<string>) {
    this.base = base.components?.schemas ?? {};
    this.next = next.components?.schemas ?? {};
    this.openBefore = openBefore;
  }

  say(at: string, root: string, what: string): void {
    this.breaks.add(`${at}: ${what} (reached from ${root})`);
  }

  /** The base's schema `was` against the one generated now. */
  compare(was: Schema, now: Schema, place: Place): void {
    // A dry run asks whether there is a break: the first one answers it.
    if (this.trialFrom !== undefined && this.breaks.size > this.trialFrom) {
      return;
    }
    const before = resolveIn(was, this.base);
    const after = resolveIn(now, this.next);
    if (!(before && after) || this.seen(before, after, place.direction)) {
      return;
    }
    // A named component is said by its own name from here on.
    const here: Place = { ...place, at: after.name ?? place.at };
    if (branchesOf(before.schema) || branchesOf(after.schema)) {
      this.compareUnion(before.schema, after.schema, here);
      return;
    }
    this.compareKinds(before.schema, after.schema, here);
    this.compareValues(before, after, here);
    this.compareProperties(before.schema, after.schema, here);
    this.compareChildren(before.schema, after.schema, here);
  }

  /** A pair of components compares once per direction. */
  private seen(before: Side, after: Side, direction: Direction): boolean {
    if (!(before.name && after.name)) {
      return false;
    }
    const key = `${before.name}|${after.name}|${direction}`;
    if (this.compared.entries.has(key)) {
      return true;
    }
    this.compared.add(key);
    return false;
  }

  /** A dry run: whether the pair compares without a break. */
  private fits(was: Schema, now: Schema, direction: Direction): boolean {
    const breaks = this.breaks.size;
    const compared = this.compared.size;
    const outer = this.trialFrom;
    this.trialFrom = breaks;
    this.compare(was, now, { at: "", root: "", direction });
    const clean = this.breaks.size === breaks;
    this.trialFrom = outer;
    this.breaks.rewind(breaks);
    this.compared.rewind(compared);
    return clean;
  }

  private compareUnion(before: Schema, after: Schema, place: Place): void {
    const wasTags = taggedIn(before, this.base);
    const nowTags = taggedIn(after, this.next);
    if (wasTags && nowTags) {
      this.compareTagged(wasTags, nowTags, place);
      return;
    }
    this.compareBranches(
      branchesOf(before) ?? [before],
      branchesOf(after) ?? [after],
      place
    );
  }

  /** Branch to branch by tag: a new tag is additive, a lost one breaks what the app sends. */
  private compareTagged(
    wasTags: Map<string, Schema>,
    nowTags: Map<string, Schema>,
    place: Place
  ): void {
    for (const [tag, branch] of wasTags) {
      const match = nowTags.get(tag);
      if (match) {
        this.compare(branch, match, place);
      } else if (place.direction === "sends") {
        this.say(
          place.at,
          place.root,
          `the hub no longer takes its "${tag}" kind`
        );
      }
    }
  }

  /** Every branch the writer may now send finds one the reader reads. */
  private compareBranches(from: Schema[], to: Schema[], place: Place): void {
    const receives = place.direction === "receives";
    const writer = receives ? to : from;
    const reader = receives ? from : to;
    // The base's schema goes first in every compare, whichever side reads.
    const pair = (branch: Schema, other: Schema): [Schema, Schema] =>
      receives ? [other, branch] : [branch, other];
    for (const branch of writer) {
      const ref = refOf(branch);
      const match =
        (ref ? reader.find((other) => refOf(other) === ref) : undefined) ??
        reader.find((other) =>
          this.fits(...pair(branch, other), place.direction)
        );
      if (match) {
        this.compare(...pair(branch, match), place);
        continue;
      }
      const shown = ref
        ? ref.slice(COMPONENT.length)
        : [...kindsOf(branch)].join("|");
      this.say(
        place.at,
        place.root,
        receives
          ? `may now be ${shown}, which the shipped app does not read`
          : `no longer takes ${shown}, which the shipped app sends`
      );
    }
  }

  /** The reader admits every kind the writer may send. */
  private compareKinds(before: Schema, after: Schema, place: Place): void {
    const receives = place.direction === "receives";
    const extra = receives
      ? extraKinds(kindsOf(after), kindsOf(before))
      : extraKinds(kindsOf(before), kindsOf(after));
    if (extra.length === 0) {
      return;
    }
    const kinds = extra.join(" or ");
    this.say(
      place.at,
      place.root,
      receives
        ? `may now be ${kinds}, which the shipped app does not read`
        : `no longer takes ${kinds}, which the shipped app sends`
    );
  }

  /** Enum values: an open one (the base's typeOverrides) reads any value. */
  private compareValues(before: Side, after: Side, place: Place): void {
    const was = valuesOf(before.schema);
    const now = valuesOf(after.schema);
    if (place.direction === "receives") {
      const open =
        before.name !== undefined && this.openBefore.has(before.name);
      if (!was || open) {
        return;
      }
      const added = (now ?? []).filter((value) => !was.includes(value));
      if (!now) {
        this.say(
          place.at,
          place.root,
          "is no longer limited to the values the shipped app reads closed"
        );
      } else if (added.length) {
        this.say(
          place.at,
          place.root,
          `may now be ${quoted(added)}, a value the shipped app reads closed`
        );
      }
      return;
    }
    if (!now) {
      return;
    }
    const removed = (was ?? []).filter((value) => !now.includes(value));
    if (!was) {
      this.say(
        place.at,
        place.root,
        "now takes only some values of what the shipped app sends"
      );
    } else if (removed.length) {
      this.say(
        place.at,
        place.root,
        `no longer takes ${quoted(removed)}, which the shipped app sends`
      );
    }
  }

  private compareProperties(before: Schema, after: Schema, place: Place): void {
    const was = isObject(before.properties) ? before.properties : undefined;
    const now = isObject(after.properties) ? after.properties : undefined;
    if (!(was || now)) {
      return;
    }
    const wasRequired = new Set(
      (before.required as string[] | undefined) ?? []
    );
    const nowRequired = new Set((after.required as string[] | undefined) ?? []);
    if (place.direction === "receives") {
      this.lostRequired(wasRequired, nowRequired, now, place);
      this.lostOptional(was, wasRequired, now, place);
    } else {
      for (const property of nowRequired) {
        if (!wasRequired.has(property)) {
          this.say(
            `${place.at}.${property}`,
            place.root,
            "the hub now requires it, and the shipped app may not send it"
          );
        }
      }
    }
    for (const [property, schema] of Object.entries(was ?? {})) {
      const match = now?.[property];
      if (isObject(schema) && isObject(match)) {
        this.compare(schema, match, {
          ...place,
          at: `${place.at}.${property}`,
        });
      }
    }
  }

  /**
   * What the app may read and the hub no longer sends at all: a rename
   * (`host` to `origin` on PreviewFrame, 8c9b79c37) decodes, as an optional
   * field, but the app's code that reads it is left with nothing. 0.1.11
   * read a host-mode preview's address from `host`, and stopped opening previews.
   */
  private lostOptional(
    was: Schema | undefined,
    wasRequired: Set<string>,
    now: Schema | undefined,
    place: Place
  ): void {
    for (const property of Object.keys(was ?? {})) {
      if (!(wasRequired.has(property) || (now && property in now))) {
        this.say(
          `${place.at}.${property}`,
          place.root,
          "the shipped app may read it, and the hub no longer sends it"
        );
      }
    }
  }

  /** What the app requires and the hub may now leave out. */
  private lostRequired(
    wasRequired: Set<string>,
    nowRequired: Set<string>,
    now: Schema | undefined,
    place: Place
  ): void {
    for (const property of wasRequired) {
      const at = `${place.at}.${property}`;
      if (!(now && property in now)) {
        this.say(
          at,
          place.root,
          "the shipped app requires it, and the hub no longer sends it"
        );
      } else if (!nowRequired.has(property)) {
        this.say(
          at,
          place.root,
          "the shipped app requires it, and the hub may now leave it out"
        );
      }
    }
  }

  /** Maps, arrays and tuples, element to element. */
  private compareChildren(before: Schema, after: Schema, place: Place): void {
    const element = { ...place, at: `${place.at}[*]` };
    if (
      isObject(before.additionalProperties) &&
      isObject(after.additionalProperties)
    ) {
      this.compare(
        before.additionalProperties,
        after.additionalProperties,
        element
      );
    }
    if (isObject(before.items) && isObject(after.items)) {
      this.compare(before.items, after.items, element);
    }
    if (!(
      Array.isArray(before.prefixItems) && Array.isArray(after.prefixItems)
    )) {
      return;
    }
    const later = after.prefixItems as unknown[];
    before.prefixItems.forEach((item, index) => {
      const match = later[index];
      if (isObject(item) && isObject(match)) {
        this.compare(item, match, { ...place, at: `${place.at}[${index}]` });
      }
    });
  }

  /** The socket's frames, each in its direction. */
  frames(roots: WireRoots): void {
    for (const name of roots.frames) {
      const direction: Direction = roots.sent.has(name) ? "sends" : "receives";
      const was = this.base[name];
      if (isObject(was) && isObject(this.next[name])) {
        const ref = { $ref: `${COMPONENT}${name}` };
        this.compare(ref, ref, { at: name, root: name, direction });
      } else if (isObject(was) && direction === "sends") {
        this.say(
          name,
          name,
          "the hub no longer takes it, and the shipped app sends it"
        );
      }
    }
  }

  /** One route both documents have: its answers, and what the app sends it. */
  route(route: string, was: Operation, now: Operation): void {
    for (const [status, response] of Object.entries(was.responses ?? {})) {
      const before = contentSchema(response.content);
      const after = contentSchema(now.responses?.[status]?.content);
      if (before && after) {
        this.compare(before, after, {
          at: `${route} ${status}`,
          root: route,
          direction: "receives",
        });
      }
    }
    const before = contentSchema(was.requestBody?.content);
    const after = contentSchema(now.requestBody?.content);
    if (before && after) {
      this.compare(before, after, {
        at: `${route} body`,
        root: route,
        direction: "sends",
      });
    }
    for (const parameter of now.parameters ?? []) {
      const old = was.parameters?.find(
        (p) => p.name === parameter.name && p.in === parameter.in
      );
      const at = `${route} ${parameter.in} ${parameter.name}`;
      if (parameter.required && !old?.required) {
        this.say(
          at,
          route,
          "the hub now requires it, and the shipped app may not send it"
        );
      } else if (old?.schema && parameter.schema) {
        this.compare(old.schema, parameter.schema, {
          at,
          root: route,
          direction: "sends",
        });
      }
    }
  }
}

/** Every place the base's app would break on the wire generated now. */
export const wireBreaks = (
  baseDocument: object,
  nextDocument: object,
  roots: WireRoots
): string[] => {
  // Both are openapi.json as openapi.ts writes it; only these parts are read.
  const base = baseDocument as Document;
  const next = nextDocument as Document;
  const comparer = new Comparer(base, next, roots.openBefore);
  comparer.frames(roots);
  for (const [path, item] of Object.entries(base.paths ?? {})) {
    for (const [method, operation] of Object.entries(item ?? {})) {
      const match = next.paths?.[path]?.[method];
      if (match) {
        comparer.route(`${method.toUpperCase()} ${path}`, operation, match);
      }
    }
  }
  return [...comparer.breaks.entries].sort();
};

/** The typeOverrides names in an openapi-generator-config.yaml: the enums its app reads open. */
const openEnumNames = (config: string): Set<string> =>
  new Set([...config.matchAll(OPEN_ENUM)].map((match) => match[1] as string));

/**
 * An app built at one commit against a hub built at another: the app's copy
 * at its commit against the hub's record at its own (hubWireAt), the breaks,
 * and whether WIRE_PROTOCOL allows them (the hub's is above the app's, so the
 * hub speaks the app's older wire to it).
 */
const commitBreaks = (
  app: string,
  hub: string
): { allowed: boolean; breaks: string[]; app: number; hub: number } => {
  const appProtocol = wireProtocolAt((path) => git("show", `${app}:${path}`));
  const hubProtocol = wireProtocolAt((path) => git("show", `${hub}:${path}`));
  const socket = socketFrames();
  const reader = appWireAt(app);
  const breaks = wireBreaks(reader.schema, hubWireAt(hub).schema, {
    frames: socket.frames,
    sent: socket.sent,
    openBefore: reader.openBefore,
  });
  return {
    breaks,
    allowed: hubProtocol > appProtocol,
    app: appProtocol,
    hub: hubProtocol,
  };
};

// `bun wire-compat.ts --app <commit> --hub <commit>`: whether the app built at
// one reads the hub built at the other (testflight.sh, before an upload).
if (import.meta.main) {
  const flag = (name: string): string => {
    const at = process.argv.indexOf(name);
    const value = at >= 0 ? process.argv[at + 1] : undefined;
    if (!value) {
      throw new Error("Usage: wire-compat.ts --app <commit> --hub <commit>");
    }
    return value;
  };
  const app = flag("--app");
  const hub = flag("--hub");
  const result = commitBreaks(app, hub);
  const what = `the app at ${gitShort(REPO, app)} (WIRE_PROTOCOL ${result.app}) against the hub at ${gitShort(REPO, hub)} (WIRE_PROTOCOL ${result.hub})`;
  if (result.breaks.length && !result.allowed) {
    console.error(
      `The wire breaks ${what}, at ${result.breaks.length} place${result.breaks.length === 1 ? "" : "s"}:\n${result.breaks.map((line) => `  ${line}`).join("\n")}`
    );
    process.exit(1);
  }
  console.log(
    result.breaks.length
      ? `WIRE_PROTOCOL allows ${result.breaks.length} break${result.breaks.length === 1 ? "" : "s"}: ${what}`
      : `The wire holds: ${what}`
  );
}
