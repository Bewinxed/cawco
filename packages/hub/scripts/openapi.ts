/**
 * `bun run openapi`: the hub's record of its wire (wire-compat.ts
 * WIRE_RECORD), the OpenAPI document the native apps' Swift client is
 * generated from (apple/swift-openapi-generator), with its open enums and the
 * generator's config, written to packages/hub/wire/. The app takes these into
 * its build (apps/apple/Packages/CawCoKit/Sources/CawCoAPI/) when its own
 * work does; `--check` holds the record to the code at every commit, so a
 * later check reads any commit's wire from it.
 *
 * Every part of it comes from the hub's and core's own code:
 * - paths, parameters and request bodies: the routes' runtime schemas, read by
 *   `@elysia/openapi` off a hub built here on a scratch database. A route the
 *   dashboard does not call carries `detail: { hide: true }` and is left out.
 * - responses, per status code: the TypeScript checker's type for each route
 *   in the hub's `~Routes`, the route map Elysia builds from every handler's
 *   return. `@elysia/openapi`'s own `fromTypes` reads emitted declarations,
 *   where Elysia 2 keeps only the last route's response, so the checker is
 *   asked directly.
 * - the dashboard socket's frames: core's types marked `@socketFrame`
 *   (wire-compat.ts `socketFrames`).
 *
 * Responses and frames go through one typescript-json-schema generator, so a
 * type both use (an `InstanceRow`, a `NeutralMessage`) is one component.
 *
 * Before anything is written, the wire is held to what is in people's hands:
 * the apps and dashboard tabs (wire-compat.ts), and every published
 * nightly's agent, whose hub calls (agent-calls.ts) must each still find a
 * route here, hidden routes included, and still read what it answers.
 *
 * Run by hand; the live hub never generates any of this.
 *
 * Both package scripts set `BUN_JSC_heapGrowthMaxIncrease=0.5`. Bun's engine
 * lets a heap under 16 GiB grow to three times what its last collection kept
 * (its default is 2, on top of the 1 it keeps), so the 1.6 GiB of program and
 * types this holds took 4.5 GiB of the machine; at half again they take 3.3,
 * in the same time. `--smol` leaves that growth as it is.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, parse, relative, resolve } from "node:path";
import { gitShort } from "@cawco/core/git-short";
// The schema generator owns its compiler dependency and exports it. A Program
// built by the repository's newer TypeScript has different TypeFlags and
// cannot be handed to a generator interpreting them with its own TypeScript
// version, so the program is built with the generator's `ts`.
import {
  getDefaultArgs,
  JsonSchemaGenerator,
  ts,
} from "typescript-json-schema";
import { z } from "zod";
import {
  AGENT_SOURCE,
  agentCalls,
  agentSourceAt,
  type HubRoute,
  routesFor,
} from "./agent-calls";
import {
  declarationOf,
  hubReferences,
  makeDeclarations,
} from "./hub-declarations";
import { hubInProcess } from "./hub-in-process";
import { baseRefOf } from "./openapi-inputs";
import { inOneOrder, unionsOrderDecides } from "./openapi-order";
import { untypedAnswers } from "./route-answers";
import {
  type Baseline,
  nightliesAhead,
  publishedNightlies,
  shippedBaselines,
} from "./shipped";
import {
  appWireAt,
  asSent,
  BRIDGES,
  type DeclaredBridge,
  declares,
  git,
  hubWireAt,
  type SentBridge,
  socketFrames,
  WIRE_RECORD,
  wireBreaks,
  wireProtocolAt,
  withoutBridge,
} from "./wire-compat";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = [
  "packages/",
  "golar.config.ts",
  "tsconfig.base.json",
  "tsconfig.paths.json",
];

const check = process.argv.includes("--check");
makeDeclarations();

const HUB = resolve(import.meta.dir, "..");
const OUT = resolve(HUB, "../..", WIRE_RECORD);

const scratch = mkdtempSync(join(tmpdir(), "cawco-openapi-"));

// Its `openapi` subpath, which imports only Elysia: the package's root also
// loads its type generator, which imports `typebox` without declaring it
// since 2.0.0-rc.0 dropped the peer, so the root fails to resolve it.
const { toOpenAPISchema } = await import("@elysia/openapi/openapi");
const { CAWCO_HUB_PORT } = await import("@cawco/core/ports");
const { WIRE_PROTOCOL } = await import("@cawco/core/stream");

type Schema = Record<string, unknown>;
interface Operation {
  operationId: string;
  requestBody?: { content: Record<string, unknown>; required?: boolean };
  responses?: Record<string, unknown>;
}

// A scratch hub, built only to be read: nothing starts off the boot path to
// reach the scratch database after `lifetime.close()` below.
const { hub, lifetime } = await hubInProcess(join(scratch, "hub.db"), scratch);
const { HUB_VERSION } = await import("../src/config");

// 3.1.0, the 3.1 the Swift generator names; `ws` is not an OpenAPI method.
const { paths } = toOpenAPISchema(
  hub,
  { methods: ["options", "ws"] },
  undefined,
  undefined,
  "3.1.0"
);

const operations: { path: string; method: string; op: Operation }[] = [];
for (const [path, item] of Object.entries(paths)) {
  for (const [method, op] of Object.entries(item ?? {})) {
    const operation = op as Operation;
    // Elysia's id keeps a path's hyphens (`getApiModel-windows`); camel-cased
    // across them it is an identifier in TypeScript and Swift alike.
    operation.operationId = operation.operationId.replace(
      /-(\w)/gu,
      (_, letter: string) => letter.toUpperCase()
    );
    operations.push({ path, method, op: operation });
  }
}

/**
 * `@elysia/openapi` writes every request body as required. A route whose body
 * is `t.Optional(...)` (the schema carries `~optional`) can be called without
 * one, so its operation says so; keyed as `method path`, the path in
 * OpenAPI's `{param}` form.
 */
const optionalBodies = new Set(
  (
    hub.routes as {
      hooks?: { body?: Record<string, unknown> };
      method: string;
      path: string;
    }[]
  )
    .filter((route) => route.hooks?.body?.["~optional"] === true)
    .map(
      (route) =>
        `${route.method.toLowerCase()} ${route.path.replace(/:([^/]+)/gu, "{$1}")}`
    )
);

/** Every route the hub answers, hidden ones too: what a shipped agent is held to. */
const hubRoutes: HubRoute[] = (
  hub.routes as { method: string; path: string }[]
).map(({ method, path }) => ({ method, path }));

// Everything the hub is read for has been read: its timers stop and its
// database closes now, before the type work below and the scratch's removal.
lifetime.close();

const ids = operations.map(({ op }) => op.operationId);
const repeated = ids.filter((id, i) => ids.indexOf(id) !== i);
if (repeated.length) {
  throw new Error(`operationIds repeat: ${repeated.join(", ")}`);
}
const operationIds = new Set(ids);

// One alias per operation, named by its operationId: the route's response
// map in `~Routes`, which nests by path segment (`:id`, as Elysia writes a
// parameter), then method. Elysia types a status sent with no body
// (`status(204)`) as `undefined`, which the schema generator leaves out of an
// object, so `Sent` writes it as `null` and the status keeps its key.
//
// The hub's type is read off a call, not `ReturnType<typeof createServer>`:
// a conditional type infers the return and then relates the whole function to
// it, every route's types compared with themselves (1.8 million
// instantiations, a third of the type work), where a call just answers it.
const ROUTES = "Routes";
const PARAMETER = /^\{(.+)\}$/u;
const routesFile = join(scratch, "routes.ts");
writeFileSync(
  routesFile,
  [
    `import type { createServer } from ${JSON.stringify(join(HUB, "src/server"))};`,
    "declare const create: typeof createServer;",
    "declare const nothing: never;",
    "const hub = create(nothing);",
    `export type ${ROUTES} = (typeof hub)["~Routes"];`,
    "type Sent<R> = { [K in keyof R]: [R[K]] extends [undefined] ? null : R[K] };",
    ...operations.map(({ path, method, op }) => {
      const keys = path
        .split("/")
        .filter(Boolean)
        .map((segment) => segment.replace(PARAMETER, ":$1"));
      const at = [...keys, method, "response"]
        .map((key) => `[${JSON.stringify(key)}]`)
        .join("");
      return `export type ${op.operationId} = Sent<${ROUTES}${at}>;`;
    }),
  ].join("\n")
);

const config = ts.getParsedCommandLineOfConfigFile(
  join(HUB, "tsconfig.json"),
  {},
  { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined }
);
if (!config) {
  throw new Error("packages/hub/tsconfig.json did not parse");
}
const socket = socketFrames();
/**
 * Elysia's published type for the body it answers a failed validation with:
 * the 422 bodies the routes' types spell out are written as this one
 * component, described as Elysia describes it.
 */
const VALIDATION_BODY = "ValidationErrorResponse";

/** zod's own declarations. */
const ZOD = /\/node_modules\/zod\//u;

/** What the schema generator reads by name: its own `inspect`'s four kinds. */
type Declaration =
  | ts.ClassDeclaration
  | ts.EnumDeclaration
  | ts.InterfaceDeclaration
  | ts.TypeAliasDeclaration;
