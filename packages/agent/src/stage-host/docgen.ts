/**
 * Knowing a component's props (live components spec §6), from its source
 * inside the stage, with the tool each framework's Storybook uses, in
 * Storybook's argTypes shape (core `PropMeta`):
 *
 * - Svelte 5: svelte2tsx turns the component into TypeScript and
 *   TypeScript's checker reads its `$props()` type off the
 *   render function, imported types and all, and the destructured defaults
 *   (Storybook svelte-vite's `generateDocgen.ts`, the method ported here);
 * - Vue 3: vue-component-meta, the Vue team's, over the project's tsconfig;
 * - React, Preact, Solid: react-docgen, off the source alone, and in
 *   TypeScript react-docgen-typescript, whose checker says which props there
 *   are and every type react-docgen could not follow.
 *
 * These are CawCo's, bundled into the host; `svelte` and `vue` are the
 * project's own (their peers), required from the toolchain root as the host
 * runs there, and only when a file of theirs is read. The compiler they all
 * run on is the project's where it has the API they need, else CawCo's
 * (compiler.ts).
 *
 * Each file's props are kept by its content's hash: a read of a file that
 * has not changed costs a hash; an HMR update of it reads it again. The
 * reads themselves run in a process of their own ({@link readApart}): a
 * checker's program of some 3,600 files takes its thread seconds (5.5 s for
 * the dashboard's SessionPane), and on the stage's own, which a page's read
 * of its sheet starts as its first frame draws, that frame's fonts and
 * pictures and every next story waited for it.
 *
 * A prop typed with a token type is offered the design system's names
 * (core `TOKEN_TYPES`): a DTCG system's generated `tokens.ts` declares each
 * as a union of its names, read as the prop's options; a project whose
 * tokens are its Tailwind theme declares each as a template literal over
 * Tailwind's namespaces (`--color-${string}`), and its options are the
 * theme's names, read live from the stylesheet `design/manifest.json`
 * names, with Tailwind's own loader (design-tokens tailwind-theme.ts).
 */
// biome-ignore-all lint/suspicious/noBitwiseOperators: TypeScript's checker says what a type and a symbol are in bit flags (`ts.TypeFlags`, `ts.SymbolFlags`), read with `&`.
import { type ChildProcess, fork } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type ComponentDoc,
  type PropKind,
  type PropMeta,
  TOKEN_TYPES,
  type TokenKind,
  type TokenType,
} from "@cawco/core/stage";
import {
  readTailwindTheme,
  type TailwindTheme,
  TOKEN_NAMESPACES,
} from "@cawco/design-tokens/tailwind-theme";
import { Cache, Duration, Equal, Exit, Hash } from "effect";
import type TS from "typescript";
import { runPromise, runSync } from "../daemon-runtime";
import { fromPromise } from "../rejected";
import { compiler, type Ts } from "./compiler";
import { type TypeReach, typeReach, withoutUnread } from "./type-reach";

/** svelte2tsx's shims for the code it writes, read beside it at build time (build.ts). */
declare const __SVELTE_SHIMS__: string;

const root = process.cwd();

/**
 * The token kind a declared type is: one of the design system's generated
 * aliases ({@link TOKEN_TYPES}, `TokenColor`), alone or optional, as each
 * framework's reader prints the type. A qualified name (`import("…").TokenColor`)
 * is the same alias. Any other type is none.
 */
function tokenKindOf(text: string): TokenKind | undefined {
  const members = text
    .split("|")
    .map((one) => one.trim())
    .filter((one) => one !== "undefined" && one !== "null");
  const name = members.length === 1 ? members[0]?.replace(QUALIFIED, "") : "";
  return Object.entries(TOKEN_TYPES).find(([type]) => type === name)?.[1];
}
const QUALIFIED = /^(?:import\(["'][^"']*["']\)|[A-Za-z_$][\w$]*)\./u;

/** Each token kind's type. */
const TYPE_OF: Record<TokenKind, TokenType> = {
  "token-color": "TokenColor",
  "token-size": "TokenSize",
  "token-font": "TokenFont",
};
const isTokenKind = (kind: PropKind): kind is TokenKind => kind in TYPE_OF;

/** A template literal's member as a reader prints it: `` `--color-${string}` ``, the name before `-${string}` captured. */
const TEMPLATE_MEMBER = /^`--([\w-]+)-\$\{string\}`$/u;
/** A choice of literals inside a template literal, as TypeScript keeps it unexpanded: `${"spacing" | "radius"}`. */
const TEMPLATE_CHOICE = /\$\{((?:\s*"[\w-]*"\s*\|?)+)\}/u;