const isDeclaration = (node: ts.Node): node is Declaration =>
  ts.isClassDeclaration(node) ||
  ts.isInterfaceDeclaration(node) ||
  ts.isEnumDeclaration(node) ||
  ts.isTypeAliasDeclaration(node);
/** The file a module's symbol is qualified by (`"/repo/src/a".Name`). */
const MODULE = /".*"\./u;

/**
 * Every declaration the program holds of each of `names`, in its files'
 * order. A file whose text declares none of them is not walked, and no type
 * is resolved: only names are asked here.
 */
const declarationsOf = (
  program: ts.Program,
  checker: ts.TypeChecker,
  names: string[]
): Map<string, Declaration[]> => {
  const wanted = new Set(names);
  const declaring = new RegExp(
    `\\b(?:class|enum|interface|type)\\s+(?:${names.join("|")})\\b`,
    "u"
  );
  const found = new Map<string, Declaration[]>();
  const visit = (node: ts.Node): void => {
    if (!isDeclaration(node)) {
      ts.forEachChild(node, visit);
      return;
    }
    const symbol = node.name && checker.getSymbolAtLocation(node.name);
    const name =
      symbol && checker.getFullyQualifiedName(symbol).replace(MODULE, "");
    if (name && wanted.has(name)) {
      found.set(name, [...(found.get(name) ?? []), node]);
    }
  };
  for (const file of program.getSourceFiles()) {
    if (declaring.test(file.text)) {
      visit(file);
    }
  }
  return found;
};

/** The declaration of `name` in `file`, which core marks as a frame there. */
const declaredAt = (
  byName: Map<string, Declaration[]>,
  name: string,
  file: string
): Declaration => {
  const node = byName
    .get(name)
    ?.find((one) => one.getSourceFile().fileName === declarationOf(file));
  if (!node) {
    throw new Error(`The hub's program declares no ${name} in ${file}`);
  }
  return node;
};

/** The alias `name` in the generated file. */
const aliasOf = (
  program: ts.Program,
  name: string
): ts.TypeAliasDeclaration => {
  const alias = program
    .getSourceFile(routesFile)
    ?.statements.find(
      (one): one is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(one) && one.name.text === name
    );
  if (!alias) {
    throw new Error(`${routesFile} declares no ${name}`);
  }
  return alias;
};

/** The operations' aliases in the generated file, `Sent` and `Routes` aside. */
const aliasesIn = (file: ts.SourceFile | undefined): Declaration[] => {
  const aliases = [...(file?.statements ?? [])].filter(
    (one): one is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(one) && operationIds.has(one.name.text)
  );
  if (aliases.length !== operationIds.size) {
    throw new Error(
      `${routesFile} declares ${aliases.length} of ${operationIds.size} operations`
    );
  }
  return aliases;
};

/**
 * typescript-json-schema's generator over `asked` alone. Its own
 * `buildGenerator` resolves every type any file of the program declares,
 * node_modules included (230,000 types, a gigabyte), to look these few up by
 * name; a schema's other types it reads through the checker as it meets them.
 * The one other thing it looks up is an abstract class's subclasses, and no
 * abstract class is in the wire: one that comes to be is refused here, never
 * written without them.
 */
const generatorOf = (checker: ts.TypeChecker, asked: Declaration[]) => {
  const symbols: ConstructorParameters<typeof JsonSchemaGenerator>[0] = [];
  const types: Record<string, ts.Type> = {};
  const own: Record<string, ts.Symbol> = {};
  for (const node of asked) {
    const name = node.name?.text;
    const symbol = node.name && checker.getSymbolAtLocation(node.name);
    if (!(name && symbol)) {
      throw new Error(`${node.getText()} has no name to be read by`);
    }
    const fullyQualifiedName = checker.getFullyQualifiedName(symbol);
    symbols.push({ name, typeName: name, fullyQualifiedName, symbol });
    types[name] = checker.getTypeAtLocation(node);
    if (name !== VALIDATION_BODY) {
      own[name] = symbol;
    }
  }
  // An enum is named by the type its property is declared as. A declaration
  // file writes a zod schema's shape out, so a property of what it infers is
  // declared as the schema's class (`scope: z.ZodEnum<…>`), no name of the
  // value's: with none, the value's own alias names it, or its owner.
  const read: ts.TypeChecker = {
    ...checker,
    getSymbolAtLocation: (node) => {
      const symbol = checker.getSymbolAtLocation(node);
      return symbol?.declarations?.some((one) =>
        ZOD.test(one.getSourceFile().fileName)
      )
        ? undefined
        : symbol;
    },
  };
  const subclasses = new Proxy<Record<string, string[]>>(
    {},
    {
      get: (_, name) => {
        throw new Error(
          `${String(name)} is an abstract class in the hub's wire, written as any of its subclasses, which openapi.ts does not look up: send a type that is no class`
        );
      },
    }
  );
  return new JsonSchemaGenerator(symbols, types, own, subclasses, read, {
    ...getDefaultArgs(),
    ref: true,
    aliasRef: false,
    required: true,
    constAsEnum: true,
    ignoreErrors: true,
  });
};

/**
 * The schemas of every route's responses, the socket's frames and Elysia's
 * validation body, read off the hub's program (`~Routes`) by one
 * typescript-json-schema generator. The program and its checker hold
 * gigabytes; built in here, they are garbage once it returns, and are
 * collected before the agents' sources are read below.
 */
const readDefinitions = (): Record<string, Schema> => {
  const program = ts.createProgram({
    rootNames: [routesFile, ...socket.files],
    // The hub and what it imports, by the declarations the type check wrote.
    projectReferences: hubReferences(config),
    options: {
      ...config.options,
      composite: false,
      declaration: false,
      emitDeclarationOnly: false,
      noEmit: true,
      // TypeScript 6 defaults an unset rootDir to the tsconfig directory. This
      // no-emit program also owns generated aliases under tmpdir(), so its root
      // must explicitly include both the repository and the scratch directory.
      rootDir: parse(HUB).root,
    },
  });
  // The heap's next limit is set from what its last whole collection kept, so
  // what parsing left behind goes before the type work starts.
  Bun.gc(true);
  const routeErrors = ts
    .getPreEmitDiagnostics(program, program.getSourceFile(routesFile))
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
  if (routeErrors.length) {
    throw new Error(`~Routes lookups failed:\n${routeErrors.join("\n")}`);
  }

  const checker = program.getTypeChecker();
  const untyped = untypedAnswers(
    checker,
    checker.getTypeAtLocation(aliasOf(program, ROUTES)),
    hubRoutes
  );
  if (untyped.length) {
    throw new Error(
      `${untyped.join("\n")}\nonly a protocol endpoint whose client is not ours answers what Eden cannot type (scripts/route-answers.ts)`
    );
  }
  const byName = declarationsOf(program, checker, [
    ...socket.frames,
    VALIDATION_BODY,
  ]);
  // The generator names a component by its type's bare name: the first type the
  // program declares under a frame's name outside node_modules must be the one
  // core marks.
  for (const [name, file] of socket.declaredIn) {
    const named = byName
      .get(name)
      ?.map((node) => node.getSourceFile().fileName)
      .find((path) => !path.includes("/node_modules/"));
    if (named !== declarationOf(file)) {
      throw new Error(
        `${name} is marked @socketFrame in ${file}, but the program declares another ${name} first, in ${named}: give one of them another name`
      );
    }
  }
  /** Elysia's package folder, wherever the hub resolves it from. */
  const elysiaRoot = (() => {
    const entry = Bun.resolveSync("elysia", HUB);
    for (let at = dirname(entry); at !== dirname(at); at = dirname(at)) {
      const manifest = join(at, "package.json");
      if (
        existsSync(manifest) &&
        z
          .object({ name: z.string().optional() })
          .parse(JSON.parse(readFileSync(manifest, "utf8"))).name === "elysia"
      ) {
        return `${at}/`;
      }
    }
    throw new Error(`No package.json names elysia above ${entry}`);
  })();
  const validationBody = (byName.get(VALIDATION_BODY) ?? []).map(
    (node) => node.getSourceFile().fileName
  );
  if (
    validationBody.length !== 1 ||
    !validationBody[0]?.startsWith(elysiaRoot)
  ) {
    throw new Error(
      `${VALIDATION_BODY} names ${validationBody.length} types (${validationBody.join(", ")}); openapi.ts reads Elysia's one`
    );
  }
  const generator = generatorOf(checker, [
    ...aliasesIn(program.getSourceFile(routesFile)),
    ...[...socket.declaredIn].map(([name, file]) =>
      declaredAt(byName, name, file)
    ),
    ...(byName.get(VALIDATION_BODY) ?? []),
  ]);
  // The generator reports every property initializer it reads; none is news.
  const { warn } = console;
  console.warn = () => undefined;
  const generated = generator.getSchemaForSymbols([
    ...ids,
    ...socket.frames,
    VALIDATION_BODY,
  ]) as { definitions?: Record<string, Schema> };
  // In one order before anything below reads it (openapi-order.ts): which enum
  // names a value list and which schema meets a type first follow from it.
  const definitions = inOneOrder(
    generated.definitions ?? {},
    "definitions"
  ) as Record<string, Schema>;
  console.warn = warn;
  return definitions;
};
const definitions = readDefinitions();
Bun.gc(true);

// Frame kinds are mutually exclusive already: required literal `kind` values.
// Emit the existing discriminant with named references, so Swift names cases
// from components instead of positions. This changes schemas, never JSON bytes.
const framePayload = definitions.FramePayload;
const frameMembers = framePayload.anyOf as Schema[] | undefined;
if (!frameMembers) {
  throw new Error("FramePayload must be a union of named frame schemas");
}
const mapping: Record<string, string> = {};
for (const member of frameMembers) {
  const ref = member.$ref;
  if (typeof ref !== "string" || !ref.startsWith("#/definitions/")) {
    throw new Error("Each FramePayload member must be a named component");
  }
  const name = decodeURIComponent(ref.slice("#/definitions/".length));
  const shape = definitions[name];
  const kind = (shape?.properties as Record<string, Schema> | undefined)?.kind;
  const values = kind?.enum as unknown[] | undefined;
  if (
    values?.length !== 1 ||
    typeof values[0] !== "string" ||
    !(shape.required as string[] | undefined)?.includes("kind")
  ) {
    throw new Error(`${name} must require one literal frame kind`);
  }
  if (Object.hasOwn(mapping, values[0])) {
    throw new Error(`Frame kind ${values[0]} has more than one schema`);
  }
  mapping[values[0]] = `#/components/schemas/${name}`;
}
const { anyOf: _frameUnion, ...frameMetadata } = framePayload;
definitions.FramePayload = {
  ...frameMetadata,
  oneOf: frameMembers,
  discriminator: { propertyName: "kind", mapping },
};

const DEFINITION = "#/definitions/";
const COMPONENT = "#/components/schemas/";
const RESPONSE = `${DEFINITION}Response`;
/** What OpenAPI allows a component to be called. */
const NAME = /^[A-Za-z0-9._-]+$/u;

/**
 * Into the document's terms. A named type becomes a component ref. A type the
 * generator could only name by its text (`Record<string,number>`, a row's
 * `{ id: string; … }`) is no name at all, so it is written out where it is
 * used. And `default` goes: the generator reads it off the literal a handler
 * happened to return, which is not a default of anything.
 */
const toDocument = (
  value: unknown,
  key?: string,
  inlining: string[] = []
): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => toDocument(item, undefined, inlining));
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const { $ref, ...rest } = value as Schema;
  let fields: Schema = Object.fromEntries(
    Object.entries(rest)
      .filter(([field]) => key === "properties" || field !== "default")
      .map(([field, item]) => [field, toDocument(item, field, inlining)])
  );
  // A tuple as the generator's draft-07 writes it (`items: [...]`) is
  // `prefixItems` in the 2020-12 dialect OpenAPI 3.1 speaks.
  if (key !== "properties" && Array.isArray(fields.items)) {
    const { items, additionalItems, ...others } = fields;
    fields = {
      ...others,
      prefixItems: items,
      ...(additionalItems === undefined ? {} : { items: additionalItems }),
    };
  }
  if (typeof $ref !== "string" || !$ref.startsWith(DEFINITION)) {
    return $ref === undefined ? fields : { $ref, ...fields };
  }
  const name = decodeURIComponent($ref.slice(DEFINITION.length));
  if (NAME.test(name)) {
    return { $ref: `${COMPONENT}${name}`, ...fields };
  }
  if (inlining.includes(name)) {
    throw new Error(`${name} contains itself and has no name to refer to`);
  }
  return {
    ...(toDocument(definitions[name], undefined, [
      ...inlining,
      name,
    ]) as Schema),
    ...fields,
  };
};

/**
 * A problem's `detail` is prose. Elysia's `problem(status, { code, detail })`
 * types the words each call passes as their literal (its `const` type
 * parameter), so one cause said in two sentences is two members of a
 * route's type: here each problem's `detail` is the string the document says
 * it is, never an enum of sentences, and a union's members that then read
 * alike are one.
 */
const asProse = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(asProse);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  let fields: Schema = Object.fromEntries(
    Object.entries(value as Schema).map(([field, item]) => [
      field,
      asProse(item),
    ])
  );
  // A problem's members, written out as one object or as an intersection's.
  const parts = Array.isArray(fields.allOf)
    ? [fields, ...(fields.allOf as Schema[])]
    : [fields];
  const members = parts.map(
    (part) => (part.properties ?? {}) as Record<string, Schema>
  );
  const has = (key: string) => members.some((one) => one[key] !== undefined);
  if (has("code") && has("detail") && has("status")) {
    const prose = (part: Schema): Schema => {
      const own = part.properties as Record<string, Schema> | undefined;
      return own?.detail && isText(own.detail)
        ? { ...part, properties: { ...own, detail: { type: "string" } } }
        : part;
    };
    fields = prose(fields);
    if (Array.isArray(fields.allOf)) {
      fields = { ...fields, allOf: (fields.allOf as Schema[]).map(prose) };
    }
  }
  for (const union of ["anyOf", "oneOf"] as const) {
    const listed = fields[union];
    if (!Array.isArray(listed)) {
      continue;
    }
    const once = (listed as unknown[]).filter(
      (member, at) =>
        (listed as unknown[]).findIndex((other) =>
          Bun.deepEquals(other, member, true)
        ) === at
    );
    if (once.length === 1 && Object.keys(fields).length === 1) {
      return once[0];
    }
    fields = { ...fields, [union]: once };
  }
  return fields;
};

/**
 * A body Elysia sends as the bytes of a file: a `Blob` or Bun's file, bare or
 * as the type of an Elysia status that carries one.
 */
const BYTES = new Set([
  `${COMPONENT}Blob`,
  `${COMPONENT}Bun.BunFile`,
  `${DEFINITION}Blob`,
  `${DEFINITION}Bun.BunFile`,
]);
const isBytes = (schema: Schema): boolean =>
  (typeof schema.$ref === "string" && BYTES.has(schema.$ref)) ||
  (Array.isArray(schema.allOf) && (schema.allOf as Schema[]).some(isBytes));

/**
 * A `Response` a handler returns carries its own status, and a file's bytes
 * are no JSON: neither is a body here. `bytes` says a file's were there.
 */
const withoutResponse = (
  schema: Schema
): { body: Schema | undefined; bytes: boolean } => {
  const sent = (one: Schema) => one.$ref === RESPONSE || isBytes(one);
  if (!Array.isArray(schema.anyOf)) {
    return sent(schema)
      ? { body: undefined, bytes: isBytes(schema) }
      : { body: schema, bytes: false };
  }
  const parts = schema.anyOf as Schema[];
  const rest = parts.filter((one) => !sent(one));
  const bytes = parts.some(isBytes);
  if (rest.length <= 1) {
    return { body: rest[0], bytes };
  }
  return { body: { ...schema, anyOf: rest }, bytes };
};

/** Elysia sends a string as text/plain, whatever named type it has. */
const isText = (schema: Schema): boolean => {
  if (typeof schema.$ref === "string") {
    const named =
      definitions[
        decodeURIComponent(
          schema.$ref.replace(COMPONENT, "").replace(DEFINITION, "")
        )
      ];
    return named !== undefined && isText(named);
  }
  return (
    schema.type === "string" ||
    (Array.isArray(schema.anyOf) &&
      (schema.anyOf as Schema[]).every((one) => isText(one)))
  );
};

/**
 * Elysia's 422 body, by the literal it carries. A route's type spells it out
 * (Elysia's unexported `ValidationProblem` in its dist/types.d.ts, kept equal
 * to the exported {@link VALIDATION_BODY}); one that no longer reads as that
 * type fails here. Both are compared in one order, so neither's order counts.
 */
const isValidationProblem = (schema: Schema): boolean => {
  const kind = (schema.properties as Record<string, Schema> | undefined)?.type;
  if (!(Array.isArray(kind?.enum) && kind.enum[0] === "validation")) {
    return false;
  }
  // Each type's own comment aside: the spelled-out copy's is written for
  // Elysia's maintainers.
  const { description: _, ...published } = toDocument(
    definitions[VALIDATION_BODY]
  ) as Schema;
  const { description: __, ...spelled } = schema;
  if (!Bun.deepEquals(inOneOrder(published), inOneOrder(spelled), true)) {
    throw new Error(
      `A route's 422 body is no longer Elysia's ${VALIDATION_BODY}:\n${JSON.stringify(spelled)}\n${JSON.stringify(published)}`
    );
  }
  return true;
};

/**
 * The plugin's request schemas at 3.1 still carry TypeBox's 3.0 `nullable`
 * beside the `"null"` type that replaced it, and Elysia's own `~` keys.
 */
const clean = (value: unknown, key?: string): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => clean(item));
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([name]) =>
          key === "properties" || !(name.startsWith("~") || name === "nullable")
      )
      .map(([name, item]) => [name, clean(item, name)])
  );
};

const binary = {
  "application/octet-stream": { schema: { type: "string", format: "binary" } },
};