/** A type's text split at its top-level `|`, none inside a template literal's backticks. */
const unionMembers = (text: string): string[] => {
  const members: string[] = [];
  let quoted = false;
  let current = "";
  for (const char of text) {
    if (char === "`") {
      quoted = !quoted;
    }
    if (char === "|" && !quoted) {
      members.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  members.push(current.trim());
  return members.filter((one) => one && one !== "undefined" && one !== "null");
};

/** A template literal with a choice in it, one member a choice (`` `--${"a" | "b"}-${string}` `` is two). */
const expanded = (member: string): string[] => {
  const choice = TEMPLATE_CHOICE.exec(member);
  if (!choice) {
    return [member];
  }
  return (choice[1] ?? "")
    .split("|")
    .map((one) => one.trim().slice(1, -1))
    .flatMap((one) => expanded(member.replace(choice[0], one)));
};

/**
 * The token kind a template-literal type is, and the variable names it
 * takes (`--color-`): every member `` `--<namespace>-${string}` `` over one
 * kind's Tailwind namespaces, a project's prefix before it (`--tw-color-`).
 * Undefined for any other type. How a Tailwind project types a token prop:
 * readers print such an alias as its template, not its name.
 */
function templateTokenOf(
  text: string
): { kind: TokenKind; prefixes: string[] } | undefined {
  const members = unionMembers(text).flatMap(expanded);
  const named = members.map((one) => TEMPLATE_MEMBER.exec(one)?.[1]);
  const types = named.map((name) =>
    name
      ? Object.values(TYPE_OF).find((type) =>
          TOKEN_NAMESPACES[type].some(
            (space) =>
              name === space.slice(2) || name.endsWith(`-${space.slice(2)}`)
          )
        )
      : undefined
  );
  const [first] = types;
  if (!first || types.some((type) => type !== first)) {
    return;
  }
  return {
    kind: TOKEN_TYPES[first],
    prefixes: named.map((name) => `--${name}-`),
  };
}

/** A prop typed with a token alias, its names its options; an enum otherwise. */
const enumOf = (
  declared: string,
  raw: string,
  options: (string | number)[]
): { kind: PropKind; options: (string | number)[]; raw: string } => {
  const token = tokenKindOf(declared);
  return token
    ? {
        kind: token,
        raw: declared
          .split("|")
          .map((one) => one.trim())
          .filter((one) => one !== "undefined" && one !== "null")
          .join(" | "),
        options,
      }
    : { kind: "enum", raw, options };
};

/** One prop. */
const prop = (
  name: string,
  kind: PropKind,
  raw: string,
  rest: {
    defaultValue?: string | null;
    description?: string | null;
    options?: (string | number)[];
    required: boolean;
  }
): PropMeta => ({
  name,
  type: { name: kind, raw },
  required: rest.required,
  defaultValue: rest.defaultValue ?? null,
  description: rest.description?.trim() || null,
  ...(rest.options ? { options: rest.options } : {}),
});

/** A literal union's members, as values; null when any member is no string or number literal. */
const literals = (members: string[]): (string | number)[] | null => {
  const values: (string | number)[] = [];
  for (const member of members) {
    const text = member.trim();
    if (QUOTED.test(text)) {
      values.push(text.slice(1, -1));
    } else if (NUMBER.test(text)) {
      values.push(Number(text));
    } else {
      return null;
    }
  }
  return values.length > 0 ? values : null;
};
const QUOTED = /^(["'`]).*\1$/su;
const NUMBER = /^-?\d+(?:\.\d+)?$/u;
/** Types a framework's content goes by: a slot, never an arg. */
const SLOT_TYPE = /^(?:Snippet|ReactNode|ReactElement|JSX\.Element|VNode)\b/u;

/* --- The project's tsconfig ------------------------------------------ */

/** A tsconfig read whole, what it extends and the files it includes, a component's among them. */
const parsedConfig = (ts: Ts, config: string): TS.ParsedCommandLine =>
  ts.parseJsonConfigFileContent(
    ts.readConfigFile(config, ts.sys.readFile).config,
    ts.sys,
    dirname(config),
    undefined,
    config,
    undefined,
    [".svelte", ".vue"].map((extension) => ({
      extension,
      isMixedContent: true,
      scriptKind: ts.ScriptKind.Deferred,
    }))
  );

/**
 * The tsconfig `file` is read by, found as an editor finds it: the nearest
 * one up from it, or, where that includes no such file and names other
 * projects (`references`), the first of those that does. Vite's and Vue's
 * starters write a `tsconfig.json` of references alone, whose options are
 * TypeScript's defaults: read by it, a Vue component lost every prop typed
 * in another file. Undefined where the project has none.
 */
function configOf(ts: Ts, file: string): string | undefined {
  const nearest =
    ts.findConfigFile(dirname(file), ts.sys.fileExists) ??
    ts.findConfigFile(dirname(file), ts.sys.fileExists, "jsconfig.json");
  const wanted = file.split(sep).join("/");
  const seen = new Set<string>();
  const including = (config: string): string | undefined => {
    if (seen.has(config) || !ts.sys.fileExists(config)) {
      return;
    }
    seen.add(config);
    const { fileNames, projectReferences = [] } = parsedConfig(ts, config);
    if (fileNames.includes(wanted)) {
      return config;
    }
    for (const named of projectReferences) {
      const found = including(ts.resolveProjectReferencePath(named));
      if (found) {
        return found;
      }
    }
  };
  return nearest && (including(nearest) ?? nearest);
}

/* --- Svelte: svelte2tsx and TypeScript's checker --------------------- */

/**
 * The checker's state between reads, for as long as their process
 * stands ({@link holdCheckers}): the program last built, which the next one is
 * built from (`oldProgram`), and the sources it was built of, by name. A
 * source is reused only as the same object, so TypeScript reuses the
 * structure around it. Only the last program's sources are kept, each with
 * what of its imports was left out of it ({@link typeReach}).
 */
interface CheckerCache {
  files: Map<string, { at: number; cut: string; source: TS.SourceFile }>;
  options?: TS.CompilerOptions;
  program?: TS.Program;
  /** Each of the project's modules as it is written, which {@link typeReach} follows its names through. */
  written: Map<string, { at: number; source: TS.SourceFile }>;
}
const checkerCache: CheckerCache = { files: new Map(), written: new Map() };
/** svelte2tsx's shims, as a file the program reads beside the host. */
const SHIMS = join(root, ".cawco", "stage", "svelte-shims-v4.d.ts");

/** A `.svelte` file as TypeScript, through svelte2tsx: named `<file>.tsx`, as Storybook names it. */
const SVELTE_TSX = /\.svelte\.[jt]sx$/u;
const TS_SCRIPT = /<script\s[^>]*?lang=(["'])(ts|typescript)\1/u;

/** The project's compiler options for `file`, its tsconfig's, with docgen's own forced over them (Storybook's). */
function svelteOptions(ts: Ts, file: string): TS.CompilerOptions {
  const forced: TS.CompilerOptions = {
    sourceMap: false,
    noEmit: true,
    strict: true,
    allowJs: true,
    checkJs: true,
    skipLibCheck: true,
    skipDefaultLibCheck: true,
  };
  const config = configOf(ts, file);
  return config ? { ...parsedConfig(ts, config).options, ...forced } : forced;
}

/** A `.svelte` file's text as TypeScript's or JavaScript's. */
type ToTsx = (text: string, isTs: boolean) => string;

/** When file `name` was last written; 0 for one that is gone. */
const writtenAt = (ts: Ts, name: string): number =>
  ts.sys.getModifiedTime?.(name)?.getTime() ?? 0;

/** The file on disk a source of the program's is made from: a `.svelte.tsx` is its `.svelte` through svelte2tsx. */
const realFile = (name: string): string =>
  SVELTE_TSX.test(name) ? name.slice(0, -4) : name;

/** What source `name` is read as, where its name doesn't say: a component as its script is, JavaScript for one in it, so the checker reads its JSDoc types. */
function scriptKind(ts: Ts, name: string): TS.ScriptKind | undefined {
  if (!SVELTE_TSX.test(name)) {
    return;
  }
  return TS_SCRIPT.test(ts.sys.readFile(realFile(name)) ?? "")
    ? ts.ScriptKind.TS
    : ts.ScriptKind.JS;
}

/** Source `name` as it is written, kept by its file's time; undefined where there is none. */
function writtenSource(
  ts: Ts,
  name: string,
  toTsx: ToTsx
): TS.SourceFile | undefined {
  const at = writtenAt(ts, realFile(name));
  const hit = checkerCache.written.get(name);
  if (hit?.at === at) {
    return hit.source;
  }
  const text = ts.sys.readFile(realFile(name));
  if (text === undefined) {
    return;
  }
  const source = ts.createSourceFile(
    name,
    SVELTE_TSX.test(name) ? toTsx(text, TS_SCRIPT.test(text)) : text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(ts, name)
  );
  checkerCache.written.set(name, { at, source });
  return source;
}

/** The compiler host: every source kept by its file's time, and by what of its imports `reach` leaves in it. */
function checkerHost(
  ts: Ts,
  options: TS.CompilerOptions,
  toTsx: ToTsx,
  reach: TypeReach
): TS.CompilerHost {
  const base = ts.createCompilerHost(options);
  const make = (
    name: string,
    version: TS.ScriptTarget | TS.CreateSourceFileOptions,
    followed: ReadonlySet<TS.Node> | undefined
  ): TS.SourceFile | undefined => {
    if (name === SHIMS) {
      return ts.createSourceFile(name, __SVELTE_SHIMS__, version, true);
    }
    if (!(followed || SVELTE_TSX.test(name))) {
      const text = base.readFile(name);
      return text === undefined
        ? undefined
        : ts.createSourceFile(name, text, version, true);
    }
    const written = writtenSource(ts, name, toTsx);
    return written && followed
      ? ts.createSourceFile(
          name,
          withoutUnread(ts, written, followed),
          version,
          true,
          scriptKind(ts, name)
        )
      : written;
  };
  return {
    ...base,
    fileExists: (name) => name === SHIMS || base.fileExists(realFile(name)),
    readFile: (name) =>
      name === SHIMS ? __SVELTE_SHIMS__ : base.readFile(name),
    getSourceFile: (name, version) => {
      const followed = reach.get(name);
      const cut = [...(followed ?? [])].map((node) => node.pos).join(",");
      const at = name === SHIMS ? 0 : writtenAt(ts, realFile(name));
      const hit = checkerCache.files.get(name);
      const isPackages = name.includes(`${sep}node_modules${sep}`);
      if (hit?.cut === cut && (hit.at === at || isPackages)) {
        return hit.source;
      }
      const source = make(name, version, followed);
      if (source) {
        checkerCache.files.set(name, { at, cut, source });
      }
      return source;
    },
    writeFile: () => undefined,
  };
}

/** The program of `rootNames`, built from the last one and kept for the next, with only its own sources ({@link CheckerCache}); of a module `reach` names, only the imports it follows. */
function programOf(
  ts: Ts,
  rootNames: string[],
  options: TS.CompilerOptions,
  toTsx: ToTsx = (text) => text,
  reach: TypeReach = new Map()
): TS.Program {
  const program = ts.createProgram({
    rootNames,
    options,
    host: checkerHost(ts, options, toTsx, reach),
    oldProgram: checkerCache.program,
  });
  checkerCache.program = program;
  const built = new Set(program.getSourceFiles().map((one) => one.fileName));
  for (const name of checkerCache.files.keys()) {
    if (!built.has(name)) {
      checkerCache.files.delete(name);
      checkerCache.written.delete(name);
    }
  }
  return program;
}

/** What component `target`'s props type stands on ({@link typeReach}), its imports resolved as the program resolves them; nothing left out of a component in JavaScript, whose types stand in its comments. */
function propsReach(
  ts: Ts,
  target: string,
  options: TS.CompilerOptions,
  toTsx: ToTsx,
  render: string
): TypeReach {
  if (scriptKind(ts, target) !== ts.ScriptKind.TS) {
    return new Map();
  }
  const host = checkerHost(ts, options, toTsx, new Map());
  const resolutions = ts.createModuleResolutionCache(
    root,
    (name) => name,
    options
  );
  return typeReach(ts, target, [render], render, {
    parse: (name) =>
      SCRIPT.test(name) ? writtenSource(ts, name, toTsx) : undefined,
    resolve: (specifier, from) =>
      ts.resolveModuleName(specifier, from, options, host, resolutions)
        .resolvedModule?.resolvedFileName,
  });
}
/** A module with types written in it. */
const SCRIPT = /\.[cm]?tsx?$/u;

/** A checked type as one of the kinds, its raw text, and an enum's values. */
function svelteKind(
  ts: Ts,
  checker: TS.TypeChecker,
  type: TS.Type
): { kind: PropKind; options?: (string | number)[]; raw: string } {
  const members = (type.isUnion() ? type.types : [type]).filter(
    (one) => !(one.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void))
  );
  const raw = members.map((one) => checker.typeToString(one)).join(" | ");
  const named = type.aliasSymbol?.getName() ?? checker.typeToString(type);
  if (
    SLOT_TYPE.test(named) ||
    members.some((one) => SLOT_TYPE.test(checker.typeToString(one)))
  ) {
    return { kind: "slot", raw };
  }
  const flags = members.reduce((all, one) => all | one.flags, 0);
  if (members.every((one) => one.flags & ts.TypeFlags.BooleanLike)) {
    return { kind: "boolean", raw: "boolean" };
  }
  const literalValues = members.flatMap((one) =>
    one.isStringLiteral() || one.isNumberLiteral() ? [one.value] : []
  );
  if (literalValues.length === members.length) {
    // The type as declared (`TokenColor | undefined`): TypeScript keeps an
    // alias's name in a union it is part of.
    return enumOf(checker.typeToString(type), raw, literalValues);
  }
  // A token type with no literal members: a Tailwind theme's, its names
  // filled in from the theme ({@link withTokenNames}).
  const token =
    templateTokenOf(raw)?.kind ?? tokenKindOf(checker.typeToString(type));
  if (token) {
    return { kind: token, raw };
  }
  if (members.some((one) => one.getCallSignatures().length > 0)) {
    return { kind: "function", raw };
  }
  const scalar = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike;
  if (members.every((one) => one.flags & scalar)) {
    return { kind: flags & ts.TypeFlags.StringLike ? "string" : "number", raw };
  }
  if (
    members.length === 1 &&
    members[0]?.flags &&
    members[0].flags & ts.TypeFlags.Object
  ) {
    const array = checker.getIndexTypeOfType(members[0], ts.IndexKind.Number);
    return { kind: array ? "array" : "object", raw };
  }
  return { kind: "other", raw };
}

/**
 * A prop's declaration in the project's own code; undefined when every
 * declaration of it stands in a package's types, an element's attribute
 * and no prop of the component's (Storybook's rule for `svelte/elements`,
 * react-docgen-typescript's `propFilter` for the rest). SvelteKit's
 * `data-sveltekit-*`, added to every element, were listed in the
 * inspector as five props of a component that takes `HTMLAttributes`.
 * One the component names again (its `oncancel`) is its own, read by its
 * own declaration, never as the intersection with the element's.
 */
const ownDeclaration = (
  checker: TS.TypeChecker,
  symbol: TS.Symbol
): TS.Declaration | undefined => {
  // The symbols a mapped type's property was made from (its synthetic
  // origin, an `Omit` or `Pick` of the props), by the checker's own API.
  const roots = checker.getRootSymbols(symbol);
  return [
    ...(symbol.declarations ?? []),
    ...roots.flatMap((origin) => origin.declarations ?? []),
  ].find(
    (one) =>
      !one
        .getSourceFile()
        .fileName.split(sep)
        .join("/")
        .includes("/node_modules/")
  );
};

/** The destructured defaults of `let { a = 1 }: Props = $props()` in svelte2tsx's render function, as their source. */
function svelteDefaults(
  ts: Ts,
  render: TS.FunctionDeclaration
): Map<string, string> {
  const found = new Map<string, string>();
  render.body?.forEachChild((node) => {
    if (!ts.isVariableStatement(node)) {
      return;
    }
    for (const declaration of node.declarationList.declarations) {
      const call = declaration.initializer;
      const fromProps =
        call &&
        ts.isCallExpression(call) &&
        ts.isIdentifier(call.expression) &&
        call.expression.text === "$props";
      if (fromProps && ts.isObjectBindingPattern(declaration.name)) {
        for (const element of declaration.name.elements) {
          if (element.initializer) {
            found.set(
              (element.propertyName ?? element.name).getText(),
              element.initializer.getText()
            );
          }
        }
      }
    }
  });
  return found;
}

async function svelteDoc(
  file: string
): Promise<Omit<ComponentDoc, "file" | "name">> {
  const ts = compiler();
  const { svelte2tsx, internalHelpers } = await import("svelte2tsx/index.js");
  const target = `${file}.tsx`;
  checkerCache.options ??= svelteOptions(ts, file);
  const toTsx: ToTsx = (text, isTsFile) =>
    svelte2tsx(text, { isTsFile, mode: "dts" }).code;
  const program = programOf(
    ts,
    [SHIMS, target],
    checkerCache.options,
    toTsx,
    propsReach(
      ts,
      target,
      checkerCache.options,
      toTsx,
      internalHelpers.renderName
    )
  );
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(target);
  const render = source?.statements.find(
    (statement): statement is TS.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) &&
      statement.name?.text === internalHelpers.renderName
  );
  const signature = render && checker.getSignatureFromDeclaration(render);
  const declaration = signature?.getDeclaration();
  const returned = signature && checker.getReturnTypeOfSignature(signature);
  const propsSymbol = returned?.getProperty("props");
  if (!(render && declaration && propsSymbol)) {
    return { props: [], types: "checked" };
  }
  const defaults = svelteDefaults(ts, render);
  const propsType = checker.getTypeOfSymbolAtLocation(propsSymbol, declaration);
  const props = propsType
    .getProperties()
    .flatMap((symbol) => {
      const own = ownDeclaration(checker, symbol);
      return own ? [{ symbol, own }] : [];
    })
    .map(({ symbol, own }) => {
      const name = symbol.getName();
      const typed =
        ts.isPropertySignature(own) && own.type
          ? checker.getTypeFromTypeNode(own.type)
          : checker.getTypeOfSymbolAtLocation(symbol, declaration);
      const { kind, raw, options } = svelteKind(ts, checker, typed);
      return prop(name, kind, raw, {
        required: (symbol.flags & ts.SymbolFlags.Optional) === 0,
        defaultValue: defaults.get(name) ?? null,
        description: ts.displayPartsToString(
          symbol.getDocumentationComment(checker)
        ),
        ...(options ? { options } : {}),
      });
    });
  return { props, types: "checked" };
}

/* --- Vue: vue-component-meta --------------------------------------- */

type Checker = ReturnType<typeof import("vue-component-meta").createChecker>;
/** Each tsconfig's vue-component-meta checker (a TypeScript language service of its own). */
const vueCheckers = new Map<string, Checker>();

/** An enum schema's literal members (vue-component-meta's `PropertyMetaSchema`), `undefined` left out; null when it is no enum of literals. */
function vueEnum(schema: unknown): (string | number)[] | null {
  if (!(
    typeof schema === "object" &&
    schema !== null &&
    "kind" in schema &&
    schema.kind === "enum" &&
    "schema" in schema &&
    Array.isArray(schema.schema)
  )) {
    return null;
  }
  return literals(
    schema.schema
      .map((one) =>
        typeof one === "string"
          ? one
          : String(
              (typeof one === "object" && one !== null && "value" in one
                ? one.value
                : undefined) ?? "\0"
            )
      )
      .filter((one) => one !== "undefined" && one !== "null")
  );
}

/** A Vue prop's schema as one of the kinds: its enum's string and number members, never `undefined`. */
function vueKind(
  type: string,
  schema: unknown
): { kind: PropKind; options?: (string | number)[]; raw: string } {
  const members = type
    .split("|")
    .map((one) => one.trim())
    .filter((one) => one !== "undefined");
  const raw = members.join(" | ");
  if (SLOT_TYPE.test(raw)) {
    return { kind: "slot", raw };
  }
  if (
    members.every(
      (one) => one === "boolean" || one === "true" || one === "false"
    )
  ) {
    return { kind: "boolean", raw: "boolean" };
  }
  // A template literal over a token kind's namespaces, before its backticks read as a literal.
  const template = templateTokenOf(raw);
  if (template) {
    return { kind: template.kind, raw };
  }
  const options = literals(members);
  if (options) {
    return { kind: "enum", raw, options };
  }
  const shape =
    typeof schema === "object" && schema !== null && "kind" in schema
      ? schema.kind
      : undefined;
  // An alias prints as its name; its members are the schema's.
  const named = vueEnum(schema);
  if (named) {
    return enumOf(raw, raw, named);
  }
  // A token alias with no literal members: its names filled in from the theme.
  const token = tokenKindOf(raw);
  if (token) {
    return { kind: token, raw };
  }
  if (members.every((one) => one === "string" || one === "number")) {
    return { kind: members.includes("string") ? "string" : "number", raw };
  }
  if (shape === "event") {
    return { kind: "function", raw };
  }
  if (shape === "array") {
    return { kind: "array", raw };
  }
  if (shape === "object") {
    return { kind: "object", raw };
  }
  return { kind: raw.includes("=>") ? "function" : "other", raw };
}

async function vueDoc(
  file: string,
  text: string
): Promise<Omit<ComponentDoc, "file" | "name">> {
  const ts = compiler();
  const meta = await import("vue-component-meta");
  const config = configOf(ts, file);
  const key = config ?? root;
  let checker = vueCheckers.get(key);
  if (!checker) {
    checker = config
      ? meta.createChecker(config, { schema: true })
      : meta.createCheckerByJson(
          root,
          { include: ["**/*.vue"] },
          { schema: true }
        );
    vueCheckers.set(key, checker);
  }
  checker.updateFile(file, text);
  const read = checker.getComponentMeta(file);
  const props = read.props
    .filter((one) => !one.global)
    .map((one) => {
      const { kind, raw, options } = vueKind(one.type, one.schema);
      return prop(one.name, kind, raw, {
        required: one.required,
        defaultValue: one.default ?? null,
        description: one.description,
        ...(options ? { options } : {}),
      });
    });
  const slots = read.slots.map((one) =>
    prop(one.name, "slot", one.type, {
      required: false,
      description: one.description,
    })
  );
  return { props: [...props, ...slots], types: "checked" };
}

/* --- React: react-docgen, then react-docgen-typescript --------------- */

interface DocgenType {
  elements?: DocgenType[];
  name: string;
  raw?: string;
  /** A signature's own kind (`function`), where react-docgen says it. */
  type?: string;
  value?: unknown;
}
interface DocgenProp {
  defaultValue?: { value?: unknown };
  description?: string;
  flowType?: DocgenType;
  required?: boolean;
  tsType?: DocgenType;
  type?: DocgenType;
}
interface DocgenDoc {
  displayName?: string;
  props?: Record<string, DocgenProp>;
}

/** The type names react-docgen writes when it has read a type through. Any other bare name is one it could not follow. */
const RESOLVED = new Set([
  "string",
  "number",
  "boolean",
  "bool",
  "union",
  "literal",
  "signature",
  "Array",
  "tuple",
  "intersection",
  "any",
  "unknown",
  "null",
  "undefined",
  "void",
  "Function",
  "object",
  "Object",
  "Record",
  "enum",
  "node",
  "element",
  "elementType",
  "func",
  "shape",
  "exact",
  "arrayOf",
  "objectOf",
  "instanceOf",
  "oneOfType",
  "array",
  "symbol",
  "custom",
  "ReactNode",
  "ReactElement",
  "JSX.Element",
]);

/** A react-docgen type (TypeScript's, Flow's or PropTypes') as one of the kinds. */
function reactKind(type: DocgenType): {
  kind: PropKind;
  options?: (string | number)[];
  raw: string;
} {
  const raw = type.raw ?? type.name;
  const members =
    type.name === "union" || type.name === "enum"
      ? (type.elements ?? (Array.isArray(type.value) ? type.value : []))
      : [type];
  const real = members.filter(
    (one) => !(one.name === "undefined" || one.name === "null")
  );
  if (SLOT_TYPE.test(raw) || type.name === "node" || type.name === "element") {
    return { kind: "slot", raw };
  }
  // A template literal over a token kind's namespaces: react-docgen reads an
  // imported alias through to it, as a literal whose value is the template,
  // and react-docgen-typescript prints its expansion.
  const shown = type.name === "literal" ? String(type.value ?? "") : raw;
  const template = templateTokenOf(shown);
  if (template) {
    return { kind: template.kind, raw: shown };
  }
  if (real.every((one) => one.name === "boolean" || one.name === "bool")) {
    return { kind: "boolean", raw: "boolean" };
  }
  const options = literals(
    real.map((one) =>
      one.name === "literal" || type.name === "enum"
        ? String(one.value ?? "")
        : "\0"
    )
  );
  if (options) {
    // react-docgen-typescript's `raw` is the type as declared (`TokenColor`).
    return enumOf(raw, raw, options);
  }
  const token = tokenKindOf(raw);
  if (token) {
    return { kind: token, raw };
  }
  if (real.every((one) => one.name === "string" || one.name === "number")) {
    return {
      kind: real.some((one) => one.name === "string") ? "string" : "number",
      raw,
    };
  }
  return { kind: structuralKind(type, raw), raw };
}

/** The kinds react-docgen's structural type names are. */
const STRUCTURAL: Record<string, PropKind> = {
  func: "function",
  Array: "array",
  arrayOf: "array",
  array: "array",
  shape: "object",
  object: "object",
  signature: "object",
};

/** A type that is no scalar, enum or slot: a function (a signature of one, or an arrow), an array, an object, or other. */
const structuralKind = (type: DocgenType, raw: string): PropKind => {
  if (
    (type.name === "signature" && type.type === "function") ||
    raw.includes("=>")
  ) {
    return "function";
  }
  return STRUCTURAL[type.name] ?? (raw.endsWith("[]") ? "array" : "other");
};

/** The type react-docgen read of a prop; undefined where it read none, or stopped at a bare name it could not follow. */
const followedType = (one: DocgenProp | undefined): DocgenType | undefined => {
  const type = one?.tsType ?? one?.flowType;
  if (!type) {
    return one?.type;
  }
  return type.raw || RESOLVED.has(type.name) ? type : undefined;
};
const TS_FILE = /\.[cm]?tsx?$/u;

/** The doc of the component the story imports: by its name, else the file's default, else its first. */
const pick = <T extends { displayName?: string }>(
  docs: T[],
  name: string
): T | undefined => docs.find((one) => one.displayName === name) ?? docs[0];

async function reactDoc(
  file: string,
  text: string,
  name: string
): Promise<Omit<ComponentDoc, "file" | "name">> {
  const docgen = await import("react-docgen");
  let docs: DocgenDoc[] = [];
  try {
    docs = docgen.parse(text, {
      filename: file,
      babelOptions: { babelrc: false, configFile: false, root },
    });
  } catch {
    docs = [];
  }
  const doc = pick(docs, name);
  // In TypeScript the checker says which props there are: react-docgen reads
  // one file, and drops without a word each prop an imported type gives.
  const typed = TS_FILE.test(file) ? await typedDoc(file, name) : undefined;
  if (typed) {
    return {
      types: "checked",
      props: Object.values(typed.props).map((one) => {
        const read = doc?.props?.[one.name];
        const { kind, raw, options } = reactKind(
          followedType(read) ?? {
            name: one.type.name,
            raw: one.type.raw ?? one.type.name,
            value: one.type.value,
          }
        );
        const written = read?.defaultValue?.value ?? one.defaultValue?.value;
        return prop(one.name, kind, raw, {
          required: one.required,
          defaultValue: written === undefined ? null : String(written),
          description: one.description,
          ...(options ? { options } : {}),
        });
      }),
    };
  }
  if (!doc) {
    return {
      props: [],
      types: "unknown",
      note: `No component react-docgen recognises is exported from ${relative(root, file)}.`,
    };
  }
  return {
    types: "checked",
    props: Object.entries(doc.props ?? {}).map(([key, one]) => {
      const type = one.tsType ?? one.flowType ?? one.type ?? { name: "other" };
      const { kind, raw, options } = reactKind(type);
      return prop(key, kind, raw, {
        required: one.required ?? false,
        defaultValue:
          typeof one.defaultValue?.value === "string"
            ? one.defaultValue.value
            : null,
        description: one.description ?? null,
        ...(options ? { options } : {}),
      });
    }),
  };
}

/** Component `name` of TypeScript file `file` as react-docgen-typescript reads it, on the program kept between reads; undefined where it finds none. */
async function typedDoc(file: string, name: string) {
  const ts = compiler();
  const typed = await import("react-docgen-typescript");
  const config = configOf(ts, file);
  const options = config
    ? parsedConfig(ts, config).options
    : { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.Latest };
  const docs = typed
    .withCompilerOptions(options, TYPED_OPTIONS)
    .parseWithProgramProvider(file, () => programOf(ts, [file], options));
  return pick(docs, name);
}

/** react-docgen-typescript's options: unions of literals as enums, the component's own props only (none of the DOM's). */
const TYPED_OPTIONS = {
  // Its content is a slot, documented or not.
  skipChildrenPropWithoutDoc: false,
  shouldExtractLiteralValuesFromEnum: true,
  shouldRemoveUndefinedFromOptional: true,
  savePropValueAsString: true,
  propFilter: (one: { parent?: { fileName: string } }) =>
    !one.parent?.fileName.includes("node_modules"),
};

/* --- A Tailwind theme's names --------------------------------------- */

/** The repository the stage runs in: the first folder from the toolchain root up that holds git's `.git`; the toolchain root when none does. */
const repository = (() => {
  let at = root;
  while (!existsSync(join(at, ".git")) && dirname(at) !== at) {
    at = dirname(at);
  }
  return existsSync(join(at, ".git")) ? at : root;
})();

/** The stylesheet `design/manifest.json` names as the system's Tailwind theme, from the repository's root; undefined when it names none. */
const themeEntry = (): string | undefined => {
  try {
    const manifest: unknown = JSON.parse(
      readFileSync(join(repository, "design", "manifest.json"), "utf8")
    );
    return typeof manifest === "object" &&
      manifest !== null &&
      "tailwind" in manifest &&
      typeof manifest.tailwind === "string"
      ? manifest.tailwind
      : undefined;
  } catch {
    // No manifest, or one that is no JSON: no theme to read.
    return undefined;
  }
};

/** A stylesheet's text by its path from the repository's root (or an absolute one inside it); undefined when there is none. */
const sheetText = (path: string): string | undefined => {
  const full = isAbsolute(path) ? path : join(repository, path);
  const from = relative(repository, full);
  if (from.startsWith("..") || isAbsolute(from)) {
    return;
  }
  try {
    return readFileSync(full, "utf8");
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error.code === "ENOENT" || error.code === "EISDIR")
    ) {
      return;
    }
    throw error;
  }
};

const hashOf = (text: string | undefined): string =>
  createHash("sha1")
    .update(text ?? "\0")
    .digest("hex");

/** The theme as last read: its entry, the hash of each stylesheet it read (null when it did not load: read again on the next ask), and its names or why it did not load. */
interface ThemeRead {
  entry: string;
  read: Promise<{
    hashes: [path: string, hash: string][] | null;
    theme: TailwindTheme | { problem: string };
  }>;
}
let themeRead: ThemeRead | undefined;

/** The project's Tailwind theme, read again only when a stylesheet it read has changed; undefined when its manifest names none. */
async function tailwindTheme(): Promise<
  TailwindTheme | { problem: string } | undefined
> {
  const entry = themeEntry();
  if (!entry) {
    return;
  }
  if (themeRead?.entry === entry) {
    const last = await themeRead.read;
    if (
      last.hashes?.every(([path, hash]) => hashOf(sheetText(path)) === hash)
    ) {
      return last.theme;
    }
  }
  const read = (async () => {
    try {
      const theme = await readTailwindTheme(entry, (path) =>
        Promise.resolve(sheetText(path))
      );
      return {
        theme,
        hashes: theme.files
          .filter((path) => !path.startsWith("tailwindcss/"))
          .map((path): [string, string] => [path, hashOf(sheetText(path))]),
      };
    } catch (error) {
      return {
        theme: {
          problem: `The Tailwind theme at ${entry} does not load: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
        },
        hashes: null,
      };
    }
  })();
  themeRead = { entry, read };
  return (await read).theme;
}

/**
 * A doc whose token props have no options yet (a Tailwind theme's types,
 * {@link templateTokenOf}) with the theme's names filled in, read live: an
 * alias is offered its kind's names, a template only those it takes. A
 * theme that does not load says so in the doc's note.
 */
async function withTokenNames(doc: ComponentDoc): Promise<ComponentDoc> {
  const open = doc.props.some(
    (one) => isTokenKind(one.type.name) && one.options === undefined
  );
  if (!open) {
    return doc;
  }
  const theme = await tailwindTheme();
  if (!theme || "problem" in theme) {
    const why =
      theme?.problem ??
      "No Tailwind theme is named in design/manifest.json, so its token props are offered no names.";
    return { ...doc, note: doc.note ? `${doc.note} ${why}` : why };
  }
  return {
    ...doc,
    props: doc.props.map((one) => {
      if (!isTokenKind(one.type.name) || one.options !== undefined) {
        return one;
      }
      const type = TYPE_OF[one.type.name];
      const prefixes = templateTokenOf(one.type.raw)?.prefixes;
      const names = theme.names[type];
      return {
        ...one,
        options: prefixes
          ? names.filter((name) =>
              prefixes.some((prefix) => name.startsWith(prefix))
            )
          : names,
      };
    }),
  };
}

/* --- The one door ---------------------------------------------------- */

/**
 * One ask for a component's props: its key (`file#name`) and its content's
 * hash, which it is equal and hashed by, with what its read needs.
 */
class PropsAsk implements Equal.Equal {
  readonly key: string;
  readonly hash: string;
  readonly file: string;
  readonly name: string;
  readonly text: string;

  constructor(
    key: string,
    hash: string,
    read: { file: string; name: string; text: string }
  ) {
    this.key = key;
    this.hash = hash;
    this.file = read.file;
    this.name = read.name;
    this.text = read.text;
  }

  [Equal.symbol](that: Equal.Equal): boolean {
    return (
      that instanceof PropsAsk &&
      that.key === this.key &&
      that.hash === this.hash
    );
  }

  [Hash.symbol](): number {
    return Hash.string(`${this.key}\0${this.hash}`);
  }
}

/**
 * Each component's props by its content's hash, kept from the moment they
 * are asked for: the reads that arrive while its checker runs (a page's
 * sheet, the daemon's stories, an agent's) share that one run. Kept only
 * once read, four reads after an edit built four programs and checkers. One
 * key's read of an older content is let go once another is asked for
 * ({@link keptHash}), and one whose process ended under it as it fails, so
 * the next ask reads it again.
 */
const kept = runSync(
  Cache.makeWith((ask: PropsAsk) => fromPromise(() => readApart(ask)), {
    capacity: Number.POSITIVE_INFINITY,
    timeToLive: (exit) =>
      Exit.isSuccess(exit) ? Duration.infinity : Duration.zero,
  })
);

/** The content hash each component's kept props were read from, by its key. */
const keptHash = new Map<string, string>();

const SVELTE = /\.svelte$/u;
const VUE = /\.vue$/u;

/** A component's name by its file: `StatTile.svelte` is StatTile. */
const nameOf = (file: string): string =>
  (file.split(sep).at(-1) ?? file).replace(EXTENSION, "");
const EXTENSION = /\.[^.]+$/u;

/**
 * Component `file`'s props (absolute; `name` the export a story imports,
 * for a file of several), read again only when its content changed. A read
 * that fails says why in `note`, never thrown: a sheet still mounts.
 */
export function propsOf(
  file: string,
  name = nameOf(file)
): Promise<ComponentDoc> {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    return Promise.resolve({
      file: relative(root, file),
      name,
      props: [],
      types: "unknown",
      note: `${relative(root, file)} could not be read: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
  const hash = createHash("sha1").update(text).digest("hex");
  const key = `${file}#${name}`;
  const was = keptHash.get(key);
  if (was !== undefined && was !== hash) {
    runSync(
      Cache.invalidate(kept, new PropsAsk(key, was, { file, name, text }))
    );
  }
  keptHash.set(key, hash);
  // The promise edge of the kept read.
  return runPromise(
    Cache.get(kept, new PropsAsk(key, hash, { file, name, text }))
  )
    .catch((error: unknown) => unread(file, name, error))
    .then(withTokenNames);
}

/** Component `file`'s props where their read failed: none, and why in `note`. */
const unread = (file: string, name: string, error: unknown): ComponentDoc => ({
  file: relative(root, file),
  name,
  props: [],
  types: "unknown",
  note: `Its props could not be read: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
});

/* --- The readers' process ------------------------------------------- */

/** The environment variable that says this run of the host is the readers' process ({@link answerDocgen}). */
export const DOCGEN_CHILD = "CAWCO_STAGE_DOCGEN";

/** One read asked of the readers' process. */
interface ReadAsk {
  file: string;
  id: number;
  name: string;
  text: string;
}
/** Its answer. */
interface ReadAnswer {
  doc: ComponentDoc;
  id: number;
}

/** The readers' process while it stands, and each read asked of it and not answered yet. */
interface Readers {
  readonly child: ChildProcess;
  readonly waiting: Map<
    number,
    { done: (doc: ComponentDoc) => void; failed: (error: Error) => void }
  >;
}
let readers: Readers | undefined;
let asks = 0;

/**
 * The readers' process, started by the first read asked of it: the host's
 * own file and runtime with {@link DOCGEN_CHILD} set, as a build's is
 * (host.ts `answerBuild`). Ended, each read it still owed fails.
 */
function readersUp(): Readers {
  if (readers) {
    return readers;
  }
  const child = fork(fileURLToPath(import.meta.url), [], {
    cwd: root,
    execPath: process.execPath,
    env: { ...process.env, [DOCGEN_CHILD]: "1" },
    stdio: ["ignore", 2, 2, "ipc"],
  });
  const up: Readers = { child, waiting: new Map() };
  child.on("message", (said) => {
    const { id, doc } = said as ReadAnswer;
    up.waiting.get(id)?.done(doc);
    up.waiting.delete(id);
  });
  const ended = (why: string) => {
    if (readers === up) {
      readers = undefined;
    }
    for (const { failed } of up.waiting.values()) {
      failed(new Error(why));
    }
    up.waiting.clear();
  };
  child.once("error", (error) => ended(error.message));
  child.once("exit", (code, signal) =>
    ended(`the process reading them ended (${signal ?? `exit code ${code}`})`)
  );
  readers = up;
  return up;
}

/** `ask` read in the readers' process, which stands at least until it answers. */
async function readApart({
  file,
  name,
  text,
}: PropsAsk): Promise<ComponentDoc> {
  const release = holdCheckers();
  try {
    const { child, waiting } = readersUp();
    asks += 1;
    const id = asks;
    return await new Promise((done, failed) => {
      waiting.set(id, { done, failed });
      child.send({ id, file, name, text } satisfies ReadAsk, (error) => {
        if (error) {
          waiting.delete(id);
          failed(error);
        }
      });
    });
  } finally {
    release();
  }
}

/**
 * The readers' process: each read the stage asks, answered over IPC as it is
 * read. The stage gone (its IPC channel closed), it ends too.
 */
export function answerDocgen(): void {
  process.once("disconnect", () => process.exit(0));
  process.on("message", (said) => {
    const { id, file, name, text } = said as ReadAsk;
    docOf(file, name, text)
      .catch((error: unknown) => unread(file, name, error))
      .then((doc) => process.send?.({ id, doc } satisfies ReadAnswer));
  });
}

/** How many hold the readers' process ({@link holdCheckers}). */
let checkerHolds = 0;

/**
 * A hold on the checkers the docgen builds (Svelte's program, Vue's
 * language services), answered with its release: their process stands while
 * anyone holds them and ends as the last hold is released, giving back the
 * 0.9 GB one Svelte program holds; the next read starts it again. A read
 * holds them while it runs; the stage holds them while a page holds a
 * section (host.ts `holdSection`), so a save's read again reuses them.
 */
export function holdCheckers(): () => void {
  checkerHolds += 1;
  let held = true;
  return () => {
    if (!held) {
      return;
    }
    held = false;
    checkerHolds -= 1;
    if (checkerHolds === 0) {
      readers?.child.kill();
      readers = undefined;
    }
  };
}

/** Component `file`'s props read by its framework's docgen. */
async function docOf(
  file: string,
  name: string,
  text: string
): Promise<ComponentDoc> {
  let read: Omit<ComponentDoc, "file" | "name">;
  if (SVELTE.test(file)) {
    read = await svelteDoc(file);
  } else if (VUE.test(file)) {
    read = await vueDoc(file, text);
  } else {
    read = await reactDoc(file, text, name);
  }
  return { file: relative(root, file), name, ...read };
}