const components: Record<string, unknown> = {};
const untyped: string[] = [];
for (const { op, method, path } of operations) {
  const statuses = (definitions[op.operationId]?.properties ?? {}) as Record<
    string,
    Schema
  >;
  op.responses = {};
  for (const [status, returned] of Object.entries(statuses)) {
    const description = `${op.operationId} ${status}`;
    // No Content: whatever Elysia's type says, the answer has no body.
    if (status === "204") {
      op.responses[status] = { description };
      continue;
    }
    const { body: bare, bytes } = withoutResponse(returned);
    const schema = bare && (asProse(toDocument(bare)) as Schema);
    if (!schema) {
      // Only a `Response` or a file: the handler answers with bytes.
      op.responses[status] = { description, content: binary };
      continue;
    }
    if (Object.keys(schema).length === 0) {
      untyped.push(description);
      continue;
    }
    // One status can answer words (text/plain) or a body (JSON): each part goes under its own content type.
    const parts = Array.isArray(schema.anyOf)
      ? (schema.anyOf as Schema[])
      : [schema];
    const text = parts.filter((part) => isText(part));
    const rest = parts.filter((part) => !isText(part));
    const content: Record<string, unknown> = {};
    if (text.length) {
      content["text/plain"] = { schema: { type: "string" } };
    }
    if (rest.length) {
      const body = rest.length === 1 ? rest[0] : { ...schema, anyOf: rest };
      // Elysia answers a failed validation with its own problem document; the
      // generator writes Elysia's type out wherever it meets it, so it is
      // known by its `type: "validation"` and written as Elysia's component.
      const validation = isValidationProblem(body);
      // An anonymous body is named by its operation; a named type is its own.
      let name: string | undefined;
      if (validation) {
        name = VALIDATION_BODY;
      } else if (!body.$ref) {
        name = `${op.operationId}${status}`;
        components[name] = body;
      }
      const ref = name ? `${COMPONENT}${name}` : (body.$ref as string);
      const type = validation ? "application/problem+json" : "application/json";
      content[type] = { schema: { $ref: ref } };
    }
    op.responses[status] = {
      description,
      content: bytes ? { ...content, ...binary } : content,
    };
  }
  if (!Object.keys(op.responses).some((status) => status.startsWith("2"))) {
    untyped.push(`${op.operationId} 2xx`);
  }
  // The dashboard and the Swift client send JSON; the form encodings Elysia
  // also parses are not part of the contract.
  const json = op.requestBody?.content["application/json"];
  if (op.requestBody && json) {
    op.requestBody.content = { "application/json": clean(json) };
  }
  if (op.requestBody && optionalBodies.has(`${method} ${path}`)) {
    op.requestBody.required = false;
  }
  for (const parameter of (op as { parameters?: Schema[] }).parameters ?? []) {
    parameter.schema = clean(parameter.schema);
  }
}

for (const [name, schema] of Object.entries(definitions)) {
  if (!ids.includes(name) && NAME.test(name)) {
    components[name] = asProse(toDocument(schema));
  }
}

/**
 * What the app receives never writes a null. swift-openapi-generator drops a
 * `{type: "null"}` member of an anyOf/oneOf, and with it the whole schema
 * (apple/swift-openapi-generator#817: "rely on the `required` property … If
 * it's absent, it'll be optional"), and reads a type array's `"null"`
 * (`type: ["string", "null"]`, OpenAPI 3.1's own form) as the same Optional
 * (its `isOptional`: nullable, or not required). So both forms are written
 * the one way: `X | null` is `X`, and the property holding it leaves
 * `required`: Swift reads both a missing value and an explicit null as nil. A
 * component that is only `X | null` gives way to `X` wherever it is used.
 *
 * What the app or an agent sends keeps the null its body admits: a request
 * body, a parameter, a frame the app sends and every component they reach
 * (one a response shares included) go on admitting what the sender writes,
 * and the generator reads a type array's null there as it does everywhere.
 * An anyOf's null is still dropped there: the generator cannot read it. A
 * type array's null is also kept where no property holds it to leave
 * `required` (an array's items, a union's member).
 */
const isNull = (schema: unknown): boolean =>
  typeof schema === "object" &&
  schema !== null &&
  (schema as Schema).type === "null";
const UNIONS = ["anyOf", "oneOf"] as const;
/** The schema without the `"null"` of its type array, or undefined when it has none to drop. */
const withoutNullKind = (schema: Schema): Schema | undefined => {
  const kinds = schema.type;
  if (!(Array.isArray(kinds) && kinds.includes("null") && kinds.length > 1)) {
    return undefined;
  }
  const rest = kinds.filter((kind) => kind !== "null");
  return { ...schema, type: rest.length === 1 ? rest[0] : rest };
};
/**
 * The schema without its null (a member of its union, or a kind in its type
 * array or its union members' unless the schema is one that is sent), or
 * undefined when it has none.
 */
const withoutNull = (schema: Schema, byCaller: boolean): Schema | undefined => {
  for (const union of UNIONS) {
    const members = schema[union];
    if (!Array.isArray(members)) {
      continue;
    }
    const asKinds = byCaller
      ? []
      : members.filter((member) => withoutNullKind(member as Schema));
    if (members.some(isNull) || asKinds.length) {
      const { [union]: _, ...others } = schema;
      const kept = members
        .filter((member) => !isNull(member))
        .map((member) =>
          byCaller ? member : (withoutNullKind(member as Schema) ?? member)
        ) as Schema[];
      return kept.length === 1
        ? { ...others, ...kept[0] }
        : { ...others, [union]: kept };
    }
  }
  return byCaller ? undefined : withoutNullKind(schema);
};
/** The components a value reaches by `$ref`, itself included, added to `into`. */
const reaching = (value: unknown, into: Set<string>): Set<string> => {
  if (typeof value === "string" && value.startsWith(COMPONENT)) {
    const name = value.slice(COMPONENT.length);
    if (!into.has(name)) {
      into.add(name);
      reaching(components[name], into);
    }
  } else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) {
      reaching(item, into);
    }
  }
  return into;
};
/** What is sent: the app's frames, and every request body and parameter. */
const sentComponents = new Set<string>();
for (const name of socket.sent) {
  reaching(`${COMPONENT}${name}`, sentComponents);
}
/** The parts of an operation the caller writes. */
const SENDS = ["requestBody", "parameters"];
for (const item of Object.values(paths)) {
  for (const op of Object.values(item ?? {})) {
    for (const [key, part] of Object.entries(op as object)) {
      if (SENDS.includes(key)) {
        reaching(part, sentComponents);
      }
    }
  }
}
let unionsRewritten = 0;
let madeOptional = 0;
const nullable = new Set<string>();
const replaced = new Map<string, Schema>();
for (const [name, schema] of Object.entries(components)) {
  const kept = withoutNull(schema as Schema, sentComponents.has(name));
  if (kept) {
    unionsRewritten += 1;
    nullable.add(name);
    if (typeof kept.$ref === "string" && Object.keys(kept).length === 1) {
      replaced.set(name, kept);
      delete components[name];
    } else {
      components[name] = kept;
    }
  }
}
const isNullableRef = (schema: Schema): boolean =>
  typeof schema.$ref === "string" &&
  nullable.has(schema.$ref.slice(COMPONENT.length));
const dropNulls = (value: unknown, byCaller: boolean): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => dropNulls(item, byCaller));
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const schema = value as Schema;
  if (typeof schema.$ref === "string") {
    const target = replaced.get(schema.$ref.slice(COMPONENT.length));
    if (target) {
      const { $ref: _, ...siblings } = schema;
      return { ...siblings, ...target };
    }
  }
  const out: Schema = Object.fromEntries(
    Object.entries(schema).map(([key, item]) => [
      key,
      key === "properties" ? item : dropNulls(item, byCaller),
    ])
  );
  const properties = schema.properties as Record<string, Schema> | undefined;
  if (properties && typeof properties === "object") {
    const optional = new Set<string>();
    out.properties = Object.fromEntries(
      Object.entries(properties).map(([field, property]) => {
        const kept = withoutNull(property, byCaller);
        if (kept) {
          unionsRewritten += 1;
        }
        if (kept || isNullableRef(property)) {
          optional.add(field);
        }
        return [field, dropNulls(kept ?? property, byCaller)];
      })
    );
    const required = (schema.required as string[] | undefined) ?? [];
    const still = required.filter((field) => !optional.has(field));
    madeOptional += required.length - still.length;
    // Left undefined, an emptied `required` is not written at all.
    out.required = still.length ? still : undefined;
  }
  return out;
};
for (const [name, schema] of Object.entries(components)) {
  components[name] = dropNulls(schema, sentComponents.has(name));
}
for (const item of Object.values(paths)) {
  for (const op of Object.values(item ?? {})) {
    for (const [key, part] of Object.entries(op as object)) {
      (op as Record<string, unknown>)[key] = dropNulls(
        part,
        SENDS.includes(key)
      );
    }
  }
}

/**
 * swift-openapi-generator reads a schema whose `type` lists several value
 * types (`["string", "number"]`, a `string | number`) as its first one alone,
 * so a number arriving there fails to decode (a usage summary row's `key` is a
 * number when grouped by start). Such a schema is written as an `anyOf` with
 * one member per type, which the generator does read as either. Inside an
 * `anyOf` already, the members join it in place. A `"null"` in the list stays
 * with the first member, where the generator reads it as it did before.
 */
const typeMembers = (schema: Schema): Schema[] | undefined => {
  if (!Array.isArray(schema.type)) {
    return undefined;
  }
  const kinds = (schema.type as string[]).filter((kind) => kind !== "null");
  if (kinds.length < 2) {
    return undefined;
  }
  const includesNull = kinds.length < (schema.type as string[]).length;
  return kinds.map((kind, index) => ({
    type: includesNull && index === 0 ? ["null", kind] : kind,
  }));
};
const splitTypes = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(splitTypes);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const schema = Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      (UNIONS as readonly string[]).includes(key) && Array.isArray(item)
        ? item.flatMap((member) => {
            const members = typeMembers(member as Schema);
            return members ?? [splitTypes(member)];
          })
        : splitTypes(item),
    ])
  ) as Schema;
  const members = typeMembers(schema);
  if (!members) {
    return schema;
  }
  const { type: _, ...others } = schema;
  return { ...others, anyOf: members };
};
for (const [name, schema] of Object.entries(components)) {
  components[name] = splitTypes(schema);
}
for (const item of Object.values(paths)) {
  for (const op of Object.values(item ?? {})) {
    Object.assign(op as object, splitTypes(op));
  }
}

// Only what a path or a frame reaches: a type the converter met on the way
// (a `Response`'s internals) is not part of the contract.
const reached = new Set<string>(socket.frames);
const visit = (value: unknown): void => {
  if (typeof value === "string" && value.startsWith(COMPONENT)) {
    const name = value.slice(COMPONENT.length);
    if (!reached.has(name)) {
      reached.add(name);
      visit(components[name]);
    }
  } else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) {
      visit(item);
    }
  }
};
visit(paths);
for (const name of socket.frames) {
  visit(components[name]);
}
for (const name of Object.keys(components)) {
  if (!reached.has(name)) {
    delete components[name];
  }
}
if (untyped.length) {
  console.warn(`untyped: ${untyped.join(", ")}`);
}

/**
 * Open enums. The hub ships nightly and the apps ship through TestFlight
 * later, so the first hub that adds an enum value meets apps that do not know
 * it. A closed enum (swift-openapi-generator writes every enum closed, as
 * JSON Schema has them: apple/swift-openapi-generator#428, "We can't offer an
 * option to make enums open") throws on it and the whole message is lost.
 *
 * So every string enum the app receives is named as its own component and
 * the generator's `typeOverrides` (SOAR-0014, which takes named components
 * only) swaps in an enum written here, in Swift, with the same cases plus
 * `unrecognized(String)`: the generator's case names (its idiomatic naming,
 * ported below) keep every reader compiling. The JSON is unchanged.
 *
 * An enum that tells the branches of an undiscriminated anyOf/oneOf apart (a
 * property two branches declare differently, or the branch itself) stays
 * closed there: the generator picks branches by which ones decode, so an open
 * one would match them all.
 * What the app only sends (request bodies, parameters, its own socket
 * messages, `@socketFrame toHub` in core) stays as the generator writes it.
 */
const isStringEnum = (
  value: unknown
): value is Schema & { type: "string"; enum: string[] } =>
  typeof value === "object" &&
  value !== null &&
  (value as Schema).type === "string" &&
  Array.isArray((value as Schema).enum) &&
  ((value as Schema).enum as unknown[]).length > 1 &&
  ((value as Schema).enum as unknown[]).every((v) => typeof v === "string");
const refName = (schema: Schema): string | undefined =>
  typeof schema.$ref === "string" && schema.$ref.startsWith(COMPONENT)
    ? schema.$ref.slice(COMPONENT.length)
    : undefined;

/** Components the app decodes: what a response or a received frame reaches. */
const received = new Set<string>();
const receive = (value: unknown): void => {
  if (typeof value === "string" && value.startsWith(COMPONENT)) {
    const name = value.slice(COMPONENT.length);
    if (!received.has(name)) {
      received.add(name);
      receive(components[name]);
    }
  } else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) {
      receive(item);
    }
  }
};
for (const item of Object.values(paths)) {
  for (const op of Object.values(item ?? {})) {
    receive((op as Operation).responses);
  }
}
for (const name of socket.frames) {
  if (!socket.sent.has(name)) {
    receive(`${COMPONENT}${name}`);
  }
}

/**
 * Enums that tell an undiscriminated union's branches apart stay closed
 * there: a property two branches both declare, differently, or a branch that
 * is itself an enum. A named one is copied inline at that place (which the
 * generator writes closed) and stays open everywhere else.
 */
const closedInline = new Set<Schema>();
/** Where a schema sits: the object or array holding it, and its key there. */
interface Slot {
  holder: Record<string | number, unknown>;
  key: string | number;
}
const schemaAt = (slot: Slot): Schema | undefined => {
  const schema = slot.holder[slot.key];
  return typeof schema === "object" && schema !== null
    ? (schema as Schema)
    : undefined;
};
/** A slot's schema with its ref followed. */
const resolved = (slot: Slot): Schema | undefined => {
  const schema = schemaAt(slot);
  const named = schema && refName(schema);
  return named ? (components[named] as Schema) : schema;
};
const close = (slot: Slot): void => {
  const schema = schemaAt(slot);
  if (!schema) {
    return;
  }
  const named = refName(schema);
  if (named) {
    const { $ref: _, ...siblings } = schema;
    const copy: Schema = {
      ...siblings,
      type: "string",
      enum: (components[named] as Schema).enum,
    };
    slot.holder[slot.key] = copy;
    closedInline.add(copy);
  } else {
    closedInline.add(schema);
  }
};
/** A property as two branches would compare it, and the slot of its enum if it is one. */
interface Declared {
  enumSlot?: Slot;
  signature: string;
  /** Where the property itself sits. */
  slot: Slot;
}
/** A property's enum, itself or its array's items, as the slot holding it. */
const enumSlotOf = (slot: Slot): Slot | undefined => {
  const property = resolved(slot);
  if (isStringEnum(property)) {
    return slot;
  }
  if (property?.type !== "array") {
    return undefined;
  }
  const items = { holder: property as Slot["holder"], key: "items" };
  return isStringEnum(resolved(items)) ? items : undefined;
};
/** A branch's own properties, through refs and allOf. */
const declared = (
  branch: Slot,
  seen: Set<string>,
  out: Map<string, Declared>
): void => {
  const schema = schemaAt(branch);
  if (!schema) {
    return;
  }
  const named = refName(schema);
  if (named) {
    if (!seen.has(named)) {
      declared(
        { holder: components, key: named },
        new Set([...seen, named]),
        out
      );
    }
    return;
  }
  const members = (schema.allOf as Slot["holder"][] | undefined) ?? [];
  for (const index of members.keys()) {
    declared(
      { holder: members as unknown as Slot["holder"], key: index },
      seen,
      out
    );
  }
  const properties = schema.properties as Slot["holder"] | undefined;
  if (!properties) {
    return;
  }
  for (const field of Object.keys(properties)) {
    const slot = { holder: properties, key: field };
    const enumSlot = enumSlotOf(slot);
    const signature = enumSlot
      ? JSON.stringify(
          [...((resolved(enumSlot)?.enum as string[] | undefined) ?? [])].sort()
        )
      : JSON.stringify(resolved(slot) ?? null);
    out.set(field, { signature, enumSlot, slot });
  }
};
/** A property's object, itself or its array's items, as the slot holding it. */
const objectSlotOf = (slot: Slot): Slot | undefined => {
  const property = resolved(slot);
  if (property?.type === "array") {
    const items = { holder: property as Slot["holder"], key: "items" };
    return objectSlotOf(items);
  }
  return property && (property.properties || property.allOf) ? slot : undefined;
};
/**
 * Branches (or the objects at one path in them) the generator tries in turn:
 * a field they declare differently closes its enums, and objects there are
 * compared the same way, so a branch that fails never reads a value as
 * unknown that the branch that matches knows (a false update notice).
 */
const compareShapes = (shapes: Slot[], seen: Set<Schema>): void => {
  const fields = shapes.map((shape) => {
    const out = new Map<string, Declared>();
    declared(shape, new Set(), out);
    return out;
  });
  const names = new Set(fields.flatMap((one) => [...one.keys()]));
  for (const field of names) {
    const declarations = fields
      .map((one) => one.get(field))
      .filter((one): one is Declared => one !== undefined);
    if (new Set(declarations.map((one) => one.signature)).size < 2) {
      continue;
    }
    for (const { enumSlot } of declarations) {
      if (enumSlot) {
        close(enumSlot);
      }
    }
    const nested = declarations
      .map(({ slot }) => objectSlotOf(slot))
      .filter((one): one is Slot => one !== undefined);
    const fresh = nested.filter((one) => {
      const schema = resolved(one);
      return schema !== undefined && !seen.has(schema);
    });
    if (nested.length > 1 && fresh.length > 0) {
      const next = new Set(seen);
      for (const one of nested) {
        const schema = resolved(one);
        if (schema) {
          next.add(schema);
        }
      }
      compareShapes(nested, next);
    }
  }
};
/** One undiscriminated union: closes the enums its branches are told apart by. */
const closeDiscriminators = (branches: unknown[]): void => {
  const holder = branches as unknown as Slot["holder"];
  for (const index of branches.keys()) {
    if (isStringEnum(resolved({ holder, key: index }))) {
      close({ holder, key: index });
    }
  }
  compareShapes(
    [...branches.keys()].map((index) => ({ holder, key: index })),
    new Set()
  );
};
const findUnions = (value: unknown): void => {
  if (typeof value !== "object" || value === null) {
    return;
  }
  const schema = value as Schema;
  for (const union of UNIONS) {
    const branches = schema[union];
    if (Array.isArray(branches) && !schema.discriminator) {
      closeDiscriminators(branches);
    }
  }
  for (const item of Object.values(schema)) {
    findUnions(item);
  }
};
findUnions(components);

const pascal = (word: string): string =>
  word.replace(/(^|[^A-Za-z0-9]+)([A-Za-z0-9])/gu, (_, __, c: string) =>
    c.toUpperCase()
  );
/** One open enum per value list, the first schema to use it naming it. */
const openByValues = new Map<string, string>();
const openEnums = new Map<string, { values: string[]; description?: string }>();
const valuesKey = (values: string[]): string =>
  JSON.stringify([...values].sort());
for (const name of [...received].sort()) {
  const schema = components[name];
  if (isStringEnum(schema)) {
    const values = schema.enum as string[];
    openEnums.set(name, {
      values,
      description: schema.description as string | undefined,
    });
    if (!openByValues.has(valuesKey(values))) {
      openByValues.set(valuesKey(values), name);
    }
  }
}
/**
 * An inline enum's name: its component's and its property's (`InstanceRow`'s
 * `titleSource` is `InstanceRowTitleSource`), never a bare word like `Type`
 * that Swift reads as something else.
 */
const nameFor = (owner: string, hint: string): string => {
  const base = `${pascal(owner)}${pascal(hint)}`;
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? base : `${base}${n}`;
    if (!(candidate in components || openEnums.has(candidate))) {
      return candidate;
    }
  }
};
let hoisted = 0;
const openUp = (value: unknown, owner: string, hint: string): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => openUp(item, owner, hint));
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const schema = value as Schema;
  if (isStringEnum(schema) && !closedInline.has(schema)) {
    const values = schema.enum as string[];
    const { type: _, enum: __, ...siblings } = schema;
    let name = openByValues.get(valuesKey(values));
    if (!name) {
      name = nameFor(owner, hint);
      openByValues.set(valuesKey(values), name);
      openEnums.set(name, { values });
    }
    hoisted += 1;
    return { $ref: `${COMPONENT}${name}`, ...siblings };
  }
  return Object.fromEntries(
    Object.entries(schema).map(([key, item]) => {
      if (key === "properties" && typeof item === "object" && item !== null) {
        return [
          key,
          Object.fromEntries(
            Object.entries(item).map(([field, property]) => [
              field,
              openUp(property, owner, field),
            ])
          ),
        ];
      }
      return [key, openUp(item, owner, hint)];
    })
  );
};
for (const name of [...received].sort()) {
  if (!openEnums.has(name)) {
    components[name] = openUp(components[name], name, `${name}Value`);
  }
}
for (const [name, { values, description }] of openEnums) {
  components[name] = {
    ...(description ? { description } : {}),
    type: "string",
    enum: values,
  };
}

/**
 * The case name swift-openapi-generator gives a raw value under
 * `namingStrategy: idiomatic` (IdiomaticSafeNameGenerator.swiftMemberName,
 * then DefensiveSafeNameGenerator for what is left), for the ASCII values
 * the hub's enums use.
 */
const SWIFT_KEYWORDS = new Set(
  "associatedtype class deinit enum extension func import init inout let operator precedencegroup protocol struct subscript typealias var fileprivate internal private public static defer if guard do repeat else for in while return break continue fallthrough switch case default where catch throw as Any false is nil rethrows super self Self true try throws yield String Error Int Bool Array Type type Protocol await".split(
    " "
  )
);
const SEPARATORS = new Set(["_", "-", " ", "/", "+"]);
const BETWEEN_WORDS = new Set(["_", "-", ".", "/", "+", "{", "}"]);
const ALNUM = /[A-Za-z0-9]/u;
const LETTER = /[A-Za-z]/u;
const UPPER = /[A-Z]/u;
const LOWER = /[a-z]/u;
const LEADING_DIGIT = /^[0-9]/u;
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/u;
const isAlnum = (c: string): boolean => ALNUM.test(c);
const isUpper = (c: string): boolean => UPPER.test(c);
const isLower = (c: string): boolean => LOWER.test(c);

/** The generator's naming state machine, one character at a time. */
interface Naming {
  /** Lowering the first word's leading capitals ("HTTPProxy" → "httpProxy"). */
  accumulatingUpper: boolean;
  allUpper: boolean;
  chars: string[];
  out: string;
  state: "pre" | "first" | "word" | "waiting";
}
const namePre = (n: Naming, c: string): void => {
  n.out += LETTER.test(c) ? c.toLowerCase() : c;
  if (c === "_") {
    return;
  }
  n.state = "first";
  n.accumulatingUpper = isUpper(c);
};
/** A capital in the first word while lowering its leading capitals. */
const leadingCapital = (n: Naming, c: string, i: number): string => {
  const next = n.chars[i + 1];
  const second = n.chars[i + 2];
  if (next === undefined || second === undefined) {
    n.accumulatingUpper = false;
    return c.toLowerCase();
  }
  if ((isUpper(next) && isLower(second)) || SEPARATORS.has(next)) {
    n.accumulatingUpper = false;
    return c.toLowerCase();
  }
  if (isUpper(next)) {
    return c.toLowerCase();
  }
  n.accumulatingUpper = false;
  return c;
};
const nameFirst = (n: Naming, c: string, i: number): void => {
  if (isAlnum(c)) {
    if (n.allUpper) {
      n.out += c.toLowerCase();
    } else if (n.accumulatingUpper && isLower(c)) {
      n.out += c;
      n.accumulatingUpper = false;
    } else if (n.accumulatingUpper) {
      n.out += leadingCapital(n, c, i);
    } else {
      n.out += c;
    }
    return;
  }
  if (SEPARATORS.has(c)) {
    n.state = "waiting";
    return;
  }
  n.accumulatingUpper = false;
  if (c === ".") {
    n.out += "_";
  } else if (c !== "{" && c !== "}") {
    n.out += c;
  }
};
const nameWord = (n: Naming, c: string): void => {
  if (isAlnum(c)) {
    n.out += n.allUpper ? c.toLowerCase() : c;
  } else if (SEPARATORS.has(c)) {
    n.state = "waiting";
  } else if (c === ".") {
    n.out += "_";
  } else if (c !== "{" && c !== "}") {
    n.out += c;
  }
};
const nameWaiting = (n: Naming, c: string): void => {
  if (isAlnum(c)) {
    n.out += c.toUpperCase();
    n.state = "word";
  } else if (!BETWEEN_WORDS.has(c)) {
    n.out += c;
  }
};
const swiftCaseName = (raw: string): string => {
  if (raw === "") {
    return "_empty_";
  }
  const n: Naming = {
    accumulatingUpper: false,
    allUpper: [...raw].every((c) => !isLower(c)),
    chars: [...raw],
    out: "",
    state: "pre",
  };
  for (const [i, c] of n.chars.entries()) {
    if (n.state === "pre") {
      namePre(n, c);
    } else if (n.state === "first") {
      nameFirst(n, c, i);
    } else if (n.state === "word") {
      nameWord(n, c);
    } else {
      nameWaiting(n, c);
    }
  }
  // The defensive pass: a leading digit, as DefensiveSafeNameGenerator
  // writes it; any other character it would rewrite is not in the hub's values.
  const out = LEADING_DIGIT.test(n.out) ? `_${n.out}` : n.out;
  if (!IDENTIFIER.test(out)) {
    throw new Error(
      `enum value ${JSON.stringify(raw)} needs a name rule this port does not have`
    );
  }
  if (out === "_") {
    return "_underscore_";
  }
  return SWIFT_KEYWORDS.has(out) ? `_${out}` : out;
};
const UNRECOGNIZED = "unrecognized";
const swiftString = (text: string): string => JSON.stringify(text);
const swiftEnum = (name: string, values: string[]): string => {
  const cases = values.map((value) => ({ value, name: swiftCaseName(value) }));
  const names = cases.map((c) => c.name);
  if (new Set(names).size !== names.length || names.includes(UNRECOGNIZED)) {
    throw new Error(`${name}: case names collide: ${names.join(", ")}`);
  }
  const indent = (lines: string[], by: string) => lines.map((l) => `${by}${l}`);
  return [
    `    /// \`#/components/schemas/${name}\`.`,
    `    public enum ${name}: OpenEnum {`,
    ...cases.map((c) => `        case ${c.name}`),
    `        /// A value this app does not know: a newer hub's.`,
    `        case ${UNRECOGNIZED}(String)`,
    "",
    "        public init(rawValue: String) {",
    "            switch rawValue {",
    ...indent(
      cases.map((c) => `case ${swiftString(c.value)}: self = .${c.name}`),
      "            "
    ),
    `            default: self = .${UNRECOGNIZED}(rawValue)`,
    "            }",
    "        }",
    "",
    "        public var rawValue: String {",
    "            switch self {",
    ...indent(
      cases.map((c) => `case .${c.name}: ${swiftString(c.value)}`),
      "            "
    ),
    `            case let .${UNRECOGNIZED}(rawValue): rawValue`,
    "            }",
    "        }",
    "",
    "        public var isUnrecognized: Bool {",
    `            if case .${UNRECOGNIZED} = self { true } else { false }`,
    "        }",
    "",
    `        public static let allCases: [Self] = [${cases.map((c) => `.${c.name}`).join(", ")}]`,
    "",
    "        public init(from decoder: any Decoder) throws {",
    "            self = try Self.decodeOpen(from: decoder)",
    "        }",
    "",
    "        public func encode(to encoder: any Encoder) throws {",
    "            try encodeOpen(to: encoder)",
    "        }",
    "    }",
  ].join("\n");
};
const sortedOpen = [...openEnums].sort(([a], [b]) => (a < b ? -1 : 1));
const openNames = sortedOpen.map(([name]) => name);
const swiftEnums = [
  "// Generated by `bun run openapi` in packages/hub, with openapi.json; do not edit.",
  "// Every string enum the hub sends, open: a value this app does not know reads",
  "// as `unrecognized(raw)` and the rest of its message still reads (OpenEnum.swift).",
  "// openapi-generator-config.yaml's typeOverrides puts each in place of the",
  "// component the generator would write closed.",
  "",
  "public enum OpenEnums {",
  sortedOpen.map(([name, { values }]) => swiftEnum(name, values)).join("\n\n"),
  "}",
  "",
].join("\n");
const generatorConfig = [
  "# swift-openapi-generator (build plugin): the hub's wire types and HTTP client,",
  "# generated at build time from openapi.json beside this file.",
  "# Written by `bun run openapi` in packages/hub; do not edit.",
  "generate:",
  "  - types",
  "  - client",
  "accessModifier: public",
  "namingStrategy: idiomatic",
  "# Every string enum the hub sends, open (OpenEnums.swift).",
  "typeOverrides:",
  "  schemas:",
  ...openNames.map((name) => `    ${name}: OpenEnums.${name}`),
  "",
].join("\n");

// In one order (openapi-order.ts), whatever order the checker met its types in.
const document = inOneOrder({
  openapi: "3.1.0",
  info: {
    title: "CawCo hub",
    version: HUB_VERSION,
    description:
      "The hub's HTTP API as the dashboard uses it, and the dashboard socket's frames (components only). Generated by `bun run openapi` in packages/hub; do not edit.",
  },
  // Each install's hub is its own; the app names it.
  servers: [
    {
      url: "http://{host}:{port}",
      variables: {
        host: { default: "localhost" },
        port: { default: String(CAWCO_HUB_PORT) },
      },
    },
  ],
  paths,
  components: { schemas: components },
}) as { components: { schemas: Record<string, unknown> } };
// No union's order may decide what the app decodes (openapi-order.ts).
const decidedByOrder = unionsOrderDecides(
  document,
  document.components.schemas
);
if (decidedByOrder.length) {
  throw new Error(
    `A union whose member order decides what the app decodes:\n${decidedByOrder.join("\n")}\nGive it a discriminator on a property every member requires as its own literal, or write it as an anyOf.`
  );
}

// The Swift generator would drop each of these, and what the app receives
// writes no null at all (the rule above), so none may be written.
const leftNulls: string[] = [];
const findNulls = (value: unknown, at: string, byCaller: boolean): void => {
  if (typeof value !== "object" || value === null) {
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    if (
      (UNIONS as readonly string[]).includes(key) &&
      Array.isArray(item) &&
      item.some(isNull)
    ) {
      leftNulls.push(`${at}/${key}`);
    }
    if (key === "properties" && !byCaller && typeof item === "object" && item) {
      for (const [field, property] of Object.entries(item)) {
        if (withoutNull(property as Schema, false)) {
          leftNulls.push(`${at}/properties/${field}`);
        }
      }
    }
    findNulls(item, `${at}/${key}`, byCaller || SENDS.includes(key));
  }
};
findNulls(paths, "#/paths", false);
for (const [name, schema] of Object.entries(components)) {
  findNulls(schema, `#/components/schemas/${name}`, sentComponents.has(name));
}
if (leftNulls.length) {
  throw new Error(`null left where it is dropped:\n${leftNulls.join("\n")}`);
}

/**
 * The wire every reader of this hub was built against (wire-compat.ts): the
 * base this change grows from (`git merge-base HEAD origin/main`, or
 * `--base <ref>`), and what is in people's hands now (shipped.ts): the newest
 * published nightly, whose dashboard tabs and joined agents meet this hub
 * after an update, and every TestFlight build still installable. Main's tip
 * is where the next nightly is cut, so the base holds each change to the
 * tabs built one commit back, beside the nightly already out. A hub's or a
 * tab's wire at a commit is the hub's record there (`hubWireAt`); an app's
 * is the app's own copy at its build's commit (`appWireAt`). What would
 * break a reader built at any of them is refused, named by schema and
 * property; nothing is written then.
 *
 * Two ways through, by who reads. A dashboard tab reloads itself onto a wire
 * newer than its own, so for the base and the nightly a break passes once
 * WIRE_PROTOCOL rises above that reader's. An app cannot reload, and the
 * hub sends a client on an older wire the board's snapshot only, so a bump
 * would leave every shipped app there: a break a TestFlight build reads has
 * no protocol way through. It is kept readable (the old field sent until no
 * installable build reads it, a BRIDGE), or the app that reads the new shape
 * ships first and the old build's record ends once the hub moves past it.
 */
const baseRef = baseRefOf(process.argv);
/**
 * A nightly this branch does not descend from is not compared: it was cut
 * from a newer main, and every field main added since would read as one the
 * hub "no longer sends". The branch is refused as behind instead, by the
 * newest such nightly; the ones it descends from are compared as ever.
 */
const agents = publishedNightlies(HUB);
const ancestry = nightliesAhead(HUB, agents);
if (ancestry.unknown) {
  console.log(ancestry.unknown);
}
const ahead = new Set(ancestry.ahead.map((nightly) => nightly.commit));
// One compare per commit: a shipped build can be the base itself. An app
// built there is the reader that counts: it has no protocol way through.
const byCommit = new Map<string, Baseline>();
for (const base of [
  { label: `the base ${gitShort(HUB, baseRef)}`, commit: baseRef } as Baseline,
  ...shippedBaselines(HUB).filter(
    (shipped) => shipped.app || !ahead.has(shipped.commit)
  ),
]) {
  const commit = git("rev-parse", `${base.commit}^{commit}`).trim();
  const seen = byCommit.get(commit);
  byCommit.set(commit, seen && !base.app ? seen : { ...base, commit });
}
const bases = [...byCommit.values()];
const readers = bases.map((base) => {
  const { schema, openBefore } = base.app
    ? appWireAt(base.commit)
    : hubWireAt(base.commit);
  const roots = { frames: socket.frames, sent: socket.sent, openBefore };
  return {
    ...base,
    protocol: wireProtocolAt((path) => git("show", `${base.commit}:${path}`)),
    breaks: (next: unknown, reader: unknown = schema) =>
      wireBreaks(reader as object, next as object, roots),
    schema,
  };
});
const refused: string[] = [];
if (ancestry.behind) {
  refused.push(ancestry.behind);
}
/**
 * What the hub sends, with every bridge that holds a kind back holding it
 * (wire-compat.ts `asSent`): what a shipped reader meets. `except` leaves
 * one bridge out: the document as it would be sent without it.
 */
const sentBridges = BRIDGES.filter(
  (bridge): bridge is SentBridge => !("declaredOnly" in bridge)
);
const sentWithout = (except?: SentBridge): unknown =>
  sentBridges
    .filter((bridge) => bridge !== except)
    .reduce<unknown>((sending, bridge) => asSent(sending, bridge), document);
const sent = sentWithout();
// A field declared only for shipped apps goes once no served TestFlight
// build declares it.
for (const bridge of BRIDGES.filter(
  (entry): entry is DeclaredBridge => "declaredOnly" in entry
)) {
  if (
    !readers.some((reader) => reader.app && declares(reader.schema, bridge))
  ) {
    refused.push(
      `\`${bridge.in}.${bridge.property}\` is declared only for shipped readers, and no shipped reader declares it now (${bridge.until}): remove the field and its entry in BRIDGES (scripts/wire-compat.ts).`
    );
  }
}
// A bridge no shipped reader needs any more goes. Each reader is taken as
// built without it too: one built since reads `beside` and loses nothing,
// one built before reads only the bridge and breaks without it. A bridge
// that holds a kind back is needed while sending that kind in `beside`
// breaks a shipped reader. A branch behind a nightly leaves that reader out,
// so whether a bridge is still needed waits for the rebase.
for (const bridge of ancestry.behind ? [] : sentBridges) {
  const without = withoutBridge(sentWithout(bridge), bridge);
  const needed = readers.some((reader) => {
    const built = withoutBridge(reader.schema, bridge);
    return (
      reader.breaks(without, built).length > reader.breaks(sent, built).length
    );
  });
  if (!needed) {
    refused.push(
      bridge.holds
        ? `\`${bridge.property}\` beside \`${bridge.beside}\` holds back its \`${bridge.holds}\` kind, and no shipped reader needs that now (${bridge.until}): send the kind as \`${bridge.beside}\`, remove \`${bridge.property}\`, and its entry in BRIDGES (scripts/wire-compat.ts).`
        : `\`${bridge.property}\` beside \`${bridge.beside}\` is a bridge no shipped reader needs now (${bridge.until}): remove it, and its entry in BRIDGES (scripts/wire-compat.ts).`
    );
  }
}
const places = (breaks: string[]): string =>
  `${breaks.length} place${breaks.length === 1 ? "" : "s"}:\n${breaks.map((line) => `  ${line}`).join("\n")}`;
let tabsRefused = false;
for (const { app, label, protocol, breaks: against } of readers) {
  const breaks = against(sent);
  if (breaks.length === 0) {
    continue;
  }
  if (app) {
    refused.push(
      `The wire would break ${label}, an app people can still install, at ${places(breaks)}\nAn app cannot reload, and a WIRE_PROTOCOL bump would leave it on the board's snapshot only, so neither is a way through. Either:\n  - keep sending what it reads until no installable TestFlight build reads it (a BRIDGE in scripts/wire-compat.ts), or\n  - ship the app that reads the new shape first (testflight.sh --commit <sha> records it), then end this build's record once the hub moves past it: ${app.expire}`
    );
    continue;
  }
  if (WIRE_PROTOCOL > protocol) {
    console.log(
      `WIRE_PROTOCOL rose from ${protocol} to ${WIRE_PROTOCOL}: ${breaks.length} wire break${breaks.length === 1 ? "" : "s"} against ${label} allowed`
    );
    continue;
  }
  tabsRefused = true;
  refused.push(
    `The wire would break ${label} (WIRE_PROTOCOL ${protocol}), at ${places(breaks)}`
  );
}

/**
 * The agents machines run: every published nightly's (shipped.ts). A machine
 * meets a hub built now while it is still on an older build, and it updates
 * through routes that hub must still answer: nightly 4670's agent asks
 * `/api/binary-updates/release` for its next build, so a hub without that
 * route leaves it on 4670 for good. Each agent's hub calls are read off its
 * source at its tag (agent-calls.ts); every one must find a route here,
 * hidden routes included, and every response it reads that its commit's
 * wire describes (`hubWireAt`) must still read (the app's compare, every enum
 * read open: the agent's TypeScript reads a value it does not know).
 *
 * The way through is the hub ↔ agent contract itself: an agent whose
 * `protocolRange` (core runtime.ts) no longer overlaps this hub's is one the
 * hub refuses to launch on and that never installs a build from it, so what
 * it calls no longer binds the hub.
 */
const RUNTIME = "packages/core/src/runtime.ts";
const PROTOCOL_RANGE =
  /export const protocolRange = \{ min: (\d+), max: (\d+) \}/u;
const rangeOf = (text: string, where: string): { max: number; min: number } => {
  const found = PROTOCOL_RANGE.exec(text);
  if (!found) {
    throw new Error(`${RUNTIME} at ${where} declares no protocolRange`);
  }
  return { min: Number(found[1]), max: Number(found[2]) };
};
const hubRange = rangeOf(
  await Bun.file(resolve(HUB, "../..", RUNTIME)).text(),
  "this tree"
);
/** A route path as the document keys it (`{id}`), as the hub's table writes it (`:id`). */
const asRoute = (path: string): HubRoute => ({
  method: "",
  path: path.replace(/\{([^}]+)\}/gu, ":$1"),
});
/** Each call no route answers now: the agents that make it, and where the newest builds it. */
const unanswered = new Map<string, { builds: string[]; site: string }>();
for (const nightly of agents.filter(({ commit }) => !ahead.has(commit))) {
  const show = (path: string): string =>
    git("show", `${nightly.commit}:${path}`);
  const range = rangeOf(show(RUNTIME), nightly.label);
  const calls = agentCalls(agentSourceAt(HUB, nightly.commit));
  if (calls.size === 0) {
    throw new Error(
      `No hub call was read from the agent of ${nightly.label} (${gitShort(HUB, nightly.commit)}): agent-calls.ts found no source under its ${AGENT_SOURCE}`
    );
  }
  const lost = [...calls].filter(
    ([pattern]) => routesFor(hubRoutes, pattern).length === 0
  );
  const read = z
    .object({
      components: z
        .object({ schemas: z.record(z.string(), z.unknown()).optional() })
        .optional(),
      paths: z.record(z.string(), z.unknown()).optional(),
    })
    .parse(hubWireAt(nightly.commit).schema);
  const asked = Object.fromEntries(
    Object.entries(read.paths ?? {}).filter(([path]) =>
      [...calls.keys()].some(
        (pattern) => routesFor([asRoute(path)], pattern).length > 0
      )
    )
  );
  const shapes = wireBreaks({ ...read, paths: asked }, sent as object, {
    frames: [],
    sent: new Set(),
    openBefore: new Set(Object.keys(read.components?.schemas ?? {})),
  });
  if (range.min > hubRange.max || range.max < hubRange.min) {
    if (lost.length || shapes.length) {
      console.log(
        `protocolRange ${hubRange.min}–${hubRange.max} no longer overlaps the agent of ${nightly.label} (${range.min}–${range.max}): ${lost.length + shapes.length} break${lost.length + shapes.length === 1 ? "" : "s"} against it allowed`
      );
    }
    continue;
  }
  for (const [pattern, sites] of lost) {
    const seen = unanswered.get(pattern);
    if (seen) {
      seen.builds.push(nightly.label);
    } else {
      unanswered.set(pattern, {
        builds: [nightly.label],
        site: `${sites[0]} at ${nightly.label}`,
      });
    }
  }
  if (shapes.length) {
    refused.push(
      `The wire would break the agent of ${nightly.label} (protocolRange ${range.min}–${range.max}), which machines run until they update, at ${places(shapes)}`
    );
  }
}
for (const [pattern, { builds, site }] of unanswered) {
  const one = builds.length === 1;
  refused.push(
    `The hub would no longer answer ${pattern}, which the ${one ? "agent" : "agents"} of ${builds.join(", ")} ${one ? "calls" : "call"} (${site}). A machine on ${one ? "that build" : "those builds"} calls it until it updates. Keep the route, or move protocolRange in ${RUNTIME} past ${one ? "that build's" : "those builds'"}.`
  );
}
if (refused.length) {
  rmSync(scratch, { recursive: true, force: true });
  const tabs = tabsRefused
    ? "\nKeep each readable by the dashboard tabs above (scripts/wire-compat.ts), or raise WIRE_PROTOCOL in packages/core/src/stream.ts in the same change: a tab on an older wire reloads itself."
    : "";
  console.error(`${refused.join("\n")}${tabs}\nNothing was written.`);
  process.exit(1);
}
console.log(
  `Wire checked against ${bases.map((base) => base.label).join(", ")}; agent routes against ${agents.map((agent) => agent.label).join(", ")}`
);

const outputs: [string, string][] = [
  [OUT, `${JSON.stringify(document, null, 2)}\n`],
  [join(dirname(OUT), "OpenEnums.swift"), swiftEnums],
  [join(dirname(OUT), "openapi-generator-config.yaml"), generatorConfig],
];
if (!check) {
  mkdirSync(dirname(OUT), { recursive: true });
  for (const [path, text] of outputs) {
    writeFileSync(path, text);
  }
}
rmSync(scratch, { recursive: true, force: true });
// The record is the wire every later check reads this commit by, so it is
// held to the code here. The Apple app's copies are not: they stay as the app
// last took them until its own work takes these.
if (check) {
  const current = await Promise.all(
    outputs.map(async ([path]) =>
      (await Bun.file(path).exists()) ? Bun.file(path).text() : undefined
    )
  );
  const stale = outputs.filter(([, text], index) => current[index] !== text);
  if (stale.length) {
    for (const [path] of stale) {
      console.error(
        `${relative(resolve(HUB, "../.."), path)} is out of date: run \`bun run openapi\` in packages/hub`
      );
    }
    process.exit(1);
  }
  console.log(
    `${relative(resolve(HUB, "../.."), dirname(OUT))}: the wire record is up to date`
  );
  process.exit(0);
}
console.log(
  `${operations.length} operations, ${Object.keys(components).length} schemas, ${unionsRewritten} nulls dropped, ${madeOptional} properties made optional, ${openEnums.size} open enums (${hoisted} inline uses named) → ${OUT}`
);
process.exit(0);
